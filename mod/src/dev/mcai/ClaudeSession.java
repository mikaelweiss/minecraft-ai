package dev.mcai;

import com.google.gson.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.util.*;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.Consumer;
import java.util.regex.Pattern;

final class ClaudeSession implements LiveSession {
    private static final int ERROR_LIMIT = 1500;
    private static final int TODO_CAP = 100;
    private static final int TITLE_DESC_CAP = 1000;
    private static final String TITLE_REQ = "mcai-title";
    private static final String SHUTDOWN = "";
    private static final Pattern EXIT_CODE_PREFIX = Pattern.compile("^Exit code (-?\\d+)\\s*");

    private final Path dir;
    private final Models.Choice choice;
    private final Agent.Access access;
    private final String systemPrompt;
    private final String resumeId;
    private final String titleHint;
    private final LiveEvents events;
    private final ToolApprover approver;
    private final String workspaceReal;

    private final Object stateLock = new Object();
    private final LinkedBlockingQueue<String> outbound = new LinkedBlockingQueue<>();
    private final AtomicInteger reqSeq = new AtomicInteger();
    private final Map<String, String> steers = new LinkedHashMap<>();
    private final Map<Integer, StringBuilder> streamBlocks = new TreeMap<>();
    private final Map<String, String> toolNames = new HashMap<>();
    private final Set<String> startedTools = new HashSet<>();
    private final StringBuilder turnText = new StringBuilder();
    private final StringBuilder stderr = new StringBuilder();

    private volatile Process process;
    private volatile String sessionId;
    private volatile boolean busy;
    private volatile boolean closed;
    private volatile boolean dead;
    private boolean sentAny;
    private boolean interrupted;
    private boolean sawInit;
    private boolean sawLifecycle;
    private boolean notLoggedIn;
    private boolean titled;
    private String streamMessageId = "";
    private String lastActivity = "";

    ClaudeSession(Path dir, Models.Choice choice, Agent.Access access, String systemPrompt,
                  String resumeId, String titleHint, LiveEvents events, ToolApprover approver) {
        this.dir = dir;
        this.choice = choice;
        this.access = access;
        this.systemPrompt = systemPrompt;
        this.resumeId = resumeId != null && !resumeId.isBlank() ? resumeId.strip() : null;
        this.titleHint = titleHint != null && !titleHint.isBlank() ? clip(titleHint.strip(), TITLE_DESC_CAP) : null;
        this.events = events;
        this.approver = approver;
        this.sessionId = this.resumeId;
        this.workspaceReal = realPath(dir);
        Thread.startVirtualThread(this::runWriter);
    }

    @Override public boolean alive() { return !closed && !dead; }

    @Override public boolean busy() { return busy; }

    @Override public String sessionId() { return sessionId; }

    @Override public void send(String text) {
        if (text == null || text.isBlank()) return;
        boolean steer;
        boolean first;
        String uuid = UUID.randomUUID().toString();
        synchronized (stateLock) {
            if (closed || dead) {
                steer = false;
                first = false;
                uuid = null;
            } else {
                steer = busy;
                first = !sentAny;
                sentAny = true;
                busy = true;
                interrupted = false;
                if (steer) steers.put(uuid, "sent");
            }
        }
        if (uuid == null) {
            events.error("Claude Code session ended.");
            return;
        }
        outbound.offer(userMessageJson(text, steer ? "now" : null, uuid));
        if (first && titleHint != null) outbound.offer(titleRequestJson(titleHint));
    }

    @Override public void interrupt() {
        synchronized (stateLock) {
            if (closed || dead || !busy) return;
            interrupted = true;
            steers.clear();
        }
        var req = new JsonObject();
        req.addProperty("subtype", "interrupt");
        outbound.offer(controlRequestJson("mcai-int-" + reqSeq.incrementAndGet(), req));
    }

    @Override public void close() {
        Process p;
        synchronized (stateLock) {
            if (closed) return;
            closed = true;
            dead = true;
            busy = false;
            interrupted = false;
            steers.clear();
            p = process;
            process = null;
        }
        outbound.clear();
        outbound.offer(SHUTDOWN);
        if (p != null) terminate(p);
    }

    private static void terminate(Process p) {
        try { p.getOutputStream().close(); } catch (IOException ignored) {}
        var kids = p.descendants().toList();
        kids.forEach(ProcessHandle::destroy);
        p.destroy();
        if (p.isAlive()) {
            Thread.startVirtualThread(() -> {
                try {
                    if (!p.waitFor(2, TimeUnit.SECONDS)) {
                        p.descendants().forEach(ProcessHandle::destroyForcibly);
                        kids.forEach(ProcessHandle::destroyForcibly);
                        p.destroyForcibly();
                    }
                } catch (InterruptedException ignored) {
                    p.descendants().forEach(ProcessHandle::destroyForcibly);
                    p.destroyForcibly();
                }
            });
        }
    }

    private void runWriter() {
        Process p;
        try {
            p = startProcess();
        } catch (Exception ex) {
            failStartup(Objects.toString(ex.getMessage(), "Cannot start Claude Code."));
            return;
        }
        synchronized (stateLock) {
            if (closed) {
                terminate(p);
                return;
            }
            process = p;
        }
        Thread errThread = Thread.startVirtualThread(() -> collectStderr(p.getErrorStream()));
        Thread.startVirtualThread(() -> readStdout(p, errThread));
        try (var writer = new BufferedWriter(new OutputStreamWriter(p.getOutputStream(), StandardCharsets.UTF_8))) {
            var init = new JsonObject();
            init.addProperty("subtype", "initialize");
            writer.write(controlRequestJson("mcai-init", init));
            writer.write('\n');
            writer.flush();
            while (!closed && !dead) {
                String line = outbound.take();
                if (closed || dead || line.isEmpty()) break;
                writer.write(line);
                writer.write('\n');
                writer.flush();
            }
        } catch (InterruptedException ignored) {
            Thread.currentThread().interrupt();
        } catch (IOException ignored) {
            synchronized (stateLock) { dead = true; }
        }
    }

    private Process startProcess() throws IOException {
        String executable = Cli.tool(Agent.Provider.CLAUDE.command);
        if (executable == null) throw new IOException("Cannot find Claude Code in PATH.");
        var args = new ArrayList<String>();
        args.add(executable);
        args.addAll(choice.flags(Agent.Provider.CLAUDE));
        args.addAll(List.of(
            "--print",
            "--input-format", "stream-json",
            "--output-format", "stream-json",
            "--verbose",
            "--include-partial-messages",
            "--permission-mode", "acceptEdits",
            "--permission-prompt-tool", "stdio",
            "--allowedTools", "Bash(./mcai:*)"
        ));
        args.addAll(access.claudeFlags(dir.toRealPath()));
        if (systemPrompt != null && !systemPrompt.isBlank()) {
            args.addAll(List.of("--append-system-prompt", systemPrompt));
        }
        if (resumeId != null && !resumeId.isBlank()) args.addAll(List.of("--resume", resumeId));
        return Cli.command(args).directory(dir.toFile()).start();
    }

    private void failStartup(String message) {
        synchronized (stateLock) {
            dead = true;
            busy = false;
            steers.clear();
        }
        if (!closed) {
            setActivity("");
            events.error(message);
        }
    }

    private void readStdout(Process p, Thread errThread) {
        try (var reader = new BufferedReader(new InputStreamReader(p.getInputStream(), StandardCharsets.UTF_8))) {
            for (String line; (line = reader.readLine()) != null;) {
                if (closed) break;
                handleLine(line);
            }
        } catch (IOException ignored) {}
        int exit = -1;
        try {
            exit = p.waitFor();
            errThread.join(1000);
        } catch (InterruptedException ignored) {
            Thread.currentThread().interrupt();
        }
        boolean reportError;
        boolean wasInterrupted;
        String leftover;
        synchronized (stateLock) {
            dead = true;
            if (process == p) process = null;
            wasInterrupted = interrupted;
            reportError = !closed && (busy || (exit != 0 && !sawInit));
            busy = false;
            interrupted = false;
            steers.clear();
            leftover = turnText.toString().strip();
            turnText.setLength(0);
            streamBlocks.clear();
            toolNames.clear();
            startedTools.clear();
            streamMessageId = "";
        }
        outbound.offer(SHUTDOWN);
        if (closed) return;
        setActivity("");
        if (wasInterrupted) {
            events.turnDone(leftover);
        } else if (reportError) {
            String detail;
            synchronized (stderr) { detail = stderr.toString().strip(); }
            if (notLoggedIn || detail.contains("Not logged in")) {
                events.error("Claude Code is not logged in. Run 'claude /login' to authenticate.");
            } else {
                String msg = "Claude Code exited with code " + exit + ".";
                if (detail.length() > ERROR_LIMIT) detail = detail.substring(detail.length() - ERROR_LIMIT);
                events.error(detail.isEmpty() ? msg : msg + "\n" + detail);
            }
        }
    }

    private void collectStderr(InputStream stream) {
        try (var reader = new InputStreamReader(stream, StandardCharsets.UTF_8)) {
            char[] buffer = new char[4096];
            for (int n; (n = reader.read(buffer)) != -1;) {
                synchronized (stderr) {
                    stderr.append(buffer, 0, n);
                    if (stderr.length() > ERROR_LIMIT) stderr.delete(0, stderr.length() - ERROR_LIMIT);
                }
            }
        } catch (IOException ignored) {}
    }

    private void handleLine(String raw) {
        String line = raw.strip();
        if (line.isEmpty()) return;
        if (line.charAt(0) != '{') {
            if (line.contains("Not logged in")) notLoggedIn = true;
            return;
        }
        JsonObject root;
        try {
            JsonElement parsed = JsonParser.parseString(line);
            if (!parsed.isJsonObject()) return;
            root = parsed.getAsJsonObject();
        } catch (JsonParseException | IllegalStateException ignored) {
            return;
        }
        String sid = str(root, "session_id");
        if (!sid.isEmpty()) sessionId = sid;
        String type = str(root, "type");
        String parent = str(root, "parent_tool_use_id");
        switch (type) {
            case "stream_event" -> { if (parent.isEmpty()) handleStreamEvent(root); }
            case "assistant" -> { if (parent.isEmpty()) handleAssistant(root); }
            case "user" -> { if (parent.isEmpty()) handleUser(root); }
            case "system" -> { if (parent.isEmpty()) handleSystem(root); }
            case "command_lifecycle" -> handleLifecycle(root);
            case "control_request" -> handleControlRequest(root);
            case "control_response" -> handleControlResponse(root);
            case "control_cancel_request" -> events.unasked(str(root, "request_id"));
            case "rate_limit_event" -> handleRateLimit(root);
            case "result" -> handleResult(root);
        }
    }

    private void handleStreamEvent(JsonObject root) {
        JsonObject ev = obj(root, "event");
        if (ev == null) return;
        switch (str(ev, "type")) {
            case "message_start" -> {
                synchronized (stateLock) {
                    streamMessageId = str(obj(ev, "message"), "id");
                    streamBlocks.clear();
                }
            }
            case "content_block_start" -> {
                int index = num(ev, "index", -1);
                JsonObject block = obj(ev, "content_block");
                if (block == null) return;
                switch (str(block, "type")) {
                    case "text" -> {
                        String t = str(block, "text");
                        synchronized (stateLock) {
                            var buf = new StringBuilder();
                            streamBlocks.put(index, buf);
                            if (!t.isEmpty()) buf.append(t);
                        }
                        if (!t.isEmpty()) emitText(t, true);
                    }
                    case "thinking" -> setActivity("Thinking…");
                    case "tool_use" -> {
                        String name = str(block, "name");
                        if (!name.isEmpty() && !internalTool(name)) setActivity(toolActivity(name, null));
                    }
                }
            }
            case "content_block_delta" -> {
                int index = num(ev, "index", -1);
                JsonObject delta = obj(ev, "delta");
                if (delta == null) return;
                switch (str(delta, "type")) {
                    case "text_delta" -> {
                        String t = str(delta, "text");
                        if (t.isEmpty()) return;
                        boolean firstChunk;
                        synchronized (stateLock) {
                            var buf = streamBlocks.computeIfAbsent(index, k -> new StringBuilder());
                            firstChunk = buf.isEmpty();
                            buf.append(t);
                        }
                        emitText(t, firstChunk);
                    }
                    case "thinking_delta" -> setActivityIfEmpty("Thinking…");
                }
            }
        }
    }

    private void handleAssistant(JsonObject root) {
        JsonObject msg = obj(root, "message");
        JsonArray content = arr(msg, "content");
        if (content == null) return;
        String msgId = str(msg, "id");
        Map<String, String> displayNames = toolDisplayNames(arr(root, "tool_use_meta"));
        for (JsonElement el : content) {
            if (!el.isJsonObject()) continue;
            JsonObject block = el.getAsJsonObject();
            switch (str(block, "type")) {
                case "text" -> {
                    String text = str(block, "text");
                    if (!text.isEmpty()) emitWholeText(msgId, text);
                }
                case "tool_use" -> {
                    String id = str(block, "id");
                    String name = str(block, "name");
                    JsonObject input = obj(block, "input");
                    boolean emitStart = false;
                    if (!id.isEmpty()) {
                        synchronized (stateLock) {
                            toolNames.put(id, name);
                            if (!internalTool(name) && !name.isEmpty()) emitStart = startedTools.add(id);
                        }
                    } else if (!internalTool(name) && !name.isEmpty()) {
                        emitStart = true;
                    }
                    if ("TodoWrite".equals(name)) {
                        var parsed = parseTodos(input);
                        if (parsed != null) events.todos(parsed);
                    } else if (!internalTool(name) && !name.isEmpty()) {
                        String display = displayNames.getOrDefault(id, name);
                        setActivity(toolActivity(name, display, input));
                        if (emitStart) {
                            events.toolStarted(id, claudeToolKind(name),
                                claudeToolLabel(name, display, input), claudeToolDetail(name, input));
                        }
                    }
                }
            }
        }
    }

    private void handleUser(JsonObject root) {
        JsonObject msg = obj(root, "message");
        JsonArray content = arr(msg, "content");
        if (content == null) return;
        boolean ownResult = content.size() == 1;
        JsonObject toolUseResult = ownResult ? obj(root, "tool_use_result") : null;
        boolean nonInternal = false;
        for (JsonElement el : content) {
            if (!el.isJsonObject()) continue;
            JsonObject item = el.getAsJsonObject();
            if (!"tool_result".equals(str(item, "type"))) continue;
            String id = str(item, "tool_use_id");
            String name;
            boolean wasStarted;
            synchronized (stateLock) {
                name = toolNames.remove(id);
                wasStarted = !id.isEmpty() && startedTools.remove(id);
            }
            if (internalTool(name)) continue;
            nonInternal = true;
            if (!wasStarted) continue;
            boolean isError = bool(item, "is_error");
            String output = extractToolResultContent(item.get("content"));
            Integer exitCode = null;
            if ("Bash".equals(name)) {
                if (isError) {
                    String leading = output.stripLeading();
                    var m = EXIT_CODE_PREFIX.matcher(leading);
                    if (m.find()) {
                        try { exitCode = Integer.parseInt(m.group(1)); } catch (NumberFormatException ignored) {}
                        output = leading.substring(m.end());
                    }
                } else if (toolUseResult == null || !bool(toolUseResult, "interrupted")) {
                    exitCode = 0;
                }
            }
            if (exitCode == null && toolUseResult != null) {
                int code = num(toolUseResult, "exitCode", num(toolUseResult, "exit_code", Integer.MIN_VALUE));
                if (code != Integer.MIN_VALUE) exitCode = code;
            }
            boolean ok = !isError && (exitCode == null || exitCode == 0);
            events.toolFinished(id, ok, exitCode, LiveEvents.trimOutput(output));
        }
        if (nonInternal && busy && !interrupted) setActivity("Thinking…");
    }

    private void emitWholeText(String msgId, String text) {
        String rest = text;
        boolean blockStart = true;
        synchronized (stateLock) {
            if (!msgId.isEmpty() && msgId.equals(streamMessageId)) {
                int match = -1;
                int matchedLen = -1;
                for (var entry : streamBlocks.entrySet()) {
                    String streamed = entry.getValue().toString();
                    if (text.startsWith(streamed) && streamed.length() > matchedLen) {
                        match = entry.getKey();
                        matchedLen = streamed.length();
                    }
                }
                if (match >= 0) {
                    streamBlocks.remove(match);
                    rest = matchedLen < text.length() ? text.substring(matchedLen) : "";
                    blockStart = matchedLen == 0;
                }
            }
        }
        if (!rest.isEmpty()) emitText(rest, blockStart);
    }

    private void emitText(String text, boolean blockStart) {
        if (text.isEmpty()) return;
        String out = text;
        synchronized (stateLock) {
            if (blockStart && !turnText.isEmpty()) {
                char last = turnText.charAt(turnText.length() - 1);
                char first = text.charAt(0);
                if (last != '\n' && first != '\n') out = "\n\n" + text;
                else if (last == '\n' && first != '\n'
                        && (turnText.length() < 2 || turnText.charAt(turnText.length() - 2) != '\n'))
                    out = "\n" + text;
            }
            turnText.append(out);
        }
        setActivity("");
        events.text(out);
    }

    private void handleSystem(JsonObject root) {
        switch (str(root, "subtype")) {
            case "init" -> {
                synchronized (stateLock) {
                    sawInit = true;
                    if (!sawLifecycle) {
                        for (var entry : steers.entrySet()) {
                            if ("sent".equals(entry.getValue())) entry.setValue("started");
                        }
                    }
                }
                if (busy) setActivityIfEmpty("Thinking…");
            }
            case "thinking_tokens" -> {
                if (busy) setActivityIfEmpty("Thinking…");
            }
            case "status" -> {
                String st = str(root, "status");
                if (busy && "requesting".equals(st)) setActivityIfEmpty("Thinking…");
                else if (busy && "compacting".equals(st)) setActivity("Compacting context…");
            }
            case "api_retry" -> {
                if (busy) {
                    int attempt = num(root, "attempt", -1);
                    setActivity(attempt >= 0 ? "Retrying request (" + (attempt + 1) + ")…" : "Retrying request…");
                }
            }
            case "task_started" -> {
                String desc = singleLine(str(root, "description"));
                if (busy && !desc.isEmpty()) {
                    boolean agent = "local_agent".equals(str(root, "task_type"));
                    setActivityIfEmpty((agent ? "Subagent: " : "Running ") + clip(desc, 120));
                }
            }
            case "task_progress" -> {
                String summary = singleLine(str(root, "summary"));
                if (busy && !summary.isEmpty()) setActivity(clip(summary, 120));
            }
            case "task_notification" -> {
                if (busy && !interrupted) setActivity("Thinking…");
            }
        }
    }

    private void handleLifecycle(JsonObject root) {
        String cmdUuid = str(root, "command_uuid");
        String state = str(root, "state");
        if (cmdUuid.isEmpty() || state.isEmpty()) return;
        synchronized (stateLock) {
            sawLifecycle = true;
            if (!steers.containsKey(cmdUuid)) return;
            if ("completed".equals(state) || "cancelled".equals(state)) steers.remove(cmdUuid);
            else steers.put(cmdUuid, state);
        }
    }

    private void handleControlRequest(JsonObject root) {
        String reqId = str(root, "request_id");
        JsonObject req = obj(root, "request");
        if (reqId.isEmpty() || req == null) return;
        String subtype = str(req, "subtype");
        if ("can_use_tool".equals(subtype)) {
            String toolName = str(req, "tool_name");
            JsonObject input = obj(req, "input");
            var questions = "AskUserQuestion".equals(toolName) ? Asked.read(input) : List.<Asked.Question>of();
            if (!questions.isEmpty()) {
                setActivity("");
                events.asked(new Asked(reqId, questions, answers -> {
                    // Claude reads the answers from the question's own input, by the text of each question.
                    var byQuestion = new JsonObject();
                    for (int i = 0; i < questions.size(); i++) byQuestion.addProperty(questions.get(i).question(), answers.get(i));
                    input.add("answers", byQuestion);
                    if (!closed && !dead) outbound.offer(toolResponseJson(reqId, input, true));
                }));
                return;
            }
            if (internalTool(toolName)) {
                if (!closed && !dead) outbound.offer(toolResponseJson(reqId, input, true));
                return;
            }
            String displayName = str(req, "display_name");
            if (displayName.isEmpty()) displayName = cleanToolName(toolName);
            String detail = toolDetail(toolName, input);
            if (detail.isEmpty()) detail = singleLine(str(req, "description"));
            if (detail.isEmpty()) detail = displayName;
            var replied = new AtomicBoolean();
            Consumer<Boolean> reply = allow -> {
                if (!replied.compareAndSet(false, true)) return;
                if (!closed && !dead) outbound.offer(toolResponseJson(reqId, input, allow));
            };
            if (approver != null) {
                setActivity("Waiting for approval: " + displayName);
                approver.approve(displayName, detail, reply);
            } else {
                reply.accept(false);
            }
            return;
        }
        var response = new JsonObject();
        response.addProperty("subtype", "error");
        response.addProperty("request_id", reqId);
        response.addProperty("error", "Unsupported control request: " + subtype);
        var envelope = new JsonObject();
        envelope.addProperty("type", "control_response");
        envelope.add("response", response);
        if (!closed && !dead) outbound.offer(Workspace.JSON.toJson(envelope));
    }

    private void handleControlResponse(JsonObject root) {
        JsonObject resp = obj(root, "response");
        if (resp == null) return;
        if (TITLE_REQ.equals(str(resp, "request_id")) && "success".equals(str(resp, "subtype"))) {
            String title = str(obj(resp, "response"), "title").strip();
            boolean emit = false;
            synchronized (stateLock) {
                if (!title.isEmpty() && !titled) {
                    titled = true;
                    emit = true;
                }
            }
            if (emit) events.title(title);
        }
    }

    private void handleRateLimit(JsonObject root) {
        JsonObject info = obj(root, "rate_limit_info");
        if (info != null && "rejected".equals(str(info, "status"))) setActivity("Rate limited");
    }

    private void handleResult(JsonObject root) {
        boolean isError = bool(root, "is_error");
        int queued = num(root, "queued_turn_count", 0);
        String terminal = str(root, "terminal_reason");
        String resultText = str(root, "result");
        String userUuid = str(root, "user_message_uuid");
        JsonArray userUuids = arr(root, "user_message_uuids");
        boolean wasInterrupted;
        boolean continueQueued;
        String finalText;
        synchronized (stateLock) {
            if (!userUuid.isEmpty()) steers.remove(userUuid);
            if (userUuids != null) {
                for (JsonElement el : userUuids)
                    if (el.isJsonPrimitive()) steers.remove(el.getAsString());
            }
            steers.values().removeIf("started"::equals);
            wasInterrupted = interrupted;
            continueQueued = !wasInterrupted && (queued > 0
                || steers.values().stream().anyMatch(s -> "sent".equals(s) || "queued".equals(s)));
            finalText = turnText.toString().strip();
            if (finalText.isEmpty() && !resultText.isBlank()) finalText = resultText.strip();
            turnText.setLength(0);
            streamBlocks.clear();
            toolNames.clear();
            startedTools.clear();
            streamMessageId = "";
            if (!continueQueued) {
                interrupted = false;
                busy = false;
            }
        }
        if (continueQueued) {
            setActivity("Thinking…");
            if (!"aborted_tools".equals(terminal) && !finalText.isEmpty()) events.turnDone(finalText);
            return;
        }
        setActivity("");
        if (wasInterrupted) {
            events.turnDone(finalText);
        } else if (isError) {
            events.error(extractError(root));
        } else {
            events.turnDone(finalText);
        }
    }

    private void setActivity(String line) {
        String clean = line == null ? "" : line;
        synchronized (stateLock) {
            if (clean.equals(lastActivity)) return;
            lastActivity = clean;
        }
        events.activity(clean);
    }

    private void setActivityIfEmpty(String line) {
        String clean = line == null ? "" : line;
        synchronized (stateLock) {
            if (!lastActivity.isEmpty() || clean.equals(lastActivity)) return;
            lastActivity = clean;
        }
        events.activity(clean);
    }

    private String toolActivity(String name, JsonObject input) {
        return toolActivity(name, cleanToolName(name), input);
    }

    private String toolActivity(String name, String displayName, JsonObject input) {
        return switch (name) {
            case "Bash" -> {
                String cmd = singleLine(str(input, "command"));
                if (cmd.isEmpty()) cmd = singleLine(str(input, "description"));
                yield cmd.isEmpty() ? "Running command…" : "Running " + clip(cmd, 120);
            }
            case "Read" -> {
                String p = displayPath(str(input, "file_path"));
                yield p.isEmpty() ? "Reading file…" : "Reading " + clip(p, 120);
            }
            case "Write" -> {
                String p = displayPath(str(input, "file_path"));
                yield p.isEmpty() ? "Writing file…" : "Writing " + clip(p, 120);
            }
            case "Edit", "MultiEdit" -> {
                String p = displayPath(str(input, "file_path"));
                yield p.isEmpty() ? "Editing file…" : "Editing " + clip(p, 120);
            }
            case "NotebookEdit" -> {
                String p = displayPath(str(input, "notebook_path"));
                yield p.isEmpty() ? "Editing notebook…" : "Editing " + clip(p, 120);
            }
            case "Glob" -> {
                String pat = singleLine(str(input, "pattern"));
                yield pat.isEmpty() ? "Finding files…" : "Finding " + clip(pat, 120);
            }
            case "Grep" -> {
                String pat = singleLine(str(input, "pattern"));
                yield pat.isEmpty() ? "Searching files…" : "Searching " + clip(pat, 120);
            }
            case "WebSearch" -> {
                String q = singleLine(str(input, "query"));
                yield q.isEmpty() ? "Searching web…" : "Searching " + clip(q, 120);
            }
            case "WebFetch" -> {
                String u = singleLine(str(input, "url"));
                yield u.isEmpty() ? "Fetching page…" : "Fetching " + clip(u, 120);
            }
            case "Agent", "Task" -> {
                String d = singleLine(str(input, "description"));
                if (d.isEmpty()) d = singleLine(str(input, "subagent_type"));
                yield d.isEmpty() ? "Running subagent…" : "Subagent: " + clip(d, 120);
            }
            case "Skill" -> {
                String s = singleLine(str(input, "skill"));
                yield s.isEmpty() ? "Loading skill…" : "Loading skill " + clip(s, 120);
            }
            default -> {
                String label = displayName.isEmpty() ? cleanToolName(name) : displayName;
                String d = singleLine(str(input, "description"));
                yield d.isEmpty() ? "Using " + label + "…" : label + ": " + clip(d, 120);
            }
        };
    }

    private String toolDetail(String name, JsonObject input) {
        return switch (name) {
            case "Bash" -> singleLine(str(input, "command"));
            case "Read", "Write", "Edit", "MultiEdit" -> displayPath(str(input, "file_path"));
            case "NotebookEdit" -> displayPath(str(input, "notebook_path"));
            case "WebFetch" -> singleLine(str(input, "url"));
            case "WebSearch" -> singleLine(str(input, "query"));
            default -> singleLine(str(input, "description"));
        };
    }

    private static String claudeToolKind(String name) {
        return switch (name) {
            case "Bash" -> "command";
            case "Read" -> "read";
            case "Write", "Edit", "MultiEdit", "NotebookEdit" -> "edit";
            case "Glob", "Grep" -> "search";
            case "WebSearch", "WebFetch" -> "web";
            default -> "other";
        };
    }

    private String claudeToolLabel(String name, String displayName, JsonObject input) {
        return switch (name) {
            case "Bash" -> {
                String cmd = singleLine(str(input, "command"));
                if (cmd.isEmpty()) cmd = singleLine(str(input, "description"));
                yield clip(cmd, 160);
            }
            case "Read", "Write", "Edit", "MultiEdit" -> clip(displayPath(str(input, "file_path")), 160);
            case "NotebookEdit" -> clip(displayPath(str(input, "notebook_path")), 160);
            case "Glob", "Grep" -> clip(singleLine(str(input, "pattern")), 160);
            case "WebSearch" -> clip(singleLine(str(input, "query")), 160);
            case "WebFetch" -> clip(singleLine(str(input, "url")), 160);
            case "Agent", "Task" -> {
                String d = singleLine(str(input, "description"));
                if (d.isEmpty()) d = singleLine(str(input, "subagent_type"));
                yield d.isEmpty() ? "Subagent" : "Subagent: " + clip(d, 140);
            }
            case "Skill" -> {
                String s = singleLine(str(input, "skill"));
                yield s.isEmpty() ? "Skill" : "Skill " + clip(s, 140);
            }
            default -> {
                String label = displayName.isEmpty() ? cleanToolName(name) : displayName;
                String d = singleLine(str(input, "description"));
                yield d.isEmpty() ? label : label + ": " + clip(d, 120);
            }
        };
    }

    private String claudeToolDetail(String name, JsonObject input) {
        return switch (name) {
            case "Bash" -> {
                String cmd = str(input, "command").strip();
                yield cmd.isEmpty() ? str(input, "description").strip() : cmd;
            }
            case "Read", "Write", "Edit", "MultiEdit" -> str(input, "file_path").strip();
            case "NotebookEdit" -> str(input, "notebook_path").strip();
            case "Glob", "Grep" -> {
                String pat = str(input, "pattern").strip();
                String path = displayPath(str(input, "path"));
                yield path.isEmpty() ? pat : pat + " (" + path + ")";
            }
            case "WebSearch" -> str(input, "query").strip();
            case "WebFetch" -> str(input, "url").strip();
            case "Agent", "Task" -> {
                String d = str(input, "description").strip();
                yield d.isEmpty() ? str(input, "prompt").strip() : d;
            }
            default -> {
                String d = str(input, "description").strip();
                if (!d.isEmpty()) yield d;
                yield input != null && !input.isEmpty() ? clip(Workspace.JSON.toJson(input), 500) : "";
            }
        };
    }

    private static String extractToolResultContent(JsonElement content) {
        if (content == null || content.isJsonNull()) return "";
        if (content.isJsonPrimitive()) return content.getAsString();
        if (content.isJsonArray()) {
            var sb = new StringBuilder();
            for (JsonElement el : content.getAsJsonArray()) {
                if (el.isJsonPrimitive()) {
                    if (!sb.isEmpty()) sb.append('\n');
                    sb.append(el.getAsString());
                } else if (el.isJsonObject()) {
                    String text = str(el.getAsJsonObject(), "text");
                    if (!text.isEmpty()) {
                        if (!sb.isEmpty()) sb.append('\n');
                        sb.append(text);
                    }
                }
            }
            return sb.toString();
        }
        return Workspace.JSON.toJson(content);
    }

    private String displayPath(String raw) {
        if (raw == null || raw.isBlank()) return "";
        String p = raw.strip();
        if (workspaceReal != null && p.startsWith(workspaceReal + "/"))
            return p.substring(workspaceReal.length() + 1);
        String[] parts = p.split("/");
        if (parts.length > 3) return "…/" + parts[parts.length - 2] + "/" + parts[parts.length - 1];
        return p;
    }

    private static boolean internalTool(String name) {
        return "TodoWrite".equals(name) || "ToolSearch".equals(name) || "AskUserQuestion".equals(name);
    }

    private static String cleanToolName(String name) {
        if (name == null || name.isEmpty()) return "";
        if (name.startsWith("mcp__")) {
            int idx = name.lastIndexOf("__");
            if (idx >= 0 && idx + 2 < name.length()) return name.substring(idx + 2);
        }
        return name;
    }

    private static Map<String, String> toolDisplayNames(JsonArray meta) {
        if (meta == null || meta.isEmpty()) return Map.of();
        var names = new HashMap<String, String>();
        for (JsonElement el : meta) {
            if (!el.isJsonObject()) continue;
            JsonObject item = el.getAsJsonObject();
            String id = str(item, "id");
            String display = str(item, "display_name");
            if (!id.isEmpty() && !display.isEmpty()) names.put(id, display);
        }
        return names;
    }

    private static List<Todo> parseTodos(JsonObject input) {
        JsonArray items = arr(input, "todos");
        if (items == null) return null;
        var out = new ArrayList<Todo>(Math.min(items.size(), TODO_CAP));
        for (int i = 0; i < items.size() && out.size() < TODO_CAP; i++) {
            JsonElement el = items.get(i);
            if (!el.isJsonObject()) continue;
            JsonObject item = el.getAsJsonObject();
            String status = str(item, "status");
            if (!"in_progress".equals(status) && !"completed".equals(status)) status = "pending";
            String content = singleLine(str(item, "content"));
            String active = singleLine(str(item, "activeForm"));
            String text = "in_progress".equals(status) && !active.isEmpty() ? active
                : !content.isEmpty() ? content : active;
            if (text.isEmpty()) continue;
            out.add(new Todo(clip(text, 500), status));
        }
        return List.copyOf(out);
    }

    private static String extractError(JsonObject root) {
        String err = str(root, "error").strip();
        if (!err.isEmpty()) return err;
        String res = str(root, "result").strip();
        if (!res.isEmpty()) return res;
        JsonArray errors = arr(root, "errors");
        if (errors != null) {
            var parts = new ArrayList<String>();
            for (JsonElement el : errors)
                if (el.isJsonPrimitive() && !el.getAsString().isBlank()) parts.add(el.getAsString().strip());
            if (!parts.isEmpty()) return String.join("\n", parts);
        }
        String sub = str(root, "subtype");
        return sub.isEmpty() ? "Claude Code request failed." : "Claude Code failed: " + sub;
    }

    private static String userMessageJson(String text, String priority, String uuid) {
        var block = new JsonObject();
        block.addProperty("type", "text");
        block.addProperty("text", text);
        var content = new JsonArray();
        content.add(block);
        var message = new JsonObject();
        message.addProperty("role", "user");
        message.add("content", content);
        var root = new JsonObject();
        root.addProperty("type", "user");
        root.add("message", message);
        if (priority != null && !priority.isEmpty()) root.addProperty("priority", priority);
        if (uuid != null && !uuid.isEmpty()) root.addProperty("uuid", uuid);
        return Workspace.JSON.toJson(root);
    }

    private static String titleRequestJson(String description) {
        var req = new JsonObject();
        req.addProperty("subtype", "generate_session_title");
        req.addProperty("description", description);
        req.addProperty("persist", true);
        return controlRequestJson(TITLE_REQ, req);
    }

    private static String controlRequestJson(String id, JsonObject request) {
        var root = new JsonObject();
        root.addProperty("type", "control_request");
        root.addProperty("request_id", id);
        root.add("request", request);
        return Workspace.JSON.toJson(root);
    }

    private static String toolResponseJson(String reqId, JsonObject input, boolean allow) {
        var inner = new JsonObject();
        if (allow) {
            inner.addProperty("behavior", "allow");
            inner.add("updatedInput", input == null ? new JsonObject() : input);
        } else {
            inner.addProperty("behavior", "deny");
            inner.addProperty("message", "The player denied this in Minecraft.");
        }
        var response = new JsonObject();
        response.addProperty("subtype", "success");
        response.addProperty("request_id", reqId);
        response.add("response", inner);
        var root = new JsonObject();
        root.addProperty("type", "control_response");
        root.add("response", response);
        return Workspace.JSON.toJson(root);
    }

    private static String realPath(Path path) {
        try { return path.toRealPath().toString(); }
        catch (IOException ex) { return path.toAbsolutePath().normalize().toString(); }
    }

    private static String singleLine(String text) {
        if (text == null || text.isBlank()) return "";
        for (String line : text.split("\\R")) {
            String trimmed = line.strip();
            if (!trimmed.isEmpty()) return trimmed.replaceAll("\\s+", " ");
        }
        return "";
    }

    private static String clip(String text, int max) {
        if (text.length() <= max) return text;
        return max <= 1 ? text.substring(0, max) : text.substring(0, max - 1) + "…";
    }

    private static String str(JsonObject o, String key) {
        if (o == null) return "";
        JsonElement el = o.get(key);
        return el != null && el.isJsonPrimitive() ? el.getAsString() : "";
    }

    private static JsonObject obj(JsonObject o, String key) {
        if (o == null) return null;
        JsonElement el = o.get(key);
        return el != null && el.isJsonObject() ? el.getAsJsonObject() : null;
    }

    private static JsonArray arr(JsonObject o, String key) {
        if (o == null) return null;
        JsonElement el = o.get(key);
        return el != null && el.isJsonArray() ? el.getAsJsonArray() : null;
    }

    private static boolean bool(JsonObject o, String key) {
        if (o == null) return false;
        JsonElement el = o.get(key);
        return el != null && el.isJsonPrimitive() && el.getAsJsonPrimitive().isBoolean() && el.getAsBoolean();
    }

    private static int num(JsonObject o, String key, int fallback) {
        if (o == null) return fallback;
        JsonElement el = o.get(key);
        return el != null && el.isJsonPrimitive() && el.getAsJsonPrimitive().isNumber() ? el.getAsInt() : fallback;
    }
}
