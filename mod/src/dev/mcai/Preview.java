package dev.mcai;

import java.util.Map;
import java.util.LinkedHashMap;
import fi.dy.masa.litematica.data.DataManager;
import fi.dy.masa.litematica.data.SchematicHolder;
import fi.dy.masa.litematica.schematic.LitematicaSchematic;
import fi.dy.masa.litematica.schematic.placement.SchematicPlacement;
import java.io.IOException;
import java.nio.file.*;
import java.util.ArrayList;
import java.util.List;
import net.minecraft.core.BlockPos;
import net.minecraft.world.level.Level;
import net.minecraft.world.level.block.Rotation;
import net.minecraft.world.level.block.state.BlockState;

final class Preview {
    SchematicPlacement placement;
    private LitematicaSchematic schematic;
    private BlockPos dimensions;
    private List<Block> material;
    record Pose(int x, int y, int z, int rotation) {
        BlockPos pos() { return new BlockPos(x, y, z); }
        static Pose at(BlockPos p, int angle) { return new Pose(p.getX(), p.getY(), p.getZ(), angle); }
    }

    Pose pose() {
        if (placement == null) return null;
        var rotation = placement.getRotation();
        var low = BlockPos.min(BlockPos.ZERO, dimensions.offset(-1,-1,-1).rotate(rotation));
        return Pose.at(placement.getOrigin().offset(low), rotation.ordinal()*90);
    }

    Map<BlockPos, BlockState> blocks() {
        if (placement == null) throw new IllegalStateException("Load a preview first.");
        var result = new LinkedHashMap<BlockPos, BlockState>();
        for (var b : material) result.put(placement.getOrigin().offset(b.offset.rotate(placement.getRotation())),
            b.state.rotate(placement.getRotation()));
        return result;
    }

    private record Block(BlockPos offset, BlockState state) {}
    private record Fit(BlockPos origin, Rotation turn, int score) {}

    boolean visible() {
        return placement != null;
    }

    void hide() {
        if (placement == null) return;
        DataManager.getSchematicPlacementManager().removeSchematicPlacement(placement);
        if (DataManager.getSchematicPlacementManager().getAllPlacementsOfSchematic(schematic).isEmpty())
            SchematicHolder.getInstance().removeSchematic(schematic);
        material = null;
        placement = null;
        schematic = null;
    }

    private static int conflicts(Level level, List<Block> blocks, BlockPos origin, Rotation turn, int stride) {
        int n = 0;
        for (int i = 0; i < blocks.size(); i += stride) {
            var block = blocks.get(i);
            var old = level.getBlockState(origin.offset(block.offset.rotate(turn)));
            if (!old.canBeReplaced() && !old.is(block.state.getBlock())) n++;
        }
        return n;
    }

    private static Fit fit(Level level, BlockPos target, BlockPos size, List<Block> blocks, Pose plan) throws IOException {
        BlockPos requested = plan == null ? null : plan.pos();
        int angle = plan == null ? 0 : plan.rotation;
        Fit best = null;
        for (var turn : Rotation.values()) {
            if (requested != null && turn.ordinal() * 90 != angle) continue;
            BlockPos opposite = size.offset(-1, -1, -1).rotate(turn);
            BlockPos low = BlockPos.min(BlockPos.ZERO, opposite);
            BlockPos extent = BlockPos.max(BlockPos.ZERO, opposite).subtract(low).offset(1, 1, 1);
            BlockPos base = target.offset(-extent.getX() / 2, 1, -extent.getZ() / 2);
            int dx = Math.max(2, extent.getX() / 2);
            int dz = Math.max(2, extent.getZ() / 2);
            int[] xs = requested != null ? new int[]{0} : new int[]{0, -dx, dx};
            int[] zs = requested != null ? new int[]{0} : new int[]{0, -dz, dz};
            for (int x : xs) for (int z : zs) {
                BlockPos start = requested != null ? requested : base.offset(x, 0, z);
                BlockPos end = start.offset(extent).offset(-1, -1, -1);
                if (!level.isInWorldBounds(start) || !level.isInWorldBounds(end) || !level.hasChunksAt(start, end)) continue;
                BlockPos origin = start.subtract(low);
                int score = conflicts(level, blocks, origin, turn, Math.max(1, blocks.size() / 1024)) * 1000
                    + Math.abs(x) + Math.abs(z) + turn.ordinal();
                if (best == null || score < best.score) best = new Fit(origin, turn, score);
            }
        }
        if (best == null) throw new IOException("No fit in loaded space. Check rotation and out/placement.json.");
        return best;
    }

    void refresh() throws IOException {
        read(schematic);
    }

    static void validate(LitematicaSchematic schematic) throws IOException {
        if (schematic == null || schematic.getSubRegionCount() != 1) throw new IOException("Expected a single-region mcai schematic.");
        String region = schematic.getAreaPositions().keySet().iterator().next();
        var container = schematic.getSubRegionContainer(region);
        if (container == null) throw new IOException("Missing schematic blocks");
        var size = container.getSize();
        if (!BlockPos.ZERO.equals(schematic.getSubRegionPosition(region)) || (long)size.getX() * size.getY() * size.getZ() > 262144)
            throw new IOException("Preview needs a zero-based schematic up to 262,144 blocks.");
    }

    private void read(LitematicaSchematic schematic) throws IOException {
        validate(schematic);
        var container = schematic.getSubRegionContainer(schematic.getAreaPositions().keySet().iterator().next());
        dimensions = BlockPos.ZERO.offset(container.getSize());
        material = new ArrayList<>();
        for (var p : BlockPos.betweenClosed(BlockPos.ZERO, dimensions.offset(-1, -1, -1))) {
            var state = container.get(p.getX(), p.getY(), p.getZ());
            if (!state.isAir()) material.add(new Block(p.immutable(),state));
        }
    }

    String show(Level level, Path file, BlockPos target, Pose plan, java.util.UUID id, String name) throws IOException {
        if (!Files.isRegularFile(file, LinkOption.NOFOLLOW_LINKS)) throw new IOException("No schematic yet. Ask for a build.");
        var next = LitematicaSchematic.createFromFile(file.getParent(), file.getFileName().toString());
        if (placement != null) throw new IOException("Placement already loaded");
        read(next);
        var fit = fit(level, target, dimensions, material, plan);
        int occupied = conflicts(level, material, fit.origin, fit.turn, 1);
        schematic = next;
        SchematicHolder.getInstance().addSchematic(next, true);
        placement = SchematicPlacement.createFor(next, fit.origin, name, true, true, id);
        placement.setShouldBeSaved(false);
        placement.setRotation(fit.turn, null);
        DataManager.getSchematicPlacementManager().addSchematicPlacement(placement, true);
        return "Preview at " + fit.origin.toShortString() + " · " + fit.turn.ordinal() * 90 + "° · " + occupied + " blocks to replace";
    }
}
