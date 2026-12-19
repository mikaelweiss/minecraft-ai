import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

import net.minecraft.core.BlockPos;
import net.minecraft.core.Direction;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.world.Container;
import net.minecraft.world.WorldlyContainerHolder;
import net.minecraft.world.level.block.BasePressurePlateBlock;
import net.minecraft.world.level.block.BaseRailBlock;
import net.minecraft.world.level.block.Block;
import net.minecraft.world.level.block.Blocks;
import net.minecraft.world.level.block.ButtonBlock;
import net.minecraft.world.level.block.CopperBulbBlock;
import net.minecraft.world.level.block.DaylightDetectorBlock;
import net.minecraft.world.level.block.DiodeBlock;
import net.minecraft.world.level.block.EnderChestBlock;
import net.minecraft.world.level.block.LecternBlock;
import net.minecraft.world.level.block.LeverBlock;
import net.minecraft.world.level.block.LightningRodBlock;
import net.minecraft.world.level.block.NoteBlock;
import net.minecraft.world.level.block.ObserverBlock;
import net.minecraft.world.level.block.RedstoneTorchBlock;
import net.minecraft.world.level.block.SculkSensorBlock;
import net.minecraft.world.level.block.TargetBlock;
import net.minecraft.world.level.block.TripWireBlock;
import net.minecraft.world.level.block.TripWireHookBlock;
import net.minecraft.world.level.block.piston.PistonBaseBlock;
import net.minecraft.world.level.block.piston.PistonHeadBlock;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.gamerules.GameRules;
import net.minecraft.world.level.levelgen.structure.BoundingBox;
import net.minecraft.world.level.material.FluidState;
import net.minecraft.world.level.material.LavaFluid;
import net.minecraft.world.level.material.WaterFluid;

public class FluidCheck {
    private static final class TrackedBlock {
        final BlockPos pos;
        final Block initialBlock;
        final String blockId;
        String hitFluid;
        int hitTick = -1;

        TrackedBlock(BlockPos pos, Block initialBlock, String blockId) {
            this.pos = pos;
            this.initialBlock = initialBlock;
            this.blockId = blockId;
        }
    }

    private record Leak(
        int x, int y, int z,
        String fluid, boolean source, boolean falling, int level,
        boolean outsideBounds, String reason, String was
    ) {}

    private record Hit(
        int x, int y, int z,
        String block, String fluid, String effect, int tick, int[] from
    ) {}

    public static void main(String[] args) throws Throwable {
        TestWorld.check(args.length >= 6, "Expected originX originY originZ sizeX sizeY sizeZ [maxTicks] [pad] [outFile]");
        int originX = Integer.parseInt(args[0]);
        int originY = Integer.parseInt(args[1]);
        int originZ = Integer.parseInt(args[2]);
        int sx = Integer.parseInt(args[3]);
        int sy = Integer.parseInt(args[4]);
        int sz = Integer.parseInt(args[5]);
        int maxTicks = args.length > 6 ? Integer.parseInt(args[6]) : 2000;
        int pad = args.length > 7 ? Integer.parseInt(args[7]) : 16;
        Path outFile = Path.of(args.length > 8 ? args[8] : "result.json");
        TestWorld.check(sx > 0 && sy > 0 && sz > 0, "Expected positive schematic dimensions");
        TestWorld.check(maxTicks >= 1 && pad >= 0, "Expected maxTicks >= 1 and pad >= 0");

        TestWorld.launch(world -> {
            ServerLevel level = world.level;
            var server = level.getServer();
            server.getGameRules().set(GameRules.RANDOM_TICK_SPEED, 0, server);

            BlockPos o = TestWorld.ORIGIN;
            BoundingBox schemBox = new BoundingBox(
                o.getX(), o.getY(), o.getZ(),
                o.getX() + sx - 1, o.getY() + sy - 1, o.getZ() + sz - 1
            );
            int minScanY = Math.max(level.getMinY(), TestWorld.isCopy() ? o.getY() - pad : Math.min(o.getY(), 4));
            int maxScanY = Math.min(level.getMaxY(), o.getY() + sy);
            BoundingBox scanBox = new BoundingBox(
                o.getX() - pad, minScanY, o.getZ() - pad,
                o.getX() + sx - 1 + pad, maxScanY, o.getZ() + sz - 1 + pad
            );

            world.loadChunks(scanBox);

            Map<BlockPos, String> intendedFluids = new HashMap<>();
            if (TestWorld.isCopy()) {
                for (BlockPos p : BlockPos.betweenClosed(
                    scanBox.minX(), scanBox.minY(), scanBox.minZ(),
                    scanBox.maxX(), scanBox.maxY(), scanBox.maxZ())) {
                    if (schemBox.isInside(p)) continue;
                    String fluid = fluidName(level.getFluidState(p));
                    if (fluid != null) intendedFluids.put(p.immutable(), fluid);
                }
            }

            world.place(Path.of("input.nbt"));

            Map<BlockPos, String> initialBlocks = new HashMap<>();
            Map<BlockPos, TrackedBlock> containers = new LinkedHashMap<>();
            Map<BlockPos, TrackedBlock> redstone = new LinkedHashMap<>();
            int initialWater = 0;
            int initialLava = 0;

            for (BlockPos p : BlockPos.betweenClosed(
                schemBox.minX(), schemBox.minY(), schemBox.minZ(),
                schemBox.maxX(), schemBox.maxY(), schemBox.maxZ())) {
                BlockState state = level.getBlockState(p);
                FluidState fluidState = state.getFluidState();
                String fluid = fluidName(fluidState);
                if (fluid != null) {
                    BlockPos pos = p.immutable();
                    intendedFluids.put(pos, fluid);
                    if (fluid.equals("water")) initialWater++;
                    else initialLava++;
                    var type = fluidState.getType();
                    if (!level.getFluidTicks().hasScheduledTick(pos, type)) {
                        level.scheduleTick(pos, type, type.getTickDelay(level));
                    }
                }
                if (!state.isAir()) {
                    BlockPos pos = p.immutable();
                    String blockId = BuiltInRegistries.BLOCK.getKey(state.getBlock()).toString();
                    initialBlocks.put(pos, blockId);
                    if (isContainer(level, pos, state)) {
                        containers.put(pos, new TrackedBlock(pos, state.getBlock(), blockId));
                    } else if (isRedstone(state)) {
                        redstone.put(pos, new TrackedBlock(pos, state.getBlock(), blockId));
                    }
                }
            }

            int ticks = 0;
            int quiet = 0;
            boolean settled = false;
            while (ticks < maxTicks) {
                world.step();
                ticks++;
                observeTracked(level, containers, intendedFluids, ticks);
                observeTracked(level, redstone, intendedFluids, ticks);
                if (level.getFluidTicks().count() == 0) {
                    quiet++;
                    int needed = level.getBlockTicks().count() == 0 ? 2 : 5;
                    if (quiet >= needed) {
                        settled = true;
                        break;
                    }
                } else {
                    quiet = 0;
                }
            }

            Set<BlockPos> leakedPositions = new HashSet<>();
            List<Leak> leaks = new ArrayList<>();
            int finalWater = 0;
            int finalLava = 0;

            for (BlockPos p : BlockPos.betweenClosed(
                scanBox.minX(), scanBox.minY(), scanBox.minZ(),
                scanBox.maxX(), scanBox.maxY(), scanBox.maxZ())) {
                BlockState state = level.getBlockState(p);
                FluidState fluidState = state.getFluidState();
                String fluid = fluidName(fluidState);
                if (fluid == null) continue;
                if (fluid.equals("water")) finalWater++;
                else finalLava++;

                String expected = intendedFluids.get(p);
                if (fluid.equals(expected)) continue;

                BlockPos pos = p.immutable();
                leakedPositions.add(pos);
                boolean outside = !schemBox.isInside(pos);
                String was = outside ? "minecraft:air" : initialBlocks.getOrDefault(pos, "minecraft:air");
                String currentId = BuiltInRegistries.BLOCK.getKey(state.getBlock()).toString();
                String reason;
                if (outside) reason = "outside_bounds";
                else if (expected != null) reason = "fluid_replaced";
                else if (was.equals("minecraft:air")) reason = "unintended_air";
                else if (was.equals(currentId)) reason = "waterlogged";
                else reason = "washed_away";

                leaks.add(new Leak(
                    pos.getX() - o.getX() + originX,
                    pos.getY() - o.getY() + originY,
                    pos.getZ() - o.getZ() + originZ,
                    fluid,
                    fluidState.isSource(),
                    fluidState.isFalling(),
                    fluidState.getAmount(),
                    outside,
                    reason,
                    was
                ));
            }

            leaks.sort(Comparator.comparingInt((Leak l) -> l.outsideBounds() ? 0 : 1)
                .thenComparingInt(Leak::y)
                .thenComparingInt(Leak::x)
                .thenComparingInt(Leak::z));

            List<Hit> containerHits = collectHits(level, containers, leakedPositions, o, originX, originY, originZ, ticks);
            List<Hit> redstoneHits = collectHits(level, redstone, leakedPositions, o, originX, originY, originZ, ticks);

            Files.writeString(outFile, toJson(
                level.dimension().identifier().toString(),
                settled, ticks, maxTicks,
                initialWater, initialLava, finalWater, finalLava,
                leaks, containerHits, redstoneHits
            ));
        });
    }

    private static String fluidName(FluidState fluid) {
        if (fluid.isEmpty()) return null;
        var type = fluid.getType();
        if (type instanceof WaterFluid) return "water";
        if (type instanceof LavaFluid) return "lava";
        return null;
    }

    private static boolean isContainer(ServerLevel level, BlockPos pos, BlockState state) {
        if (state.hasBlockEntity() && level.getBlockEntity(pos) instanceof Container) return true;
        Block block = state.getBlock();
        return block instanceof EnderChestBlock || block instanceof WorldlyContainerHolder;
    }

    private static boolean isRedstone(BlockState state) {
        if (state.isSignalSource()) return true;
        Block block = state.getBlock();
        return block == Blocks.REDSTONE_WIRE
            || block == Blocks.REDSTONE_BLOCK
            || block == Blocks.REDSTONE_LAMP
            || block instanceof DiodeBlock
            || block instanceof RedstoneTorchBlock
            || block instanceof LeverBlock
            || block instanceof ButtonBlock
            || block instanceof BasePressurePlateBlock
            || block instanceof BaseRailBlock
            || block instanceof TripWireBlock
            || block instanceof TripWireHookBlock
            || block instanceof ObserverBlock
            || block instanceof PistonBaseBlock
            || block instanceof PistonHeadBlock
            || block instanceof TargetBlock
            || block instanceof SculkSensorBlock
            || block instanceof DaylightDetectorBlock
            || block instanceof NoteBlock
            || block instanceof CopperBulbBlock
            || block instanceof LightningRodBlock
            || block instanceof LecternBlock;
    }

    private static void observeTracked(
        ServerLevel level,
        Map<BlockPos, TrackedBlock> tracked,
        Map<BlockPos, String> intendedFluids,
        int tick
    ) {
        for (TrackedBlock tb : tracked.values()) {
            if (tb.hitFluid != null) continue;
            String fluid = fluidName(level.getFluidState(tb.pos));
            if (fluid != null && !fluid.equals(intendedFluids.get(tb.pos))) {
                tb.hitFluid = fluid;
                tb.hitTick = tick;
            }
        }
    }

    private static List<Hit> collectHits(
        ServerLevel level,
        Map<BlockPos, TrackedBlock> tracked,
        Set<BlockPos> leakedPositions,
        BlockPos o,
        int originX,
        int originY,
        int originZ,
        int finalTick
    ) {
        List<Hit> hits = new ArrayList<>();
        for (TrackedBlock tb : tracked.values()) {
            String directFluid = tb.hitFluid;
            int hitTick = tb.hitTick;
            if (directFluid == null && leakedPositions.contains(tb.pos)) {
                directFluid = fluidName(level.getFluidState(tb.pos));
                hitTick = finalTick;
            }
            int sx = tb.pos.getX() - o.getX() + originX;
            int sy = tb.pos.getY() - o.getY() + originY;
            int sz = tb.pos.getZ() - o.getZ() + originZ;
            if (directFluid != null) {
                Block afterBlock = level.getBlockState(tb.pos).getBlock();
                String effect = afterBlock != tb.initialBlock ? "washed_away" : "waterlogged";
                hits.add(new Hit(sx, sy, sz, tb.blockId, directFluid, effect, hitTick, null));
                continue;
            }
            for (Direction dir : Direction.values()) {
                BlockPos neighbor = tb.pos.relative(dir);
                if (!leakedPositions.contains(neighbor)) continue;
                String fluid = fluidName(level.getFluidState(neighbor));
                if (fluid == null) continue;
                int[] from = {
                    neighbor.getX() - o.getX() + originX,
                    neighbor.getY() - o.getY() + originY,
                    neighbor.getZ() - o.getZ() + originZ
                };
                hits.add(new Hit(sx, sy, sz, tb.blockId, fluid, "adjacent", -1, from));
                break;
            }
        }
        hits.sort(Comparator.comparingInt(Hit::y).thenComparingInt(Hit::x).thenComparingInt(Hit::z));
        return hits;
    }

    private static String toJson(
        String dimension,
        boolean settled,
        int ticks,
        int maxTicks,
        int initialWater,
        int initialLava,
        int finalWater,
        int finalLava,
        List<Leak> leaks,
        List<Hit> containers,
        List<Hit> redstone
    ) {
        StringBuilder sb = new StringBuilder();
        sb.append('{');
        sb.append("\"dimension\":").append(jsonString(dimension));
        sb.append(",\"settled\":").append(settled);
        sb.append(",\"ticks\":").append(ticks);
        sb.append(",\"maxTicks\":").append(maxTicks);
        sb.append(",\"initialFluids\":{\"water\":").append(initialWater).append(",\"lava\":").append(initialLava).append('}');
        sb.append(",\"finalFluids\":{\"water\":").append(finalWater).append(",\"lava\":").append(finalLava).append('}');
        sb.append(",\"leaks\":[");
        for (int i = 0; i < leaks.size(); i++) {
            if (i > 0) sb.append(',');
            Leak l = leaks.get(i);
            sb.append("{\"pos\":[").append(l.x()).append(',').append(l.y()).append(',').append(l.z()).append(']');
            sb.append(",\"fluid\":").append(jsonString(l.fluid()));
            sb.append(",\"source\":").append(l.source());
            sb.append(",\"falling\":").append(l.falling());
            sb.append(",\"level\":").append(l.level());
            sb.append(",\"outsideBounds\":").append(l.outsideBounds());
            sb.append(",\"reason\":").append(jsonString(l.reason()));
            sb.append(",\"was\":").append(jsonString(l.was())).append('}');
        }
        sb.append("],\"containers\":[");
        appendHits(sb, containers);
        sb.append("],\"redstone\":[");
        appendHits(sb, redstone);
        sb.append("]}\n");
        return sb.toString();
    }

    private static void appendHits(StringBuilder sb, List<Hit> hits) {
        for (int i = 0; i < hits.size(); i++) {
            if (i > 0) sb.append(',');
            Hit h = hits.get(i);
            sb.append("{\"pos\":[").append(h.x()).append(',').append(h.y()).append(',').append(h.z()).append(']');
            sb.append(",\"block\":").append(jsonString(h.block()));
            sb.append(",\"fluid\":").append(jsonString(h.fluid()));
            sb.append(",\"effect\":").append(jsonString(h.effect()));
            if (h.tick() >= 0) {
                sb.append(",\"tick\":").append(h.tick());
            }
            if (h.from() != null) {
                sb.append(",\"from\":[").append(h.from()[0]).append(',').append(h.from()[1]).append(',').append(h.from()[2]).append(']');
            }
            sb.append('}');
        }
    }

    private static String jsonString(String s) {
        StringBuilder sb = new StringBuilder(s.length() + 2);
        sb.append('"');
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            switch (c) {
                case '"' -> sb.append("\\\"");
                case '\\' -> sb.append("\\\\");
                case '\b' -> sb.append("\\b");
                case '\f' -> sb.append("\\f");
                case '\n' -> sb.append("\\n");
                case '\r' -> sb.append("\\r");
                case '\t' -> sb.append("\\t");
                default -> {
                    if (c < 0x20) sb.append(String.format(Locale.ROOT, "\\u%04x", (int) c));
                    else sb.append(c);
                }
            }
        }
        sb.append('"');
        return sb.toString();
    }
}
