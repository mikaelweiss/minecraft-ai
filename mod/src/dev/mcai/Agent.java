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

    static final String TOOLS = """
        Tools in this workspace (./mcai):
        - ./mcai build <file> [--out out]: compiles a build (.ts, .litematic, .schem, .nbt, .mcfunction), renders annotated.png, lints it, prints static hopper/redstone wiring, writes out/build.litematic, out/build.mask, out/build.nbt, out/build.mcfunction, and out/manifest.json, and lists the items the build needs next to how many are in containers the player has opened on this server. Cells a build never touches are shown as "keep whatever is there"; `carve` marks a cell that must be cleared.
        - ./mcai inspect <file> [--y N | --slice-x N | --slice-z N | --cutaway-y N | --focus path | --out out]: prints a slice or renders a focused view of any supported build or schematic file.
        - ./mcai api: prints the TypeScript build SDK reference and import path; b.include(file) starts a build from an existing .nbt (e.g. a capture's area.nbt), .litematic, or .schem, and later calls edit it.
        - ./mcai source [ClassName]: prints the decompiled Minecraft server source directory or matching Java file paths.
        - ./mcai experiment <Trial.java> [--build file] [--world snapshot]: runs a Java trial in an unthrottled TestWorld (no players or Fabric mods). --build provides input.nbt (e.g. area.nbt); --world runs a disposable copy of a snapshot at its original coordinates (its mcai.json records the captured area). ./mcai experiment --help prints the Java API.
        - ./mcai check spawn <file> [--time night|day|TICKS] [--dimension overworld|nether|end] [--world snapshot] [--json]: places a build or schematic in a TestWorld and reports positions where hostile mobs can spawn, using the game's spawn rules and light engine.
        - ./mcai check fluids <file> [--max-ticks 2000] [--pad 16] [--world snapshot] [--json]: places a build, runs ticks until water and lava settle, and reports fluid that flowed outside the build or reached containers or redstone.
        - ./mcai check layers <file> [--y N] [--ground] [--all] [--json]: reports, layer by layer from the bottom, groups of blocks a survival player cannot walk between using already-placed blocks, and the fewest temporary bridge blocks that connect them.
        - ./mcai check redstone <file> [--ticks 400] [--watch X,Y,Z[:X,Y,Z]] [--world snapshot] [--json]: places a build in a TestWorld, runs it for N ticks, and prints a collapsed tick-by-tick redstone and hopper timeline with per-component firing counts and periods.
        - ./mcai sim start | stop | status: runs a persistent headless Minecraft server (superflat, peaceful, RCON; Fabric+Carpet when cached) shared by all chats.
        - ./mcai sim place <file> --at X,Y,Z [--clear-pad 2]: clears the padded volume and places a build or schematic (with block entities and entities) at X,Y,Z.
        - ./mcai sim tick step N | sprint N | rate R | freeze | unfreeze | query: controls the server tick (sprint runs N ticks as fast as the machine allows).
        - ./mcai sim items --at X,Y,Z --size SX,SY,SZ [--pad 4]: reports item counts in containers, in entities, and loose inside or outside the volume.
        - ./mcai sim scan --at X,Y,Z --size SX,SY,SZ [--slices] [--render out.png] [--diff file]: reads the live blocks and entities back, optionally as slices, a rendered sheet, or a diff against a file.
        - ./mcai sim rcon "COMMAND" ... | bot spawn|kill [--at X,Y,Z] [--gamemode survival]: runs server commands (e.g. /give, /summon, /setblock, /data) or spawns a Carpet fake player.
        - ./mcai game help: prints the full live-game tool reference and JSON return shapes (also importable in TS from ./world).
        - ./mcai game status: returns live player position, facing, target block, dimension, time, mode, difficulty, build flags (mayBuild, canBuild), singleplayer/multiplayer, view/simulation distance, server info (brand, version, protocol, ip, name, motd, lan/realm), guide, highlights, schematics, and snapshot path.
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
        - ./mcai game mark NAME [X Y Z [DIMENSION]] [--note "TEXT"]: saves a named coordinate in guide.json (defaults to player position and dimension), with an optional short note shown on the guide card, such as what to do there.
        - ./mcai game guide [NAME]: shows the player a card above the hotbar with the mark's name, an arrow that turns toward it, distance, height difference and note (or which dimension it is in, while the player is in another one), or clears the guide when NAME is omitted.
        - ./mcai game highlight NAME X Y Z [X2 Y2 Z2] [COLOR] [LABEL] | highlight clear [NAME] | highlight: draws a named box around a block or region in the current dimension, visible through walls, with an optional floating label; removes one or all; or lists them. COLOR is a name or #RRGGBB. Saved in highlights.json and shown while this chat is selected.
        - ./mcai game schematics: lists loaded Litematica placements (with UUIDs, origins, rotations, locked/enabled state), loaded schematics, and saved plans.
        - ./mcai game library: lists relative .litematic paths in the Litematica schematics directory.
        - ./mcai game save [--new] NAME: saves out/build.litematic to <library>/Minecraft AI/<NAME>.litematic and writes out/saved.json. Requires --new when any placement, plan, or out/saved.json exists; rejects generic or duplicate names. When a reply finishes after save without a subsequent preview, update, hide, unload, or gallery, the mod loads a preview automatically.
        - ./mcai game update ID_OR_FILE: backs up the existing library schematic (and matching preview copies) into history/backups/, replaces them in place from out/build.litematic, and reloads all linked Litematica placements. Accepts a placement UUID or relative library path; recorded in history.json.
        - ./mcai game preview [X Y Z [ROTATION]]: loads out/build.litematic (matching out/saved.json) as a Litematica placement at rotated minimum corner X Y Z and clockwise rotation (0/90/180/270), or from out/placement.json ({"x":0,"y":64,"z":0,"rotation":0}), or auto-fitted near the request target; recorded in history.json. Reports how the build meets the world: how many columns rest on the ground or float, any that sit over a drop of 4+ blocks, and which existing blocks a survival player would dig out. move and rotate print the same report.
        - ./mcai game load FILE X Y Z [ROTATION]: loads a library schematic at origin X Y Z and clockwise rotation; recorded in history.json.
        - ./mcai game gallery FILE... | gallery pick N | gallery clear: loads workspace or library schematics side-by-side beside the player, keeps option N while unloading the rest, or clears the active gallery; recorded in history.json.
        - ./mcai game move ID DX DY DZ | rotate ID DEGREES | hide [ID] | show [ID] | unload [ID]: shifts by relative (DX, DY, DZ), rotates clockwise by a multiple of 90, disables, enables/restores, or removes an unlocked placement (ID defaults to this chat's latest preview for hide/show/unload); recorded in history.json.
        - ./mcai game history: lists this chat's reversible placement and schematic actions from history.json ({entries: [{id, time, action, subAction?, label, dimension?, undone, placementId?, name?}]}).
        - ./mcai game undo: reverses the latest not-yet-undone entry in history.json (unloads loaded previews/schematics, restores unloaded/gallery placements, reverts moves/rotations/visibility, or restores backed-up files from update and reloads linked placements). Returns {id, action, label, message}; refuses with an error if the target is missing, locked, or changed since.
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

    static String instructions(Path workspace, Access access) {
        return """
            You are talking to a player through an in-game plain-text chat panel in Minecraft Java %s.
            Workspace: %s (not a Git repository). Files here (including guide.json, conversation.json, and build files) persist across dimensions and messages.
            %s
            %s
            The player may move or change dimensions while you work. Each message includes the context JSON (also in context.json) captured when the player sent it.
            """.formatted(Workspace.minecraft(), workspace, access.prompt(), TOOLS);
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
