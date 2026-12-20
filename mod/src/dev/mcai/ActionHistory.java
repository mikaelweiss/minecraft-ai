package dev.mcai;

import fi.dy.masa.litematica.schematic.placement.SchematicPlacement;
import java.io.IOException;
import java.nio.file.*;
import java.util.*;
import net.minecraft.core.BlockPos;

final class ActionHistory {
    record FileBackup(String target, String backup, String beforeHash, String afterHash) {}

    record PlacementSnap(
        String id,
        String name,
        String file,
        int[] origin,
        int rotation,
        String mirror,
        boolean enabled,
        boolean shouldBeSaved
    ) {}

    static final class Entry {
        String id;
        long time;
        String action;
        String label;
        String dimension;
        boolean undone;
        Long undoneAt;
        String undoneBy;
        Integer messageIndex;

        String subAction;
        String placementId;
        String ownerChatId;
        String name;
        String file;
        int[] origin;
        int[] prevOrigin;
        int[] newOrigin;
        Integer rotation;
        Integer prevRotation;
        Integer newRotation;
        Boolean prevEnabled;
        Boolean newEnabled;
        Boolean wasPlan;
        Boolean restoredPlan;
        Preview.Pose prevPose;
        List<PlacementSnap> added;
        List<PlacementSnap> removed;
        List<Placements.GalleryItem> prevGallery;
        List<FileBackup> backups;
        List<String> placementIds;
    }

    private static final class Store {
        List<Entry> entries = new ArrayList<>();
        List<String> pendingUiNotes = new ArrayList<>();
    }

    record UndoResult(String id, String action, String label, String message) {}

    private final Path dir;
    private final Path file;
    private final Path backupsDir;
    private final List<Entry> entries = new ArrayList<>();
    private final List<String> pendingUiNotes = new ArrayList<>();
    private final List<String> currentTurnIds = new ArrayList<>();
    private int version;

    ActionHistory(Path dir) {
        this.dir = dir;
        this.file = dir.resolve("history.json");
        this.backupsDir = dir.resolve("history/backups");
    }

    int version() { return version; }

    Path backupsDir() { return backupsDir; }

    void load() throws IOException {
        entries.clear();
        pendingUiNotes.clear();
        currentTurnIds.clear();
        if (!Files.isRegularFile(file, LinkOption.NOFOLLOW_LINKS)) return;
        var store = Workspace.JSON.fromJson(Files.readString(file), Store.class);
        if (store != null) {
            if (store.entries != null) {
                for (var e : store.entries) if (e != null && e.id != null) entries.add(e);
            }
            if (store.pendingUiNotes != null) {
                for (var n : store.pendingUiNotes) if (n != null && !n.isBlank()) pendingUiNotes.add(n);
            }
        }
        version++;
    }

    private void persist() throws IOException {
        var store = new Store();
        store.entries = entries;
        store.pendingUiNotes = pendingUiNotes;
        Workspace.write(file, Workspace.JSON.toJson(store));
        version++;
    }

    void beginTurn() {
        currentTurnIds.clear();
    }

    boolean hasCurrentTurnActions() {
        return !currentTurnIds.isEmpty();
    }

    void attachTurn(int messageIndex) {
        if (currentTurnIds.isEmpty() || messageIndex < 0) return;
        boolean changed = false;
        for (var e : entries) {
            if (e.messageIndex == null && currentTurnIds.contains(e.id)) {
                e.messageIndex = messageIndex;
                changed = true;
            }
        }
        currentTurnIds.clear();
        if (changed) {
            try { persist(); }
            catch (IOException ex) { System.err.println("Minecraft AI: " + ex); }
        }
    }

    List<Entry> forMessage(int messageIndex) {
        var out = new ArrayList<Entry>();
        for (var e : entries) {
            if (e.messageIndex != null && e.messageIndex == messageIndex) out.add(e);
        }
        return out;
    }

    List<String> pendingUiNotes() {
        return pendingUiNotes.isEmpty() ? List.of() : List.copyOf(pendingUiNotes);
    }

    void addUiUndoNote(String note) {
        if (note == null || note.isBlank()) return;
        pendingUiNotes.add(note);
        try { persist(); }
        catch (IOException ex) { System.err.println("Minecraft AI: " + ex); }
    }

    void clearPendingUiNotes() {
        if (pendingUiNotes.isEmpty()) return;
        pendingUiNotes.clear();
        try { persist(); }
        catch (IOException ex) { System.err.println("Minecraft AI: " + ex); }
    }

    static String shortName(String raw) {
        if (raw == null || raw.isBlank()) return "schematic";
        String name = raw.strip();
        int slash = Math.max(name.lastIndexOf('/'), name.lastIndexOf('\\'));
        if (slash >= 0 && slash + 1 < name.length()) name = name.substring(slash + 1);
        if (name.toLowerCase(Locale.ROOT).endsWith(Library.EXT)) {
            name = name.substring(0, name.length() - Library.EXT.length());
        }
        return name.isBlank() ? raw.strip() : name;
    }

    private static String signed(int n) {
        return n > 0 ? "+" + n : String.valueOf(n);
    }

    private void add(Entry entry) throws IOException {
        entries.add(entry);
        currentTurnIds.add(entry.id);
        persist();
    }

    private static Entry base(String id, String action, String label, String dimension) {
        var e = new Entry();
        e.id = id != null ? id : UUID.randomUUID().toString();
        e.time = System.currentTimeMillis();
        e.action = action;
        e.label = label;
        e.dimension = dimension;
        e.undone = false;
        return e;
    }

    void recordPreview(UUID placementId, UUID ownerChatId, String name, Path file, String dimension,
                       int[] origin, Integer rotation) throws IOException {
        var e = base(null, "preview", "Loaded " + shortName(name), dimension);
        e.placementId = placementId.toString();
        e.ownerChatId = ownerChatId.toString();
        e.name = name;
        e.file = file.toString();
        e.origin = origin;
        e.rotation = rotation;
        add(e);
    }

    void recordLoad(UUID placementId, String name, Path file, String dimension, int[] origin, int rotation) throws IOException {
        var e = base(null, "load", "Loaded " + shortName(name), dimension);
        e.placementId = placementId.toString();
        e.name = name;
        e.file = file.toString();
        e.origin = origin;
        e.rotation = rotation;
        add(e);
    }

    void recordMove(UUID placementId, String name, String dimension, int[] prevOrigin, int[] newOrigin, BlockPos delta) throws IOException {
        String label = "Moved " + shortName(name) + " (" + signed(delta.getX()) + ", " + signed(delta.getY()) + ", " + signed(delta.getZ()) + ")";
        var e = base(null, "move", label, dimension);
        e.placementId = placementId.toString();
        e.name = name;
        e.prevOrigin = prevOrigin;
        e.newOrigin = newOrigin;
        add(e);
    }

    void recordRotate(UUID placementId, String name, String dimension, int prevRotation, int newRotation, int degrees) throws IOException {
        var e = base(null, "rotate", "Rotated " + shortName(name) + " " + degrees + "°", dimension);
        e.placementId = placementId.toString();
        e.name = name;
        e.prevRotation = prevRotation;
        e.newRotation = newRotation;
        add(e);
    }

    void recordVisibility(String action, UUID placementId, String name, String dimension,
                          boolean prevEnabled, boolean newEnabled) throws IOException {
        String verb = action.equals("show") ? "Shown " : "Hid ";
        var e = base(null, action, verb + shortName(name), dimension);
        e.placementId = placementId.toString();
        e.name = name;
        e.prevEnabled = prevEnabled;
        e.newEnabled = newEnabled;
        e.restoredPlan = false;
        add(e);
    }

    void recordShowPlan(UUID placementId, UUID ownerChatId, String name, String dimension,
                        boolean prevEnabled, int[] origin, Integer rotation) throws IOException {
        var e = base(null, "show", "Shown " + shortName(name), dimension);
        e.placementId = placementId.toString();
        e.ownerChatId = ownerChatId.toString();
        e.name = name;
        e.prevEnabled = prevEnabled;
        e.newEnabled = true;
        e.restoredPlan = true;
        e.origin = origin;
        e.rotation = rotation;
        add(e);
    }

    void recordUnloadPlan(UUID placementId, UUID ownerChatId, String name, Path file, String dimension,
                          boolean prevEnabled, Preview.Pose prevPose) throws IOException {
        var e = base(null, "unload", "Unloaded " + shortName(name), dimension);
        e.placementId = placementId.toString();
        e.ownerChatId = ownerChatId.toString();
        e.name = name;
        e.file = file.toString();
        e.wasPlan = true;
        e.prevEnabled = prevEnabled;
        e.prevPose = prevPose;
        add(e);
    }

    void recordUnloadPlacement(String entryId, PlacementSnap snap, String dimension) throws IOException {
        var e = base(entryId, "unload", "Unloaded " + shortName(snap.name()), dimension);
        e.placementId = snap.id();
        e.name = snap.name();
        e.file = snap.file();
        e.wasPlan = false;
        e.removed = List.of(snap);
        add(e);
    }

    void recordGalleryLoad(String entryId, String dimension, List<PlacementSnap> added,
                           List<PlacementSnap> removed, List<Placements.GalleryItem> prevGallery) throws IOException {
        int n = added.size();
        String label = n == 1 ? "Loaded " + shortName(added.getFirst().name())
            : "Loaded " + n + " gallery options";
        var e = base(entryId, "gallery", label, dimension);
        e.subAction = "load";
        e.added = added;
        if (!removed.isEmpty()) e.removed = removed;
        if (!prevGallery.isEmpty()) e.prevGallery = prevGallery;
        add(e);
    }

    void recordGalleryPick(String entryId, String dimension, UUID keptId, String keptName,
                           List<PlacementSnap> removed, List<Placements.GalleryItem> prevGallery) throws IOException {
        var e = base(entryId, "gallery", "Kept " + shortName(keptName), dimension);
        e.subAction = "pick";
        e.placementId = keptId.toString();
        e.name = keptName;
        e.removed = removed;
        e.prevGallery = prevGallery;
        add(e);
    }

    void recordGalleryClear(String entryId, String dimension, List<PlacementSnap> removed,
                            List<Placements.GalleryItem> prevGallery) throws IOException {
        int n = removed.size();
        String label = "Cleared gallery (" + n + (n == 1 ? " option)" : " options)");
        var e = base(entryId, "gallery", label, dimension);
        e.subAction = "clear";
        e.removed = removed;
        e.prevGallery = prevGallery;
        add(e);
    }

    void recordUpdate(String entryId, String name, String dimension, List<FileBackup> backups,
                      List<String> placementIds) throws IOException {
        var e = base(entryId, "update", "Updated " + shortName(name), dimension);
        e.name = name;
        e.backups = backups;
        if (!placementIds.isEmpty()) e.placementIds = placementIds;
        add(e);
    }

    PlacementSnap snapshot(SchematicPlacement p, String entryId, int index) throws IOException {
        String filePath;
        Path src = p.getSchematic().getFile();
        if (src != null && Files.isRegularFile(src, LinkOption.NOFOLLOW_LINKS)) {
            filePath = src.toRealPath().toString();
        } else {
            Files.createDirectories(backupsDir);
            String backupName = entryId + "-snap-" + index + Library.EXT;
            if (!p.getSchematic().writeToFile(backupsDir, backupName, true)) {
                throw new IOException("Cannot back up unsaved schematic \"" + shortName(p.getName()) + "\"");
            }
            filePath = backupsDir.resolve(backupName).toRealPath().toString();
        }
        return new PlacementSnap(
            p.getHashId().toString(),
            Objects.toString(p.getName(), ""),
            filePath,
            Area.xyz(p.getOrigin()),
            p.getRotation().ordinal() * 90,
            p.getMirror().name(),
            p.isEnabled(),
            p.shouldBeSaved()
        );
    }

    Map<String, Object> summary() {
        var list = new ArrayList<Map<String, Object>>(entries.size());
        for (var e : entries) {
            var item = new LinkedHashMap<String, Object>();
            item.put("id", e.id);
            item.put("time", e.time);
            item.put("action", e.action);
            if (e.subAction != null) item.put("subAction", e.subAction);
            item.put("label", e.label);
            if (e.dimension != null) item.put("dimension", e.dimension);
            item.put("undone", e.undone);
            if (e.placementId != null) item.put("placementId", e.placementId);
            if (e.name != null) item.put("name", e.name);
            list.add(item);
        }
        return Map.of("entries", list);
    }

    UndoResult undoLatest(Session s) throws IOException {
        for (int i = entries.size() - 1; i >= 0; i--) {
            var e = entries.get(i);
            if (!e.undone) return undoEntry(s, e, "agent");
        }
        throw new IOException("Nothing to undo.");
    }

    UndoResult undoEntry(Session s, Entry e, String source) throws IOException {
        if (e.undone) throw new IOException("Action \"" + e.label + "\" was already undone.");
        String msg = reverse(s, e);
        e.undone = true;
        e.undoneAt = System.currentTimeMillis();
        e.undoneBy = source;
        persist();
        return new UndoResult(e.id, e.action, e.label, msg);
    }

    private static void requireDimension(Session s, Entry e) throws IOException {
        if (e.dimension != null && !e.dimension.equals(Area.dimension(s.mc))) {
            throw new IOException("Switch back to " + e.dimension + " to undo " + e.label + ".");
        }
    }

    private static void rememberOwners(Session s, UUID id) throws IOException {
        for (var owner : s.book.sessions.values()) {
            if (owner.ready && owner.placements.shown.containsKey(id)) owner.placements.remember();
        }
    }

    private String reverse(Session s, Entry e) throws IOException {
        return switch (e.action) {
            case "preview" -> reversePreview(s, e);
            case "load" -> reverseLoad(s, e);
            case "move" -> reverseMove(s, e);
            case "rotate" -> reverseRotate(s, e);
            case "hide", "show" -> reverseVisibility(s, e);
            case "unload" -> reverseUnload(s, e);
            case "gallery" -> reverseGallery(s, e);
            case "update" -> reverseUpdate(s, e);
            default -> throw new IOException("Cannot undo action type: " + e.action);
        };
    }

    private String reversePreview(Session s, Entry e) throws IOException {
        UUID id = UUID.fromString(e.placementId);
        var p = Placements.find(id);
        Session owner = e.ownerChatId != null ? s.book.sessions.get(UUID.fromString(e.ownerChatId)) : s;
        var plan = owner != null && owner.ready ? owner.placements.plans.get(id) : null;
        if (p == null && (plan == null || plan.hidden())) {
            throw new IOException("Placement \"" + shortName(e.name) + "\" is no longer loaded.");
        }
        if (p != null) {
            requireDimension(s, e);
            checkUnmodifiedPlacement(p, e.name, e.origin, e.rotation);
        }
        if (plan != null) owner.placements.hide(id);
        else if (p != null) Placements.remove(p);
        return "Undid preview: unloaded " + shortName(e.name);
    }

    private String reverseLoad(Session s, Entry e) throws IOException {
        requireDimension(s, e);
        UUID id = UUID.fromString(e.placementId);
        var p = Placements.find(id);
        if (p == null) throw new IOException("Placement \"" + shortName(e.name) + "\" is no longer loaded.");
        checkUnmodifiedPlacement(p, e.name, e.origin, e.rotation);
        Placements.remove(p);
        return "Undid load: unloaded " + shortName(e.name);
    }

    private String reverseMove(Session s, Entry e) throws IOException {
        requireDimension(s, e);
        UUID id = UUID.fromString(e.placementId);
        var p = Placements.find(id);
        if (p == null) throw new IOException("Placement \"" + shortName(e.name) + "\" is no longer loaded.");
        if (p.isLocked()) throw new IOException("Placement \"" + shortName(e.name) + "\" is locked in Litematica.");
        if (e.newOrigin != null && !Arrays.equals(Area.xyz(p.getOrigin()), e.newOrigin)) {
            throw new IOException("Placement \"" + shortName(e.name) + "\" was moved again since this change.");
        }
        BlockPos prev = new BlockPos(e.prevOrigin[0], e.prevOrigin[1], e.prevOrigin[2]);
        p.setOrigin(prev, null);
        if (!prev.equals(p.getOrigin())) throw new IOException("Placement coordinates locked.");
        rememberOwners(s, id);
        return "Undid move: restored " + shortName(e.name) + " to " + prev.toShortString();
    }

    private String reverseRotate(Session s, Entry e) throws IOException {
        requireDimension(s, e);
        UUID id = UUID.fromString(e.placementId);
        var p = Placements.find(id);
        if (p == null) throw new IOException("Placement \"" + shortName(e.name) + "\" is no longer loaded.");
        if (p.isLocked()) throw new IOException("Placement \"" + shortName(e.name) + "\" is locked in Litematica.");
        if (e.newRotation != null && p.getRotation().ordinal() * 90 != e.newRotation) {
            throw new IOException("Placement \"" + shortName(e.name) + "\" was rotated again since this change.");
        }
        p.setRotation(Placements.rotation(e.prevRotation), null);
        rememberOwners(s, id);
        return "Undid rotate: restored " + shortName(e.name) + " to " + e.prevRotation + "°";
    }

    private String reverseVisibility(Session s, Entry e) throws IOException {
        requireDimension(s, e);
        UUID id = UUID.fromString(e.placementId);
        if (Boolean.TRUE.equals(e.restoredPlan)) {
            Session owner = e.ownerChatId != null ? s.book.sessions.get(UUID.fromString(e.ownerChatId)) : s;
            var plan = owner != null && owner.ready ? owner.placements.plans.get(id) : null;
            var p = Placements.find(id);
            if (p == null && (plan == null || plan.hidden())) {
                throw new IOException("Placement \"" + shortName(e.name) + "\" is already unloaded.");
            }
            if (p != null) checkUnmodifiedPlacement(p, e.name, e.origin, e.rotation);
            if (plan != null) {
                owner.placements.hide(id);
                var hidden = owner.placements.plans.get(id);
                if (hidden != null && e.prevEnabled != null) {
                    owner.placements.savePlan(hidden.enabled(e.prevEnabled));
                }
            } else if (p != null) {
                Placements.remove(p);
            }
            return "Undid show: unloaded " + shortName(e.name);
        }
        var p = Placements.find(id);
        if (p == null) throw new IOException("Placement \"" + shortName(e.name) + "\" is no longer loaded.");
        if (p.isLocked()) throw new IOException("Placement \"" + shortName(e.name) + "\" is locked in Litematica.");
        if (e.newEnabled != null && p.isEnabled() != e.newEnabled) {
            throw new IOException("Placement \"" + shortName(e.name) + "\" visibility already changed.");
        }
        boolean target = Boolean.TRUE.equals(e.prevEnabled);
        p.setEnabled(target);
        rememberOwners(s, id);
        return "Undid " + e.action + ": " + (target ? "enabled " : "disabled ") + shortName(e.name);
    }

    private String reverseUnload(Session s, Entry e) throws IOException {
        requireDimension(s, e);
        UUID id = UUID.fromString(e.placementId);
        if (Placements.find(id) != null) {
            throw new IOException("Placement \"" + shortName(e.name) + "\" is already loaded.");
        }
        if (Boolean.TRUE.equals(e.wasPlan)) {
            Session owner = e.ownerChatId != null ? s.book.sessions.get(UUID.fromString(e.ownerChatId)) : s;
            if (owner == null || !owner.ready) throw new IOException("Chat owning \"" + shortName(e.name) + "\" is not loaded.");
            var plan = owner.placements.plans.get(id);
            if (plan == null || !Files.isRegularFile(owner.placements.file(id), LinkOption.NOFOLLOW_LINKS)) {
                throw new IOException("Saved schematic file for \"" + shortName(e.name) + "\" no longer exists.");
            }
            boolean enabled = e.prevEnabled == null || e.prevEnabled;
            owner.placements.savePlan(plan.update(e.prevPose != null ? e.prevPose : plan.pose(), false).enabled(enabled));
            owner.placements.restore(owner);
            return "Undid unload: restored " + shortName(e.name);
        }
        if (e.removed == null || e.removed.isEmpty()) {
            throw new IOException("No placement snapshot available to restore \"" + shortName(e.name) + "\".");
        }
        validateRestorable(e.removed);
        Placements.restoreSnapshots(e.removed);
        return "Undid unload: restored " + shortName(e.name);
    }

    private String reverseGallery(Session s, Entry e) throws IOException {
        requireDimension(s, e);
        String sub = Objects.requireNonNullElse(e.subAction, "load");
        if (sub.equals("load")) {
            var added = e.added == null ? List.<PlacementSnap>of() : e.added;
            var toRemove = new ArrayList<SchematicPlacement>(added.size());
            for (var snap : added) {
                var p = Placements.find(UUID.fromString(snap.id()));
                if (p == null) throw new IOException("Gallery option \"" + shortName(snap.name()) + "\" is no longer loaded.");
                checkUnmodifiedPlacement(p, snap.name(), snap.origin(), snap.rotation());
                toRemove.add(p);
            }
            var toRestore = e.removed == null ? List.<PlacementSnap>of() : e.removed;
            validateRestorable(toRestore);
            for (var p : toRemove) Placements.remove(p);
            if (!toRestore.isEmpty()) Placements.restoreSnapshots(toRestore);
            s.placements.restoreGalleryItems(e.prevGallery);
            return "Undid gallery load";
        }
        if (sub.equals("pick") || sub.equals("clear")) {
            if (!s.placements.gallery.isEmpty()) {
                throw new IOException("A new gallery is already active.");
            }
            if (sub.equals("pick") && e.placementId != null && Placements.find(UUID.fromString(e.placementId)) == null) {
                throw new IOException("Kept gallery option \"" + shortName(e.name) + "\" is no longer loaded.");
            }
            var toRestore = e.removed == null ? List.<PlacementSnap>of() : e.removed;
            validateRestorable(toRestore);
            if (!toRestore.isEmpty()) Placements.restoreSnapshots(toRestore);
            s.placements.restoreGalleryItems(e.prevGallery);
            return sub.equals("pick") ? "Undid gallery pick: restored other options" : "Undid gallery clear: restored gallery";
        }
        throw new IOException("Unknown gallery action: " + sub);
    }

    private String reverseUpdate(Session s, Entry e) throws IOException {
        if (e.backups == null || e.backups.isEmpty()) {
            throw new IOException("No backup files recorded for update of \"" + shortName(e.name) + "\".");
        }
        if (e.placementIds != null && !e.placementIds.isEmpty()) requireDimension(s, e);
        SchematicUpdate.restoreBackup(s, e.name, e.backups);
        s.clearUpdatedIfMatches(e.name);
        return "Undid update: restored " + shortName(e.name);
    }

    private static void checkUnmodifiedPlacement(SchematicPlacement p, String name, int[] origin, Integer rotation) throws IOException {
        if (p.isLocked()) throw new IOException("Placement \"" + shortName(name) + "\" is locked in Litematica.");
        if (p.getSchematic().getMetadata() != null && p.getSchematic().getMetadata().wasModifiedSinceSaved()) {
            throw new IOException("Schematic \"" + shortName(name) + "\" has unsaved Litematica edits.");
        }
        if (origin != null && !Arrays.equals(Area.xyz(p.getOrigin()), origin)) {
            throw new IOException("Placement \"" + shortName(name) + "\" was moved since it was loaded.");
        }
        if (rotation != null && p.getRotation().ordinal() * 90 != rotation) {
            throw new IOException("Placement \"" + shortName(name) + "\" was rotated since it was loaded.");
        }
    }

    private static void validateRestorable(List<PlacementSnap> snaps) throws IOException {
        for (var snap : snaps) {
            if (Placements.find(UUID.fromString(snap.id())) != null) {
                throw new IOException("Placement \"" + shortName(snap.name()) + "\" is already loaded.");
            }
            if (snap.file() == null || !Files.isRegularFile(Path.of(snap.file()), LinkOption.NOFOLLOW_LINKS)) {
                throw new IOException("Schematic file for \"" + shortName(snap.name()) + "\" no longer exists.");
            }
        }
    }
}
