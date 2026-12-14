package dev.mcai;

import fi.dy.masa.litematica.data.SchematicHolder;
import fi.dy.masa.litematica.schematic.LitematicaSchematic;
import fi.dy.masa.litematica.schematic.placement.SchematicPlacement;
import java.io.IOException;
import java.nio.file.*;
import java.util.*;

final class LibraryContents {
    record Entry(String name, Path path, boolean folder, SchematicPlacement placement, LitematicaSchematic schematic) {
        static Entry file(Path path) {
            boolean folder = Files.isDirectory(path);
            String name = path.getFileName().toString();
            return new Entry(folder ? name : name.substring(0,name.length()-Library.EXT.length()),path,folder,null,null);
        }

        boolean matches(String search) {
            return name.toLowerCase(Locale.ROOT).contains(search.toLowerCase(Locale.ROOT));
        }

        String detail() {
            if (placement == null) return "Loaded";
            return (placement.isEnabled() ? "" : "Off · ") + placement.getOrigin().toShortString();
        }
    }

    final Library library;
    private final Map<Path,Path> copies = new HashMap<>();
    private final List<Entry> loaded = new ArrayList<>();

    LibraryContents() throws IOException {
        library = new Library();
    }

    void imported(Map<Path,Path> paths) {
        copies.putAll(paths);
    }

    void move(Path from, Path folder, String name) throws IOException {
        Path to = library.move(from,folder,name);
        copies.replaceAll((source,path) -> path.startsWith(from) ? to.resolve(from.relativize(path)) : path);
    }

    boolean updateLoaded() {
        var entries = new ArrayList<Entry>();
        for (var p : Placements.loaded())
            entries.add(new Entry(p.getName(),p.getSchematic().getFile(),false,p,p.getSchematic()));
        for (var s : SchematicHolder.getInstance().getAllSchematics())
            if (entries.stream().noneMatch(e -> e.schematic == s))
                entries.add(new Entry(Objects.toString(s.getMetadata().getName(),"Schematic"),s.getFile(),false,null,s));
        if (loaded.equals(entries)) return false;
        loaded.clear();
        loaded.addAll(entries);
        return true;
    }

    List<Entry> placements(Entry entry) {
        if (entry.schematic != null) return loaded.contains(entry) ? List.of(entry) : List.of();
        return loaded.stream().filter(e -> {
            if (e.path == null) return false;
            Path source = e.path.toAbsolutePath().normalize();
            return entry.path.equals(copies.getOrDefault(source,source));
        }).toList();
    }

    List<Entry> files(Path folder, boolean showLoaded, String query, Path moving) throws IOException {
        if (showLoaded) return loaded.stream().filter(e -> e.matches(query)).toList();
        return library.list(folder,!query.isBlank()).stream().map(Entry::file)
            .filter(e -> moving == null || e.folder && !e.path.startsWith(moving))
            .filter(e -> e.matches(query)).toList();
    }
}
