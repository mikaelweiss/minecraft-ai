package dev.mcai;

import fi.dy.masa.litematica.data.DataManager;
import java.io.IOException;
import java.nio.file.*;
import java.util.*;
import net.minecraft.client.Minecraft;
import net.minecraft.world.level.storage.LevelResource;

final class Agent {

    enum Provider {
        CODEX("Codex", "codex"), CLAUDE("Claude Code", "claude"), AGY("Antigravity", "agy");
        final String label, command;

        Provider(String label, String command) {
            this.label = label;
            this.command = command;
        }
    }

    record Item(String type, String text, String id, String kind, String label, String detail,
                String state, Integer exitCode, String output) {
        static Item text(String text) {
            return new Item("text", text, null, null, null, null, null, null, null);
        }

        static Item tool(String id, String kind, String label, String detail,
                         String state, Integer exitCode, String output) {
            return new Item("tool", null, id, kind, label, detail, state, exitCode, output);
        }

        boolean isTool() { return "tool".equals(type); }
        boolean isRunning() { return "running".equals(state); }
        boolean isFailed() { return "failed".equals(state); }
    }

    record Message(String author, String text, List<Item> items) {
        Message(String author, String text) {
            this(author, text, null);
        }
    }

    static List<Provider> installed() {
        return Arrays.stream(Provider.values()).filter(p -> Cli.tool(p.command) != null).toList();
    }

    record Access(Path instance, Path save, Path library) {
        static Access current(Minecraft mc) {
            var server = mc.getSingleplayerServer();
            return new Access(real(mc.gameDirectory.toPath()),
                server == null ? null : real(server.getWorldPath(LevelResource.ROOT)), schematics());
        }

        private static Path real(Path path) {
            try {
                return path.toRealPath();
            } catch (IOException error) {
                return path.toAbsolutePath().normalize();
            }
        }

        private static Path schematics() {
            try {
                return Files.createDirectories(DataManager.getSchematicsBaseDirectory()).toRealPath();
            } catch (Exception error) {
                return null;
            }
        }

        String prompt() {
            var text = new StringBuilder("Readable folders (read-only):\n")
                .append("- Minecraft instance: ").append(instance).append(" (mods, config, logs, saves, schematics)\n");
            if (save != null) text.append("- Current world save: ").append(save)
                .append(" (Minecraft saves periodically, so files on disk can lag behind live world state)\n");
            if (library != null) text.append("- Litematica library: ").append(library).append('\n');
            return text.toString();
        }

        private static void denyWrites(Set<String> deny, Path path) {
            String p = "/" + path;
            deny.add("Edit(" + p + ")");
            deny.add("Edit(" + p + "/**)");
            deny.add("Write(" + p + ")");
            deny.add("Write(" + p + "/**)");
        }

        List<String> claudeFlags(Path workspace) throws IOException {
            var dirs = new ArrayList<String>();
            var deny = new LinkedHashSet<String>();
            dirs.add(instance.toString());
            Path current = instance;
            while (current != null && Files.isDirectory(current)) {
                Path next = null;
                try (var children = Files.list(current)) {
                    for (var child : children.toList()) {
                        if (workspace.equals(child)) continue;
                        if (workspace.startsWith(child)) { next = child; continue; }
                        denyWrites(deny, child);
                    }
                }
                current = next;
            }
            denyWrites(deny, instance.resolve("options.txt"));
            if (workspace.getParent() != null) denyWrites(deny, workspace.getParent().resolve("settings.json"));
            if (library != null && !library.startsWith(instance)) {
                dirs.add(library.toString());
                denyWrites(deny, library);
            }
            var settings = Map.of("permissions", Map.of("additionalDirectories", dirs, "deny", List.copyOf(deny)));
            return List.of("--settings", Workspace.JSON.toJson(settings));
        }
    }

    static String instructions(Path workspace, Access access) {
        return """
            You are talking to a player through a small plain-text chat panel inside Minecraft Java %s.
            Workspace: %s (not a Git repository). Files here persist across dimensions and messages.
            %s
            A build is a TypeScript file. ./mcai compiles, draws, runs and tests builds in the real game, and ./mcai game reads the player's world and shows things in it. The player gets a build from ./mcai game save, which puts it in their Litematica library and previews it in their world when you reply.
            ./mcai --help and ./mcai game help list every command, and each takes --help.
            Players usually start with a rough idea. Only they know how big it can be, what they want to spend on it and how it should look. They are here to answer, and would rather shape a small first version with you than be handed a finished one.
            The player may move or change dimensions while you work. Each message includes the context JSON (also in context.json) captured when the player sent it.
            """.formatted(Workspace.minecraft(), workspace, access.prompt());
    }

    static String liveTurn(List<Message> earlier, String context, List<String> undoNotes, String question) {
        var text = new StringBuilder();
        if (earlier != null && !earlier.isEmpty()) {
            var recent = earlier.subList(Math.max(0, earlier.size() - 12), earlier.size()).stream()
                .filter(msg -> !msg.author().equals("Error")).toList();
            if (!recent.isEmpty()) {
                text.append("Earlier conversation:\n");
                for (var msg : recent) text.append(msg.author()).append(": ").append(msg.text()).append('\n');
                text.append('\n');
            }
        }
        text.append("Request context: ").append(context);
        if (undoNotes != null && !undoNotes.isEmpty()) {
            text.append("\nNote: ").append(String.join("; ", undoNotes));
        }
        return text.append("\n\n").append(question).toString();
    }
}
