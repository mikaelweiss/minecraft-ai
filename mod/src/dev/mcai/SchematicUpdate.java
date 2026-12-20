package dev.mcai;

import fi.dy.masa.litematica.data.DataManager;
import fi.dy.masa.litematica.data.SchematicHolder;
import fi.dy.masa.litematica.schematic.LitematicaSchematic;
import fi.dy.masa.litematica.schematic.placement.SchematicPlacement;
import java.io.IOException;
import java.nio.file.*;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.*;
import net.minecraft.core.BlockPos;
import net.minecraft.nbt.CompoundTag;
import net.minecraft.nbt.NbtAccounter;
import net.minecraft.nbt.NbtIo;
import net.minecraft.world.level.block.Mirror;
import net.minecraft.world.level.block.Rotation;

record SchematicUpdate(String name, SchematicPlacement target, String before, String draft,
                       Set<Path> files, Set<LitematicaSchematic> schematics, List<Placement> placements) {
    record Placement(SchematicPlacement item, UUID id, BlockPos origin, Rotation rotation, Mirror mirror, boolean enabled) {
        Placement(SchematicPlacement p) {
            this(p,p.getHashId(),p.getOrigin(),p.getRotation(),p.getMirror(),p.isEnabled());
        }
    }

    static SchematicUpdate prepare(Session s,List<String> args) throws IOException {
        if (args.size()!=1) throw new IOException("Specify a placement ID or library path to update");
        String ref = args.getFirst();
        var library = new Library();
        SchematicPlacement target = null;
        Path file;
        if (ref.endsWith(Library.EXT)) {
            file = Placements.libraryFile(ref);
        } else {
            target = Placements.loaded().stream().filter(p -> p.getHashId().toString().equals(ref)).findFirst()
                .orElseThrow(() -> new IOException("Unknown placement. Check game schematics."));
            Path source = target.getSchematic().getFile();
            if (source==null) throw new IOException("Save this schematic to the library first");
            file = source.toRealPath();
        }

        String digest = Library.hash(file);
        var copies = new LinkedHashSet<Path>();
        for (var owner : s.book.sessions.values()) {
            if (!owner.ready) continue;
            for (var id : owner.placements.plans.keySet()) {
                Path copy = owner.placements.file(id);
                if (Library.schematic(copy) && Library.hash(copy).equals(digest)) copies.add(copy.toRealPath());
            }
        }
        if (!copies.isEmpty()) {
            var matches = new ArrayList<Path>();
            for (var path : library.list(library.root,true))
                if (Library.schematic(path) && Library.hash(path).equals(digest)) matches.add(path);
            if (copies.contains(file)) {
                if (matches.size()!=1) throw new IOException("Cannot identify a unique library file for this placement");
                file = matches.getFirst();
            } else if (matches.size()!=1) copies.clear();
        }
        if (!file.startsWith(library.root) || !Library.schematic(file))
            throw new IOException("Choose a schematic in the library");
        copies.add(file);
        var schematics = new LinkedHashSet<LitematicaSchematic>();
        for (var schematic : SchematicHolder.getInstance().getAllSchematics()) {
            var source = schematic.getFile();
            if (source==null || !Files.exists(source) || !copies.contains(source.toRealPath())) continue;
            if (schematic.getMetadata().wasModifiedSinceSaved()) throw new IOException("Save your Litematica changes first");
            schematics.add(schematic);
        }
        var placements = new ArrayList<Placement>();
        for (var p : Placements.loaded()) if (schematics.contains(p.getSchematic())) {
            if (p.isLocked()) throw new IOException("A linked placement is locked in Litematica");
            placements.add(new Placement(p));
        }
        if (target!=null && !schematics.contains(target.getSchematic())) throw new IOException("Placement changed");
        return new SchematicUpdate(library.root.relativize(file).toString(),target,digest,
            Library.hash(s.dir.resolve("out/build.litematic")),copies,schematics,placements);
    }

    String details() {
        if (placements.isEmpty()) return "Saved file";
        var first = target==null ? placements.getFirst().item : target;
        return first.getOrigin().toShortString() + (placements.size()>1 ? " · "+placements.size()+" placements" : "");
    }

    private static CompoundTag compound(CompoundTag tag,String key) throws IOException {
        return tag.getCompound(key).orElseThrow(() -> new IOException("Missing schematic "+key));
    }

    private void stage(Path source,Path temp) throws IOException {
        var original = NbtIo.readCompressed(files.iterator().next(),NbtAccounter.uncompressedQuota());
        var data = NbtIo.readCompressed(source,NbtAccounter.uncompressedQuota());
        var meta = compound(original,"Metadata");
        var next = compound(data,"Metadata");
        next.putString("Name",meta.getStringOr("Name",name));
        var regions = compound(data,"Regions");
        var old = compound(original,"Regions");
        // Litematica keys each placement's transforms and visibility by region name.
        if (old.size()==1 && regions.size()==1) {
            String key = regions.keySet().iterator().next();
            regions.put(old.keySet().iterator().next(),regions.remove(key));
        }
        if (regions.size()==0 || !regions.keySet().equals(old.keySet()))
            throw new IOException("Keep the same schematic regions to preserve their placements");
        NbtIo.writeCompressed(data,temp);
        var check = LitematicaSchematic.createFromFile(temp.getParent(),temp.getFileName().toString());
        if (check==null || !check.getAreaPositions().keySet().equals(old.keySet()))
            throw new IOException("Cannot load revised schematic");
        if (files.size()>1) Preview.validate(check);
    }

    private static void replace(Path path,byte[] bytes) throws IOException {
        Path temp = Files.createTempFile(path.getParent(),".mcai-",".tmp");
        try {
            Files.write(temp,bytes);
            Files.move(temp,path,StandardCopyOption.ATOMIC_MOVE,StandardCopyOption.REPLACE_EXISTING);
        } finally { Files.deleteIfExists(temp); }
    }

    private static String sha256(byte[] bytes) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
        } catch (NoSuchAlgorithmException impossible) { throw new AssertionError(impossible); }
    }

    private static void reloadSet(Session s, String label, Set<LitematicaSchematic> schematics, List<Placement> placements) throws IOException {
        FinishedPreview.restore(s.mc, "Preview ended (schematic updated)");
        try {
            for (var p : placements) if (p.enabled) p.item.setEnabled(false);
            for (var schematic : schematics) if (!schematic.readFromFile())
                throw new IOException("Litematica could not reload " + label);
        } finally {
            for (var p : placements) if (p.enabled) p.item.setEnabled(true);
        }
        LeaveAloneMask.sync();
        for (var schematic : schematics)
            DataManager.getSchematicPlacementManager().markAllPlacementsOfSchematicForRebuild(schematic);
        for (var owner : s.book.sessions.values()) {
            if (!owner.ready) continue;
            boolean changed = false;
            for (var view : owner.placements.shown.values()) {
                if (!schematics.contains(view.placement.getSchematic())) continue;
                view.refresh();
                changed = true;
            }
            if (changed) owner.placements.remember();
        }
    }

    private static String safeFileName(Path file) {
        String raw = file.getFileName() == null ? "schematic.litematic" : file.getFileName().toString();
        return raw.replaceAll("[^a-zA-Z0-9._-]", "_");
    }

    List<ActionHistory.FileBackup> apply(Session s, String entryId) throws IOException {
        var source = s.dir.resolve("out/build.litematic");
        var temp = Files.createTempFile(source.getParent(),".update-",Library.EXT);
        byte[] revised;
        try {
            stage(source,temp);
            revised = Files.readAllBytes(temp);
        } finally { Files.deleteIfExists(temp); }
        if (!draft.equals(Library.hash(source))) throw new IOException("Draft changed");
        for (var file : files) {
            if (!before.equals(Library.hash(file))) throw new IOException("Schematic changed");
        }
        byte[] previous = Files.readAllBytes(files.iterator().next());
        String afterHash = sha256(revised);

        Path backupsDir = s.actionHistory.backupsDir();
        Files.createDirectories(backupsDir);
        var backups = new ArrayList<ActionHistory.FileBackup>(files.size());
        var createdBackups = new ArrayList<Path>(files.size());
        var previousMasks = new LinkedHashMap<Path, byte[]>();
        int idx = 0;
        try {
            for (var file : files) {
                String backupName = entryId + "-" + (idx++) + "-" + safeFileName(file);
                Path backupPath = backupsDir.resolve(backupName);
                Files.copy(file, backupPath, StandardCopyOption.REPLACE_EXISTING);
                createdBackups.add(backupPath);
                Path maskSrc = LeaveAloneMask.sidecar(file);
                if (maskSrc != null && Files.isRegularFile(maskSrc, LinkOption.NOFOLLOW_LINKS)) {
                    byte[] maskBytes = Files.readAllBytes(maskSrc);
                    previousMasks.put(file, maskBytes);
                    Path maskBackup = LeaveAloneMask.sidecar(backupPath);
                    Files.write(maskBackup, maskBytes);
                    createdBackups.add(maskBackup);
                }
                backups.add(new ActionHistory.FileBackup(
                    file.toString(),
                    s.dir.relativize(backupPath).toString(),
                    before,
                    afterHash
                ));
            }
        } catch (Exception ex) {
            for (var b : createdBackups) {
                try { Files.deleteIfExists(b); } catch (IOException ignored) {}
            }
            throw new IOException("Backup failed: " + ex.getMessage(), ex);
        }

        var written = new ArrayList<Path>();
        try {
            for (var file : files) {
                if (!before.equals(Library.hash(file))) throw new IOException("Schematic changed");
                replace(file,revised);
                LeaveAloneMask.copySidecar(source, file);
                written.add(file);
            }
            reloadSet(s, name, schematics, placements);
        } catch (Exception failure) {
            for (var file : written) {
                try { replace(file, previous); } catch (IOException ignored) {}
                try {
                    byte[] prevMask = previousMasks.get(file);
                    if (prevMask != null) {
                        Path dstMask = LeaveAloneMask.sidecar(file);
                        if (dstMask != null) replace(dstMask, prevMask);
                        LeaveAloneMask.invalidate(file);
                    } else {
                        LeaveAloneMask.deleteSidecar(file);
                    }
                } catch (IOException ignored) {}
            }
            if (!written.isEmpty()) {
                try { reloadSet(s, name, schematics, placements); } catch (IOException ignored) {}
            }
            for (var b : createdBackups) {
                try { Files.deleteIfExists(b); } catch (IOException ignored) {}
            }
            throw new IOException("Update failed: "+failure.getMessage(),failure);
        }
        if (s.mc.gui.screen() instanceof LibraryScreen screen) screen.updated();
        return backups;
    }

    static void restoreBackup(Session s, String name, List<ActionHistory.FileBackup> backups) throws IOException {
        Path workspace = s.dir.toAbsolutePath().normalize();
        var targets = new LinkedHashMap<Path, byte[]>();
        var currentBytes = new LinkedHashMap<Path, byte[]>();
        var backupMasks = new LinkedHashMap<Path, byte[]>();
        var currentMasks = new LinkedHashMap<Path, byte[]>();
        var realTargets = new LinkedHashSet<Path>();

        for (var b : backups) {
            Path backupFile = workspace.resolve(b.backup()).normalize();
            if (!backupFile.startsWith(workspace) || !Files.isRegularFile(backupFile, LinkOption.NOFOLLOW_LINKS)) {
                throw new IOException("Backup file for \"" + ActionHistory.shortName(name) + "\" is missing.");
            }
            if (!b.beforeHash().equals(Library.hash(backupFile))) {
                throw new IOException("Backup file for \"" + ActionHistory.shortName(name) + "\" was modified.");
            }
            Path targetFile = Path.of(b.target());
            if (!Files.isRegularFile(targetFile, LinkOption.NOFOLLOW_LINKS)) {
                throw new IOException("Schematic file \"" + targetFile.getFileName() + "\" no longer exists.");
            }
            if (!b.afterHash().equals(Library.hash(targetFile))) {
                throw new IOException("Schematic \"" + ActionHistory.shortName(name) + "\" was modified since this update.");
            }
            Path realTarget = targetFile.toRealPath();
            targets.put(realTarget, Files.readAllBytes(backupFile));
            currentBytes.put(realTarget, Files.readAllBytes(realTarget));
            Path bMask = LeaveAloneMask.sidecar(backupFile);
            if (bMask != null && Files.isRegularFile(bMask, LinkOption.NOFOLLOW_LINKS)) {
                backupMasks.put(realTarget, Files.readAllBytes(bMask));
            }
            Path cMask = LeaveAloneMask.sidecar(realTarget);
            if (cMask != null && Files.isRegularFile(cMask, LinkOption.NOFOLLOW_LINKS)) {
                currentMasks.put(realTarget, Files.readAllBytes(cMask));
            }
            realTargets.add(realTarget);
        }

        var schematics = new LinkedHashSet<LitematicaSchematic>();
        for (var schematic : SchematicHolder.getInstance().getAllSchematics()) {
            var source = schematic.getFile();
            if (source == null || !Files.exists(source) || !realTargets.contains(source.toRealPath())) continue;
            if (schematic.getMetadata() != null && schematic.getMetadata().wasModifiedSinceSaved()) {
                throw new IOException("Save or discard Litematica edits to \"" + ActionHistory.shortName(name) + "\" before undoing.");
            }
            schematics.add(schematic);
        }

        var placements = new ArrayList<Placement>();
        for (var p : Placements.loaded()) {
            if (!schematics.contains(p.getSchematic())) continue;
            if (p.isLocked()) throw new IOException("A linked placement of \"" + ActionHistory.shortName(name) + "\" is locked in Litematica.");
            placements.add(new Placement(p));
        }

        var written = new ArrayList<Path>();
        try {
            for (var entry : targets.entrySet()) {
                Path target = entry.getKey();
                replace(target, entry.getValue());
                byte[] maskBytes = backupMasks.get(target);
                if (maskBytes != null) {
                    Path dstMask = LeaveAloneMask.sidecar(target);
                    if (dstMask != null) replace(dstMask, maskBytes);
                    LeaveAloneMask.invalidate(target);
                } else {
                    LeaveAloneMask.deleteSidecar(target);
                }
                written.add(target);
            }
            if (!schematics.isEmpty()) reloadSet(s, name, schematics, placements);
        } catch (Exception failure) {
            for (var path : written) {
                try { replace(path, currentBytes.get(path)); } catch (IOException ignored) {}
                try {
                    byte[] curMask = currentMasks.get(path);
                    if (curMask != null) {
                        Path dstMask = LeaveAloneMask.sidecar(path);
                        if (dstMask != null) replace(dstMask, curMask);
                        LeaveAloneMask.invalidate(path);
                    } else {
                        LeaveAloneMask.deleteSidecar(path);
                    }
                } catch (IOException ignored) {}
            }
            if (!written.isEmpty() && !schematics.isEmpty()) {
                try { reloadSet(s, name, schematics, placements); } catch (IOException ignored) {}
            }
            throw new IOException("Undo update failed: " + failure.getMessage(), failure);
        }
        if (s.mc.gui.screen() instanceof LibraryScreen screen) screen.updated();
    }
}
