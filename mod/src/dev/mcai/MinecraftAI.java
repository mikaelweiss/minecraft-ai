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
    final Path dir;
    final List<Agent.Message> history = new ArrayList<>();
    final List<Agent.Provider> providers = Agent.installed();
    final Preview preview = new Preview();
    BlockPos a, b;
    int provider;
    String draft = "";
    String status = "Preparing workspace…";
    boolean ready, busy;
    volatile boolean closed;
    private Agent job;
    private Area captured;

    Session(Minecraft mc) {
        this.mc = mc;
        dir = Workspace.world(mc);
        Thread.startVirtualThread(() -> {
            try {
                Workspace.prepare(dir);
                Path chat = dir.resolve("conversation.json");
                Agent.Message[] saved = Files.exists(chat) ? Workspace.JSON.fromJson(Files.readString(chat), Agent.Message[].class) : new Agent.Message[0];
                String preferred = Files.exists(Workspace.ROOT.resolve("provider")) ? Files.readString(Workspace.ROOT.resolve("provider")) : "";
                mc.execute(() -> {
                    if (closed) return;
                    if (saved != null) history.addAll(Arrays.asList(saved));
                    for (int i = 0; i < providers.size(); i++) if (providers.get(i).name().equals(preferred)) provider = i;
                    status = providers.isEmpty() ? "Install and sign in to Codex, Claude Code or agy." : "Ready";
                    ready = true;
                });
            } catch (Exception error) {
                mc.execute(() -> status = "Workspace unavailable: " + error.getMessage());
            }
        });
    }

    void choose() {
        if (busy || providers.isEmpty()) return;
        provider = (provider + 1) % providers.size();
        try { Workspace.write(Workspace.ROOT.resolve("provider"), providers.get(provider).name()); }
        catch (IOException ex) { status = ex.getMessage(); }
    }

    void save() {
        try { Workspace.write(dir.resolve("conversation.json"), Workspace.JSON.toJson(history)); }
        catch (IOException ex) { status = "Could not save conversation: " + ex.getMessage(); }
    }

    void close() {
        closed = true;
        cancel();
        if (preview.visible()) preview.hide();
    }

    void clearSelection() {
        a = b = null;
        captured = null;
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
        if (!ready || busy || providers.isEmpty() || question.isBlank()) return;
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
        try { area = Area.current(mc, a, b); }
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
                    captured = area;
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
        var selected = providers.get(provider);
        var task = new Agent();
        job = task;
        busy = true;
        status = "Preparing Minecraft 26.3 tools…";
        history.add(new Agent.Message("You", question));
        save();
        var messages = List.copyOf(history);
        Thread.startVirtualThread(() -> {
            try {
                task.prepare(dir);
                mc.execute(() -> { if (job == task) status = selected.label + " is working…"; });
                String answer = task.run(dir, selected, messages, context);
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
                var area = a != null && b != null || captured == null ? Area.current(mc, a, b) : captured;
                status = preview.show(mc.level, dir, area);
            }
            Workspace.reply(dir, request, true, status);
        } catch (Exception ex) {
            status = "Preview failed: " + ex.getMessage();
            Workspace.reply(dir, request, false, status);
        }
    }

    record Request(String action, String id, long time) {}

    void poll() {
        if (!ready) return;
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
