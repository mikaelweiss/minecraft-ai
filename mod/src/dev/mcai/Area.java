package dev.mcai;

import java.io.IOException;
import java.nio.file.*;
import java.util.List;
import net.minecraft.client.Minecraft;
import net.minecraft.core.BlockPos;
//? if >=26.4 {
import net.minecraft.core.Vec3i;
//?}
import net.minecraft.nbt.CompoundTag;
import net.minecraft.nbt.NbtIo;
import net.minecraft.server.MinecraftServer;
import net.minecraft.world.level.Level;
import net.minecraft.world.level.levelgen.structure.templatesystem.StructureTemplate;
import net.minecraft.world.level.storage.LevelResource;
import net.minecraft.world.phys.BlockHitResult;
import net.minecraft.world.phys.HitResult;

record Area(BlockPos min, BlockPos size, BlockPos target, BlockPos player, String facing, String dimension, int radius) {
    static BlockPos focus(Minecraft mc) {
        if (mc.hitResult instanceof BlockHitResult hit && hit.getType() == HitResult.Type.BLOCK) return hit.getBlockPos();
        return mc.player.blockPosition().relative(mc.player.getDirection(), 5).below();
    }

    static String dimension(Minecraft mc) { return mc.level.dimension().identifier().toString(); }

    static Area box(Minecraft mc, BlockPos a, BlockPos b) {
        BlockPos min = BlockPos.min(a, b), max = BlockPos.max(a, b);
        int[] size = new int[3];
        for (int i = 0; i < 3; i++) {
            long length = (long)xyz(max)[i] - xyz(min)[i] + 1;
            if (length > 262144) throw new IllegalArgumentException("Split the capture into smaller regions.");
            size[i] = (int)length;
        }
        if ((long)size[0] * size[1] * size[2] > 262144 || !mc.level.isInWorldBounds(min) || !mc.level.isInWorldBounds(max))
            throw new IllegalArgumentException("Capture up to 262,144 positions inside the world. Use find for loaded chunks.");
        return new Area(min, new BlockPos(size[0], size[1], size[2]), focus(mc), mc.player.blockPosition(),
            mc.player.getDirection().getName(), dimension(mc), 0);
    }

    static Area current(Minecraft mc, int radius) {
        if (radius < 1 || radius > 31) throw new IllegalArgumentException("Choose a radius from 1 to 31 blocks.");
        var player = mc.player.blockPosition();
        var min = player.offset(-radius, -radius, -radius);
        min = min.atY(Math.max(mc.level.getMinY(), min.getY()));
        int top = Math.min(mc.level.getMaxY(), player.getY() + radius);
        if (top < min.getY()) throw new IllegalArgumentException("Move closer to the build height range.");
        int width = radius * 2 + 1;
        var size = new BlockPos(width, top - min.getY() + 1, width);
        return new Area(min, size, focus(mc), player, mc.player.getDirection().getName(),
            mc.level.dimension().identifier().toString(), radius);
    }

    static int[] xyz(BlockPos p) {
        return new int[]{p.getX(), p.getY(), p.getZ()};
    }

    record Context(String version, String dimension, int[] min, int[] size, int[] target, int[] player,
                   String facing, int radius, boolean singleplayer, long capturedAt, String snapshot) {}

    static BlockPos savedTarget(Path dir) {
        try {
            var context = Workspace.JSON.fromJson(Files.readString(dir.resolve("context.json")), Context.class);
            return new BlockPos(context.target[0], context.target[1], context.target[2]);
        } catch (IOException | RuntimeException ignored) {
            return null;
        }
    }

    String context(boolean local, String snapshot) {
        return Workspace.JSON.toJson(new Context(Workspace.minecraft(), dimension, xyz(min), xyz(size), xyz(target),
            xyz(player), facing, radius, local, System.currentTimeMillis(), snapshot));
    }

    void capture(Level level, Path dir) throws IOException {
        var end = min.offset(size).offset(-1, -1, -1);
        if (!level.hasChunksAt(min, end)) throw new IOException("Move closer so the entire area is loaded.");
        //? if >=26.4 {
        var template = fillFromClient(level);
        //?} else {
        /*var template = new StructureTemplate();
        template.fillFromWorld(level, min, size, true, List.of());
        *///?}
        var tag = template.save(new CompoundTag());
        Path file = dir.resolve("area.tmp");
        NbtIo.writeCompressed(tag, file);
        Files.move(file, dir.resolve("area.nbt"), StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
    }

    //? if >=26.4 {
    // 26.4 only exposes createFromWorld, which needs a ServerLevel. Captures read the client level so they work on remote servers.
    private StructureTemplate fillFromClient(Level level) throws IOException {
        try {
            var constructor = StructureTemplate.class.getDeclaredConstructor();
            constructor.setAccessible(true);
            var template = constructor.newInstance();
            var fill = StructureTemplate.class.getDeclaredMethod("fillFromWorld", Level.class, BlockPos.class, Vec3i.class, boolean.class, List.class);
            fill.setAccessible(true);
            fill.invoke(template, level, min, size, true, List.of());
            return template;
        } catch (ReflectiveOperationException e) {
            throw new IOException("Minecraft could not capture the area.", e);
        }
    }
    //?}

    String snapshot(MinecraftServer server, Path workspace) throws IOException {
        Path world = server.getWorldPath(LevelResource.ROOT).toRealPath();
        if (!server.saveEverything(true, true, true)) throw new IOException("Minecraft could not flush the save.");
        Path copies = Files.createDirectories(workspace.resolve("copies"));
        if (copies.toRealPath().startsWith(world)) throw new IOException("Cannot nest a snapshot in a save");
        Path copy = Files.createTempDirectory(copies, "world-");
        try (var paths = Files.walk(world)) {
            for (var file : (Iterable<Path>) paths::iterator) {
                if (file.equals(world) || file.getFileName().toString().equals("session.lock")) continue;
                if (Files.isSymbolicLink(file)) throw new IOException("Cannot snapshot links in the save.");
                Path dest = copy.resolve(world.relativize(file));
                if (Files.isDirectory(file)) Files.createDirectories(dest);
                else if (Files.isRegularFile(file)) Files.copy(file, dest);
            }
        }
        String relative = workspace.relativize(copy).toString();
        Workspace.write(copy.resolve("mcai.json"), context(true, relative));
        Workspace.write(workspace.resolve("snapshot.txt"), relative);
        return relative;
    }
}
