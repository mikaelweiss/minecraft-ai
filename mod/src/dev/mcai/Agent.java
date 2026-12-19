package dev.mcai;

import fi.dy.masa.litematica.data.DataManager;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;
import net.minecraft.client.Minecraft;
import net.minecraft.world.level.storage.LevelResource;

final class Agent {
    private static final int ERROR_LIMIT = 1500;

    enum Provider {
        CODEX("Codex", "codex"), CLAUDE("Claude Code", "claude"), AGY("Antigravity", "agy");
        final String label, command;

        Provider(String label, String command) {
            this.label = label;
            this.command = command;
        }
    }

    record Message(String author, String text) {}

    static final String TOOLS = """
        Tools in this workspace (./mcai):
        - ./mcai build <file> [--out out]: compiles a build (.ts, .litematic, .schem, .nbt, .mcfunction), renders annotated.png, lints it, and writes out/build.litematic, out/build.nbt, out/build.mcfunction, and out/manifest.json.
        - ./mcai inspect <file> [--y N | --slice-x N | --slice-z N | --cutaway-y N | --focus path | --out out]: prints a slice or renders a focused view of any supported build or schematic file.
        - ./mcai api: prints the TypeScript build SDK reference and import path.
        - ./mcai source [ClassName]: prints the decompiled Minecraft server source directory or matching Java file paths.
        - ./mcai experiment <Trial.java> [--build file] [--world snapshot]: runs a Java trial in an unthrottled TestWorld (no players or Fabric mods). --build provides input.nbt (e.g. area.nbt); --world runs a disposable copy of a snapshot at its original coordinates (its mcai.json records the captured area). ./mcai experiment --help prints the Java API.
        - ./mcai game help: prints the full live-game tool reference and JSON return shapes (also importable in TS from ./world).
        - ./mcai game status: returns live player position, facing, target block, dimension, time, mode, difficulty, build flags (mayBuild, canBuild), singleplayer/multiplayer, view/simulation distance, server info (brand, version, protocol, ip, name, motd, lan/realm), guide, schematics, and snapshot path.
        - ./mcai game block X Y Z: returns {pos, id, states} for a loaded block.
        - ./mcai game inventory player: returns the player's own inventory on any server (selectedSlot, hotbar, main, armor, offhand) with item id, count, remaining durability/maxDurability, and enchantments.
        - ./mcai game inventory X Y Z: returns item counts for a container block; reads live in single-player (refuses unopened loot containers), or returns the last remembered contents (block, positions, seenAt, ageSeconds, items) from when the player opened it in multiplayer.
        - ./mcai game containers [RADIUS]: lists remembered block containers opened by the player in the current dimension within RADIUS blocks (default 64), sorted nearest first, with per-container items/seenAt/ageSeconds and combined item totals.
        - ./mcai game find BLOCK_ID [OFFSET]: searches loaded chunks for non-air BLOCK_ID (512 matches per page).
        - ./mcai game region X Y Z X2 Y2 Z2 [OFFSET]: returns block counts and non-air blocks in a loaded inclusive box up to 262,144 positions (512 per page).
        - ./mcai game heightmap X Z WIDTH DEPTH [STEP]: returns WORLD_SURFACE Y grid (up to 65,536 samples; null where unloaded).
        - ./mcai game entities [RADIUS] [TYPE]: lists client-tracked entities within RADIUS blocks (default 32, max 512), optionally filtered by entity TYPE ID (up to 128 nearest with type, pos, customName/name, baby, health/maxHealth, villager profession/level/villagerType, and dropped item/count).
        - ./mcai game capture [RADIUS | X Y Z X2 Y2 Z2]: captures a loaded area (default radius 12, range 1-31, or box up to 262,144 positions) into area.nbt and capture.json.
        - ./mcai game snapshot [RADIUS | X Y Z X2 Y2 Z2]: flushes and copies the full single-player world save into copies/world-* with area.nbt, capture.json, snapshot.txt, and mcai.json. Pauses the game while flushing and copying; waits for in-chat confirmation unless bypass is enabled.
        - ./mcai game mark NAME [X Y Z [DIMENSION]]: saves a named coordinate in guide.json (defaults to player position and dimension).
        - ./mcai game guide [NAME]: displays a saved mark and live delta on the player's actionbar HUD, or clears the guide when NAME is omitted.
        - ./mcai game schematics: lists loaded Litematica placements (with UUIDs, origins, rotations, locked/enabled state), loaded schematics, and saved plans.
        - ./mcai game library: lists relative .litematic paths in the Litematica schematics directory.
        - ./mcai game save [--new] NAME: saves out/build.litematic to <library>/Minecraft AI/<NAME>.litematic and writes out/saved.json. Requires --new when any placement, plan, or out/saved.json exists; rejects generic or duplicate names. When a reply finishes after save without a subsequent preview, update, hide, or unload, the mod queues a preview automatically.
        - ./mcai game update ID_OR_FILE: replaces an existing library schematic (and matching preview copies) in place from out/build.litematic and reloads all linked Litematica placements. Accepts a placement UUID or relative library path; waits for in-chat confirmation unless bypass is enabled.
        - ./mcai game preview [X Y Z [ROTATION]]: loads out/build.litematic (matching out/saved.json) as a Litematica placement at rotated minimum corner X Y Z and clockwise rotation (0/90/180/270), or from out/placement.json ({"x":0,"y":64,"z":0,"rotation":0}), or auto-fitted near the request target. Waits for in-chat confirmation unless bypass is enabled.
        - ./mcai game load FILE X Y Z [ROTATION]: loads a library schematic at origin X Y Z and clockwise rotation. Waits for in-chat confirmation unless bypass is enabled.
        - ./mcai game move ID DX DY DZ | rotate ID DEGREES | hide [ID] | show [ID] | unload [ID]: shifts by relative (DX, DY, DZ), rotates clockwise by a multiple of 90, disables, enables/restores, or removes an unlocked placement (ID defaults to this chat's latest preview for hide/show/unload). Waits for in-chat confirmation unless bypass is enabled.
        - ./mcai game place: places real blocks for this chat's latest enabled preview into empty (air) loaded space. Requires canBuild (private single-player Creative) and in-chat confirmation unless bypass is enabled.
        """;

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

    static String instructions(Path workspace, Access access, boolean inlineTitle) {
        var text = new StringBuilder("""
            You are talking to a player through an in-game plain-text chat panel in Minecraft Java %s.
            Workspace: %s (not a Git repository). Files here (including guide.json, conversation.json, and build files) persist across dimensions and messages.
            """.formatted(Workspace.minecraft(), workspace));
        text.append(access.prompt());
        text.append('\n').append(TOOLS).append('\n');
        text.append("The player may move or change dimensions while you work. Each message includes the context JSON (also in context.json) captured when the player sent it.\n");
        if (inlineTitle) {
            text.append("""
                Up to the 12 most recent messages in this chat are included below; full history is in conversation.json.
                End your reply with a separate final line "Chat title: <short title>" (under 50 characters, max 72); the mod strips this line and uses it to name the chat.
                """);
        }
        return text.toString();
    }

    static String liveTurn(List<Message> earlier, String context, String question) {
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
        return text.append("Request context: ").append(context).append("\n\n").append(question).toString();
    }

    private static String prompt(Path workspace, List<Message> messages, String context, Access access) {
        var text = new StringBuilder(instructions(workspace, access, true));
        text.append("\nRequest context: ").append(context).append("\n\nConversation:\n");
        for (var msg : messages.subList(Math.max(0, messages.size() - 12), messages.size())) {
            if (msg.author().equals("Error")) continue;
            text.append(msg.author()).append(": ").append(msg.text()).append('\n');
        }
        return text.toString();
    }

    private volatile Process process;
    private volatile boolean cancelled;

    void stop() {
        cancelled = true;
        Process p = process;
        if (p == null) return;
        p.descendants().forEach(ProcessHandle::destroy);
        p.destroy();
    }

    String run(Path dir, Provider provider, Models.Choice choice, List<Message> messages, String context, Access access) throws Exception {
        Path workspace = dir.toRealPath();
        String prompt = prompt(workspace, messages, context, access);
        if (prompt.getBytes(StandardCharsets.UTF_8).length > 96 * 1024) {
            Workspace.write(dir.resolve(".mcai-request.txt"), prompt);
            prompt = "Read .mcai-request.txt in this workspace in full. It contains the Minecraft chat context and current player request. Answer the last player message.";
        }
        String executable = Cli.tool(provider.command);
        if (executable == null) throw new IOException("Cannot find " + provider.label + " in PATH.");
        Path answer = dir.resolve(".answer-" + UUID.randomUUID());
        var args = new ArrayList<>(List.of(executable));
        if (provider == Provider.CODEX) args.add("exec");
        args.addAll(choice.flags(provider));
        args.addAll(switch (provider) {
            case CODEX -> List.of("--skip-git-repo-check", "--sandbox", "workspace-write",
                "--output-last-message", answer.toString(), prompt);
            case CLAUDE -> {
                var flags = new ArrayList<>(List.of("--print", "--output-format", "text", "--permission-mode", "acceptEdits",
                    "--allowedTools", "Bash(./mcai:*)"));
                flags.addAll(access.claudeFlags(workspace));
                flags.addAll(List.of("--", prompt));
                yield flags;
            }
            case AGY -> List.of("--mode", "auto", "--sandbox", "--output-format", "text", "--print", prompt);
        });
        var builder = Cli.command(args).directory(dir.toFile());
        if (cancelled) throw new InterruptedException();
        process = builder.start();
        process.getOutputStream().close();
        if (cancelled) stop();
        var errors = new StringBuilder();
        Thread reader = Thread.startVirtualThread(() -> collect(process.getErrorStream(), errors, ERROR_LIMIT));
        var output = new StringBuilder();
        collect(process.getInputStream(), output, 16000);
        int exit = process.waitFor();
        reader.join();
        if (cancelled) throw new InterruptedException();
        String result = output.toString().strip();
        if (provider == Provider.CODEX && Files.isRegularFile(answer, LinkOption.NOFOLLOW_LINKS)) {
            result = Files.readString(answer).strip();
            Files.delete(answer);
        }
        if (exit != 0 || result.isEmpty()) {
            String message = provider.label + " exited with code " + exit + (exit == 0 ? " without a reply." : ".");
            String detail = (errors.toString().strip() + "\n" + output.toString().strip()).strip();
            if (detail.isEmpty()) detail = result;
            if (detail.length() > ERROR_LIMIT) detail = detail.substring(detail.length() - ERROR_LIMIT);
            throw new IOException(detail.isEmpty() ? message : message + "\n" + detail);
        }
        return result;
    }

    private static void collect(InputStream stream, StringBuilder result, int limit) {
        try (var reader = new InputStreamReader(stream, StandardCharsets.UTF_8)) {
            char[] buffer = new char[4096];
            for (int n; (n = reader.read(buffer)) != -1;) {
                result.append(buffer, 0, n);
                if (result.length() > limit) result.delete(0, result.length() - limit);
            }
        } catch (IOException ignored) {}
    }
}
