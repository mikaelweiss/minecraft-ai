package dev.mcai;

import java.io.IOException;
import java.nio.file.*;
import java.util.*;
import net.fabricmc.api.ClientModInitializer;
import net.fabricmc.fabric.api.client.event.lifecycle.v1.ClientTickEvents;
import net.fabricmc.fabric.api.client.keymapping.v1.KeyMappingHelper;
import net.fabricmc.fabric.api.client.networking.v1.ClientPlayConnectionEvents;
import net.minecraft.ChatFormatting;
import net.minecraft.client.KeyMapping;
import net.minecraft.client.Minecraft;
import net.minecraft.client.multiplayer.ClientLevel;
import net.minecraft.core.BlockPos;
import net.minecraft.network.chat.Component;
import com.mojang.blaze3d.platform.InputConstants;

public final class MinecraftAI implements ClientModInitializer {
    private ClientLevel level;
    private Session session;
    private int ticks;

    @Override public void onInitializeClient() {
        var open = KeyMappingHelper.registerKeyMapping(new KeyMapping("key.mcai.chat", InputConstants.KEY_Y, KeyMapping.Category.MISC));
        ClientPlayConnectionEvents.JOIN.register((listener, sender, mc) -> {
            if (open.isUnbound()) return;
            mc.gui.hud.getChat().addClientSystemMessage(Component.empty()
                .append(Component.literal("Minecraft AI:").withStyle(ChatFormatting.YELLOW))
                .append(" Press [")
                .append(open.getTranslatedKeyMessage().copy().withStyle(ChatFormatting.AQUA))
                .append("]"));
        });
        ClientTickEvents.END_CLIENT_TICK.register(mc -> {
            if (level != mc.level) {
                if (session != null) session.close();
                session = null;
                level = mc.level;
            }
            if (level == null || mc.player == null) return;
            if (session == null) session = new Session(mc);
            if (++ticks % 10 == 0) session.poll();
            while (open.consumeClick()) {
                if (mc.gui.screen() == null) mc.gui.setScreen(new ChatPanel(session));
            }
        });
    }
}

final class Session {
    final Minecraft mc;
    Path dir;
    final Chats book;
    final List<Agent.Message> history = new ArrayList<>();
    final List<Agent.Provider> providers = Agent.installed();
    final Preview preview = new Preview();
    final Map<Agent.Provider, List<Models.Model>> models = new EnumMap<>(Agent.Provider.class);
    private final Map<Path, String> drafts = new HashMap<>();
    Agent.Provider tool;
    String draft = "";
    String status = "Preparing workspace…";
    boolean ready, busy;
    volatile boolean closed;
    private Agent job;
    private BlockPos target;

    Session(Minecraft mc) {
        this.mc = mc;
        dir = Workspace.world(mc);
        book = new Chats(dir);
        open(null);
    }

    void newChat() {
        if (!ready || busy) return;
        open(new Chats.Chat(UUID.randomUUID(), null, "New Chat"));
    }

    void open(Chats.Chat requested) {
        if (busy || closed) return;
        busy = true;
        status = "Opening chat…";
        Thread.startVirtualThread(() -> {
            try {
                if (requested == null) book.load();
                var chat = requested == null ? book.chats.getFirst() : requested;
                Workspace.prepare(chat.dir());
                var messages = Chats.history(chat.dir());
                BlockPos anchor = Area.savedTarget(chat.dir());
                mc.execute(() -> {
                    if (closed) return;
                    try { book.activate(chat); }
                    catch (IOException e) { failed(e); return; }
                    if (preview.visible()) preview.hide();
                    drafts.put(dir, draft);
                    dir = chat.dir();
                    draft = drafts.getOrDefault(dir, "");
                    target = anchor;
                    history.clear();
                    history.addAll(messages);
                    tool = chat.tool();
                    if (tool == null) tool = providers.contains(book.settings.tool) ? book.settings.tool
                        : providers.isEmpty() ? null : providers.getFirst();
                    status = tool == null ? "Install and sign in to Codex, Claude Code or agy."
                        : !providers.contains(tool) ? "Install " + tool.label + " to resume this chat." : "Ready";
                    busy = false;
                    ready = true;
                });
            } catch (Exception error) {
                mc.execute(() -> failed(error));
            }
        });
    }

    private void failed(Exception error) {
        busy = false;
        status = "Cannot open chat: " + error.getMessage();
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
        saveSettings();
    }

    void saveSettings() {
        try { book.saveSettings(); }
        catch (IOException ex) { status = "Cannot save settings: " + ex.getMessage(); }
    }

    private boolean save() {
        try {
            if (history.size() == 1) {
                var chat = book.chats.getFirst();
                book.activate(new Chats.Chat(chat.id(), tool, Chats.title(history)));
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

    void close() {
        closed = true;
        cancel();
        if (preview.visible()) preview.hide();
    }

    void cancel() {
        if (job != null) {
            job.stop();
            job = null;
            busy = false;
            status = "Stopped";
        }
    }

    void send(String question) {
        if (!ready || busy || !providers.contains(tool) || question.isBlank()) return;
        capture(false, null, question);
    }

    void capture(boolean copy, String request, String question) {
        if (!ready || busy) {
            Workspace.reply(dir, request, false, "Workspace busy");
            return;
        }
        var server = mc.getSingleplayerServer();
        if (copy && server == null) {
            status = "Full copies require a single-player world.";
            return;
        }
        Area area;
        try { area = Area.current(mc, book.settings.radius); }
        catch (Exception ex) {
            status = ex.getMessage();
            Workspace.reply(dir, request, false, status);
            return;
        }
        busy = true;
        status = copy ? "Saving a world copy…" : "Capturing area…";
        var level = mc.level;
        Runnable work = () -> {
            try {
                if (closed) return;
                var source = server == null ? level : server.getLevel(level.dimension());
                if (source == null) throw new IOException("Dimension unavailable");
                area.capture(source, dir);
                Path path = dir.resolve("snapshot.txt");
                String snapshot = copy ? area.snapshot(server, dir) : Files.exists(path) ? Files.readString(path) : null;
                String context = area.context(server != null, snapshot);
                Workspace.write(dir.resolve("context.json"), context);
                mc.execute(() -> {
                    if (closed) return;
                    target = area.target();
                    busy = false;
                    status = copy ? "World copy ready" : "Area captured";
                    Workspace.reply(dir, request, true, status);
                    if (question != null) ask(question, context);
                });
            } catch (Exception ex) {
                mc.execute(() -> {
                    status = "Capture failed: " + ex.getMessage();
                    busy = false;
                    Workspace.reply(dir, request, false, status);
                    if (question != null) draft = question;
                });
            }
        };
        if (server != null) server.execute(work);
        else work.run();
    }

    private void ask(String question, String context) {
        var selected = tool;
        var choice = book.settings.choice(tool);
        var workspace = dir;
        history.add(new Agent.Message("You", question));
        if (!save()) {
            history.removeLast();
            draft = question;
            return;
        }
        var task = new Agent();
        job = task;
        busy = true;
        status = "Preparing Minecraft 26.3 tools…";
        var messages = List.copyOf(history);
        Thread.startVirtualThread(() -> {
            try {
                task.prepare(workspace);
                mc.execute(() -> { if (job == task) status = selected.label + " is working…"; });
                String answer = task.run(workspace, selected, choice, messages, context);
                mc.execute(() -> finish(task, selected.label, answer));
            } catch (Exception ex) {
                mc.execute(() -> finish(task, "Error", Objects.toString(ex.getMessage(), "Request stopped")));
            }
        });
    }

    private void finish(Agent task, String author, String text) {
        if (job != task || closed) return;
        job = null;
        busy = false;
        history.add(new Agent.Message(author, text));
        status = author.equals("Error") ? "Request failed" : "Reply ready";
        save();
        if (!(mc.gui.screen() instanceof ChatPanel) && mc.player != null)
            mc.player.sendSystemMessage(Component.literal("Minecraft AI · " + status));
    }

    boolean talking() { return job != null; }

    void preview(boolean hide, String request) {
        try {
            if (hide) {
                preview.hide();
                status = "Preview hidden";
            } else {
                status = preview.show(mc.level, dir, target == null ? Area.focus(mc) : target);
            }
            Workspace.reply(dir, request, true, status);
        } catch (Exception ex) {
            status = "Preview failed: " + ex.getMessage();
            Workspace.reply(dir, request, false, status);
        }
    }

    record Request(String action, String id, long time) {}

    void poll() {
        if (!ready || busy && job == null) return;
        Path path = dir.resolve("request.json");
        if (!Files.isRegularFile(path, LinkOption.NOFOLLOW_LINKS)) return;
        try {
            var data = Files.readString(path);
            Files.delete(path);
            var request = Workspace.JSON.fromJson(data, Request.class);
            if (Math.abs(System.currentTimeMillis() - request.time()) > 20000) return;
            switch (request.action()) {
                case "capture" -> capture(false, request.id(), null);
                case "preview" -> preview(false, request.id());
                case "hide" -> preview(true, request.id());
                default -> Workspace.reply(dir, request.id(), false, "Unknown action");
            }
        } catch (Exception ex) { status = "Workspace request failed: " + ex.getMessage(); }
    }
}
