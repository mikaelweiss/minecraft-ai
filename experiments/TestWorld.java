import java.lang.invoke.MethodHandle;
import java.lang.invoke.MethodHandles;
import java.lang.invoke.MethodType;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Optional;
import java.util.function.BooleanSupplier;

import net.minecraft.SharedConstants;
import net.minecraft.core.BlockPos;
import net.minecraft.core.registries.Registries;
import net.minecraft.gametest.framework.GameTestServer;
import net.minecraft.nbt.NbtAccounter;
import net.minecraft.nbt.NbtIo;
import net.minecraft.server.Bootstrap;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.server.packs.repository.ServerPacksSource;
import net.minecraft.util.Util;
import net.minecraft.world.entity.Entity;
import net.minecraft.world.level.block.Block;
import net.minecraft.world.level.block.Blocks;
import net.minecraft.world.level.block.entity.BlockEntity;
import net.minecraft.world.level.gamerules.GameRules;
import net.minecraft.world.level.levelgen.structure.BoundingBox;
import net.minecraft.world.level.levelgen.structure.templatesystem.StructurePlaceSettings;
import net.minecraft.world.level.levelgen.structure.templatesystem.StructureTemplate;
import net.minecraft.world.level.storage.LevelStorageSource;

final class TestWorld {
    interface Trial {
        void run(TestWorld world) throws Throwable;
    }

    static final BlockPos ORIGIN = new BlockPos(0, 64, 0);
    private BlockPos end = ORIGIN.offset(15, 15, 15);
    final ServerLevel level;
    private final MethodHandle tick;
    private final MethodHandle drain;
    private static final BooleanSupplier NO_IDLE_TIME = () -> false;

    static void launch(Trial trial) throws Throwable {
        SharedConstants.tryDetectVersion();
        Bootstrap.bootStrap();
        var storage = LevelStorageSource.createDefault(Path.of("worlds")).createAccess("test");
        var packs = ServerPacksSource.createPackRepository(storage);
        try (var server = GameTestServer.create(Thread.currentThread(), storage, packs, Optional.empty(), false, 1)) {
            trial.run(new TestWorld(server));
        } finally {
            Util.shutdownExecutors();
        }
    }

    private TestWorld(GameTestServer server) throws Throwable {
        var lookup = MethodHandles.privateLookupIn(GameTestServer.class, MethodHandles.lookup());
        var init = lookup.findVirtual(GameTestServer.class, "initServer", MethodType.methodType(boolean.class));
        if (!(boolean) init.invokeExact(server)) throw new IllegalStateException("Server init failed");
        // GameTestServer's override shuts down the JVM when the registered test suite ends.
        tick = lookup.findSpecial(MinecraftServer.class, "tickServer",
            MethodType.methodType(void.class, BooleanSupplier.class), GameTestServer.class).bindTo(server);
        drain = lookup.findVirtual(GameTestServer.class, "waitUntilNextTick",
            MethodType.methodType(void.class)).bindTo(server);
        server.setAutoSave(false);
        // setAutoSave(false) skips chunks but the periodic save still writes world metadata.
        MethodHandles.privateLookupIn(MinecraftServer.class, MethodHandles.lookup())
            .findVarHandle(MinecraftServer.class, "ticksUntilAutosave", int.class).set(server, Integer.MAX_VALUE);
        level = server.overworld();
        var rules = server.getGameRules();
        rules.set(GameRules.ADVANCE_TIME, false, server);
        rules.set(GameRules.ADVANCE_WEATHER, false, server);
        rules.set(GameRules.SPAWN_MOBS, false, server);
        loadArea();
    }

    private BoundingBox area() {
        return BoundingBox.fromCorners(ORIGIN, end);
    }

    private void loadArea() throws Throwable {
        var chunks = area().intersectingChunks().toList();
        for (var chunk : chunks) level.setChunkForced(chunk.x(), chunk.z(), true);
        long start = System.nanoTime();
        while (chunks.stream().anyMatch(chunk ->
            !level.isPositionEntityTicking(chunk.getMiddleBlockPosition(ORIGIN.getY())) ||
            !level.isPositionTickingWithEntitiesLoaded(chunk.pack()))) {
            check(elapsed(start) < 15000, "Chunk never started ticking");
            step();
            while (level.getChunkSource().pollTask()) {}
            Thread.sleep(1);
        }
    }

    Iterable<BlockEntity> blockEntities() {
        var entities = new ArrayList<BlockEntity>();
        for (var chunk : area().intersectingChunks().toList())
            entities.addAll(level.getChunk(chunk.x(), chunk.z()).getBlockEntities().values());
        return entities;
    }

    void step() throws Throwable {
        tick.invokeExact(NO_IDLE_TIME);
        drain.invokeExact();
    }

    void step(int ticks) throws Throwable {
        check(ticks >= 0, "Expected a nonnegative tick count");
        for (int i = 0; i < ticks; i++) step();
    }

    void place(Path file) throws Throwable {
        var data = NbtIo.readCompressed(file, NbtAccounter.unlimitedHeap());
        var template = StructureTemplate.load(level.registryAccess().lookupOrThrow(Registries.BLOCK), data);
        var size = template.getSize();
        var corner = ORIGIN.offset(size.getX() - 1, size.getY() - 1, size.getZ() - 1);
        check(corner.getY() <= level.getMaxY(), "Structure exceeds world height");
        if (!area().isInside(corner)) {
            end = BlockPos.max(end, corner);
            loadArea();
        }
        check(template.placeInWorld(level, ORIGIN, ORIGIN, new StructurePlaceSettings(),
            level.getRandom(), Block.UPDATE_CLIENTS), "Placement failed for " + file);
    }

    static double elapsed(long start) {
        return (System.nanoTime() - start) / 1e6;
    }

    static void check(boolean pass, String message) {
        if (!pass) throw new IllegalStateException(message);
    }

    void clearBlocks() {
        for (var p : BlockPos.betweenClosed(ORIGIN, end)) {
            if (!level.getBlockState(p).isAir())
                level.setBlock(p, Blocks.AIR.defaultBlockState(), Block.UPDATE_SKIP_ALL_SIDEEFFECTS);
        }
    }

    void reset() {
        clearBlocks();
        var entities = new ArrayList<Entity>();
        level.getAllEntities().forEach(entities::add);
        for (var entity : entities) entity.discard();
        var area = area();
        level.getBlockTicks().clearArea(area);
        level.getFluidTicks().clearArea(area);
        level.clearBlockEvents(area);
    }

    void verifyEmpty() {
        check(!level.getAllEntities().iterator().hasNext(), "Entity leaked");
        check(!blockEntities().iterator().hasNext(), "Block entity leaked");
        check(level.getBlockTicks().count() == 0, "Scheduled block tick leaked");
        check(level.getFluidTicks().count() == 0, "Scheduled fluid tick leaked");
        for (var p : BlockPos.betweenClosed(ORIGIN, end))
            check(level.getBlockState(p).isAir(), "Block leaked");
    }
}
