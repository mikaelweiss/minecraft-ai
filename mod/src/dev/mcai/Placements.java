package dev.mcai;

import fi.dy.masa.litematica.data.DataManager;
import fi.dy.masa.litematica.data.SchematicHolder;
import fi.dy.masa.litematica.schematic.LitematicaSchematic;
import fi.dy.masa.litematica.schematic.placement.SchematicPlacement;
import java.io.IOException;
import java.nio.file.*;
import java.util.*;
import net.minecraft.core.BlockPos;
import net.minecraft.core.Direction;
import net.minecraft.world.level.block.Mirror;
import net.minecraft.world.level.block.Rotation;

final class Placements {
    record Plan(UUID id, String name, String dimension, int[] anchor, Preview.Pose pose, boolean hidden, boolean disabled) {
        Plan enabled(boolean enabled) { return new Plan(id, name, dimension, anchor, pose, hidden, !enabled); }
        BlockPos target() { return new BlockPos(anchor[0], anchor[1], anchor[2]); }
        Plan update(Preview.Pose p, boolean hide) { return new Plan(id, name, dimension, anchor, p, hide, disabled); }
    }
    private static final int GALLERY_OFFSET = 4, GALLERY_GAP = 4;
    record GalleryItem(int option, UUID id, String name, String file) {}
    private record GalleryEntry(GalleryItem item, SchematicPlacement placement) {}
    private record SchematicSource(Path file, boolean library) {}
    private record Bounds(BlockPos min, BlockPos size) {}
    private record Candidate(String arg, SchematicSource source, LitematicaSchematic loaded, Bounds bounds, String label) {}
    final Map<UUID, Plan> plans = new LinkedHashMap<>();
    final LinkedHashMap<UUID, Preview> shown = new LinkedHashMap<>();
    final List<GalleryItem> gallery = new ArrayList<>();
    private final Path root;
    private long retryAt;

    Placements(Path dir) { root = dir.resolve("placements"); }
    Path file(UUID id) { return root.resolve(id + ".litematic"); }

    void load(boolean dormant) throws IOException {
        var path = root.resolve("plans.json");
        if (Files.exists(path)) {
            boolean missing = false;
            for (var plan : Workspace.JSON.fromJson(Files.readString(path), Plan[].class)) {
                if (plan.hidden && Files.notExists(file(plan.id))) missing = true;
                else plans.put(plan.id, dormant ? plan.update(plan.pose, true) : plan);
            }
            if (missing) persist();
        }
        var galleryPath = root.resolve("gallery.json");
        if (Files.exists(galleryPath)) {
            var items = Workspace.JSON.fromJson(Files.readString(galleryPath), GalleryItem[].class);
            if (items != null) for (var item : items) if (item != null && item.id != null) gallery.add(item);
        }
    }

    private void persistGallery() throws IOException {
        var path = root.resolve("gallery.json");
        if (gallery.isEmpty()) {
            Files.deleteIfExists(path);
            return;
        }
        Files.createDirectories(root);
        Workspace.write(path, Workspace.JSON.toJson(gallery));
    }

    void persist() throws IOException {
        if (Files.isDirectory(root)) Workspace.write(root.resolve("plans.json"), Workspace.JSON.toJson(plans.values()));
    }

    private void save(Plan plan) throws IOException {
        plans.put(plan.id, plan);
        persist();
    }

    void savePlan(Plan plan) throws IOException {
        save(plan);
    }

    void restoreGalleryItems(List<GalleryItem> items) throws IOException {
        gallery.clear();
        if (items != null) gallery.addAll(items);
        persistGallery();
    }

    Preview latest() { return shown.isEmpty() ? null : shown.lastEntry().getValue(); }

    static List<SchematicPlacement> loaded() {
        return DataManager.getSchematicPlacementManager().getAllSchematicsPlacements();
    }

    static SchematicPlacement find(UUID id) {
        return loaded().stream().filter(item -> item.getHashId().equals(id)).findFirst().orElse(null);
    }

    static SchematicPlacement place(LitematicaSchematic schematic, BlockPos origin, String name, Rotation turn, boolean printMessages) {
        var placement = SchematicPlacement.createFor(schematic, origin, name, true, true);
        if (turn != Rotation.NONE) placement.setRotation(turn, null);
        DataManager.getSchematicPlacementManager().addSchematicPlacement(placement, printMessages);
        LeaveAloneMask.sync();
        return placement;
    }

    static void remove(SchematicPlacement p) throws IOException {
        FinishedPreview.restore(net.minecraft.client.Minecraft.getInstance(), "Preview ended (placement unloaded)");
        var manager = DataManager.getSchematicPlacementManager();
        if (!manager.removeSchematicPlacement(p)) throw new IOException("Cannot remove placement");
        if (manager.getAllPlacementsOfSchematic(p.getSchematic()).isEmpty())
            SchematicHolder.getInstance().removeSchematic(p.getSchematic());
        LeaveAloneMask.sync();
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
        LeaveAloneMask.copySidecar(build, file(id));
        save(new Plan(id, name, dimension, Area.xyz(target), pose, false, false));
        retryAt = 0;
        return id;
    }

    static Rotation rotation(int degrees) {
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

    private static Path confined(Path root, String ref) throws IOException {
        try {
            Path base = root.toRealPath();
            Path candidate = base.resolve(ref);
            if (!Files.exists(candidate)) return null;
            Path file = candidate.toRealPath();
            return file.startsWith(base) && Files.isRegularFile(file, LinkOption.NOFOLLOW_LINKS)
                && file.toString().endsWith(Library.EXT) ? file : null;
        } catch (InvalidPathException ex) {
            return null;
        }
    }

    static Path libraryFile(String name) throws IOException {
        Path lib = DataManager.getSchematicsBaseDirectory();
        Path file = Files.isDirectory(lib) ? confined(lib, name) : null;
        if (file == null) throw new IOException("Choose a library schematic");
        return file;
    }

    private static SchematicSource schematicSource(Path workspace, String name) throws IOException {
        if (name == null || name.isBlank()) throw new IOException("Specify a schematic file");
        Path local = confined(workspace, name);
        if (local != null) return new SchematicSource(local, false);
        Path lib = DataManager.getSchematicsBaseDirectory();
        Path saved = Files.isDirectory(lib) ? confined(lib, name) : null;
        if (saved != null) return new SchematicSource(saved, true);
        throw new IOException("Schematic not found in workspace or library: " + name);
    }

    private static Bounds bounds(LitematicaSchematic schematic) throws IOException {
        var areas = schematic.getAreaPositions();
        if (areas == null || areas.isEmpty()) throw new IOException("Schematic has no regions");
        int minX = Integer.MAX_VALUE, minY = Integer.MAX_VALUE, minZ = Integer.MAX_VALUE;
        int maxX = Integer.MIN_VALUE, maxY = Integer.MIN_VALUE, maxZ = Integer.MIN_VALUE;
        for (String region : areas.keySet()) {
            var container = schematic.getSubRegionContainer(region);
            var pos = schematic.getSubRegionPosition(region);
            var areaSize = schematic.getAreaSize(region);
            if (container == null || pos == null || areaSize == null) continue;
            var cSize = container.getSize();
            if (cSize.getX() <= 0 || cSize.getY() <= 0 || cSize.getZ() <= 0) continue;
            int x0 = pos.getX() + Math.min(0, areaSize.getX() + 1);
            int y0 = pos.getY() + Math.min(0, areaSize.getY() + 1);
            int z0 = pos.getZ() + Math.min(0, areaSize.getZ() + 1);
            minX = Math.min(minX, x0);
            minY = Math.min(minY, y0);
            minZ = Math.min(minZ, z0);
            maxX = Math.max(maxX, x0 + cSize.getX());
            maxY = Math.max(maxY, y0 + cSize.getY());
            maxZ = Math.max(maxZ, z0 + cSize.getZ());
        }
        if (minX == Integer.MAX_VALUE) throw new IOException("Schematic has no valid regions");
        return new Bounds(new BlockPos(minX, minY, minZ), new BlockPos(maxX - minX, maxY - minY, maxZ - minZ));
    }

    private static String optionName(Path file, LitematicaSchematic schematic) {
        String stem = file.getFileName().toString();
        if (stem.endsWith(Library.EXT)) stem = stem.substring(0, stem.length() - Library.EXT.length());
        String meta = schematic.getMetadata() == null ? null : schematic.getMetadata().getName();
        if (meta != null) meta = meta.strip();
        if (meta != null && !meta.isBlank() && !meta.matches("(?i)(build|main|mcai_build|schematic|unnamed|untitled)"))
            return meta;
        if (!stem.matches("(?i)(build|main)") || file.getParent() == null) return stem;
        Path parent = file.getParent().getFileName();
        return parent == null || parent.toString().equalsIgnoreCase("out") ? stem : parent.toString();
    }

    private static List<GalleryEntry> galleryLoaded(Session s) {
        var active = new ArrayList<GalleryEntry>();
        for (var item : s.placements.gallery) {
            var p = find(item.id);
            if (p != null) active.add(new GalleryEntry(item, p));
        }
        return active;
    }

    private static int parseOption(String value) throws IOException {
        try {
            int n = Integer.parseInt(value);
            if (n < 1) throw new IOException("Option number must be a positive integer");
            return n;
        } catch (NumberFormatException ex) {
            throw new IOException("Option number must be a positive integer");
        }
    }

    private static LitematicaSchematic findHeld(Path file) throws IOException {
        for (var loaded : SchematicHolder.getInstance().getAllSchematics()) {
            var src = loaded.getFile();
            if (src != null && Files.exists(src) && Files.isSameFile(src, file)) return loaded;
        }
        return null;
    }

    private static LitematicaSchematic loadForRestore(Path file, List<LitematicaSchematic> addedSchematics) throws IOException {
        if (!Files.isRegularFile(file, LinkOption.NOFOLLOW_LINKS))
            throw new IOException("Schematic file no longer exists: " + file.getFileName());
        var held = findHeld(file);
        if (held != null) return held;
        var loaded = LitematicaSchematic.createFromFile(file.getParent(), file.getFileName().toString());
        if (loaded == null) throw new IOException("Cannot read schematic: " + file.getFileName());
        SchematicHolder.getInstance().addSchematic(loaded, true);
        addedSchematics.add(loaded);
        return loaded;
    }

    static void restoreSnapshots(List<ActionHistory.PlacementSnap> snaps) throws IOException {
        var created = new ArrayList<SchematicPlacement>(snaps.size());
        var addedSchematics = new ArrayList<LitematicaSchematic>(snaps.size());
        try {
            for (int i = 0; i < snaps.size(); i++) {
                var snap = snaps.get(i);
                var schematic = loadForRestore(Path.of(snap.file()), addedSchematics);
                BlockPos origin = new BlockPos(snap.origin()[0], snap.origin()[1], snap.origin()[2]);
                UUID id = UUID.fromString(snap.id());
                var placement = SchematicPlacement.createFor(schematic, origin, snap.name(), snap.enabled(), true, id);
                placement.setShouldBeSaved(snap.shouldBeSaved());
                Rotation turn = rotation(snap.rotation());
                if (turn != Rotation.NONE) placement.setRotation(turn, null);
                Mirror mirror = snap.mirror() != null ? Mirror.valueOf(snap.mirror()) : Mirror.NONE;
                if (mirror != Mirror.NONE) placement.setMirror(mirror, null);
                placement.setEnabled(snap.enabled());
                DataManager.getSchematicPlacementManager().addSchematicPlacement(placement, i == 0);
                created.add(placement);
            }
        } catch (IOException | RuntimeException ex) {
            for (var p : created) {
                try { remove(p); } catch (IOException ignored) {}
            }
            var manager = DataManager.getSchematicPlacementManager();
            for (var sc : addedSchematics)
                if (manager.getAllPlacementsOfSchematic(sc).isEmpty()) SchematicHolder.getInstance().removeSchematic(sc);
            throw ex;
        }
    }

    private static int axisMin(int base, Direction dir, int offset, int span) {
        return dir.getAxisDirection() == Direction.AxisDirection.POSITIVE
            ? base + offset
            : base - offset - span + 1;
    }

    private static Object gallery(Session s, List<String> args, String dimension, boolean record) throws IOException {
        if (args.isEmpty()) throw new IOException("Usage: gallery FILE... | gallery pick N | gallery clear");
        String first = args.getFirst();
        if (first.equals("clear")) {
            if (args.size() != 1) throw new IOException("Usage: gallery clear");
            var active = galleryLoaded(s);
            if (active.isEmpty()) {
                s.placements.gallery.clear();
                s.placements.persistGallery();
                throw new IOException("No active gallery");
            }
            for (var e : active)
                if (e.placement.isLocked()) throw new IOException(e.item.name + " is locked in Litematica");
            String entryId = record ? UUID.randomUUID().toString() : null;
            var removed = record ? new ArrayList<ActionHistory.PlacementSnap>(active.size()) : List.<ActionHistory.PlacementSnap>of();
            var prevGallery = record ? List.copyOf(s.placements.gallery) : List.<GalleryItem>of();
            if (record) {
                for (int i = 0; i < active.size(); i++) {
                    removed.add(s.actionHistory.snapshot(active.get(i).placement, entryId, i));
                }
            }
            var unloaded = new ArrayList<UUID>();
            for (var e : active) {
                remove(e.placement);
                unloaded.add(e.placement.getHashId());
            }
            s.placements.gallery.clear();
            s.placements.persistGallery();
            if (record) s.actionHistory.recordGalleryClear(entryId, dimension, removed, prevGallery);
            return Map.of("unloaded", unloaded);
        }
        if (first.equals("pick")) {
            if (args.size() != 2) throw new IOException("Usage: gallery pick N");
            int n = parseOption(args.get(1));
            var target = s.placements.gallery.stream().filter(item -> item.option == n).findFirst().orElse(null);
            if (target == null) throw new IOException(s.placements.gallery.isEmpty() ? "No active gallery" : "Unknown gallery option " + n);
            var kept = find(target.id);
            if (kept == null) throw new IOException(target.name + " is no longer loaded");
            var others = new ArrayList<GalleryEntry>();
            for (var e : galleryLoaded(s)) {
                if (e.item.option == n) continue;
                if (e.placement.isLocked()) throw new IOException(e.item.name + " is locked in Litematica");
                others.add(e);
            }
            String entryId = record ? UUID.randomUUID().toString() : null;
            var removed = record ? new ArrayList<ActionHistory.PlacementSnap>(others.size()) : List.<ActionHistory.PlacementSnap>of();
            var prevGallery = record ? List.copyOf(s.placements.gallery) : List.<GalleryItem>of();
            if (record) {
                for (int i = 0; i < others.size(); i++) {
                    removed.add(s.actionHistory.snapshot(others.get(i).placement, entryId, i));
                }
            }
            var unloaded = new ArrayList<UUID>();
            for (var e : others) {
                remove(e.placement);
                unloaded.add(e.placement.getHashId());
            }
            s.placements.gallery.clear();
            s.placements.persistGallery();
            String keptName = Objects.toString(kept.getName(), target.name);
            if (record) s.actionHistory.recordGalleryPick(entryId, dimension, kept.getHashId(), keptName, removed, prevGallery);
            return Map.of(
                "kept", Map.of("option", target.option, "id", kept.getHashId(),
                    "name", keptName, "origin", Area.xyz(kept.getOrigin())),
                "unloaded", unloaded);
        }
        return loadGallery(s, args, dimension, record);
    }

    private static Object loadGallery(Session s, List<String> args, String dimension, boolean record) throws IOException {
        if (s.mc.player == null || s.mc.level == null) throw new IOException("World not loaded");
        var candidates = new ArrayList<Candidate>(args.size());
        for (int i = 0; i < args.size(); i++) {
            String arg = args.get(i);
            var source = schematicSource(s.dir, arg);
            var loaded = LitematicaSchematic.createFromFile(source.file.getParent(), source.file.getFileName().toString());
            if (loaded == null) throw new IOException("Cannot read schematic: " + arg);
            var b = bounds(loaded);
            String label = "Option " + (i + 1) + ": " + optionName(source.file, loaded);
            candidates.add(new Candidate(arg, source, loaded, b, label));
        }
        var previous = galleryLoaded(s);
        for (var e : previous)
            if (e.placement.isLocked()) throw new IOException(e.item.name + " is locked in Litematica");
        String entryId = record ? UUID.randomUUID().toString() : null;
        var removedSnaps = record ? new ArrayList<ActionHistory.PlacementSnap>(previous.size()) : List.<ActionHistory.PlacementSnap>of();
        var prevGallery = record ? List.copyOf(s.placements.gallery) : List.<GalleryItem>of();
        if (record) {
            for (int i = 0; i < previous.size(); i++) {
                removedSnaps.add(s.actionHistory.snapshot(previous.get(i).placement, entryId, i));
            }
        }
        for (var e : previous) remove(e.placement);
        s.placements.gallery.clear();

        BlockPos player = s.mc.player.blockPosition();
        Direction forward = s.mc.player.getDirection();
        Direction right = forward.getClockWise();
        boolean rowX = right.getAxis() == Direction.Axis.X;
        int minY = s.mc.level.getMinY();
        int maxY = s.mc.level.getMaxY();
        int totalRow = GALLERY_GAP * (candidates.size() - 1);
        for (var c : candidates) totalRow += rowX ? c.bounds.size.getX() : c.bounds.size.getZ();
        int cursor = -totalRow / 2;

        var created = new ArrayList<SchematicPlacement>(candidates.size());
        var addedSchematics = new ArrayList<LitematicaSchematic>(candidates.size());
        var addedSnaps = new ArrayList<ActionHistory.PlacementSnap>(candidates.size());
        var options = new ArrayList<Object>(candidates.size());
        try {
            for (int i = 0; i < candidates.size(); i++) {
                var c = candidates.get(i);
                LitematicaSchematic schematic = c.source.library ? findHeld(c.source.file) : null;
                Bounds b = c.bounds;
                if (schematic == null) {
                    schematic = c.loaded;
                    SchematicHolder.getInstance().addSchematic(schematic, true);
                    addedSchematics.add(schematic);
                } else {
                    b = bounds(schematic);
                }
                BlockPos size = b.size;
                int x = rowX ? axisMin(player.getX(), right, cursor, size.getX())
                    : axisMin(player.getX(), forward, GALLERY_OFFSET, size.getX());
                int z = rowX ? axisMin(player.getZ(), forward, GALLERY_OFFSET, size.getZ())
                    : axisMin(player.getZ(), right, cursor, size.getZ());
                int y = Math.clamp(player.getY(), minY, Math.max(minY, maxY - size.getY() + 1));
                BlockPos minCorner = new BlockPos(x, y, z);
                BlockPos origin = minCorner.subtract(b.min);
                var placement = place(schematic, origin, c.label, Rotation.NONE, i == 0);
                created.add(placement);
                addedSnaps.add(new ActionHistory.PlacementSnap(
                    placement.getHashId().toString(),
                    c.label,
                    c.source.file.toString(),
                    Area.xyz(origin),
                    0,
                    Mirror.NONE.name(),
                    true,
                    placement.shouldBeSaved()
                ));
                int option = i + 1;
                s.placements.gallery.add(new GalleryItem(option, placement.getHashId(), c.label, c.arg));
                options.add(Map.of(
                    "option", option,
                    "id", placement.getHashId(),
                    "name", c.label,
                    "file", c.arg,
                    "origin", Area.xyz(origin),
                    "min", Area.xyz(minCorner),
                    "size", Area.xyz(size)));
                cursor += (rowX ? size.getX() : size.getZ()) + GALLERY_GAP;
            }
            s.placements.persistGallery();
            if (record) s.actionHistory.recordGalleryLoad(entryId, dimension, addedSnaps, removedSnaps, prevGallery);
        } catch (IOException | RuntimeException ex) {
            for (var p : created) {
                try { remove(p); } catch (IOException ignored) {}
            }
            var manager = DataManager.getSchematicPlacementManager();
            for (var sc : addedSchematics)
                if (manager.getAllPlacementsOfSchematic(sc).isEmpty()) SchematicHolder.getInstance().removeSchematic(sc);
            s.placements.gallery.clear();
            try { s.placements.persistGallery(); } catch (IOException ignored) {}
            throw ex;
        }
        return Map.of("direction", right.getName(), "gap", GALLERY_GAP, "options", options);
    }

    static Object manage(Session s, String action, List<String> args) throws IOException {
        return manage(s, action, args, Area.dimension(s.mc), false);
    }

    static Object manage(Session s, String action, List<String> args, String dimension) throws IOException {
        return manage(s, action, args, dimension, true);
    }

    private static Object manage(Session s, String action, List<String> args, String dimension, boolean record) throws IOException {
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
            if (args.size() < 4) throw new IOException("Usage: load FILE X Y Z [ROTATION]");
            Path file = libraryFile(args.getFirst());
            var schematic = SchematicHolder.getInstance().getOrLoad(file);
            if (schematic == null) throw new IOException("Cannot read schematic");
            BlockPos origin = WorldQuery.pos(args, 1);
            var turn = args.size() > 4 ? rotation(Integer.parseInt(args.get(4))) : Rotation.NONE;
            String name = file.getFileName().toString();
            var placed = place(schematic, origin, name, turn, true);
            if (record) s.actionHistory.recordLoad(placed.getHashId(), name, file, dimension, Area.xyz(origin), turn.ordinal() * 90);
            return placed.getHashId();
        }
        if (action.equals("gallery")) return gallery(s, args, dimension, record);
        if (action.equals("move") && args.size() < 4) throw new IOException("Usage: move ID DX DY DZ");
        if (action.equals("rotate") && args.size() < 2) throw new IOException("Usage: rotate ID DEGREES");
        if (args.isEmpty() && s.placements.latest() == null) throw new IOException("No preview here");
        var id = args.isEmpty() ? s.placements.latest().placement.getHashId() : UUID.fromString(args.getFirst());
        var p = find(id);
        if (p != null && p.isLocked()) throw new IOException("This placement is locked in Litematica");
        for (var owner : s.book.sessions.values()) {
            if (!owner.ready) continue;
            var plan = owner.placements.plans.get(id);
            if (plan == null) continue;
            if (action.equals("unload")) {
                if (p == null && plan.hidden()) throw new IOException("Placement is already unloaded");
                var current = owner.placements.shown.get(id);
                boolean prevEnabled = p != null ? p.isEnabled() : !plan.disabled();
                Preview.Pose prevPose = current != null ? current.pose() : plan.pose();
                owner.placements.hide(id);
                if (record) {
                    s.actionHistory.recordUnloadPlan(id, owner.chat.id(), plan.name(), owner.placements.file(id),
                        dimension, prevEnabled, prevPose);
                }
                return "Unloaded " + id;
            }
            if (action.equals("show") && p == null) {
                boolean prevEnabled = !plan.disabled();
                owner.placements.save(plan.update(plan.pose, false).enabled(true));
                String res = owner.placements.restore(owner);
                var restored = find(id);
                if (record) {
                    s.actionHistory.recordShowPlan(id, owner.chat.id(), plan.name(), dimension, prevEnabled,
                        restored != null ? Area.xyz(restored.getOrigin()) : null,
                        restored != null ? restored.getRotation().ordinal() * 90 : null);
                }
                return Objects.requireNonNullElse(res, "Already visible or waiting for chunks");
            }
        }
        if (p == null) throw new IOException("Unknown placement. Run game schematics.");
        switch (action) {
            case "move" -> {
                BlockPos delta = WorldQuery.pos(args, 1);
                BlockPos prev = p.getOrigin();
                BlockPos dest = prev.offset(delta);
                p.setOrigin(dest, null);
                if (!dest.equals(p.getOrigin())) throw new IOException("Placement coordinates locked");
                for (var owner : s.book.sessions.values()) if (owner.ready && owner.placements.shown.containsKey(id))
                    owner.placements.remember();
                if (record && !dest.equals(prev)) {
                    s.actionHistory.recordMove(id, p.getName(), dimension, Area.xyz(prev), Area.xyz(dest), delta);
                }
            }
            case "rotate" -> {
                int degrees = Integer.parseInt(args.get(1));
                int prevRot = p.getRotation().ordinal() * 90;
                Rotation next = rotation(prevRot + degrees);
                int newRot = next.ordinal() * 90;
                p.setRotation(next, null);
                for (var owner : s.book.sessions.values()) if (owner.ready && owner.placements.shown.containsKey(id))
                    owner.placements.remember();
                if (record && newRot != prevRot) {
                    s.actionHistory.recordRotate(id, p.getName(), dimension, prevRot, newRot, degrees);
                }
            }
            case "hide", "show" -> {
                boolean prevEnabled = p.isEnabled();
                boolean nextEnabled = action.equals("show");
                p.setEnabled(nextEnabled);
                for (var owner : s.book.sessions.values()) if (owner.ready && owner.placements.shown.containsKey(id))
                    owner.placements.remember();
                if (record && prevEnabled != nextEnabled) {
                    s.actionHistory.recordVisibility(action, id, p.getName(), dimension, prevEnabled, nextEnabled);
                }
            }
            case "unload" -> {
                String entryId = record ? UUID.randomUUID().toString() : null;
                var snap = record ? s.actionHistory.snapshot(p, entryId, 0) : null;
                remove(p);
                if (record) s.actionHistory.recordUnloadPlacement(entryId, snap, dimension);
            }
            default -> throw new IOException("Unknown placement command");
        }
        LeaveAloneMask.sync();
        if ((action.equals("move") || action.equals("rotate")) && s.mc.level != null)
            for (var owner : s.book.sessions.values()) {
                var view = owner.placements.shown.get(id);
                if (view != null && view.placement == p) return "Updated " + id + "\n" + view.report(s.mc.level);
            }
        return "Updated " + id;
    }
}
