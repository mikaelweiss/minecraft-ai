package dev.mcai;

import com.google.gson.JsonParser;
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
    private SchematicPlacement placement;
    private LitematicaSchematic schematic;
    private record Block(BlockPos offset, BlockState state) {}
    private record Fit(BlockPos origin, Rotation turn, int score) {}

    boolean visible() {
        return placement != null;
    }

    void hide() {
        if (placement == null) return;
        DataManager.getSchematicPlacementManager().removeSchematicPlacement(placement);
        SchematicHolder.getInstance().removeSchematic(schematic);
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

    private static Fit fit(Level level, Area area, BlockPos size, List<Block> blocks, Path plan) throws IOException {
        BlockPos requested = null;
        int angle = 0;
        if (Files.isRegularFile(plan, LinkOption.NOFOLLOW_LINKS)) {
            var json = JsonParser.parseString(Files.readString(plan)).getAsJsonObject();
            requested = new BlockPos(json.get("x").getAsInt(), json.get("y").getAsInt(), json.get("z").getAsInt());
            angle = json.has("rotation") ? json.get("rotation").getAsInt() : 0;
        }
        Fit best = null;
        for (var turn : Rotation.values()) {
            if (requested != null && turn.ordinal() * 90 != angle) continue;
            BlockPos opposite = size.offset(-1, -1, -1).rotate(turn);
            BlockPos low = BlockPos.min(BlockPos.ZERO, opposite);
            BlockPos extent = BlockPos.max(BlockPos.ZERO, opposite).subtract(low).offset(1, 1, 1);
            BlockPos spare = area.size().subtract(extent);
            if (area.selected() && (spare.getX() < 0 || spare.getY() < 0 || spare.getZ() < 0)) continue;
            BlockPos base = area.selected() ? area.min().offset(spare.getX() / 2, 0, spare.getZ() / 2)
                : area.target().offset(-extent.getX() / 2, 1, -extent.getZ() / 2);
            int dx = area.selected() ? spare.getX() / 2 : Math.max(2, extent.getX() / 2);
            int dz = area.selected() ? spare.getZ() / 2 : Math.max(2, extent.getZ() / 2);
            int[] xs = requested != null ? new int[]{0} : new int[]{0, -dx, area.selected() ? spare.getX() - dx : dx};
            int[] zs = requested != null ? new int[]{0} : new int[]{0, -dz, area.selected() ? spare.getZ() - dz : dz};
            for (int x : xs) for (int z : zs) {
                BlockPos start = requested != null ? requested : base.offset(x, 0, z);
                BlockPos end = start.offset(extent).offset(-1, -1, -1);
                if (area.selected() && (!within(area, start) || !within(area, end))) continue;
                if (!level.isInWorldBounds(start) || !level.isInWorldBounds(end) || !level.hasChunksAt(start, end)) continue;
                BlockPos origin = start.subtract(low);
                int score = conflicts(level, blocks, origin, turn, Math.max(1, blocks.size() / 1024)) * 1000
                    + Math.abs(x) + Math.abs(z) + turn.ordinal();
                if (best == null || score < best.score) best = new Fit(origin, turn, score);
            }
        }
        if (best == null) throw new IOException("No fit in loaded space. Check selection, rotation and out/placement.json.");
        return best;
    }

    private static boolean within(Area area, BlockPos p) {
        var delta = p.subtract(area.min());
        return delta.getX() >= 0 && delta.getY() >= 0 && delta.getZ() >= 0 &&
            delta.getX() < area.size().getX() && delta.getY() < area.size().getY() && delta.getZ() < area.size().getZ();
    }

    String show(Level level, Path workspace, Area area) throws IOException {
        Path file = workspace.resolve("out/build.litematic");
        if (!Files.isRegularFile(file, LinkOption.NOFOLLOW_LINKS)) throw new IOException("No schematic yet. Ask for a build.");
        var next = LitematicaSchematic.createFromFile(file.getParent(), file.getFileName().toString());
        if (next == null || next.getSubRegionCount() != 1) throw new IOException("Expected a single-region mcai schematic.");
        String region = next.getAreaPositions().keySet().iterator().next();
        var container = next.getSubRegionContainer(region);
        var size = BlockPos.ZERO.offset(container.getSize());
        if (!BlockPos.ZERO.equals(next.getSubRegionPosition(region)) || (long)size.getX() * size.getY() * size.getZ() > 262144)
            throw new IOException("Preview needs a zero-based schematic up to 262,144 blocks.");
        var blocks = new ArrayList<Block>();
        for (var p : BlockPos.betweenClosed(BlockPos.ZERO, size.offset(-1, -1, -1))) {
            var state = container.get(p.getX(), p.getY(), p.getZ());
            if (!state.isAir()) blocks.add(new Block(p.immutable(), state));
        }
        var fit = fit(level, area, size, blocks, file.resolveSibling("placement.json"));
        int occupied = conflicts(level, blocks, fit.origin, fit.turn, 1);
        hide();
        schematic = next;
        SchematicHolder.getInstance().addSchematic(next, true);
        placement = SchematicPlacement.createFor(next, fit.origin, "Minecraft AI", true, true);
        placement.setShouldBeSaved(false);
        placement.setRotation(fit.turn, null);
        DataManager.getSchematicPlacementManager().addSchematicPlacement(placement, true);
        return "Preview at " + fit.origin.toShortString() + " · " + fit.turn.ordinal() * 90 + "° · " + occupied + " blocks to replace";
    }
}
