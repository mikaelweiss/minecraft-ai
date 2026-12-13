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

record Area(BlockPos min, BlockPos size, BlockPos target, BlockPos player, String facing, String dimension, boolean selected) {
    static BlockPos focus(Minecraft mc) {
        if (mc.hitResult instanceof BlockHitResult hit && hit.getType() == HitResult.Type.BLOCK) return hit.getBlockPos();
        return mc.player.blockPosition().relative(mc.player.getDirection(), 5).below();
    }

    static Area current(Minecraft mc, BlockPos first, BlockPos second) {
        var target = focus(mc);
        boolean selected = first != null && second != null;
        var a = selected ? BlockPos.min(first, second) : target.offset(-12, -6, -12);
        var b = selected ? BlockPos.max(first, second) : target.offset(12, 14, 12);
        var min = a.atY(Math.max(mc.level.getMinY(), a.getY()));
        var end = b.atY(Math.min(mc.level.getMaxY(), b.getY()));
        var size = end.subtract(min).offset(1, 1, 1);
        if (size.getX() > 128 || size.getY() > 128 || size.getZ() > 128 ||
            (long)size.getX() * size.getY() * size.getZ() > 262144)
            throw new IllegalArgumentException("Select at most 262,144 blocks and 128 per side.");
        return new Area(min, size, target, mc.player.blockPosition(), mc.player.getDirection().getName(),
            mc.level.dimension().identifier().toString(), selected);
    }

    private static int[] xyz(BlockPos p) {
        return new int[]{p.getX(), p.getY(), p.getZ()};
    }

    record Context(String version, String dimension, int[] min, int[] size, int[] target, int[] player,
                   String facing, boolean selected, boolean singleplayer, long capturedAt, String snapshot) {}

    String context(boolean local, String snapshot) {
        return Workspace.JSON.toJson(new Context("26.3", dimension, xyz(min), xyz(size), xyz(target),
            xyz(player), facing, selected, local, System.currentTimeMillis(), snapshot));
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
