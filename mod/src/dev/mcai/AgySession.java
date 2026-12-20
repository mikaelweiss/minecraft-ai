package dev.mcai;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParseException;
import com.google.gson.JsonParser;
import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.locks.ReentrantLock;

final class AgySession implements LiveSession {
    record Config(String model, String effort, String resumeSessionId, String systemPrompt, boolean bypass,
                  Path geminiDir, List<Path> addDirs, List<Map<String, Object>> mcpServers) {
        static final Config DEFAULT = new Config("", "", "", "", false, null, List.of(), List.of());

        Config {
            model = model == null ? "" : model.strip();
            effort = effort == null ? "" : effort.strip();
            resumeSessionId = resumeSessionId == null ? "" : resumeSessionId.strip();
            systemPrompt = systemPrompt == null ? "" : systemPrompt;
            addDirs = addDirs == null ? List.of() : List.copyOf(addDirs);
            mcpServers = mcpServers == null ? List.of() : List.copyOf(mcpServers);
        }
    }

    private static final Gson JSON = new GsonBuilder().disableHtmlEscaping().create();
    private static final int ACP_AUTH_REQUIRED = -32000;
    private static final int ACP_METHOD_NOT_FOUND = -32601;
    private static final long RPC_TIMEOUT_SECONDS = 120;
    private static final long CANCEL_WRITE_MS = 2_000;
    private static final long PARK_QUIET_MS = 3_000;
    private static final int ERROR_LIMIT = 4096;
    private static final int ACTIVITY_CAP = 160;
    private static final int TODO_CAP = 100;
    private static final int TODO_TEXT_CAP = 500;

    private volatile Path dir;
    private final Config config;
    private final LiveEvents events;
    private final ToolApprover approver;

    private final Object stateLock = new Object();
    private final ReentrantLock writeLock = new ReentrantLock();

    private Process process;
    private OutputStream stdin;
    private Thread stderrThread;
    private final StringBuilder stderrTail = new StringBuilder();

    private int nextId;
    private boolean ready;
    private boolean closed;
    private boolean turnActive;
    private boolean textEnded;
    private boolean authFailed;
    private String sessionId;
    private String failureMessage;
    private final StringBuilder turnText = new StringBuilder();
    private final Deque<String> pendingPrompts = new ArrayDeque<>();
    private final Set<String> inFlightPrompts = new HashSet<>();
    private final Set<String> parkedPrompts = new HashSet<>();
    private final Map<String, CompletableFuture<JsonObject>> pendingRpc = new HashMap<>();

    private final Set<String> openTools = new HashSet<>();
    private final Set<String> commands = new HashSet<>();
    private final Set<String> shells = new HashSet<>();
    private final Map<String, String> toolNames = new HashMap<>();
    private final Map<String, String> toolLabels = new HashMap<>();
    private final Map<String, String> toolEmitted = new HashMap<>();
    private final Map<String, String> toolKinds = new HashMap<>();
    private final Set<String> startedTools = new HashSet<>();
    private int parkSeq;
    private Thread parkThread;
    private String lastTitle = "";
    private List<Todo> lastTodos;

    AgySession(Path dir, LiveEvents events) {
        this(dir, Config.DEFAULT, events, null);
    }

    AgySession(Path dir, String model, String effort, String resumeSessionId, LiveEvents events) {
        this(dir, new Config(model, effort, resumeSessionId, "", false, null, List.of(), List.of()), events, null);
    }

    AgySession(Path dir, Config config, LiveEvents events) {
        this(dir, config, events, null);
    }

    AgySession(Path dir, Config config, LiveEvents events, ToolApprover approver) {
        this.dir = resolvePath(Objects.requireNonNull(dir, "dir"));
        this.config = config == null ? Config.DEFAULT : config;
        this.events = Objects.requireNonNull(events, "events");
        this.approver = approver;
        if (!this.config.resumeSessionId().isEmpty()) {
            this.sessionId = this.config.resumeSessionId();
        }
        Thread.startVirtualThread(this::runSession);
    }

    @Override
    public boolean alive() {
        synchronized (stateLock) {
            return !closed;
        }
    }

    @Override
    public void send(String text) {
        if (text == null || text.isBlank()) return;
        String err = null;
        synchronized (stateLock) {
            if (closed) {
                err = failureMessage != null ? failureMessage : "Antigravity session is closed.";
            } else {
                pendingPrompts.addLast(text);
                stateLock.notifyAll();
            }
        }
        if (err != null) {
            String message = err;
            emit(() -> events.error(message));
        }
    }

    @Override
    public void interrupt() {
        String sid;
        boolean sendCancel;
        boolean droppedQueued;
        synchronized (stateLock) {
            if (closed) return;
            boolean hadQueued = !pendingPrompts.isEmpty();
            pendingPrompts.clear();
            cancelParkLocked();
            sendCancel = !inFlightPrompts.isEmpty() && sessionId != null && !sessionId.isEmpty();
            droppedQueued = hadQueued && inFlightPrompts.isEmpty();
            if (droppedQueued) {
                turnActive = false;
                turnText.setLength(0);
                textEnded = false;
            }
            sid = sessionId;
        }
        if (droppedQueued) {
            emit(() -> events.turnDone(""));
        } else if (sendCancel) {
            Thread.startVirtualThread(() -> sendCancel(sid, CANCEL_WRITE_MS));
        }
    }

    @Override
    public boolean busy() {
        synchronized (stateLock) {
            return !closed && (turnActive || !pendingPrompts.isEmpty() || !inFlightPrompts.isEmpty());
        }
    }

    @Override
    public String sessionId() {
        synchronized (stateLock) {
            return sessionId;
        }
    }

    @Override
    public void close() {
        Process p;
        OutputStream out;
        String cancelSid = null;
        synchronized (stateLock) {
            if (closed) return;
            if (!inFlightPrompts.isEmpty() && sessionId != null && !sessionId.isEmpty()) {
                cancelSid = sessionId;
            }
            closed = true;
            turnActive = false;
            inFlightPrompts.clear();
            parkedPrompts.clear();
            pendingPrompts.clear();
            openTools.clear();
            commands.clear();
            shells.clear();
            toolNames.clear();
            toolLabels.clear();
            toolEmitted.clear();
            toolKinds.clear();
            startedTools.clear();
            cancelParkLocked();
            p = process;
            out = stdin;
            stateLock.notifyAll();
        }
        failPendingRpc(new IOException("Antigravity session closed."));
        if (cancelSid != null && out != null) sendCancelOn(out, cancelSid, 500);
        closeQuietly(out);
        if (p != null) stopProcess(p);
    }

    private void runSession() {
        try {
            startProcess();
            handshake();
            writeLoop();
        } catch (IOException error) {
            failSession(error.getMessage() == null ? error.toString() : error.getMessage());
        } catch (RuntimeException error) {
            failSession("Antigravity session failed: " + error.getMessage());
        }
    }

    private void startProcess() throws IOException {
        Files.createDirectories(dir);
        dir = resolvePath(dir);
        String executable = Cli.tool("agy");
        if (executable == null) throw new IOException("Cannot find Antigravity in PATH.");
        var args = new ArrayList<String>();
        args.add(executable);
        args.add("acp");
        if (config.geminiDir() != null) {
            args.add("--gemini-dir");
            args.add(config.geminiDir().toAbsolutePath().normalize().toString());
        }
        if (config.bypass()) args.add("--dangerously-skip-permissions");
        for (Path extra : config.addDirs()) {
            args.add("--add-dir");
            args.add(extra.toAbsolutePath().normalize().toString());
        }
        var builder = Cli.command(args).directory(dir.toFile());
        builder.environment().put("AGY_CLI_DISABLE_AUTO_UPDATE", "true");
        Process p = builder.start();
        OutputStream out = p.getOutputStream();
        synchronized (stateLock) {
            if (closed) {
                closeQuietly(out);
                stopProcess(p);
                throw new IOException("Antigravity session closed.");
            }
            process = p;
            stdin = out;
            stderrThread = Thread.startVirtualThread(() -> collectStderr(p.getErrorStream()));
        }
        Thread.startVirtualThread(() -> readLoop(p));
    }

    private void handshake() throws IOException {
        var initResult = call("initialize", Map.of(
            "protocolVersion", 1,
            "clientInfo", Map.of("name", "minecraft-ai", "title", "Minecraft AI", "version", "1"),
            "clientCapabilities", Map.of(
                "fs", Map.of("readTextFile", false, "writeTextFile", false),
                "terminal", false)));
        String version = str(obj(initResult, "agentInfo"), "version");
        if (isTooOld(version)) {
            throw new IOException("Antigravity " + version.strip()
                + " is too old for ACP: update Antigravity CLI to 1.5.1 or newer.");
        }

        var params = new LinkedHashMap<String, Object>();
        params.put("cwd", dir.toString());
        params.put("mcpServers", config.mcpServers());
        if (!config.systemPrompt().isBlank()) {
            params.put("_meta", Map.of("antigravity", Map.of("systemPrompt", Map.of("append", config.systemPrompt()))));
        }
        String method = config.resumeSessionId().isEmpty() ? "session/new" : "session/resume";
        if (!config.resumeSessionId().isEmpty()) {
            params.put("sessionId", config.resumeSessionId());
        }
        var opened = call(method, params);
        String sid = str(opened, "sessionId");
        if (sid.isEmpty()) sid = config.resumeSessionId();
        if (sid.isEmpty()) throw new IOException("agy " + method + ": no session id");

        synchronized (stateLock) {
            sessionId = sid;
        }

        JsonObject configSource = opened;
        if (!config.model().isEmpty()) {
            var modelResp = call("session/set_config_option",
                Map.of("sessionId", sid, "configId", "model", "value", config.model()));
            if (modelResp != null && modelResp.has("configOptions")) configSource = modelResp;
        }
        if (!config.effort().isEmpty() && supportsConfigOption(configSource, "thought_level", config.effort())) {
            call("session/set_config_option",
                Map.of("sessionId", sid, "configId", "thought_level", "value", config.effort()));
        }

        synchronized (stateLock) {
            ready = true;
            stateLock.notifyAll();
        }
    }

    private void writeLoop() {
        while (true) {
            String text;
            int id;
            String idKey;
            String sid;
            synchronized (stateLock) {
                while (!closed && pendingPrompts.isEmpty()) {
                    try {
                        stateLock.wait();
                    } catch (InterruptedException ignored) {
                        Thread.currentThread().interrupt();
                        return;
                    }
                }
                if (closed) return;
                text = pendingPrompts.removeFirst();
                cancelParkLocked();
                if (!turnActive) {
                    turnActive = true;
                    turnText.setLength(0);
                    textEnded = false;
                } else if (turnText.length() > 0) {
                    textEnded = true;
                }
                id = ++nextId;
                idKey = Integer.toString(id);
                inFlightPrompts.add(idKey);
                sid = sessionId;
            }
            var req = Map.of(
                "jsonrpc", "2.0",
                "id", id,
                "method", "session/prompt",
                "params", Map.of("sessionId", sid, "prompt", List.of(Map.of("type", "text", "text", text))));
            try {
                writeLine(JSON.toJson(req));
            } catch (IOException error) {
                synchronized (stateLock) {
                    inFlightPrompts.remove(idKey);
                }
                failSession("Failed to send prompt to Antigravity: " + error.getMessage());
                return;
            }
        }
    }

    private JsonObject call(String method, Object params) throws IOException {
        int id;
        String key;
        var future = new CompletableFuture<JsonObject>();
        synchronized (stateLock) {
            if (closed) throw new IOException("Antigravity session closed.");
            id = ++nextId;
            key = Integer.toString(id);
            pendingRpc.put(key, future);
        }
        try {
            var req = Map.of("jsonrpc", "2.0", "id", id, "method", method, "params", params);
            writeLine(JSON.toJson(req));
            JsonObject msg = future.get(RPC_TIMEOUT_SECONDS, TimeUnit.SECONDS);
            JsonObject error = obj(msg, "error");
            if (error != null) throw new IOException(formatRpcError(error));
            JsonObject result = obj(msg, "result");
            return result != null ? result : new JsonObject();
        } catch (TimeoutException error) {
            throw new IOException("agy " + method + ": timed out waiting for response");
        } catch (InterruptedException error) {
            Thread.currentThread().interrupt();
            throw new IOException("agy " + method + ": interrupted");
        } catch (ExecutionException error) {
            Throwable cause = error.getCause();
            if (cause instanceof IOException io) throw io;
            throw new IOException(cause == null ? error.toString() : cause.getMessage(), cause);
        } finally {
            synchronized (stateLock) {
                pendingRpc.remove(key);
            }
        }
    }

    private void writeLine(String json) throws IOException {
        byte[] bytes = (json + "\n").getBytes(StandardCharsets.UTF_8);
        writeLock.lock();
        try {
            OutputStream out;
            synchronized (stateLock) {
                if (closed || stdin == null) throw new IOException("Antigravity stdin is closed.");
                out = stdin;
            }
            out.write(bytes);
            out.flush();
        } finally {
            writeLock.unlock();
        }
    }

    private void writeAsync(String json) {
        Thread.startVirtualThread(() -> {
            try {
                writeLine(json);
            } catch (IOException ignored) {}
        });
    }

    private void sendCancel(String sid, long waitMs) {
        OutputStream out;
        synchronized (stateLock) {
            if (closed || stdin == null) return;
            out = stdin;
        }
        sendCancelOn(out, sid, waitMs);
    }

    private void sendCancelOn(OutputStream out, String sid, long waitMs) {
        var cancel = Map.of("jsonrpc", "2.0", "method", "session/cancel", "params", Map.of("sessionId", sid));
        byte[] bytes = (JSON.toJson(cancel) + "\n").getBytes(StandardCharsets.UTF_8);
        boolean locked = false;
        try {
            locked = writeLock.tryLock(waitMs, TimeUnit.MILLISECONDS);
            if (!locked) return;
            out.write(bytes);
            out.flush();
        } catch (InterruptedException ignored) {
            Thread.currentThread().interrupt();
        } catch (IOException ignored) {
        } finally {
            if (locked) writeLock.unlock();
        }
    }

    private void readLoop(Process p) {
        String nonJsonHint = "";
        try (var reader = new BufferedReader(new InputStreamReader(p.getInputStream(), StandardCharsets.UTF_8))) {
            for (String line; (line = reader.readLine()) != null;) {
                String trimmed = line.strip();
                if (trimmed.isEmpty()) continue;
                if (trimmed.charAt(0) != '{') {
                    if (isAuthHint(trimmed)) {
                        nonJsonHint = trimmed;
                        synchronized (stateLock) { authFailed = true; }
                    }
                    continue;
                }
                JsonObject msg;
                try {
                    JsonElement parsed = JsonParser.parseString(trimmed);
                    if (!parsed.isJsonObject()) continue;
                    msg = parsed.getAsJsonObject();
                } catch (JsonParseException ignored) {
                    if (isAuthHint(trimmed)) {
                        nonJsonHint = trimmed;
                        synchronized (stateLock) { authFailed = true; }
                    }
                    continue;
                }
                dispatch(msg);
            }
        } catch (IOException ignored) {}

        Integer exitCode = null;
        try {
            if (p.waitFor(2, TimeUnit.SECONDS)) exitCode = p.exitValue();
        } catch (InterruptedException ignored) {
            Thread.currentThread().interrupt();
        }
        Thread errThread;
        synchronized (stateLock) {
            errThread = stderrThread;
        }
        if (errThread != null) {
            try {
                errThread.join(1000);
            } catch (InterruptedException ignored) {
                Thread.currentThread().interrupt();
            }
        }

        String stderr;
        synchronized (stderrTail) {
            stderr = stderrTail.toString().strip();
        }
        boolean auth;
        boolean shouldFail;
        synchronized (stateLock) {
            auth = authFailed;
            shouldFail = !closed && (!ready || turnActive || !inFlightPrompts.isEmpty() || !pendingPrompts.isEmpty()
                || (exitCode != null && exitCode != 0));
        }
        String detail = !nonJsonHint.isEmpty() ? nonJsonHint : stderr;
        String message = auth
            ? "Antigravity is not signed in. Run 'agy' and sign in with Google."
            : "Antigravity exited" + (exitCode != null ? " with code " + exitCode : "")
                + (detail.isEmpty() ? "." : ":\n" + detail);

        if (shouldFail) {
            failSession(message);
        } else {
            failPendingRpc(new IOException(message));
            synchronized (stateLock) {
                closed = true;
                cancelParkLocked();
                stateLock.notifyAll();
            }
        }
    }

    private void dispatch(JsonObject msg) {
        boolean hasId = msg.has("id") && !msg.get("id").isJsonNull();
        String method = str(msg, "method");
        if (hasId && method.isEmpty()) {
            handleResponse(msg);
        } else if (hasId) {
            answerRequest(msg);
        } else if ("session/update".equals(method)) {
            JsonObject update = obj(obj(msg, "params"), "update");
            if (update != null) handleUpdate(update);
        }
    }

    private void handleResponse(JsonObject msg) {
        String id = idKey(msg.get("id"));
        CompletableFuture<JsonObject> rpc;
        boolean isPrompt;
        synchronized (stateLock) {
            if (parkedPrompts.remove(id)) return;
            isPrompt = inFlightPrompts.contains(id);
            rpc = isPrompt ? null : pendingRpc.remove(id);
        }
        if (isPrompt) {
            handlePromptResponse(id, msg);
        } else if (rpc != null) {
            rpc.complete(msg);
        }
    }

    private void handlePromptResponse(String id, JsonObject msg) {
        JsonObject error = obj(msg, "error");
        String errorText = error != null ? formatRpcError(error) : null;
        String finalText = null;
        boolean done = false;
        synchronized (stateLock) {
            inFlightPrompts.remove(id);
            if (turnText.length() > 0) textEnded = true;
            if (inFlightPrompts.isEmpty() && pendingPrompts.isEmpty()) {
                cancelParkLocked();
                done = true;
                turnActive = false;
                finalText = turnText.toString();
                turnText.setLength(0);
                textEnded = false;
                openTools.clear();
                commands.clear();
                shells.clear();
                toolNames.clear();
                toolLabels.clear();
                toolEmitted.clear();
                toolKinds.clear();
                startedTools.clear();
            }
        }
        if (errorText != null) {
            emit(() -> events.error(errorText));
            return;
        }
        if (done) {
            String reply = finalText;
            emit(() -> events.turnDone(reply));
        }
    }

    private void answerRequest(JsonObject msg) {
        JsonElement id = msg.get("id");
        String method = str(msg, "method");
        if ("session/request_permission".equals(method)) {
            JsonObject params = obj(msg, "params");
            if (approver == null || config.bypass()) {
                String optionId = pickOption(params, "allow_once", "allow");
                if (optionId != null) {
                    writeAsync(permissionResultJson(id, optionId));
                    return;
                }
            } else {
                requestPermission(id, params);
                return;
            }
        }
        var resp = new JsonObject();
        resp.addProperty("jsonrpc", "2.0");
        resp.add("id", id);
        var err = new JsonObject();
        err.addProperty("code", ACP_METHOD_NOT_FOUND);
        err.addProperty("message", "Unsupported method: " + method);
        resp.add("error", err);
        writeAsync(JSON.toJson(resp));
    }

    private void requestPermission(JsonElement id, JsonObject params) {
        String allowId = pickOption(params, "allow_once", "allow");
        String denyId = pickOption(params, "reject_once", "reject");
        JsonObject toolCall = obj(params, "toolCall");
        String name = str(toolCall, "name");
        String kind = str(toolCall, "kind");
        String displayName = approvalToolName(name, kind);
        String detail = approvalDetail(name, toolCall);
        if (detail.isEmpty()) detail = displayName;
        var replied = new AtomicBoolean();
        emit(() -> events.activity("Waiting for approval: " + displayName));
        approver.approve(displayName, detail, allow -> {
            if (!replied.compareAndSet(false, true)) return;
            if (!alive()) return;
            String chosen = allow ? allowId : denyId;
            if (chosen != null) writeAsync(permissionResultJson(id, chosen));
            else writeAsync(permissionCancelledJson(id));
        });
    }

    private static String permissionResultJson(JsonElement id, String optionId) {
        var inner = new JsonObject();
        inner.addProperty("outcome", "selected");
        inner.addProperty("optionId", optionId);
        var result = new JsonObject();
        result.add("outcome", inner);
        var resp = new JsonObject();
        resp.addProperty("jsonrpc", "2.0");
        resp.add("id", id);
        resp.add("result", result);
        return JSON.toJson(resp);
    }

    private static String permissionCancelledJson(JsonElement id) {
        var inner = new JsonObject();
        inner.addProperty("outcome", "cancelled");
        var result = new JsonObject();
        result.add("outcome", inner);
        var resp = new JsonObject();
        resp.addProperty("jsonrpc", "2.0");
        resp.add("id", id);
        resp.add("result", result);
        return JSON.toJson(resp);
    }

    private static String approvalToolName(String name, String kind) {
        return switch (name) {
            case "run_command" -> "Command";
            case "write_file" -> "Write";
            case "edit_file" -> "Edit";
            case "read_file" -> "Read";
            default -> {
                if (!name.isEmpty()) yield name;
                yield switch (kind) {
                    case "execute" -> "Command";
                    case "edit" -> "Edit";
                    case "read" -> "Read";
                    default -> kind.isEmpty() ? "Tool" : kind;
                };
            }
        };
    }

    private String approvalDetail(String name, JsonObject toolCall) {
        if (toolCall == null) return "";
        String kind = str(toolCall, "kind");
        String title = str(toolCall, "title");
        JsonObject args = obj(toolCall, "args");
        if (args == null) args = obj(toolCall, "rawInput");
        String raw;
        if ("run_command".equals(name) || "execute".equals(kind)) {
            raw = firstNonBlank(str(args, "CommandLine"), title, str(args, "toolSummary"));
        } else {
            String path = firstLocation(toolCall);
            if (!path.isEmpty()) raw = relativize(path);
            else raw = firstNonBlank(str(args, "Path"), title, str(args, "toolSummary"));
        }
        return singleLine(raw);
    }

    private void handleUpdate(JsonObject update) {
        String kind = str(update, "sessionUpdate");
        switch (kind) {
            case "agent_message_chunk" -> {
                String delta = extractText(update.get("content"));
                if (delta.isEmpty()) return;
                synchronized (stateLock) {
                    backgroundCommandsLocked();
                    cancelParkLocked();
                    if (textEnded) {
                        if (!delta.isBlank()) {
                            turnText.setLength(0);
                            textEnded = false;
                            turnText.append(stripLeadingNewlines(delta));
                        }
                    } else {
                        turnText.append(delta);
                    }
                }
                emit(() -> events.text(delta));
            }
            case "agent_thought_chunk" -> {
                synchronized (stateLock) {
                    if (turnText.length() > 0) textEnded = true;
                    backgroundCommandsLocked();
                    cancelParkLocked();
                }
            }
            case "tool_call", "tool_call_update" -> handleToolUpdate(update);
            case "plan" -> {
                synchronized (stateLock) {
                    if (turnText.length() > 0) textEnded = true;
                    cancelParkLocked();
                }
                List<Todo> todos = parseTodos(arr(update, "entries"));
                if (todos != null) emitTodos(todos);
            }
            case "session_info_update" -> {
                String title = str(update, "title").strip();
                if (title.isEmpty()) return;
                boolean changed;
                synchronized (stateLock) {
                    changed = !title.equals(lastTitle);
                    if (changed) lastTitle = title;
                }
                if (changed) emit(() -> events.title(title));
            }
            case "usage_update" -> {
                synchronized (stateLock) {
                    if (!closed && !inFlightPrompts.isEmpty() && pendingPrompts.isEmpty() && onlyShellsLocked()) {
                        scheduleParkLocked();
                    }
                }
            }
            default -> {}
        }
    }

    private void handleToolUpdate(JsonObject update) {
        String id = str(update, "toolCallId");
        String status = str(update, "status");
        String rawName = str(update, "name");
        String rawAcpKind = str(update, "kind");
        String activityToEmit = null;
        List<Todo> stepsToEmit = null;
        boolean emitToolStart = false;
        String toolKind = null;
        String toolRowLabel = null;
        String toolRowDetail = null;
        boolean emitToolFinish = false;
        boolean toolOk = false;
        Integer toolExitCode = null;
        String toolOutput = null;

        synchronized (stateLock) {
            if (turnText.length() > 0) textEnded = true;
            cancelParkLocked();

            String name = rawName;
            String acpKind = rawAcpKind;
            if (!id.isEmpty()) {
                if (!name.isEmpty()) toolNames.put(id, name);
                else name = toolNames.getOrDefault(id, "");
                if (!acpKind.isEmpty()) toolKinds.put(id, acpKind);
                else acpKind = toolKinds.getOrDefault(id, "");
            }

            boolean done = "completed".equals(status) || "failed".equals(status);
            if (!id.isEmpty()) {
                if (done) {
                    openTools.remove(id);
                    commands.remove(id);
                    shells.remove(id);
                } else {
                    openTools.add(id);
                    if ("run_command".equals(name) && !shells.contains(id)) {
                        if (isDaemonCommand(update.get("args"))) shells.add(id);
                        else commands.add(id);
                    }
                }
            }

            if ("update_steps".equals(name)) {
                JsonObject args = obj(update, "args");
                if (args == null) args = obj(update, "rawInput");
                stepsToEmit = parseTodos(arr(args, "steps"));
            } else {
                String label = formatActivity(name, update);
                if (!id.isEmpty()) {
                    if (!label.isEmpty()) toolLabels.put(id, label);
                    else label = toolLabels.getOrDefault(id, "");
                }

                toolKind = acpToolKind(name, acpKind);
                toolRowLabel = formatToolLabel(toolKind, name, update);
                toolRowDetail = formatToolDetail(toolKind, name, update);
                emitToolStart = !id.isEmpty() ? startedTools.add(id) : !done;

                if ("failed".equals(status)) {
                    activityToEmit = label.isEmpty() ? "Tool failed" : "Failed: " + label;
                } else if ("completed".equals(status)) {
                    Integer code = exitCode(update.get("rawOutput"));
                    if (code != null && code != 0) {
                        activityToEmit = label.isEmpty()
                            ? "Failed (exit " + code + ")"
                            : "Failed (exit " + code + "): " + label;
                    } else if (!label.isEmpty() && (id.isEmpty() || !toolEmitted.containsKey(id))) {
                        activityToEmit = label;
                    }
                } else if (!label.isEmpty() && (id.isEmpty() || !label.equals(toolEmitted.get(id)))) {
                    if (!id.isEmpty()) toolEmitted.put(id, label);
                    activityToEmit = label;
                }

                if (done) {
                    emitToolFinish = true;
                    toolExitCode = exitCode(update.get("rawOutput"));
                    toolOk = !"failed".equals(status) && (toolExitCode == null || toolExitCode == 0);
                    toolOutput = LiveEvents.trimOutput(extractToolOutput(update));
                }
            }

            if (done && !id.isEmpty()) {
                toolNames.remove(id);
                toolLabels.remove(id);
                toolEmitted.remove(id);
                toolKinds.remove(id);
                startedTools.remove(id);
            }
        }

        if (stepsToEmit != null) emitTodos(stepsToEmit);
        if (emitToolStart) {
            String k = toolKind, l = toolRowLabel, d = toolRowDetail;
            emit(() -> events.toolStarted(id, k, l, d));
        }
        if (emitToolFinish) {
            boolean ok = toolOk;
            Integer code = toolExitCode;
            String out = toolOutput;
            emit(() -> events.toolFinished(id, ok, code, out));
        }
        if (activityToEmit != null && !activityToEmit.isEmpty()) {
            String line = clip(singleLine(activityToEmit), ACTIVITY_CAP);
            emit(() -> events.activity(line));
        }
    }

    private void emitTodos(List<Todo> todos) {
        List<Todo> snapshot = List.copyOf(todos);
        synchronized (stateLock) {
            if (snapshot.equals(lastTodos)) return;
            lastTodos = snapshot;
        }
        emit(() -> events.todos(snapshot));
    }

    private void backgroundCommandsLocked() {
        for (String id : commands) {
            if (openTools.contains(id)) shells.add(id);
        }
        commands.clear();
    }

    private boolean onlyShellsLocked() {
        if (shells.isEmpty()) return false;
        for (String id : openTools) {
            if (!shells.contains(id)) return false;
        }
        return true;
    }

    private void scheduleParkLocked() {
        cancelParkLocked();
        int seq = ++parkSeq;
        parkThread = Thread.startVirtualThread(() -> {
            try {
                Thread.sleep(PARK_QUIET_MS);
            } catch (InterruptedException ignored) {
                return;
            }
            String finalText;
            synchronized (stateLock) {
                if (closed || seq != parkSeq || inFlightPrompts.isEmpty() || !pendingPrompts.isEmpty()
                    || !onlyShellsLocked()) {
                    return;
                }
                parkedPrompts.addAll(inFlightPrompts);
                inFlightPrompts.clear();
                turnActive = false;
                finalText = turnText.toString();
                turnText.setLength(0);
                textEnded = false;
            }
            String reply = finalText;
            emit(() -> events.turnDone(reply));
        });
    }

    private void cancelParkLocked() {
        parkSeq++;
        if (parkThread != null) {
            parkThread.interrupt();
            parkThread = null;
        }
    }

    private String formatActivity(String name, JsonObject u) {
        String kind = str(u, "kind");
        String title = str(u, "title");
        String path = firstLocation(u);
        JsonObject args = obj(u, "args");
        if (args == null) args = obj(u, "rawInput");

        String detail = "";
        if (!path.isEmpty()) detail = relativize(path);
        else if (!title.isEmpty()) detail = title;
        else if (args != null) detail = firstNonBlank(str(args, "CommandLine"), str(args, "Path"), str(args, "toolSummary"));

        String line;
        if ("run_command".equals(name) || "execute".equals(kind)) {
            String cmd = !title.isEmpty() ? title : (args != null ? str(args, "CommandLine") : detail);
            line = cmd.isEmpty() ? "Running command" : "Run: " + cmd;
        } else if ("read_file".equals(name) || "read".equals(kind)) {
            line = detail.isEmpty() ? "Reading file" : "Read " + stripFilePrefix(detail);
        } else if ("write_file".equals(name)) {
            line = detail.isEmpty() ? "Writing file" : "Write " + stripFilePrefix(detail);
        } else if ("edit_file".equals(name) || "edit".equals(kind)) {
            line = detail.isEmpty() ? "Editing file" : "Edit " + stripFilePrefix(detail);
        } else if ("search".equals(kind)) {
            line = detail.isEmpty() ? "Searching" : "Search " + detail;
        } else if ("fetch".equals(kind)) {
            line = detail.isEmpty() ? "Fetching" : "Fetch " + detail;
        } else if (!title.isEmpty()) {
            line = title;
        } else if (!name.isEmpty()) {
            String summary = args != null ? str(args, "toolSummary") : "";
            line = summary.isEmpty() ? name : name + ": " + summary;
        } else {
            line = detail;
        }
        return clip(singleLine(line), ACTIVITY_CAP);
    }

    private static String acpToolKind(String name, String acpKind) {
        if ("run_command".equals(name) || "execute".equals(acpKind)) return "command";
        if ("read_file".equals(name) || "read".equals(acpKind)) return "read";
        if ("write_file".equals(name) || "edit_file".equals(name) || "edit".equals(acpKind)) return "edit";
        if ("search".equals(acpKind) || "grep_search".equals(name) || "find_by_name".equals(name)) return "search";
        if ("fetch".equals(acpKind) || "search_web".equals(name) || "read_url_content".equals(name)) return "web";
        return "other";
    }

    private static JsonObject toolInputArgs(JsonObject u) {
        JsonObject raw = obj(u, "rawInput");
        if (raw != null && !raw.isEmpty()) return raw;
        return obj(u, "args");
    }

    private String formatToolLabel(String kind, String name, JsonObject u) {
        String title = str(u, "title");
        String path = firstLocation(u);
        JsonObject args = toolInputArgs(u);
        return switch (kind) {
            case "command" -> {
                String cmd = firstNonBlank(str(args, "CommandLine"), str(args, "command"), title, str(args, "toolSummary"));
                yield clip(singleLine(cmd), ACTIVITY_CAP);
            }
            case "read", "edit" -> {
                String rawPath = !path.isEmpty() ? path
                    : firstNonBlank(str(args, "Path"), str(args, "path"), str(args, "TargetFile"), stripFilePrefix(title));
                String display = rawPath.isEmpty() ? title : relativize(rawPath);
                yield clip(singleLine(display), ACTIVITY_CAP);
            }
            case "search" -> {
                String q = firstNonBlank(str(args, "Query"), str(args, "Pattern"), str(args, "query"), str(args, "pattern"), title);
                yield clip(singleLine(q), ACTIVITY_CAP);
            }
            case "web" -> {
                String q = firstNonBlank(str(args, "query"), str(args, "url"), str(args, "Url"), title);
                yield clip(singleLine(q), ACTIVITY_CAP);
            }
            default -> {
                String summary = firstNonBlank(title, str(args, "toolSummary"));
                if (!summary.isEmpty()) yield clip(singleLine(summary), ACTIVITY_CAP);
                yield name;
            }
        };
    }

    private String formatToolDetail(String kind, String name, JsonObject u) {
        String title = str(u, "title");
        String path = firstLocation(u);
        JsonObject args = toolInputArgs(u);
        return switch (kind) {
            case "command" -> firstNonBlank(str(args, "CommandLine"), str(args, "command"), title).strip();
            case "read", "edit" -> (!path.isEmpty() ? path
                : firstNonBlank(str(args, "Path"), str(args, "path"), str(args, "TargetFile"), stripFilePrefix(title))).strip();
            case "search" -> firstNonBlank(str(args, "Query"), str(args, "Pattern"), str(args, "query"), str(args, "pattern"), title).strip();
            case "web" -> firstNonBlank(str(args, "query"), str(args, "url"), str(args, "Url"), title).strip();
            default -> {
                String summary = firstNonBlank(title, str(args, "toolSummary")).strip();
                if (!summary.isEmpty()) yield summary;
                yield args != null && !args.isEmpty() ? clip(JSON.toJson(args), 500) : "";
            }
        };
    }

    private static String extractToolOutput(JsonObject u) {
        var out = new StringBuilder();
        JsonElement content = u.get("content");
        if (content != null && content.isJsonArray()) {
            for (JsonElement el : content.getAsJsonArray()) {
                if (!el.isJsonObject()) continue;
                JsonObject part = el.getAsJsonObject();
                String type = str(part, "type");
                if ("content".equals(type)) {
                    String text = str(obj(part, "content"), "text");
                    if (!text.isEmpty()) {
                        if (!out.isEmpty()) out.append('\n');
                        out.append(text);
                    }
                } else if ("diff".equals(type)) {
                    String p = str(part, "path");
                    if (!p.isEmpty()) {
                        if (!out.isEmpty()) out.append('\n');
                        out.append("Updated ").append(p);
                    }
                } else {
                    String text = str(part, "text");
                    if (!text.isEmpty()) {
                        if (!out.isEmpty()) out.append('\n');
                        out.append(text);
                    }
                }
            }
        } else if (content != null && content.isJsonObject()) {
            String text = str(content.getAsJsonObject(), "text");
            if (!text.isEmpty()) out.append(text);
        }
        if (!out.isEmpty()) return out.toString();

        JsonElement rawOutput = u.get("rawOutput");
        if (rawOutput == null || rawOutput.isJsonNull()) return "";
        if (rawOutput.isJsonPrimitive()) return rawOutput.getAsString();
        if (rawOutput.isJsonObject()) {
            JsonObject ro = rawOutput.getAsJsonObject();
            String direct = str(ro, "output");
            if (!direct.isEmpty()) return direct;
            String stdout = str(ro, "stdout");
            String stderr = str(ro, "stderr");
            if (!stdout.isEmpty() || !stderr.isEmpty()) {
                return stdout.isEmpty() ? stderr : stderr.isEmpty() ? stdout : stdout + "\n" + stderr;
            }
            String fallback = firstNonBlank(str(ro, "error"), str(ro, "content"), str(ro, "text"));
            if (!fallback.isEmpty()) return fallback;
        }
        return "";
    }

    private String relativize(String rawPath) {
        try {
            Path p = resolvePath(Path.of(rawPath));
            Path base = dir;
            if (p.startsWith(base)) {
                String rel = base.relativize(p).toString();
                return rel.isEmpty() ? "." : rel;
            }
            Path name = p.getFileName();
            return name != null ? name.toString() : rawPath;
        } catch (Exception ignored) {
            return rawPath;
        }
    }

    private void failSession(String message) {
        boolean notify;
        Process p;
        OutputStream out;
        synchronized (stateLock) {
            if (closed && failureMessage != null) return;
            notify = !closed && failureMessage == null;
            if (failureMessage == null) failureMessage = message;
            closed = true;
            turnActive = false;
            inFlightPrompts.clear();
            parkedPrompts.clear();
            pendingPrompts.clear();
            openTools.clear();
            commands.clear();
            shells.clear();
            toolNames.clear();
            toolLabels.clear();
            toolEmitted.clear();
            toolKinds.clear();
            startedTools.clear();
            cancelParkLocked();
            p = process;
            out = stdin;
            stateLock.notifyAll();
        }
        failPendingRpc(new IOException(message));
        closeQuietly(out);
        if (p != null) stopProcess(p);
        if (notify) emit(() -> events.error(message));
    }

    private void failPendingRpc(IOException error) {
        List<CompletableFuture<JsonObject>> waiting;
        synchronized (stateLock) {
            waiting = new ArrayList<>(pendingRpc.values());
            pendingRpc.clear();
        }
        for (var future : waiting) future.completeExceptionally(error);
    }

    private void collectStderr(InputStream stream) {
        try (var reader = new InputStreamReader(stream, StandardCharsets.UTF_8)) {
            char[] buffer = new char[2048];
            for (int n; (n = reader.read(buffer)) != -1;) {
                String chunk = new String(buffer, 0, n);
                if (isAuthHint(chunk)) {
                    synchronized (stateLock) { authFailed = true; }
                }
                synchronized (stderrTail) {
                    stderrTail.append(chunk);
                    if (stderrTail.length() > ERROR_LIMIT) {
                        stderrTail.delete(0, stderrTail.length() - ERROR_LIMIT);
                    }
                }
            }
        } catch (IOException ignored) {}
    }

    private static void emit(Runnable action) {
        try {
            action.run();
        } catch (Throwable error) {
            System.err.println("Minecraft AI: live event error: " + error);
        }
    }

    private static void closeQuietly(OutputStream out) {
        if (out == null) return;
        try {
            out.close();
        } catch (IOException ignored) {}
    }

    private static void stopProcess(Process p) {
        try {
            if (p.waitFor(2, TimeUnit.SECONDS)) return;
        } catch (InterruptedException ignored) {
            Thread.currentThread().interrupt();
        }
        p.descendants().forEach(ProcessHandle::destroy);
        p.destroy();
        try {
            if (!p.waitFor(1, TimeUnit.SECONDS)) {
                p.descendants().forEach(ProcessHandle::destroyForcibly);
                p.destroyForcibly();
            }
        } catch (InterruptedException ignored) {
            Thread.currentThread().interrupt();
            p.descendants().forEach(ProcessHandle::destroyForcibly);
            p.destroyForcibly();
        }
    }

    private static Path resolvePath(Path path) {
        try {
            return path.toRealPath();
        } catch (IOException ignored) {
            Path abs = path.toAbsolutePath().normalize();
            Path parent = abs.getParent();
            Path name = abs.getFileName();
            if (parent != null && name != null) {
                try {
                    return parent.toRealPath().resolve(name).normalize();
                } catch (IOException ignored2) {}
            }
            return abs;
        }
    }

    private static String pickOption(JsonObject params, String exactKind, String prefix) {
        JsonArray options = arr(params, "options");
        if (options == null) return null;
        String fallback = null;
        for (JsonElement el : options) {
            if (!el.isJsonObject()) continue;
            JsonObject opt = el.getAsJsonObject();
            String kind = str(opt, "kind");
            String optionId = str(opt, "optionId");
            if (optionId.isEmpty()) continue;
            if (exactKind.equals(kind)) return optionId;
            if (fallback == null && kind.startsWith(prefix)) fallback = optionId;
        }
        return fallback;
    }

    private static List<Todo> parseTodos(JsonArray entries) {
        if (entries == null) return null;
        var todos = new ArrayList<Todo>(Math.min(entries.size(), TODO_CAP));
        for (JsonElement el : entries) {
            if (todos.size() >= TODO_CAP) break;
            if (!el.isJsonObject()) continue;
            JsonObject entry = el.getAsJsonObject();
            String text = firstNonBlank(str(entry, "content"), str(entry, "title"), str(entry, "text"));
            text = clip(singleLine(text), TODO_TEXT_CAP);
            if (text.isEmpty()) continue;
            todos.add(new Todo(text, normalizeTodoStatus(str(entry, "status"))));
        }
        return todos;
    }

    private static boolean supportsConfigOption(JsonObject res, String configId, String value) {
        JsonArray opts = arr(res, "configOptions");
        if (opts == null) return true;
        for (JsonElement el : opts) {
            if (!el.isJsonObject()) continue;
            JsonObject opt = el.getAsJsonObject();
            if (!configId.equals(str(opt, "id"))) continue;
            JsonArray values = arr(opt, "options");
            if (values == null) return true;
            for (JsonElement v : values) {
                if (v.isJsonObject() && value.equals(str(v.getAsJsonObject(), "value"))) return true;
            }
            return false;
        }
        return false;
    }

    private static boolean isTooOld(String raw) {
        String s = raw.strip();
        if (s.startsWith("agy_acp_server_")) s = s.substring("agy_acp_server_".length());
        if (s.startsWith("v")) s = s.substring(1);
        if (s.isEmpty()) return false;
        for (char sep : new char[]{'-', '+'}) {
            int cut = s.indexOf(sep);
            if (cut >= 0) s = s.substring(0, cut);
        }
        String[] parts = s.split("\\.");
        if (parts.length < 3) return false;
        try {
            int major = Integer.parseInt(parts[0]);
            int minor = Integer.parseInt(parts[1]);
            int patch = Integer.parseInt(parts[2]);
            return major < 1 || (major == 1 && (minor < 5 || (minor == 5 && patch < 1)));
        } catch (NumberFormatException ignored) {
            return false;
        }
    }

    private static boolean isAuthHint(String text) {
        String lower = text.toLowerCase(Locale.ROOT);
        return lower.contains("authentication required") || lower.contains("please sign in");
    }

    private static String formatRpcError(JsonObject error) {
        JsonElement codeEl = error.get("code");
        int code = codeEl != null && codeEl.isJsonPrimitive() && codeEl.getAsJsonPrimitive().isNumber()
            ? codeEl.getAsInt() : 0;
        if (code == ACP_AUTH_REQUIRED) {
            return "Antigravity is not signed in. Run 'agy' and sign in with Google.";
        }
        String message = str(error, "message");
        String detail = "";
        JsonElement data = error.get("data");
        if (data != null && !data.isJsonNull()) {
            if (data.isJsonPrimitive()) detail = data.getAsString().strip();
            else if (data.isJsonObject()) detail = str(data.getAsJsonObject(), "message").strip();
        }
        if (!detail.isEmpty() && !detail.equals(message)) {
            return message.isEmpty() ? detail : message + ": " + detail;
        }
        if (!message.isEmpty()) return message;
        return "RPC error" + (codeEl != null && !codeEl.isJsonNull() ? " " + codeEl : "");
    }

    private static String extractText(JsonElement content) {
        if (content == null || content.isJsonNull()) return "";
        if (content.isJsonObject()) return str(content.getAsJsonObject(), "text");
        if (content.isJsonArray()) {
            var out = new StringBuilder();
            for (JsonElement el : content.getAsJsonArray()) {
                if (el.isJsonObject()) out.append(str(el.getAsJsonObject(), "text"));
            }
            return out.toString();
        }
        return "";
    }

    private static boolean isDaemonCommand(JsonElement args) {
        if (args == null || !args.isJsonObject()) return false;
        for (var entry : args.getAsJsonObject().entrySet()) {
            if ("isdaemon".equalsIgnoreCase(entry.getKey())) {
                JsonElement v = entry.getValue();
                return v != null && v.isJsonPrimitive() && v.getAsJsonPrimitive().isBoolean() && v.getAsBoolean();
            }
        }
        return false;
    }

    private static Integer exitCode(JsonElement rawOutput) {
        if (rawOutput == null || !rawOutput.isJsonObject()) return null;
        JsonObject ro = rawOutput.getAsJsonObject();
        JsonElement code = ro.get("exit_code");
        if (code == null) code = ro.get("exitCode");
        return code != null && code.isJsonPrimitive() && code.getAsJsonPrimitive().isNumber() ? code.getAsInt() : null;
    }

    private static String normalizeTodoStatus(String status) {
        return switch (status) {
            case "in_progress" -> "in_progress";
            case "completed", "done" -> "completed";
            default -> "pending";
        };
    }

    private static String firstLocation(JsonObject update) {
        JsonArray locs = arr(update, "locations");
        if (locs == null || locs.isEmpty()) return "";
        for (JsonElement el : locs) {
            if (!el.isJsonObject()) continue;
            JsonObject loc = el.getAsJsonObject();
            String path = firstNonBlank(str(loc, "path"), str(loc, "Path"));
            if (!path.isEmpty()) return path;
        }
        return "";
    }

    private static String stripFilePrefix(String s) {
        return s.startsWith("File ") ? s.substring(5).strip() : s;
    }

    private static String stripLeadingNewlines(String s) {
        int i = 0;
        while (i < s.length() && (s.charAt(i) == '\r' || s.charAt(i) == '\n')) i++;
        return s.substring(i);
    }

    private static String singleLine(String s) {
        return s.replaceAll("\\s+", " ").strip();
    }

    private static String clip(String s, int limit) {
        if (s.length() <= limit) return s;
        return s.substring(0, limit - 1) + "…";
    }

    private static String firstNonBlank(String... values) {
        for (String v : values) {
            if (v != null && !v.isBlank()) return v;
        }
        return "";
    }

    private static String idKey(JsonElement id) {
        if (id == null || id.isJsonNull()) return "";
        return id.isJsonPrimitive() ? id.getAsString() : id.toString();
    }

    private static JsonObject obj(JsonObject parent, String key) {
        if (parent == null) return null;
        JsonElement el = parent.get(key);
        return el != null && el.isJsonObject() ? el.getAsJsonObject() : null;
    }

    private static JsonArray arr(JsonObject parent, String key) {
        if (parent == null) return null;
        JsonElement el = parent.get(key);
        return el != null && el.isJsonArray() ? el.getAsJsonArray() : null;
    }

    private static String str(JsonObject parent, String key) {
        if (parent == null) return "";
        JsonElement el = parent.get(key);
        return el != null && el.isJsonPrimitive() ? el.getAsString() : "";
    }
}
