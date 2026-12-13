package dev.mcai;

import java.io.IOException;
import java.nio.file.*;
import java.util.List;
import net.minecraft.client.Minecraft;
import net.minecraft.core.BlockPos;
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

    private static int[] xyz(BlockPos p) {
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
        return Workspace.JSON.toJson(new Context("26.3", dimension, xyz(min), xyz(size), xyz(target),
            xyz(player), facing, radius, local, System.currentTimeMillis(), snapshot));
    }

    void capture(Level level, Path dir) throws IOException {
        var end = min.offset(size).offset(-1, -1, -1);
        if (!level.hasChunksAt(min, end)) throw new IOException("Move closer so the entire area is loaded.");
        var template = new StructureTemplate();
        template.fillFromWorld(level, min, size, true, List.of());
        var tag = template.save(new CompoundTag());
        Path file = dir.resolve("area.tmp");
        NbtIo.writeCompressed(tag, file);
        Files.move(file, dir.resolve("area.nbt"), StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
    }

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
