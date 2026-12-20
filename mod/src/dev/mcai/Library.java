package dev.mcai;

import fi.dy.masa.litematica.data.DataManager;
import fi.dy.masa.litematica.data.SchematicHolder;
import java.io.IOException;
import java.nio.file.*;
import java.security.*;
import java.text.Normalizer;
import net.minecraft.nbt.NbtAccounter;
import net.minecraft.nbt.NbtIo;
import java.util.*;

final class Library {
    static final String EXT = ".litematic";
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

    boolean canDrop(Path source, Path folder) {
        return folder != null && source.startsWith(root) && !source.equals(root) && folder.startsWith(root)
            && !folder.startsWith(source) && !source.getParent().equals(folder)
            && !Files.exists(folder.resolve(source.getFileName()), LinkOption.NOFOLLOW_LINKS);
    }

    Path move(Path file, Path dir, String name) throws IOException {
        boolean folder = Files.isDirectory(file, LinkOption.NOFOLLOW_LINKS);
        if ((!folder && !schematic(file)) || !file.toRealPath().startsWith(root) || Files.isSameFile(file,root))
            throw new IOException("Choose a library file or folder");
        Path dest = destination(dir,folder || name.endsWith(EXT) ? name : name + EXT);
        if (dest.startsWith(file.toRealPath())) throw new IOException("Choose a folder outside this one");
        for (var schematic : SchematicHolder.getInstance().getAllSchematics()) {
            var source = schematic.getFile();
            if (source != null && Files.exists(source) && (folder ? source.toRealPath().startsWith(file.toRealPath())
                    : Files.isSameFile(source,file)))
                throw new IOException("Unload " + source.getFileName() + " before moving or renaming");
        }
        Path moved = Files.move(file,dest);
        if (!folder) LeaveAloneMask.moveSidecar(file, dest);
        return moved;
    }

    record Saved(String name, String digest) {}

    static Saved saved(Path workspace) throws IOException {
        var path = workspace.resolve("out/saved.json");
        if (Files.isRegularFile(path,LinkOption.NOFOLLOW_LINKS)) {
            var saved = Workspace.JSON.fromJson(Files.readString(path),Saved.class);
            if (saved!=null && hash(workspace.resolve("out/build.litematic")).equals(saved.digest)) return saved;
        }
        throw new IOException("For revisions use ./mcai game update ID_OR_FILE. For a new schematic use ./mcai game save --new \"Descriptive name\" before preview.");
    }

    private static String key(String name) {
        return Normalizer.normalize(name,Normalizer.Form.NFC).toLowerCase(Locale.ROOT);
    }

    Path save(Path workspace,String requested) throws IOException {
        String name = requested.strip().replaceAll("(?i)\\.litematic$","").strip();
        if (name.isBlank() || name.matches("(?i)(build|main|schematic|untitled|mcai_build|new chat)([ _-]*\\d*)")
                || name.matches("(?i)minecraft ai\\b.*") || name.codePoints().noneMatch(Character::isLetterOrDigit))
            throw new IOException("Give the schematic a descriptive name without a Minecraft AI prefix");
        if (name.startsWith(".") || name.contains("/") || name.contains("\\") || name.contains(":")
                || name.codePoints().anyMatch(Character::isISOControl)) throw new IOException("Invalid schematic name");
        String file = name+EXT;
        for (var p : list(root,true)) {
            if (key(p.getFileName().toString()).equals(key(file)))
                throw new IOException("A schematic named \""+name+"\" already exists at "+root.relativize(p)+". Choose a different name for a new schematic. For an edit use ./mcai game update with its placement ID or library path.");
        }
        var source = workspace.resolve("out/build.litematic");
        if (!schematic(source)) throw new IOException("Build out/build.litematic first");
        var data = NbtIo.readCompressed(source,NbtAccounter.uncompressedQuota());
        var metadata = data.getCompound("Metadata").orElseThrow(() -> new IOException("Missing schematic metadata"));
        metadata.putString("Name",name);
        var dir = root.resolve("Minecraft AI");
        if (!Files.exists(dir)) folder(root,"Minecraft AI");
        var dest = destination(dir,file);
        var temp = Files.createTempFile(source.getParent(),".named-",".tmp");
        try {
            NbtIo.writeCompressed(data,temp);
            var receipt = new Saved(name,hash(temp));
            Files.copy(temp,dest);
            Files.move(temp,source,StandardCopyOption.REPLACE_EXISTING);
            LeaveAloneMask.copySidecar(source, dest);
            Workspace.write(workspace.resolve("out/saved.json"),Workspace.JSON.toJson(receipt));
            return root.relativize(dest);
        } finally { Files.deleteIfExists(temp); }
    }

    Map<Path,Path> copies(List<Path> sources) throws IOException {
        var matches = new HashMap<Path,Path>();
        if (sources.isEmpty()) return matches;
        var index = new HashMap<String,Path>();
        var ambiguous = new HashSet<String>();
        for (var path : list(root,true)) if (schematic(path)) {
            var digest = hash(path);
            if (index.put(digest,path)!=null) ambiguous.add(digest);
        }
        for (var source : sources) if (schematic(source)) {
            var digest = hash(source);
            if (!ambiguous.contains(digest) && index.containsKey(digest)) matches.put(source,index.get(digest));
        }
        return matches;
    }
}
