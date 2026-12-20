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
        FinishedPreview.restore(net.minecraft.client.Minecraft.getInstance(), "Preview ended (placement hidden)");
        DataManager.getSchematicPlacementManager().removeSchematicPlacement(placement);
        if (DataManager.getSchematicPlacementManager().getAllPlacementsOfSchematic(schematic).isEmpty())
            SchematicHolder.getInstance().removeSchematic(schematic);
        material = null;
        placement = null;
        schematic = null;
        LeaveAloneMask.sync();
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

    /** How the placed design meets the world: what a survival player digs out, fills, and where it floats. */
    String report(Level level) {
        if (placement == null) return "";
        var origin = placement.getOrigin();
        var turn = placement.getRotation();
        var dig = new java.util.TreeMap<String, Integer>();
        int digTotal = 0, fluid = 0;
        var bottom = new java.util.HashMap<Long, BlockPos>();
        for (var b : material) {
            var pos = origin.offset(b.offset.rotate(turn));
            var old = level.getBlockState(pos);
            if (!old.getFluidState().isEmpty() && old.getFluidState().isSource()) fluid++;
            else if (!old.canBeReplaced() && !old.is(b.state.getBlock())) {
                dig.merge(WorldQuery.id(old).replace("minecraft:", ""), 1, Integer::sum);
                digTotal++;
            }
            long key = BlockPos.asLong(pos.getX(), 0, pos.getZ());
            var low = bottom.get(key);
            if (low == null || pos.getY() < low.getY()) bottom.put(key, pos);
        }
        int grounded = 0, float1 = 0, floatMore = 0, drop = 0;
        BlockPos firstFloat = null, firstDrop = null;
        for (var low : bottom.values()) {
            int gap = 0;
            var p = low.below();
            while (gap < 8 && p.getY() >= level.getMinY() && level.getBlockState(p).canBeReplaced()) { gap++; p = p.below(); }
            if (gap == 0) grounded++;
            else if (gap == 1) { float1++; if (firstFloat == null) firstFloat = low; }
            else if (gap < 4) { floatMore++; if (firstFloat == null) firstFloat = low; }
            else { drop++; if (firstDrop == null) firstDrop = low; }
        }
        var out = new StringBuilder();
        out.append("Ground: ").append(grounded).append(" of ").append(bottom.size()).append(" columns rest on the ground");
        if (float1 > 0) out.append(", ").append(float1).append(" float 1 block up");
        if (floatMore > 0) out.append(", ").append(floatMore).append(" float 2-3 blocks up");
        if (firstFloat != null) out.append(" (first at ").append(firstFloat.toShortString()).append(")");
        if (drop > 0) out.append(", ").append(drop).append(" sit over a drop of 4+ blocks, such as a hole or shaft (first at ")
            .append(firstDrop.toShortString()).append(")");
        out.append(".\nDig out: ");
        if (digTotal == 0) out.append("nothing");
        else {
            out.append(digTotal).append(" blocks (");
            var top = dig.entrySet().stream().sorted((a, c) -> c.getValue() - a.getValue()).limit(6)
                .map(e -> e.getValue() + " " + e.getKey()).toList();
            out.append(String.join(", ", top)).append(dig.size() > 6 ? ", ..." : "").append(")");
        }
        if (fluid > 0) out.append(". Fills ").append(fluid).append(" water or lava source blocks");
        return out.append(".").toString();
    }

    String show(Level level, Path file, BlockPos target, Pose plan, java.util.UUID id, String name) throws IOException {
        if (!Files.isRegularFile(file, LinkOption.NOFOLLOW_LINKS)) throw new IOException("No schematic yet. Ask for a build.");
        var next = LitematicaSchematic.createFromFile(file.getParent(), file.getFileName().toString());
        if (placement != null) throw new IOException("Placement already loaded");
        read(next);
        var fit = fit(level, target, dimensions, material, plan);
        schematic = next;
        SchematicHolder.getInstance().addSchematic(next, true);
        placement = SchematicPlacement.createFor(next, fit.origin, name, true, true, id);
        placement.setShouldBeSaved(false);
        placement.setRotation(fit.turn, null);
        DataManager.getSchematicPlacementManager().addSchematicPlacement(placement, true);
        LeaveAloneMask.sync();
        return "Preview at " + fit.origin.toShortString() + " · " + fit.turn.ordinal() * 90 + "°\n" + report(level);
    }
}
