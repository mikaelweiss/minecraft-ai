package dev.mcai;

import java.io.IOException;
import java.nio.file.*;
import java.util.*;
import java.util.function.Consumer;
import java.util.stream.Collectors;
import net.fabricmc.api.ClientModInitializer;
import net.fabricmc.fabric.api.client.event.lifecycle.v1.ClientChunkEvents;
import net.fabricmc.fabric.api.client.event.lifecycle.v1.ClientLifecycleEvents;
import net.fabricmc.fabric.api.client.event.lifecycle.v1.ClientTickEvents;
import net.fabricmc.fabric.api.client.keymapping.v1.KeyMappingHelper;
import net.fabricmc.fabric.api.client.networking.v1.ClientPlayConnectionEvents;
import net.fabricmc.fabric.api.client.rendering.v1.level.LevelRenderEvents;
import net.minecraft.ChatFormatting;
import net.minecraft.SharedConstants;
import net.minecraft.client.KeyMapping;
import net.minecraft.client.Minecraft;
import net.minecraft.client.multiplayer.ClientLevel;
import net.minecraft.client.multiplayer.ClientPacketListener;
import net.minecraft.client.multiplayer.ServerData;
import net.minecraft.core.BlockPos;
import net.minecraft.network.chat.Component;
import net.minecraft.server.MinecraftServer;
import com.mojang.blaze3d.platform.InputConstants;

public final class MinecraftAI implements ClientModInitializer {
    private ClientLevel level;
    private volatile Chats book;
    private int ticks;
    private boolean failed;
    private static KeyMapping chat;
    private static KeyMapping previewToggle;

    static String chatKey() {
        return chat == null || chat.isUnbound() ? "" : "[" + chat.getTranslatedKeyMessage().getString() + "]";
    }
    static KeyMapping openChatKey() { return chat; }
    static KeyMapping finishedPreviewKey() { return previewToggle; }

    @Override public void onInitializeClient() {
        var open = KeyMappingHelper.registerKeyMapping(new KeyMapping("key.mcai.chat", InputConstants.KEY_Y, KeyMapping.Category.MISC));
        chat = open;
        var togglePreview = KeyMappingHelper.registerKeyMapping(new KeyMapping("key.mcai.finished_preview", InputConstants.UNKNOWN.getValue(), KeyMapping.Category.MISC));
        previewToggle = togglePreview;
        ContainerMemory.register();
        HudNotice.register(() -> book);
        GuideCard.register(() -> book);
        LevelRenderEvents.BEFORE_GIZMOS.register(ctx -> {
            var current = book;
            var session = current == null ? null : current.active;
            var world = Minecraft.getInstance().level;
            if (session == null || world == null || session.closed || session.chat.archived()) return;
            session.highlights.render(world.dimension().identifier().toString());
        });
        ClientPlayConnectionEvents.JOIN.register((listener, sender, mc) -> {
            if (open.isUnbound()) return;
            mc.gui.hud.getChat().addClientSystemMessage(Component.empty()
                .append(Component.literal("Minecraft AI:").withStyle(ChatFormatting.YELLOW))
                .append(" Press [")
                .append(open.getTranslatedKeyMessage().copy().withStyle(ChatFormatting.AQUA))
                .append("]"));
        });
        ClientChunkEvents.CHUNK_LOAD.register((world, chunk) -> {
            WorldQuery.loaded.computeIfAbsent(world, k -> new HashSet<>()).add(chunk.getPos());
            FinishedPreview.onChunkEvent(world, chunk.getPos());
        });
        ClientChunkEvents.CHUNK_UNLOAD.register((world, chunk) -> {
            var chunks = WorldQuery.loaded.get(world);
            if (chunks != null) chunks.remove(chunk.getPos());
            FinishedPreview.onChunkEvent(world, chunk.getPos());
        });
        ClientPlayConnectionEvents.DISCONNECT.register((listener, mc) -> {
            FinishedPreview.clearOnDisconnect();
            LeaveAloneMask.clear();
            var current = book;
            if (current != null) current.sessions.values().forEach(Session::close);
            book = null;
            failed = false;
            level = null;
        });
        ClientLifecycleEvents.CLIENT_STOPPING.register(mc -> {
            FinishedPreview.clearOnDisconnect();
            var current = book;
            if (current != null) current.sessions.values().forEach(Session::close);
            book = null;
        });
        ClientTickEvents.END_CLIENT_TICK.register(mc -> {
            ContainerMemory.tick(mc);
            if (level != mc.level) {
                FinishedPreview.clearOnDisconnect();
                if (book != null) book.sessions.values().forEach(Session::suspend);
                LeaveAloneMask.clear();
                level = mc.level;
            }
            if (level == null || mc.player == null || failed) return;
            LeaveAloneMask.sync();
            FinishedPreview.tick(mc);
            if (book == null) {
                try { book = new Chats(mc); }
                catch (Exception e) {
                    failed = true;
                    mc.player.sendSystemMessage(Component.literal("Minecraft AI: " + e.getMessage()));
                    return;
                }
            }
            ticks++;
            for (var session : book.sessions.values()) session.tick(ticks);
            while (togglePreview.consumeClick()) {
                if (mc.gui.screen() == null) FinishedPreview.toggle(mc, book);
            }
            while (open.consumeClick()) {
                if (mc.gui.screen() == null) {
                    var urgent = HudNotice.mostUrgent(book);
                    if (urgent != null && urgent != book.active) book.select(urgent.chat);
                    mc.gui.setScreen(new ChatPanel(book.active, true));
                }
            }
        });
    }
}

final class Session {
    final Minecraft mc;
    final Path dir;
    final Chats book;
    Chats.Chat chat;
    final List<Agent.Message> history = new ArrayList<>();
    final List<Agent.Provider> providers;
    final Placements placements;
    final Highlights highlights;
    final ActionHistory actionHistory;
    final Creative creative = new Creative();
    final Map<Agent.Provider,List<Models.Model>> models;
    Agent.Provider tool;
    static final class LiveItem {
        final boolean tool;
        final StringBuilder text;
        final String id;
        String kind, label, detail, state, output;
        Integer exitCode;

        private LiveItem(String initialText) {
            this.tool = false;
            this.text = new StringBuilder(initialText);
            this.id = null;
        }

        private LiveItem(String id, String kind, String label, String detail) {
            this.tool = true;
            this.text = null;
            this.id = id;
            this.kind = kind == null || kind.isEmpty() ? "other" : kind;
            this.label = label == null ? "" : label;
            this.detail = detail == null ? "" : detail;
            this.state = "running";
            this.output = "";
        }

        static LiveItem text(String s) { return new LiveItem(s); }
        static LiveItem tool(String id, String kind, String label, String detail) { return new LiveItem(id, kind, label, detail); }

        Agent.Item snapshot(String runningFallback) {
            if (!tool) return Agent.Item.text(text.toString());
            String finalState = runningFallback != null && "running".equals(state) ? runningFallback : state;
            return Agent.Item.tool(id, kind, label, detail, finalState, exitCode,
                output == null || output.isEmpty() ? null : output);
        }
    }

    String draft = "", status = "Opening chat…", activity = "";
    final StringBuilder streaming = new StringBuilder();
    final List<LiveItem> turnItems = new ArrayList<>();
    final Set<String> expandedTools = new HashSet<>();
    int streamVersion;
    List<Todo> todos = List.of();
    boolean ready, busy, unread, capturing, stopping;
    Permission pending;
    record ToolApproval(LiveSession owner, String tool, String detail, Consumer<Boolean> decide) {}
    ToolApproval pendingTool;
    private final Deque<ToolApproval> toolQueue = new ArrayDeque<>();
    private final Deque<Asked> asked = new ArrayDeque<>();
    private final List<String> answers = new ArrayList<>();
    private BlockPos pendingAnchor;
    volatile boolean closed;
    private volatile LiveSession live;
    private Agent.Provider liveTool;
    private Models.Choice liveChoice;
    private boolean liveBypass;
    private String liveSessionId;
    private boolean liveResumed, liveCompletedTurn;
    private String flushedPartial;
    private BlockPos target;
    private String jobDimension;
    private boolean published;
    private Library.Saved updated;
    private final Set<String> canceled = new HashSet<>();
    private String abortedUpdate;
    private String abortedUpdateDraft;
    private boolean abortedUpdateCanceled;
    private final Set<UUID> abortedUpdateTargets = new HashSet<>();
    private boolean handled;
    WorldQuery.Search search;
    record Point(String dimension, int[] pos, String note) {}
    record Guide(Map<String,Point> marks, String active) {}
    private Guide guide = new Guide(new LinkedHashMap<>(), null);

    Session(Chats book, Chats.Chat chat) {
        this.book = book;
        mc = book.mc;
        this.chat = chat;
        dir = chat.dir();
        providers = book.providers;
        models = book.models;
        tool = chat.tool();
        if (tool == null) tool = providers.contains(book.settings.tool) ? book.settings.tool
            : providers.isEmpty() ? null : providers.getFirst();
        placements = new Placements(dir);
        highlights = new Highlights(dir);
        actionHistory = new ActionHistory(dir);
        var initialTool = tool;
        Thread.startVirtualThread(() -> {
            try {
                Workspace.prepare(dir);
                var messages = Chats.history(dir);
                placements.load(chat.archived() && !chat.retained());
                actionHistory.load();
                var path = dir.resolve("guide.json");
                var saved = Files.exists(path) ? Workspace.JSON.fromJson(Files.readString(path), Guide.class) : guide;
                var savedHighlights = Highlights.load(dir);
                String savedSid = null;
                if (initialTool != null) {
                    var sidPath = sessionIdFile(dir, initialTool);
                    if (Files.isRegularFile(sidPath)) savedSid = Files.readString(sidPath).strip();
                    if (savedSid != null && savedSid.isEmpty()) savedSid = null;
                }
                String sessionId = savedSid;
                mc.execute(() -> {
                    if (closed) return;
                    history.addAll(messages);
                    guide = saved;
                    highlights.restore(savedHighlights);
                    liveSessionId = sessionId;
                    status = tool == null ? "Install Codex, Claude Code or agy."
                        : !providers.contains(tool) ? "Install " + tool.label + " to resume this chat." : "Ready";
                    ready = true;
                });
            } catch (Exception e) { mc.execute(() -> status = "Cannot open chat: " + e.getMessage()); }
        });
    }

    void loadModels() {
        var provider = tool;
        if (provider == null || !providers.contains(provider) || models.containsKey(provider)) return;
        models.put(provider, List.of());
        Thread.startVirtualThread(() -> {
            try {
                var list = Models.load(provider);
                if (list.isEmpty()) throw new IOException("No models");
                mc.execute(() -> models.put(provider, list));
            } catch (Exception ex) {
                mc.execute(() -> {
                    models.remove(provider);
                    if (tool == provider && !busy) status = "Cannot list models. Check " + provider.label + " sign-in.";
                });
            }
        });
    }

    void choose(Agent.Provider provider) {
        if (!ready || busy || !history.isEmpty() || !providers.contains(provider)) return;
        tool = provider;
        book.settings.tool = tool;
        saveSettings();
        loadModels();
    }

    void configure(Models.Choice choice) {
        if (!ready || busy || tool == null) return;
        book.settings.choices.put(tool, choice);
        if (live != null && !choice.equals(liveChoice)) closeLive();
        saveSettings();
    }

    void saveSettings() {
        try { book.saveSettings(); }
        catch (IOException ex) { status = "Cannot save settings: " + ex.getMessage(); }
    }

    private boolean save() {
        try {
            if (history.size() == 1 && chat.tool() == null) {
                chat = new Chats.Chat(chat.id(), tool, chat.named() ? chat.title() : Chats.title(history), false, chat.named(), true);
                book.update(chat);
                book.settings.tool = tool;
                book.saveSettings();
            }
            Workspace.write(dir.resolve("conversation.json"), Workspace.JSON.toJson(history));
            return true;
        } catch (IOException ex) {
            status = "Could not save conversation: " + ex.getMessage();
            return false;
        }
    }

    void closeLive() {
        denyTools();
        var current = live;
        live = null;
        liveChoice = null;
        stopping = false;
        activity = "";
        if (current != null) {
            captureSessionId(current);
            try { current.close(); } catch (Exception ignored) {}
        }
        liveTool = null;
    }

    void close() {
        closed = true;
        cancel();
        closeLive();
        suspend();
    }

    void cancel() {
        deny("Stopped");
        denyTools();
        if (live != null && busy) {
            if (stopping) {
                closeLive();
                busy = false;
                book.touch(chat);
                stopping = false;
                activity = "";
                if (!streaming.isEmpty() || !turnItems.isEmpty()) {
                    String partial = streaming.toString().strip();
                    var items = snapshotTurnItems("failed", partial, false);
                    String msgText = joinedText(items, partial);
                    streaming.setLength(0);
                    turnItems.clear();
                    streamVersion++;
                    if (!msgText.isEmpty() || hasTools(items)) {
                        history.add(new Agent.Message(tool.label, msgText, hasTools(items) ? items : null));
                        actionHistory.attachTurn(history.size() - 1);
                        save();
                    }
                }
                if (actionHistory.hasCurrentTurnActions()) {
                    history.add(new Agent.Message(tool.label, ""));
                    actionHistory.attachTurn(history.size() - 1);
                    save();
                }
                status = "Stopped";
            } else {
                stopping = true;
                status = "Stopping…";
                activity = "Stopping…";
                live.interrupt();
            }
        }
    }

    void suspend() {
        placements.suspend();
        deny("World changed");
    }

    private Map<String,Object> context(List<String> undoNotes) throws IOException {
        var info = new LinkedHashMap<String,Object>();
        var level = mc.level;
        var local = mc.getSingleplayerServer();
        info.put("dimension", Area.dimension(mc));
        if (!level.dimensionType().hasFixedTime() && level.dimensionType().defaultClock().isPresent()) {
            long clock = level.getDefaultClockTime();
            info.put("timeOfDay", Math.floorMod(clock, SharedConstants.TICKS_PER_GAME_DAY));
            info.put("day", Math.floorDiv(clock, SharedConstants.TICKS_PER_GAME_DAY));
        }
        info.put("gameTime", level.getGameTime());
        info.put("player", Area.xyz(mc.player.blockPosition()));
        info.put("facing", mc.player.getDirection().getName());
        info.put("target", Area.xyz(Area.focus(mc)));
        var mode = mc.gameMode != null ? mc.gameMode.getPlayerMode() : null;
        if (mode == null) mode = mc.player.gameMode();
        if (mode != null) info.put("mode", mode.getName());
        info.put("difficulty", level.getDifficulty().getSerializedName());
        if (level.getLevelData().isHardcore()) info.put("hardcore", true);
        info.put("mayBuild", mc.player.mayBuild());
        info.put("singleplayer", local != null);
        info.put("multiplayer", mc.isMultiplayerServer());
        info.put("canBuild", canBuild());
        info.put("viewDistance", mc.options.getEffectiveRenderDistance());
        int sim = level.getServerSimulationDistance();
        info.put("simulationDistance", sim > 0 ? sim : mc.options.simulationDistance().get());
        var server = serverInfo(mc, local);
        if (!server.isEmpty()) info.put("server", server);
        info.put("guide", guide);
        info.put("highlights", highlights.all());
        info.put("schematics", Placements.list());
        Path snapshot = dir.resolve("snapshot.txt");
        if (Files.exists(snapshot)) info.put("snapshot", Files.readString(snapshot));
        if (undoNotes != null && !undoNotes.isEmpty()) info.put("recentUndos", undoNotes);
        return info;
    }

    static Map<String,Object> serverInfo(Minecraft mc, MinecraftServer local) {
        var server = new LinkedHashMap<String,Object>();
        ClientPacketListener conn = mc.getConnection();
        String brand = clean(conn != null ? conn.serverBrand() : null);
        if (brand == null && local != null) brand = clean(local.getServerModName());
        if (brand != null) server.put("brand", brand);
        if (local != null) {
            var current = SharedConstants.getCurrentVersion();
            server.put("version", current.name());
            server.put("protocol", current.protocolVersion());
            if (local.isPublished()) server.put("lan", true);
            return server;
        }
        ServerData data = conn != null ? conn.getServerData() : null;
        if (data != null) {
            if (data.ip != null && !data.ip.isBlank()) server.put("ip", data.ip.strip());
            String name = clean(data.name);
            if (name != null && !name.equals(server.get("ip"))) server.put("name", name);
            String version = clean(data.version);
            if (version != null) server.put("version", version);
            if (data.protocol > 0) server.put("protocol", data.protocol);
            String motd = clean(data.motd);
            if (motd != null) server.put("motd", motd);
            if (data.isLan()) server.put("lan", true);
            else if (data.isRealm()) server.put("realm", true);
        }
        return server;
    }

    static String clean(Component component) {
        return component == null ? null : clean(component.getString());
    }

    static String clean(String text) {
        text = ChatFormatting.stripFormatting(text);
        return text == null || text.isBlank() ? null : text.strip();
    }

    boolean canSteer() {
        return tool != null && live != null && busy && !stopping && ready && !closed && !chat.archived()
            && pending == null && pendingTool == null && !capturing && !creative.editing;
    }

    boolean canSend() {
        if (canSteer()) return true;
        return ready && !closed && !chat.archived() && pending == null && pendingTool == null
            && !busy && !capturing && !creative.editing && providers.contains(tool);
    }

    boolean canRetry() {
        return !busy && canSend() && history.size() >= 2 && history.getLast().author().equals("Error")
            && history.get(history.size() - 2).author().equals("You");
    }

    void retry() {
        if (!canRetry()) return;
        String context;
        try {
            context = Files.readString(dir.resolve("context.json"));
            var saved = Workspace.JSON.fromJson(context, Area.Context.class);
            if (saved == null || saved.dimension() == null || saved.target() == null || saved.target().length != 3)
                throw new IOException("Invalid request location.");
            target = new BlockPos(saved.target()[0], saved.target()[1], saved.target()[2]);
            jobDimension = saved.dimension();
        } catch (IOException | RuntimeException ex) {
            status = "Cannot retry. " + ex.getMessage();
            return;
        }
        var error = history.removeLast();
        if (!save()) {
            history.add(error);
            return;
        }
        start(context, List.of());
    }

    boolean send(String question) {
        if (!canSend() || question.isBlank()) return false;
        if (question() != null) return answer(question);
        var undoNotes = actionHistory.pendingUiNotes();
        String context;
        try {
            context = Workspace.JSON.toJson(context(undoNotes));
            Workspace.write(dir.resolve("context.json"), context);
        } catch (IOException ex) { status = ex.getMessage(); return false; }
        target = Area.focus(mc);
        jobDimension = Area.dimension(mc);
        book.touch(chat);
        if (canSteer()) {
            if (!interject("", question)) return false;
            status = "Steering " + tool.label + "…";
            actionHistory.clearPendingUiNotes();
            live.send(Agent.liveTurn(null, context, undoNotes, question));
            return true;
        }
        history.add(new Agent.Message("You", question));
        if (!save()) {
            history.removeLast();
            draft = question;
            return false;
        }
        actionHistory.clearPendingUiNotes();
        start(context, undoNotes);
        return true;
    }

    /** Saves what the agent has said so far, then what the player says into its turn. */
    private boolean interject(String questions, String reply) {
        String partial = streaming.toString().strip();
        var flushedItems = new ArrayList<Agent.Item>();
        var remainingItems = new ArrayList<LiveItem>();
        for (var item : turnItems) {
            if (item.tool && "running".equals(item.state)) {
                remainingItems.add(item);
            } else if (item.tool) {
                flushedItems.add(item.snapshot(null));
            } else {
                String t = item.text.toString().strip();
                if (!t.isEmpty()) flushedItems.add(Agent.Item.text(t));
            }
        }
        if (!questions.isEmpty()) {
            if (flushedItems.isEmpty() && !partial.isEmpty()) flushedItems.add(Agent.Item.text(partial));
            flushedItems.add(Agent.Item.text(questions));
        }
        String flushedText = joinedText(flushedItems, partial);
        boolean hasFlushed = !flushedText.isEmpty() || hasTools(flushedItems);
        int added = 0;
        if (hasFlushed) {
            history.add(new Agent.Message(tool.label, flushedText, hasTools(flushedItems) ? flushedItems : null));
            added++;
        }
        history.add(new Agent.Message("You", reply));
        added++;
        if (!save()) {
            while (added-- > 0) history.removeLast();
            draft = reply;
            return false;
        }
        if (hasFlushed) actionHistory.attachTurn(history.size() - 2);
        if (!streaming.isEmpty() || turnItems.size() != remainingItems.size()) {
            streaming.setLength(0);
            turnItems.clear();
            turnItems.addAll(remainingItems);
            streamVersion++;
        }
        flushedPartial = flushedText.isEmpty() ? null : flushedText;
        return true;
    }

    private void start(String context, List<String> undoNotes) {
        handled = false;
        published = false;
        updated = null;
        canceled.clear();
        clearAbortedUpdate();
        actionHistory.beginTurn();
        startLive(context, undoNotes);
    }

    private void startLive(String context, List<String> undoNotes) {
        var provider = tool;
        if (provider == null) {
            status = "Install Codex, Claude Code or agy.";
            return;
        }
        var choice = book.settings.choice(provider);
        boolean bypass = book.settings.bypass;
        if (live != null && (provider != liveTool || !choice.equals(liveChoice)
                || (provider != Agent.Provider.CLAUDE && bypass != liveBypass) || !live.alive()))
            closeLive();
        todos = List.of();
        String question = history.getLast().text();
        boolean seedHistory = false;
        if (live == null) {
            boolean resume = liveSessionId != null && !liveSessionId.isBlank();
            var access = Agent.Access.current(mc);
            Path workspace = realPath(dir);
            String sysPrompt = Agent.instructions(workspace, access);
            String titleHint = !chat.named() && !resume && history.size() == 1 ? question : null;
            seedHistory = !resume && history.size() > 1;
            LiveSession[] ref = new LiveSession[1];
            LiveEvents events = new LiveEvents() {
                @Override public void text(String delta) {
                    if (delta == null || delta.isEmpty()) return;
                    mc.execute(() -> {
                        if (closed || live != ref[0]) return;
                        captureSessionId(ref[0]);
                        streaming.append(delta);
                        appendLiveText(delta);
                        streamVersion++;
                        activity = "";
                        if (busy && !stopping) status = provider.label + " is replying…";
                    });
                }
                @Override public void activity(String line) {
                    mc.execute(() -> {
                        if (closed || live != ref[0]) return;
                        captureSessionId(ref[0]);
                        activity = line == null ? "" : line;
                    });
                }
                @Override public void toolStarted(String id, String kind, String label, String detail) {
                    mc.execute(() -> {
                        if (closed || live != ref[0]) return;
                        captureSessionId(ref[0]);
                        startLiveTool(id, kind, label, detail);
                        streamVersion++;
                    });
                }
                @Override public void toolFinished(String id, boolean ok, Integer exitCode, String output) {
                    mc.execute(() -> {
                        if (closed || live != ref[0]) return;
                        captureSessionId(ref[0]);
                        finishLiveTool(id, ok, exitCode, output);
                        streamVersion++;
                    });
                }
                @Override public void todos(List<Todo> items) {
                    mc.execute(() -> {
                        if (closed || live != ref[0]) return;
                        todos = items == null ? List.of() : List.copyOf(items);
                    });
                }
                @Override public void asked(Asked question) {
                    mc.execute(() -> {
                        if (closed || live != ref[0]) return;
                        asked.addLast(question);
                        activity = "";
                        status = provider.label + " has a question";
                    });
                }
                @Override public void unasked(String id) {
                    mc.execute(() -> {
                        if (live != ref[0]) return;
                        if (!asked.isEmpty() && asked.getFirst().id().equals(id)) answers.clear();
                        asked.removeIf(a -> a.id().equals(id));
                    });
                }
                @Override public void turnDone(String finalText) {
                    mc.execute(() -> finishLive(ref[0], finalText, null));
                }
                @Override public void error(String message) {
                    mc.execute(() -> finishLive(ref[0], null, message));
                }
                @Override public void title(String title) {
                    if (title == null || title.isBlank()) return;
                    mc.execute(() -> {
                        if (closed || live != ref[0]) return;
                        String clean = title.replaceAll("\\s+", " ").strip();
                        if (clean.length() > 72) clean = clean.substring(0, 71) + "…";
                        try { book.rename(Session.this, clean, false); }
                        catch (IOException ex) { status = ex.getMessage(); }
                    });
                }
            };
            LiveSession.ToolApprover approver = (toolName, detail, decide) ->
                mc.execute(() -> requestTool(ref[0], toolName, detail, decide));
            var session = openLive(provider, choice, access, sysPrompt, resume ? liveSessionId : null,
                titleHint, bypass, events, approver);
            ref[0] = session;
            live = session;
            liveTool = provider;
            liveChoice = choice;
            liveBypass = bypass;
            liveResumed = resume;
            liveCompletedTurn = false;
        }
        busy = true;
        stopping = false;
        flushedPartial = null;
        if (!streaming.isEmpty() || !turnItems.isEmpty()) {
            streaming.setLength(0);
            turnItems.clear();
            streamVersion++;
        }
        activity = "";
        status = provider.label + " is working…";
        var earlier = seedHistory ? history.subList(0, history.size() - 1) : null;
        live.send(Agent.liveTurn(earlier, context, undoNotes, question));
    }

    private LiveSession openLive(Agent.Provider provider, Models.Choice choice, Agent.Access access, String sysPrompt,
                                 String resumeId, String titleHint, boolean bypass, LiveEvents events,
                                 LiveSession.ToolApprover approver) {
        return switch (provider) {
            case CLAUDE -> new ClaudeSession(dir, choice, access, sysPrompt, resumeId, titleHint, events, approver);
            case AGY -> new AgySession(dir, new AgySession.Config(
                choice.model(), choice.effort(), resumeId, sysPrompt, bypass, null, List.of(), List.of()),
                events, approver);
            case CODEX -> new CodexSession(dir, choice.model(), choice.effort(), resumeId, sysPrompt, titleHint,
                bypass ? "never" : "on-request", bypass ? "danger-full-access" : "workspace-write",
                events, approver);
        };
    }

    private static Path sessionIdFile(Path dir, Agent.Provider provider) {
        return dir.resolve(provider.command + "-session.txt");
    }

    private static Path realPath(Path path) {
        try { return path.toRealPath(); }
        catch (IOException ex) { return path.toAbsolutePath().normalize(); }
    }

    private void captureSessionId(LiveSession source) {
        String id = source.sessionId();
        Agent.Provider provider = liveTool != null ? liveTool : tool;
        if (provider == null || id == null || id.isBlank() || id.equals(liveSessionId)) return;
        liveSessionId = id;
        Path file = sessionIdFile(dir, provider);
        Thread.startVirtualThread(() -> {
            try { Workspace.write(file, id); } catch (IOException ignored) {}
        });
    }

    private void clearSavedSessionId() {
        liveSessionId = null;
        Agent.Provider provider = liveTool != null ? liveTool : tool;
        if (provider == null) return;
        Path file = sessionIdFile(dir, provider);
        Thread.startVirtualThread(() -> {
            try { Files.deleteIfExists(file); } catch (IOException ignored) {}
        });
    }

    private void finishLive(LiveSession source, String finalText, String errorMsg) {
        if (live != source || closed) return;
        boolean dropResume = errorMsg != null && liveResumed && !liveCompletedTurn;
        if (!dropResume) captureSessionId(source);
        boolean stillBusy = errorMsg == null && source.busy();
        boolean wasStopping = stopping;
        String text = finalText != null ? finalText.strip() : "";
        if (text.isEmpty() && !streaming.isEmpty()) text = streaming.toString().strip();
        if (!streaming.isEmpty()) {
            streaming.setLength(0);
            streamVersion++;
        }
        if (stillBusy) {
            if (flushedPartial != null && text.startsWith(flushedPartial))
                text = text.substring(flushedPartial.length()).strip();
            text = stripTitle(text);
            var items = snapshotTurnItems("done", text, true);
            String msgText = joinedText(items, text);
            if (!turnItems.isEmpty()) {
                turnItems.clear();
                streamVersion++;
            }
            if (!msgText.isEmpty() || hasTools(items)) {
                history.add(new Agent.Message(tool.label, msgText, hasTools(items) ? items : null));
                actionHistory.attachTurn(history.size() - 1);
                save();
            }
            flushedPartial = null;
            return;
        }
        busy = false;
        book.touch(chat);
        stopping = false;
        activity = "";
        flushedPartial = null;
        deny("Request ended");
        denyTools();
        if (errorMsg != null) {
            var errItems = snapshotTurnItems("failed", "", false);
            if (!turnItems.isEmpty()) {
                turnItems.clear();
                streamVersion++;
            }
            if (dropResume) clearSavedSessionId();
            if (!source.alive() || dropResume) {
                live = null;
                liveTool = null;
                liveChoice = null;
                try { source.close(); } catch (Exception ignored) {}
            }
            status = "Request failed";
            history.add(new Agent.Message("Error", errorMsg, hasTools(errItems) ? errItems : null));
            actionHistory.attachTurn(history.size() - 1);
            save();
            markUnread();
            return;
        }
        if (wasStopping) {
            var items = snapshotTurnItems("failed", text, false);
            String msgText = joinedText(items, text);
            if (!turnItems.isEmpty()) {
                turnItems.clear();
                streamVersion++;
            }
            status = "Stopped";
            if (!msgText.isEmpty() || hasTools(items)) {
                history.add(new Agent.Message(tool.label, msgText, hasTools(items) ? items : null));
                actionHistory.attachTurn(history.size() - 1);
                save();
            } else if (actionHistory.hasCurrentTurnActions()) {
                history.add(new Agent.Message(tool.label, ""));
                actionHistory.attachTurn(history.size() - 1);
                save();
            }
            return;
        }
        liveCompletedTurn = true;
        text = stripTitle(text);
        var items = snapshotTurnItems("done", text, true);
        String msgText = joinedText(items, text);
        if (!turnItems.isEmpty()) {
            turnItems.clear();
            streamVersion++;
        }
        status = "Reply ready";
        if (published && !handled) {
            try {
                BlockPos previewAnchor = target != null ? target : Area.focus(mc);
                String previewDim = jobDimension != null ? jobDimension : Area.dimension(mc);
                status = show(previewDim, previewAnchor, Placements.pose(dir, List.of()));
            } catch (Exception ex) { status = "Preview failed: " + ex.getMessage(); }
        }
        boolean withTools = hasTools(items);
        if (!msgText.isEmpty() || withTools) {
            history.add(new Agent.Message(tool.label, msgText, withTools ? items : null));
            actionHistory.attachTurn(history.size() - 1);
        } else if (actionHistory.hasCurrentTurnActions()) {
            history.add(new Agent.Message(tool.label, ""));
            actionHistory.attachTurn(history.size() - 1);
        }
        save();
        if (!msgText.isEmpty() || withTools) markUnread();
    }

    boolean hasLiveContent() {
        return !turnItems.isEmpty() || !streaming.isEmpty();
    }

    boolean hasRunningTool() {
        for (var item : turnItems) if (item.tool && "running".equals(item.state)) return true;
        return false;
    }

    private void appendLiveText(String delta) {
        if (delta == null || delta.isEmpty()) return;
        if (!turnItems.isEmpty() && !turnItems.getLast().tool) {
            turnItems.getLast().text.append(delta);
            return;
        }
        String clean = stripLeadingNewlines(delta);
        if (!clean.isEmpty()) turnItems.add(LiveItem.text(clean));
    }

    private void startLiveTool(String id, String kind, String label, String detail) {
        if (id != null && !id.isBlank()) {
            for (int i = turnItems.size() - 1; i >= 0; i--) {
                var item = turnItems.get(i);
                if (item.tool && id.equals(item.id)) {
                    if (kind != null && !kind.isBlank()) item.kind = kind;
                    if (label != null && !label.isBlank()) item.label = label;
                    if (detail != null && !detail.isBlank()) item.detail = detail;
                    return;
                }
            }
        }
        if (!turnItems.isEmpty() && !turnItems.getLast().tool) {
            var prev = turnItems.getLast().text;
            int end = prev.length();
            while (end > 0 && (prev.charAt(end - 1) == '\n' || prev.charAt(end - 1) == '\r')) end--;
            prev.setLength(end);
            if (prev.toString().isBlank()) turnItems.removeLast();
        }
        String key = (id == null || id.isBlank()) ? "tool-" + turnItems.size() : id;
        turnItems.add(LiveItem.tool(key, kind, label, detail));
    }

    private void finishLiveTool(String id, boolean ok, Integer exitCode, String output) {
        LiveItem target = null;
        if (id != null && !id.isBlank()) {
            for (int i = turnItems.size() - 1; i >= 0; i--) {
                var item = turnItems.get(i);
                if (item.tool && id.equals(item.id)) { target = item; break; }
            }
        }
        if (target == null) {
            for (int i = turnItems.size() - 1; i >= 0; i--) {
                var item = turnItems.get(i);
                if (item.tool && "running".equals(item.state)) { target = item; break; }
            }
        }
        if (target == null) return;
        target.state = ok ? "done" : "failed";
        target.exitCode = exitCode;
        if (output != null && !output.isEmpty()) target.output = output;
    }

    private List<Agent.Item> snapshotTurnItems(String runningFallback, String fallbackText, boolean stripLastTitle) {
        var out = new ArrayList<Agent.Item>(turnItems.size());
        boolean anyText = false;
        for (var item : turnItems) {
            if (item.tool) {
                out.add(item.snapshot(runningFallback));
            } else {
                String t = item.text.toString().strip();
                if (!t.isEmpty()) {
                    out.add(Agent.Item.text(t));
                    anyText = true;
                }
            }
        }
        if (stripLastTitle && !out.isEmpty() && !out.getLast().isTool()) {
            String cleaned = stripTitle(out.getLast().text());
            if (cleaned.isEmpty()) out.removeLast();
            else out.set(out.size() - 1, Agent.Item.text(cleaned));
        }
        if (!anyText && fallbackText != null && !fallbackText.isEmpty()) {
            out.add(Agent.Item.text(fallbackText));
        }
        return out;
    }

    private static boolean hasTools(List<Agent.Item> items) {
        if (items == null) return false;
        for (var item : items) if (item.isTool()) return true;
        return false;
    }

    private static String joinedText(List<Agent.Item> items, String fallback) {
        var sb = new StringBuilder();
        for (var item : items) {
            if (!item.isTool() && item.text() != null && !item.text().isBlank()) {
                if (!sb.isEmpty()) sb.append("\n\n");
                sb.append(item.text().strip());
            }
        }
        return sb.isEmpty() ? (fallback == null ? "" : fallback) : sb.toString();
    }

    private static String stripLeadingNewlines(String s) {
        int i = 0;
        while (i < s.length() && (s.charAt(i) == '\r' || s.charAt(i) == '\n')) i++;
        return s.substring(i);
    }

    private String stripTitle(String text) {
        int marker = text.lastIndexOf("\nChat title: ");
        if (marker > 0) {
            String name = text.substring(marker + 13).strip();
            if (!name.contains("\n") && !name.isBlank() && name.length() <= 72) {
                try { book.rename(this, name, false); }
                catch (IOException ex) { status = ex.getMessage(); }
                return text.substring(0, marker).strip();
            }
        }
        return text;
    }

    private void markUnread() {
        unread = !(mc.gui.screen() instanceof ChatPanel panel && panel.session == this);
    }

    private void requestTool(LiveSession owner, String toolName, String detail, Consumer<Boolean> decide) {
        if (closed || live != owner || chat.archived()) { decide.accept(false); return; }
        if (book.settings.bypass) { decide.accept(true); return; }
        var approval = new ToolApproval(owner, toolName, detail, decide);
        if (pendingTool == null) pendingTool = approval;
        else toolQueue.addLast(approval);
    }

    void decideTool(ToolApproval approval, boolean approved) {
        if (approval == null || approval != pendingTool) return;
        pendingTool = toolQueue.pollFirst();
        if (pendingTool == null && busy && !stopping) activity = "Thinking…";
        approval.decide().accept(approved);
    }

    /** The question the player can answer now. */
    Asked.Question question() {
        return asked.isEmpty() || !canSteer() ? null : asked.getFirst().questions().get(answers.size());
    }

    boolean answer(String text) {
        if (question() == null) return false;
        var current = asked.getFirst();
        answers.add(text);
        if (answers.size() < current.questions().size()) return true;
        var given = List.copyOf(answers);
        if (!interject(current.questions().stream().map(Asked.Question::question).collect(Collectors.joining("\n\n")),
                String.join("\n\n", given))) {
            answers.removeLast();
            return false;
        }
        answers.clear();
        asked.removeFirst();
        book.touch(chat);
        status = tool.label + " is working…";
        current.reply().accept(given);
        return true;
    }

    private void dropQuestions() {
        asked.clear();
        answers.clear();
    }

    private void denyTools() {
        dropQuestions();
        if (pendingTool != null) {
            var current = pendingTool;
            pendingTool = null;
            current.decide().accept(false);
        }
        while (!toolQueue.isEmpty()) toolQueue.pollFirst().decide().accept(false);
    }

    boolean talking() { return live != null && busy; }

    void capture(boolean copy, Request request) {
        if (capturing || creative.editing) throw new IllegalStateException("A capture or edit is already running");
        var server = mc.getSingleplayerServer();
        if (copy && server == null) throw new IllegalStateException("Full copies require single-player.");
        var args = request.args();
        if (args.size() != 0 && args.size() != 1 && args.size() != 6)
            throw new IllegalArgumentException("Specify a radius (1-31) or box corners X Y Z X2 Y2 Z2.");
        var area = args.size() == 6 ? Area.box(mc, WorldQuery.pos(args,0), WorldQuery.pos(args,3))
            : Area.current(mc, args.isEmpty() ? 12 : Integer.parseInt(args.getFirst()));
        capturing = true;
        status = copy ? "Saving a world copy…" : "Capturing area…";
        var level = mc.level;
        Runnable work = () -> {
            try {
                if (closed) return;
                var source = server == null ? level : server.getLevel(level.dimension());
                if (source == null) throw new IOException("Dimension unavailable");
                area.capture(source, dir);
                String snapshot = copy ? area.snapshot(server, dir) : null;
                String data = area.context(server != null, snapshot);
                Workspace.write(dir.resolve("capture.json"), data);
                mc.execute(() -> {
                    capturing = false;
                    status = copy ? "World copy ready" : "Area captured";
                    Workspace.reply(dir, request.id(), true, data);
                });
            } catch (Exception ex) {
                mc.execute(() -> { capturing = false; error(request, ex); });
            }
        };
        if (server != null) server.execute(work);
        else work.run();
    }

    private String show(String dimension, BlockPos anchor, Preview.Pose pose) throws IOException {
        var saved = Library.saved(dir);
        if (pose != null) Placements.rotation(pose.rotation());
        var id = placements.submit(dir, saved.name(), dimension, anchor, pose);
        handled = true;
        String result = mc.level != null && dimension.equals(Area.dimension(mc)) ? placements.restore(this) : null;
        var loaded = Placements.find(id);
        actionHistory.recordPreview(id, chat.id(), saved.name(), placements.file(id), dimension,
            loaded != null ? Area.xyz(loaded.getOrigin()) : null,
            loaded != null ? loaded.getRotation().ordinal() * 90 : null);
        return (result == null ? "Preview queued for " + dimension + " at " + anchor.toShortString() : result) + " · " + id;
    }

    void clearUpdatedIfMatches(String name) {
        if (updated != null && updated.name().equals(name)) updated = null;
    }

    void undoTurn(int messageIndex) {
        if (chat.archived() || closed || busy || capturing || creative.editing || pending != null || pendingTool != null) return;
        var entries = actionHistory.forMessage(messageIndex);
        var todo = new ArrayList<ActionHistory.Entry>();
        for (int i = entries.size() - 1; i >= 0; i--) {
            if (!entries.get(i).undone) todo.add(entries.get(i));
        }
        if (todo.isEmpty()) return;
        var undoneLabels = new ArrayList<String>();
        for (var entry : todo) {
            try {
                actionHistory.undoEntry(this, entry, "ui");
                undoneLabels.add(entry.label);
            } catch (Exception ex) {
                if (!undoneLabels.isEmpty()) {
                    actionHistory.addUiUndoNote("Player undid: " + String.join(", ", undoneLabels));
                }
                status = "Cannot undo: " + Objects.toString(ex.getMessage(), "Failed");
                return;
            }
        }
        actionHistory.addUiUndoNote("Player undid: " + String.join(", ", undoneLabels));
        status = undoneLabels.size() == 1 ? "Undid: " + undoneLabels.getFirst()
            : "Undid " + undoneLabels.size() + " changes";
    }

    void undoBlocks() {
        var req = new Request("undo-blocks");
        try {
            if (chat.archived() || closed) throw new IOException("Chat is closed");
            creative.edit(this, req, true);
        } catch (Exception ex) { error(req, ex); }
    }

    boolean canBuild() {
        var server = mc.getSingleplayerServer();
        return mc.player != null && mc.player.isCreative() && server != null && !server.isPublished();
    }

    BlockPos anchor() { return pendingAnchor; }

    private void request(Request req, String dimension, BlockPos anchor) throws IOException {
        if (pending != null) throw new IOException("Another action is awaiting confirmation");
        pendingAnchor = anchor;
        var permission = Permission.prepare(this, req, dimension);
        if (book.settings.bypass) {
            perform(permission);
            return;
        }
        pending = permission;
    }

    private static String cancelKey(Request req) {
        return switch (req.action) {
            case "snapshot", "preview", "place" -> req.action;
            case "gallery" -> "gallery:" + (req.args.isEmpty() ? ""
                : req.args.getFirst().equals("pick") || req.args.getFirst().equals("clear") ? req.args.getFirst() : "load");
            default -> req.action + ":" + (req.args.isEmpty() ? "" : req.args.getFirst());
        };
    }

    private void recordAbortedUpdate(SchematicUpdate update, boolean wasCanceled) {
        abortedUpdate = update.name();
        abortedUpdateDraft = update.draft();
        abortedUpdateCanceled = abortedUpdateCanceled || wasCanceled;
        for (var p : update.placements()) abortedUpdateTargets.add(p.id());
    }

    private void recordFailedUpdate(Request req) {
        if (abortedUpdate == null) abortedUpdate = req.args.isEmpty() ? "schematic" : req.args.getFirst();
        if (!req.args.isEmpty()) {
            try { abortedUpdateTargets.add(UUID.fromString(req.args.getFirst())); }
            catch (IllegalArgumentException ignored) {}
        }
        Path draft = dir.resolve("out/build.litematic");
        if (Library.schematic(draft)) {
            try { abortedUpdateDraft = Library.hash(draft); }
            catch (IOException ignored) {}
        }
    }

    private void clearAbortedUpdate() {
        abortedUpdate = null;
        abortedUpdateDraft = null;
        abortedUpdateCanceled = false;
        abortedUpdateTargets.clear();
    }

    private UUID targetId(Request req) {
        if (req.args.isEmpty()) {
            var latest = placements.latest();
            return latest == null ? null : latest.placement.getHashId();
        }
        try { return UUID.fromString(req.args.getFirst()); }
        catch (IllegalArgumentException ignored) { return null; }
    }

    private void checkGuardrails(Request req) throws IOException {
        if (canceled.contains(cancelKey(req)) || (req.args.isEmpty() && placements.latest() != null
                && canceled.contains(req.action + ":" + placements.latest().placement.getHashId())))
            throw new IOException(req.action + " was canceled by the player.");
        Path draft = dir.resolve("out/build.litematic");
        if (updated != null && (req.action.equals("preview") || req.action.equals("save"))
                && Library.schematic(draft) && updated.digest().equals(Library.hash(draft)))
            throw new IOException("Already updated " + updated.name() + ". No new file or placement needed.");
        if (abortedUpdate == null) return;
        String reason = abortedUpdateCanceled ? "was canceled by the player" : "failed";
        if (req.action.equals("save") || req.action.equals("preview")) {
            boolean sameDraft = abortedUpdateDraft != null && Library.schematic(draft)
                && abortedUpdateDraft.equals(Library.hash(draft));
            if (abortedUpdateCanceled || sameDraft)
                throw new IOException("Update of " + abortedUpdate + " " + reason
                    + "; cannot save or preview a fallback copy in this turn.");
        }
        if ((req.action.equals("hide") || req.action.equals("unload")) && !abortedUpdateTargets.isEmpty()) {
            UUID id = targetId(req);
            if (id != null && abortedUpdateTargets.contains(id))
                throw new IOException("Update of " + abortedUpdate + " " + reason
                    + "; cannot " + req.action + " its placement in this turn.");
        }
    }

    void decide(Permission permission, boolean approved) {
        if (permission == null || permission != pending) return;
        if (!approved) {
            if (talking()) {
                canceled.add(cancelKey(permission.request()));
                if (permission.placement() != null)
                    canceled.add(permission.request().action() + ":" + permission.placement().getHashId());
            }
            deny("Canceled");
            return;
        }
        pending = null;
        var req = permission.request();
        try {
            if (closed || chat.archived() || System.currentTimeMillis() >= permission.expires()
                    || !permission.equals(Permission.prepare(this, req, permission.dimension())))
                throw new IOException("Request expired or placement changed");
            perform(permission);
        } catch (Exception ex) { error(req, ex); }
    }

    private void perform(Permission permission) throws IOException {
        execute(permission.request(), permission.dimension(), pendingAnchor != null ? pendingAnchor : Area.focus(mc));
    }

    private void deny(String message) {
        if (pending == null) return;
        var req = pending.request();
        pending = null;
        error(req, new IOException(message));
    }

    record Request(String action, String id, long time, List<String> args) {
        Request(String action) { this(action, null, System.currentTimeMillis(), List.of()); }
    }

    void reply(Request request, Object result) {
        Workspace.reply(dir, request.id, true, Workspace.JSON.toJson(result));
    }

    void error(Request request, Exception ex) {
        if (talking() && "update".equals(request.action())) recordFailedUpdate(request);
        String message = Objects.toString(ex.getMessage(), "Check command arguments");
        if (request.id == null) status = message;
        Workspace.reply(dir, request.id, false, message);
    }

    Set<String> marks() { return guide.marks.keySet(); }
    String activeMark() { return guide.active; }

    /** The point being guided to, in any dimension, or null when there is none. */
    Point guidePoint() {
        if (chat.archived() || closed || guide.active == null) return null;
        var point = guide.marks.get(guide.active);
        return point != null && point.pos != null && point.pos.length == 3 && point.dimension != null ? point : null;
    }

    void command(Request req) {
        try {
            if (chat.archived() || closed) throw new IOException("Chat is closed");
            String dimension = talking() && req.id != null ? jobDimension : Area.dimension(mc);
            BlockPos anchor = talking() && target != null ? target : Area.focus(mc);
            if (talking()) checkGuardrails(req);
            if (Permission.ACTIONS.contains(req.action))
                request(req, dimension, anchor);
            else execute(req, dimension, anchor);
        } catch (Exception ex) { error(req, ex); }
    }

    private void execute(Request req, String dimension, BlockPos anchor) {
        try {
            var args = req.args;
            String here = Area.dimension(mc);
            switch (req.action) {
                case "snapshot" -> {
                    if (!dimension.equals(here)) throw new IllegalStateException("Player changed dimensions");
                    FinishedPreview.restore(mc, null);
                    capture(true, req);
                }
                case "status" -> reply(req, context(null));
                case "highlight" -> reply(req, highlights.command(args, dimension));
                case "mark", "guide" -> {
                    int noteAt = args.indexOf("--note");
                    String note = noteAt < 0 ? null : String.join(" ", args.subList(noteAt + 1, args.size())).strip();
                    if (noteAt >= 0) args = args.subList(0, noteAt);
                    String name = args.isEmpty() ? null : args.getFirst();
                    if (req.action.equals("mark")) {
                        if (name == null) throw new IllegalArgumentException("Give this point a name");
                        BlockPos p = args.size() == 1 ? mc.player.blockPosition() : WorldQuery.pos(args,1);
                        guide.marks.put(name, new Point(args.size() > 4 ? args.get(4) : here, Area.xyz(p), note));
                    } else {
                        if (name != null && !guide.marks.containsKey(name)) throw new IllegalArgumentException("Unknown point");
                        guide = new Guide(guide.marks, name);
                    }
                    Workspace.write(dir.resolve("guide.json"), Workspace.JSON.toJson(guide));
                    reply(req, guide);
                }
                case "save" -> {
                    boolean separate = args.size() == 2 && args.getFirst().equals("--new");
                    if (!separate && (args.size() != 1 || args.getFirst().equals("--new")))
                        throw new IOException("Use ./mcai game save --new \"Descriptive name\" for a new schematic");
                    if (!separate && (!placements.plans.isEmpty() || !Placements.loaded().isEmpty()
                            || Files.exists(dir.resolve("out/saved.json"))))
                        throw new IOException("For a revision use ./mcai game update ID_OR_FILE. Find IDs with ./mcai game schematics. "
                            + "Use save --new only for a new design or a separate copy requested by the player.");
                    var file = new Library().save(dir,args.getLast());
                    published = true;
                    handled = false;
                    reply(req,file.toString());
                }
                case "update" -> {
                    if (!dimension.equals(here)) throw new IllegalStateException("Switch back to " + dimension);
                    handled = true;
                    var upd = SchematicUpdate.prepare(this, args);
                    String entryId = UUID.randomUUID().toString();
                    List<ActionHistory.FileBackup> backups;
                    try {
                        backups = upd.apply(this, entryId);
                    } catch (Exception ex) {
                        if (talking()) recordAbortedUpdate(upd, false);
                        throw ex;
                    }
                    var placementIds = upd.placements().stream().map(p -> p.id().toString()).toList();
                    actionHistory.recordUpdate(entryId, upd.name(), dimension, backups, placementIds);
                    clearAbortedUpdate();
                    updated = new Library.Saved(upd.name(), upd.draft());
                    status = "Updated " + upd.name();
                    reply(req, status + ". The file and linked placements are up to date.");
                }
                case "preview" -> {
                    FinishedPreview.restore(mc, null);
                    status = show(dimension, anchor, Placements.pose(dir, args));
                    Workspace.reply(dir, req.id, true, status);
                }
                case "schematics", "library", "load", "gallery", "move", "rotate", "hide", "show", "unload" -> {
                    if (!dimension.equals(here) && !req.action.equals("schematics") && !req.action.equals("library"))
                        throw new IllegalStateException("Switch back to " + dimension);
                    if (req.action.equals("move") || req.action.equals("rotate") || req.action.equals("hide") || req.action.equals("unload"))
                        FinishedPreview.restore(mc, null);
                    Object result = Placements.manage(this, req.action, args, dimension);
                    if (req.action.equals("hide") || req.action.equals("unload") || req.action.equals("gallery")) handled = true;
                    reply(req, result);
                }
                case "history" -> {
                    if (!args.isEmpty()) throw new IllegalArgumentException("Usage: history");
                    reply(req, actionHistory.summary());
                }
                case "undo" -> {
                    if (!args.isEmpty()) throw new IllegalArgumentException("Usage: undo");
                    var result = actionHistory.undoLatest(this);
                    status = result.message();
                    reply(req, result);
                }
                case "place" -> {
                    if (!dimension.equals(here)) throw new IllegalStateException("Switch back to " + dimension);
                    creative.edit(this, req, false);
                }
                default -> {
                    boolean playerInventory = req.action.equals("inventory") && args.size() == 1 && args.getFirst().equals("player");
                    if (!playerInventory && !dimension.equals(here))
                        throw new IllegalStateException("Player left " + dimension + ". Check game status.");
                    if (!playerInventory) FinishedPreview.restore(mc, null);
                    if (req.action.equals("capture")) capture(false, req);
                    else WorldQuery.read(this, req);
                }
            }
        } catch (Exception ex) { error(req, ex); }
    }

    void tick(int tick) {
        if (!ready || closed) return;
        if (pending != null && System.currentTimeMillis() >= pending.expires()) deny("Request expired");
        if (search != null) {
            try { if (search.step(this)) search = null; }
            catch (Exception ex) { error(search.request, ex); search = null; }
        }
        if (!chat.archived() && tick % 2 == 0 && search == null && (busy || pending != null || book.active == this)) poll();
        if (tick % 10 != 0) return;
        try {
            placements.remember();
            var result = placements.restore(this);
            if (result != null) status = result;
        } catch (Exception e) { status = e.getMessage(); }
    }

    void poll() {
        Path inbox = dir.resolve("requests");
        if (!Files.isDirectory(inbox)) return;
        try (var files = Files.newDirectoryStream(inbox, "*.json")) {
            for (var path : files) {
                if (!Files.isRegularFile(path, LinkOption.NOFOLLOW_LINKS)) continue;
                var data = Files.readString(path);
                Files.delete(path);
                var req = Workspace.JSON.fromJson(data, Request.class);
                if (req.id != null && path.getFileName().toString().equals(UUID.fromString(req.id) + ".json")) {
                    long age = System.currentTimeMillis() - req.time;
                    if (age >= 0 && age < 20000) command(req);
                    else error(req, new IOException("Request expired"));
                }
                break;
            }
        } catch (Exception ex) { status = "Workspace request failed: " + ex.getMessage(); }
    }
}
