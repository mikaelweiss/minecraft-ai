package dev.mcai;

import fi.dy.masa.litematica.data.DataManager;
import fi.dy.masa.litematica.data.SchematicHolder;
import fi.dy.masa.litematica.schematic.LitematicaSchematic;
import fi.dy.masa.litematica.schematic.placement.SchematicPlacement;
import java.io.IOException;
import java.nio.file.*;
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

    private void reload(Session s) throws IOException {
        try {
            for (var p : placements) if (p.enabled) p.item.setEnabled(false);
            for (var schematic : schematics) if (!schematic.readFromFile())
                throw new IOException("Litematica could not reload "+name);
        } finally {
            for (var p : placements) if (p.enabled) p.item.setEnabled(true);
        }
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

    void apply(Session s) throws IOException {
        var source = s.dir.resolve("out/build.litematic");
        var temp = Files.createTempFile(source.getParent(),".update-",Library.EXT);
        byte[] revised;
        try {
            stage(source,temp);
            revised = Files.readAllBytes(temp);
        } finally { Files.deleteIfExists(temp); }
        if (!draft.equals(Library.hash(source))) throw new IOException("Draft changed");
        byte[] previous = Files.readAllBytes(files.iterator().next());
        var written = new ArrayList<Path>();
        try {
            for (var file : files) {
                if (!before.equals(Library.hash(file))) throw new IOException("Schematic changed");
                replace(file,revised);
                written.add(file);
            }
            reload(s);
        } catch (Exception failure) {
            for (var file : written) replace(file,previous);
            if (!written.isEmpty()) reload(s);
            throw new IOException("Update failed: "+failure.getMessage(),failure);
        }
        if (s.mc.gui.screen() instanceof LibraryScreen screen) screen.updated();
    }
}
