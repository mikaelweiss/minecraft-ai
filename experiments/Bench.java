import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.attribute.FileTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.Locale;

import net.minecraft.core.BlockPos;
import net.minecraft.core.Direction;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.world.entity.EntitySpawnReason;
import net.minecraft.world.entity.EntityTypes;
import net.minecraft.world.entity.animal.bee.Bee;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.item.Items;
import net.minecraft.world.level.block.BeehiveBlock;
import net.minecraft.world.level.block.Block;
import net.minecraft.world.level.block.Blocks;
import net.minecraft.world.level.block.HopperBlock;
import net.minecraft.world.level.block.ObserverBlock;
import net.minecraft.world.level.block.entity.BeehiveBlockEntity;
import net.minecraft.world.level.block.entity.HopperBlockEntity;
import net.minecraft.world.level.material.Fluids;
import net.minecraft.world.ticks.ScheduledTick;

public final class Bench {
    private final TestWorld world;
    private final ServerLevel level;
    private static final BlockPos SAMPLE = new BlockPos(2, 66, 2);
    private static final int PAIRS = 16;
    private static final int BEE_COUNT = 12;
    private static final int HIVES = 4;
    private enum Workload { EMPTY, OBSERVERS, HOPPERS, BEES }

    private final ArrayList<String> rows = new ArrayList<>();

    private Bench(TestWorld world) {
        this.world = world;
        level = world.level;
    }

    public static void main(String[] args) throws Throwable {
        long start = System.nanoTime();
        TestWorld.launch(world -> {
            System.out.printf(Locale.ROOT, "BENCH startup_ms=%.3f%n", TestWorld.elapsed(start));
            new Bench(world).run(args);
        });
    }

    private static BlockPos pair(int i) {
        return SAMPLE.offset(3 * (i % 4), 0, 3 * (i / 4));
    }

    private static BlockPos hive(int i) {
        return new BlockPos(3 + 3 * i, 66, 2);
    }

    private HopperBlockEntity hopper(BlockPos pos) {
        return (HopperBlockEntity) level.getBlockEntity(pos);
    }

    private void place(Workload workload) {
        switch (workload) {
            case EMPTY -> {}
            case OBSERVERS -> {
                var observer = Blocks.OBSERVER.defaultBlockState();
                for (int i = 0; i < PAIRS; i++) {
                    level.setBlock(pair(i), observer.setValue(ObserverBlock.FACING, Direction.EAST), Block.UPDATE_ALL);
                    level.setBlock(pair(i).east(), observer.setValue(ObserverBlock.FACING, Direction.WEST), Block.UPDATE_ALL);
                }
            }
            case HOPPERS -> {
                var hopper = Blocks.HOPPER.defaultBlockState();
                for (int i = 0; i < PAIRS; i++) {
                    level.setBlock(pair(i), hopper.setValue(HopperBlock.FACING, Direction.EAST), Block.UPDATE_ALL);
                    level.setBlock(pair(i).east(), hopper.setValue(HopperBlock.FACING, Direction.WEST), Block.UPDATE_ALL);
                    hopper(pair(i)).setItem(0, new ItemStack(Items.STONE));
                }
            }
            case BEES -> {
                for (var p : BlockPos.betweenClosed(0, 64, 0, 15, 71, 15)) {
                    if (p.getY() == 64) level.setBlock(p, Blocks.GRASS_BLOCK.defaultBlockState(), Block.UPDATE_ALL);
                    else if (p.getY() == 71 || p.getX() == 0 || p.getX() == 15 || p.getZ() == 0 || p.getZ() == 15)
                        level.setBlock(p, Blocks.GLASS.defaultBlockState(), Block.UPDATE_ALL);
                }
                for (int i = 0; i < HIVES; i++) {
                    var hive = hive(i);
                    level.setBlock(hive, Blocks.BEEHIVE.defaultBlockState().setValue(BeehiveBlock.FACING, Direction.SOUTH), Block.UPDATE_ALL);
                    for (int j = 0; j < BEE_COUNT / HIVES; j++) {
                        var flower = hive.offset(0, -1, 4 + j * 2);
                        level.setBlock(flower, Blocks.DANDELION.defaultBlockState(), Block.UPDATE_ALL);
                        Bee bee = EntityTypes.BEE.create(level, EntitySpawnReason.COMMAND);
                        bee.snapTo(flower.getX() + .5, 66, flower.getZ() + .5);
                        bee.setHivePos(hive);
                        TestWorld.check(level.addFreshEntity(bee), "Bee failed to spawn");
                    }
                }
            }
        }
    }

    private void probeReset() throws Throwable {
        place(Workload.HOPPERS);
        var bee = EntityTypes.BEE.create(level, EntitySpawnReason.COMMAND);
        bee.snapTo(8, 68, 8);
        TestWorld.check(level.addFreshEntity(bee), "Missing probe bee");
        var deadline = level.getGameTime() + 10;
        level.getBlockTicks().schedule(new ScheduledTick<>(Blocks.OBSERVER, SAMPLE, deadline, 1));
        level.getFluidTicks().schedule(new ScheduledTick<>(Fluids.WATER, SAMPLE, deadline, 2));
        world.clearBlocks();
        TestWorld.check(level.getBlockTicks().hasScheduledTick(SAMPLE, Blocks.OBSERVER)
            && level.getFluidTicks().hasScheduledTick(SAMPLE, Fluids.WATER)
            && bee.isAlive(), "Expected residue after block-only reset");
        world.reset();
        world.verifyEmpty();
        for (int i = 0; i < 32; i++) world.step();
        world.verifyEmpty();
        System.out.println("BENCH reset probe passed");
    }

    private int emptyFullHives() {
        int full = 0;
        for (int i = 0; i < HIVES; i++) {
            var pos = hive(i);
            var state = level.getBlockState(pos);
            if (state.getValue(BeehiveBlock.HONEY_LEVEL) == BeehiveBlock.MAX_HONEY_LEVELS) {
                ((BeehiveBlock) state.getBlock()).resetHoneyLevel(level, state, pos);
                full++;
            }
        }
        return full;
    }

    private void verifyBees() {
        int bees = 0;
        for (var entity : level.getAllEntities()) if (entity instanceof Bee) bees++;
        for (var block : level.getChunk(0, 0).getBlockEntities().values()) {
            if (block instanceof BeehiveBlockEntity hive) bees += hive.getOccupantCount();
        }
        TestWorld.check(bees == BEE_COUNT, "Unexpected bee count: " + bees);
    }

    private int sample(Workload workload, BlockPos pos) {
        return switch (workload) {
            case EMPTY, BEES -> 0;
            case OBSERVERS -> level.getBlockState(pos).getValue(ObserverBlock.POWERED) ? 1 : 0;
            case HOPPERS -> hopper(pos).isEmpty() ? 0 : 1;
        };
    }

    private String trace(Workload workload) throws Throwable {
        place(workload);
        var result = new StringBuilder();
        for (int i = 0; i < 64; i++) {
            world.step();
            int reference = sample(workload, SAMPLE);
            for (int j = 1; j < PAIRS; j++)
                TestWorld.check(sample(workload, pair(j)) == reference, "Pairs diverged in " + workload);
            result.append(reference);
        }
        world.reset();
        world.verifyEmpty();
        TestWorld.check(result.indexOf("1") >= 0 && result.indexOf("0") >= 0, "Static trace");
        return result.toString();
    }

    private void checkReplay() throws Throwable {
        var observers = trace(Workload.OBSERVERS);
        var hoppers = trace(Workload.HOPPERS);
        for (int i = 0; i < 50; i++) {
            TestWorld.check(observers.equals(trace(Workload.OBSERVERS)), "Observer trace changed");
            TestWorld.check(hoppers.equals(trace(Workload.HOPPERS)), "Hopper trace changed");
        }
        System.out.println("BENCH 100 replays passed");
    }

    private void trial(Workload workload, int round, int ticks) throws Throwable {
        long start = System.nanoTime();
        place(workload);
        double setup = TestWorld.elapsed(start);
        long before = level.getGameTime();
        int previous = sample(workload, SAMPLE), events = 0, midpoint = 0;
        start = System.nanoTime();
        for (int i = 0; i < ticks; i++) {
            world.step();
            if (workload == Workload.BEES) {
                if ((i + 1) % 20 == 0) events += emptyFullHives();
            } else {
                int value = sample(workload, SAMPLE);
                if (value != previous) events++;
                previous = value;
            }
            if (i + 1 == ticks / 2) midpoint = events;
        }
        double duration = TestWorld.elapsed(start);
        TestWorld.check(level.getGameTime() == before + ticks, "World clock mismatch");
        if (workload == Workload.BEES) verifyBees();
        if (workload != Workload.EMPTY) TestWorld.check(midpoint > 0 && events > midpoint, workload + " inactive");
        start = System.nanoTime();
        world.reset();
        double clear = TestWorld.elapsed(start);
        world.verifyEmpty();
        var row = String.format(Locale.ROOT, "%d,%s,%d,%.3f,%.3f,%.3f,%.1f,%d,%d",
            round, workload, ticks, setup, duration, clear, ticks * 1000.0 / duration,
            events, level.getChunkSource().getLoadedChunksCount());
        rows.add(row);
        System.out.println("BENCH " + row);
    }

    private static HashMap<Path, FileTime> worldFiles() throws Exception {
        var files = new HashMap<Path, FileTime>();
        try (var paths = Files.walk(Path.of("worlds"))) {
            for (var path : paths.filter(Files::isRegularFile).toList())
                files.put(path, Files.getLastModifiedTime(path));
        }
        return files;
    }

    private void run(String[] args) throws Throwable {
        int rounds = args.length > 0 ? Integer.parseInt(args[0]) : 5;
        int ticks = args.length > 1 ? Integer.parseInt(args[1]) : 72000;
        TestWorld.check(rounds > 0 && ticks >= 12000, "Use at least 1 round and 12000 ticks");
        for (int i = 0; i < 200; i++) world.step();
        probeReset();
        checkReplay();
        rows.add("round,workload,ticks,setup_ms,run_ms,reset_ms,tps,events,loaded_chunks");
        var cases = Workload.values();
        for (var workload : cases) trial(workload, 0, 12000);
        var files = worldFiles();
        for (int round = 1; round <= rounds; round++) {
            for (int i = 0; i < cases.length; i++)
                trial(cases[(i + round) % cases.length], round, ticks);
            TestWorld.check(files.equals(worldFiles()), "World files changed in round " + round);
        }
        probeReset();
        Files.write(Path.of("results.csv"), rows);
    }
}
