package dev.mcai;

import fi.dy.masa.litematica.data.DataManager;
import fi.dy.masa.litematica.data.SchematicHolder;
import fi.dy.masa.litematica.schematic.placement.SchematicPlacement;
import java.io.IOException;
import java.nio.file.*;
import java.util.*;
import net.minecraft.core.BlockPos;
import net.minecraft.world.level.block.Rotation;

final class Placements {
    record Plan(UUID id, String name, String dimension, int[] anchor, Preview.Pose pose, boolean hidden, boolean disabled) {
        Plan enabled(boolean enabled) { return new Plan(id, name, dimension, anchor, pose, hidden, !enabled); }
        BlockPos target() { return new BlockPos(anchor[0], anchor[1], anchor[2]); }
        Plan update(Preview.Pose p, boolean hide) { return new Plan(id, name, dimension, anchor, p, hide, disabled); }
    }
    final Map<UUID, Plan> plans = new LinkedHashMap<>();
    final LinkedHashMap<UUID, Preview> shown = new LinkedHashMap<>();
    private final Path root;
    private long retryAt;

    Placements(Path dir) { root = dir.resolve("placements"); }
    Path file(UUID id) { return root.resolve(id + ".litematic"); }

    void load(boolean dormant) throws IOException {
        var path = root.resolve("plans.json");
        if (!Files.exists(path)) return;
        boolean missing = false;
        for (var plan : Workspace.JSON.fromJson(Files.readString(path), Plan[].class)) {
            if (plan.hidden && Files.notExists(file(plan.id))) missing = true;
            else plans.put(plan.id, dormant ? plan.update(plan.pose, true) : plan);
        }
        if (missing) persist();
    }

    void persist() throws IOException {
        if (Files.isDirectory(root)) Workspace.write(root.resolve("plans.json"), Workspace.JSON.toJson(plans.values()));
    }

    private void save(Plan plan) throws IOException {
        plans.put(plan.id, plan);
        persist();
    }

    Preview latest() { return shown.isEmpty() ? null : shown.lastEntry().getValue(); }

    static List<SchematicPlacement> loaded() {
        return DataManager.getSchematicPlacementManager().getAllSchematicsPlacements();
    }

    static List<Object> list() {
        var result = new ArrayList<Object>();
        for (var p : loaded()) result.add(Map.of("id", p.getHashId(), "name", p.getName(), "origin", Area.xyz(p.getOrigin()),
            "rotation", p.getRotation().ordinal()*90, "mirror", p.getMirror().toString(), "locked", p.isLocked(),
            "enabled", p.isEnabled(), "update", "./mcai game update " + p.getHashId(), "regions", p.getSchematic().getSubRegionCount()));
        return result;
    }

    void remember() throws IOException {
        for (var it = shown.entrySet().iterator(); it.hasNext();) {
            var item = it.next();
            var plan = plans.get(item.getKey());
            var pose = item.getValue().pose();
            if (!loaded().contains(item.getValue().placement)) {
                save(plan.update(pose, true));
                it.remove();
            } else {
                boolean enabled = item.getValue().placement.isEnabled();
                if (!pose.equals(plan.pose) || plan.disabled == enabled)
                    save(plan.update(pose, false).enabled(enabled));
            }
        }
    }

    void suspend() {
        for (var item : shown.entrySet()) {
            var plan = plans.get(item.getKey());
            try { save(plan.update(item.getValue().pose(), false).enabled(item.getValue().placement.isEnabled())); }
            catch (IOException e) { System.err.println("Minecraft AI: " + e); }
            item.getValue().hide();
        }
        shown.clear();
        retryAt = 0;
    }

    void hide(UUID id) throws IOException {
        var current = shown.remove(id);
        var plan = plans.get(id);
        save(plan.update(current == null ? plan.pose : current.pose(), true));
        if (current != null) current.hide();
    }

    static Preview.Pose pose(Path dir, List<String> args) throws IOException {
        if (!args.isEmpty()) return Preview.Pose.at(WorldQuery.pos(args,0), args.size() > 3 ? Integer.parseInt(args.get(3)) : 0);
        var location = dir.resolve("out/placement.json");
        return Files.isRegularFile(location, LinkOption.NOFOLLOW_LINKS)
            ? Workspace.JSON.fromJson(Files.readString(location), Preview.Pose.class) : null;
    }

    UUID submit(Path dir, String name, String dimension, BlockPos target, Preview.Pose pose) throws IOException {
        Path build = dir.resolve("out/build.litematic");
        if (!Files.isRegularFile(build, LinkOption.NOFOLLOW_LINKS)) throw new IOException("No schematic yet.");
        if (pose != null) pose = Preview.Pose.at(pose.pos(), rotation(pose.rotation()).ordinal()*90);
        Files.createDirectories(root);
        UUID id = UUID.randomUUID();
        Files.copy(build, file(id));
        save(new Plan(id, name, dimension, Area.xyz(target), pose, false, false));
        retryAt = 0;
        return id;
    }

    private static Rotation rotation(int degrees) {
        if (degrees % 90 != 0) throw new IllegalArgumentException("Use multiples of 90 degrees");
        return Rotation.values()[Math.floorMod(degrees, 360)/90];
    }

    String restore(Session s) throws IOException {
        if (s.mc.level == null || s.mc.player == null || System.nanoTime() < retryAt) return null;
        String dimension = Area.dimension(s.mc);
        var level = s.mc.level;
        String result = null;
        for (var plan : List.copyOf(plans.values())) {
            if (!plan.dimension.equals(dimension) || plan.hidden || shown.containsKey(plan.id)) continue;
            var anchor = plan.pose == null ? plan.target() : plan.pose.pos();
            if (!level.hasChunkAt(anchor)) continue;
            try {
                var preview = new Preview();
                result = preview.show(level, file(plan.id), plan.target(), plan.pose, plan.id, plan.name);
                if (plan.disabled) preview.placement.setEnabled(false);
                shown.put(plan.id, preview);
                save(plan.update(preview.pose(), false));
            } catch (IOException ex) {
                retryAt = System.nanoTime() + 2_000_000_000L;
                if (ex.getMessage().startsWith("No fit")) continue;
                throw ex;
            }
        }
        return result;
    }

    static Path libraryFile(String name) throws IOException {
        Path root = DataManager.getSchematicsBaseDirectory().toRealPath();
        Path file = root.resolve(name).toRealPath();
        if (!file.startsWith(root) || !file.toString().endsWith(".litematic")) throw new IOException("Choose a library schematic");
        return file;
    }

    static Object manage(Session s, String action, List<String> args) throws IOException {
        if (action.equals("schematics")) {
            var files = SchematicHolder.getInstance().getAllSchematics().stream().map(schematic ->
                Map.of("name", Objects.toString(schematic.getMetadata().getName(), ""),
                    "file", schematic.getFile() == null ? "" : schematic.getFile().getFileName().toString(),
                    "placements", loaded().stream().filter(p -> p.getSchematic() == schematic)
                        .map(SchematicPlacement::getHashId).toList())).toList();
            var saved = s.book.sessions.values().stream().filter(owner -> owner.ready)
                .flatMap(owner -> owner.placements.plans.values().stream()).toList();
            return Map.of("loaded", list(), "schematics", files, "saved", saved);
        }
        if (action.equals("library")) {
            Path root = DataManager.getSchematicsBaseDirectory();
            try (var stream = Files.walk(root)) {
                return stream.filter(p -> p.toString().endsWith(".litematic")).map(root::relativize).map(Path::toString).sorted().toList();
            }
        }
        if (action.equals("load")) {
            Path file = libraryFile(args.getFirst());
            var schematic = SchematicHolder.getInstance().getOrLoad(file);
            if (schematic == null) throw new IOException("Cannot read schematic");
            var placement = SchematicPlacement.createFor(schematic, WorldQuery.pos(args,1), file.getFileName().toString(), true, true);
            if (args.size() > 4) placement.setRotation(rotation(Integer.parseInt(args.get(4))), null);
            DataManager.getSchematicPlacementManager().addSchematicPlacement(placement, true);
            return placement.getHashId();
        }
        if (args.isEmpty() && s.placements.latest() == null) throw new IOException("No preview here");
        var id = args.isEmpty() ? s.placements.latest().placement.getHashId() : UUID.fromString(args.getFirst());
        var p = loaded().stream().filter(item -> item.getHashId().equals(id)).findFirst().orElse(null);
        if (p != null && p.isLocked()) throw new IOException("This placement is locked in Litematica");
        for (var owner : s.book.sessions.values()) {
            if (!owner.ready) continue;
            var plan = owner.placements.plans.get(id);
            if (plan == null) continue;
            if (action.equals("unload")) {
                owner.placements.hide(id);
                return "Unloaded " + id;
            }
            if (action.equals("show") && p == null) {
                owner.placements.save(plan.update(plan.pose, false).enabled(true));
                return Objects.requireNonNullElse(owner.placements.restore(owner), "Already visible or waiting for chunks");
            }
        }
        if (p == null) throw new IOException("Unknown placement. Run game schematics.");
        switch (action) {
            case "move" -> {
                BlockPos dest = p.getOrigin().offset(WorldQuery.pos(args,1));
                p.setOrigin(dest, null);
                if (!dest.equals(p.getOrigin())) throw new IOException("Placement coordinates locked");
            }
            case "rotate" -> p.setRotation(rotation(p.getRotation().ordinal()*90 + Integer.parseInt(args.get(1))), null);
            case "hide", "show" -> {
                p.setEnabled(action.equals("show"));
                for (var owner : s.book.sessions.values()) if (owner.placements.shown.containsKey(id))
                    owner.placements.remember();
            }
            case "unload" -> {
                var manager = DataManager.getSchematicPlacementManager();
                if (!manager.removeSchematicPlacement(p)) throw new IOException("Cannot remove placement");
                if (manager.getAllPlacementsOfSchematic(p.getSchematic()).isEmpty())
                    SchematicHolder.getInstance().removeSchematic(p.getSchematic());
            }
            default -> throw new IOException("Unknown placement command");
        }
        return "Updated " + id;
    }
}
