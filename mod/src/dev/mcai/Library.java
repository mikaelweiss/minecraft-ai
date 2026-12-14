package dev.mcai;

import fi.dy.masa.litematica.data.DataManager;
import fi.dy.masa.litematica.data.SchematicHolder;
import java.io.IOException;
import java.nio.file.*;
import java.security.*;
import java.util.*;

final class Library {
    static final String EXT = ".litematic";
    private final Map<String,Path> byHash = new HashMap<>();
    final Path root;

    Library() throws IOException {
        root = Files.createDirectories(DataManager.getSchematicsBaseDirectory()).toRealPath();
    }

    static String hash(Path file) throws IOException {
        if (!Files.isRegularFile(file, LinkOption.NOFOLLOW_LINKS)) throw new IOException("Missing schematic");
        try (var stream = new DigestInputStream(Files.newInputStream(file), MessageDigest.getInstance("SHA-256"))) {
            stream.transferTo(java.io.OutputStream.nullOutputStream());
            return HexFormat.of().formatHex(stream.getMessageDigest().digest());
        } catch (NoSuchAlgorithmException impossible) { throw new AssertionError(impossible); }
    }

    static boolean schematic(Path p) {
        return p.toString().endsWith(EXT) && Files.isRegularFile(p, LinkOption.NOFOLLOW_LINKS);
    }

    List<Path> list(Path dir, boolean recursive) throws IOException {
        try (var stream = Files.walk(directory(dir), recursive ? Integer.MAX_VALUE : 1)) {
            return stream.skip(1).filter(p -> !p.getFileName().toString().startsWith("."))
                .filter(p -> Files.isDirectory(p, LinkOption.NOFOLLOW_LINKS) || schematic(p))
                .sorted(Comparator.comparing(Library::schematic).thenComparing(p -> p.toString().toLowerCase(Locale.ROOT))).toList();
        }
    }

    private Path directory(Path path) throws IOException {
        var real = path.toRealPath();
        if (!real.startsWith(root) || !Files.isDirectory(real)) throw new IOException("Choose a schematics folder");
        return real;
    }

    private Path destination(Path dir, String name) throws IOException {
        if (name.isBlank() || name.startsWith(".") || name.contains("/") || name.contains("\\"))
            throw new IOException("Invalid name");
        var result = directory(dir).resolve(name);
        if (Files.exists(result, LinkOption.NOFOLLOW_LINKS)) throw new IOException("Name already in use");
        return result;
    }

    Path folder(Path dir, String name) throws IOException {
        return Files.createDirectory(destination(dir, name));
    }

    void move(Path file, Path dir, String name) throws IOException {
        if (!schematic(file) || !file.toRealPath().startsWith(root)) throw new IOException("Choose a library schematic");
        for (var schematic : SchematicHolder.getInstance().getAllSchematics()) {
            var source = schematic.getFile();
            if (source != null && Files.exists(source) && Files.isSameFile(source,file))
                throw new IOException("Unload this schematic in Litematica before moving or renaming it");
        }
        Files.move(file, destination(dir, name.endsWith(EXT) ? name : name + EXT));
    }

    static synchronized void publish(Path file, String name) throws IOException {
        var library = new Library();
        library.index();
        library.save(file, name);
    }

    private void index() throws IOException {
        for (Path p : list(root,true)) if (schematic(p)) byHash.put(hash(p),p);
    }

    private void save(Path source, String title) throws IOException {
        String digest = hash(source);
        if (byHash.containsKey(digest)) return;
        String name = title.replaceAll("[^\\p{L}\\p{N} _-]+"," ").strip();
        if (name.isEmpty()) name = "Build";
        var dir = root.resolve("Minecraft AI");
        if (!Files.exists(dir)) folder(root,"Minecraft AI");
        String base = name.substring(0,Math.min(55,name.length()));
        String filename = base + EXT;
        if (Files.exists(dir.resolve(filename))) filename = base + " " + digest.substring(0,8) + EXT;
        var dest = destination(dir,filename);
        Files.copy(source,dest);
        byHash.put(digest,dest);
    }

    static synchronized void importBuilds(List<Chats.Chat> chats) throws IOException {
        new Library().collect(chats);
    }

    private void collect(List<Chats.Chat> chats) throws IOException {
        index();
        var titles = new HashMap<Path,String>();
        for (var chat : chats) titles.put(chat.dir(),chat.title());
        try (var dirs = Files.list(Workspace.ROOT)) {
            for (Path dir : dirs.filter(p -> p.getFileName().toString().matches("[a-f0-9-]{36}")
                    && Files.isDirectory(p, LinkOption.NOFOLLOW_LINKS)).toList()) {
                var title = titles.getOrDefault(dir,"Build");
                try (var files = Files.walk(dir,4)) {
                    for (var p : files.filter(Library::schematic).filter(path -> {
                        String parent = path.getParent().getFileName().toString();
                        return parent.equals("placements") || parent.equals("out");
                    }).toList()) save(p,title);
                }
            }
        }
    }
}
