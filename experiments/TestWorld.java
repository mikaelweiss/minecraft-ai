import java.lang.invoke.MethodHandle;
import java.lang.invoke.MethodHandles;
import java.lang.invoke.MethodType;
import java.nio.file.Path;
import java.nio.file.Files;
import net.minecraft.commands.Commands;
import net.minecraft.server.WorldLoader;
import net.minecraft.server.WorldStem;
import net.minecraft.server.packs.repository.PackRepository;
import net.minecraft.server.permissions.LevelBasedPermissionSet;
import net.minecraft.world.level.gamerules.GameRuleMap;
import java.util.ArrayList;
import java.util.Optional;
import java.util.concurrent.CompletableFuture;
import java.util.function.BooleanSupplier;

import net.minecraft.SharedConstants;
import net.minecraft.core.BlockPos;
import net.minecraft.core.Vec3i;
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
import net.minecraft.world.entity.item.ItemEntity;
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

    static final BlockPos ORIGIN = new BlockPos(Integer.getInteger("mcai.x", 0), Integer.getInteger("mcai.y", 64), Integer.getInteger("mcai.z", 0));
    private static final boolean COPY = Files.isRegularFile(Path.of("worlds/test/level.dat"));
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
        try (var server = COPY ? openCopy(storage, packs) : GameTestServer.create(Thread.currentThread(), storage, packs, Optional.empty(), false, 1)) {
            trial.run(new TestWorld(server));
        } finally {
            Util.shutdownExecutors();
        }
    }

    private static GameTestServer openCopy(LevelStorageSource.LevelStorageAccess storage, PackRepository packs) throws Exception {
        var tag = storage.getUnfixedDataTagWithFallback();
        var config = new WorldLoader.InitConfig(LevelStorageSource.getPackConfig(tag, packs, false),
            Commands.CommandSelection.DEDICATED, LevelBasedPermissionSet.OWNER);
        var stem = Util.<WorldStem>blockUntilDone(executor -> WorldLoader.load(config, context -> {
            var data = LevelStorageSource.getLevelDataAndDimensions(storage, tag, context.dataConfiguration(),
                context.datapackDimensions().lookupOrThrow(Registries.LEVEL_STEM), context.datapackWorldRegistries());
            return new WorldLoader.DataLoadOutput<>(data.worldDataAndGenSettings(), data.dimensions().dimensionsRegistryAccess());
        }, WorldStem::new, Util.backgroundExecutor(), executor)).get();
        var saved = LevelStorageSource.readExistingSavedData(storage, stem.registries().compositeAccess(), GameRuleMap.TYPE);
        var ctor = GameTestServer.class.getDeclaredConstructor(Thread.class, LevelStorageSource.LevelStorageAccess.class,
            PackRepository.class, WorldStem.class, Optional.class, boolean.class, int.class);
        ctor.setAccessible(true);
        var server = ctor.newInstance(Thread.currentThread(), storage, packs, stem, Optional.empty(), false, 1);
        saved.result().ifPresent(rules -> server.getGameRules().setAll(rules, null));
        return server;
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
        var dimension = System.getProperty("mcai.dimension", "minecraft:overworld");
        ServerLevel selected = null;
        for (var candidate : server.getAllLevels())
            if (candidate.dimension().identifier().toString().equals(dimension)) selected = candidate;
        if (selected == null) throw new IllegalArgumentException("Unknown dimension " + dimension);
        level = selected;
        if (!COPY) {
            var rules = server.getGameRules();
            rules.set(GameRules.ADVANCE_TIME, false, server);
            rules.set(GameRules.ADVANCE_WEATHER, false, server);
            rules.set(GameRules.SPAWN_MOBS, false, server);
        } else {
            end = ORIGIN.offset(Integer.getInteger("mcai.width", 16) - 1, Integer.getInteger("mcai.height", 16) - 1,
                Integer.getInteger("mcai.depth", 16) - 1);
        }
        loadArea();
    }

    static boolean isCopy() {
        return COPY;
    }

    private BoundingBox area() {
        return BoundingBox.fromCorners(ORIGIN, end);
    }

    private void loadArea() throws Throwable {
        loadChunks(area());
    }

    void loadChunks(BoundingBox box) throws Throwable {
        var chunks = box.intersectingChunks().toList();
        for (var chunk : chunks) level.setChunkForced(chunk.x(), chunk.z(), true);
        long start = System.nanoTime();
        while (chunks.stream().anyMatch(chunk ->
            !level.isPositionEntityTicking(chunk.getMiddleBlockPosition(ORIGIN.getY())) ||
            !level.isPositionTickingWithEntitiesLoaded(chunk.pack()))) {
            check(elapsed(start) < 15000, "Chunk never started ticking");
            step();
            Thread.sleep(1);
        }
    }

    void setTime(long ticks) {
        level.dimensionType().defaultClock().ifPresent(clock ->
            level.clockManager().setTotalTicks(clock, ticks));
        level.updateSkyBrightness();
    }

    void flushLight() throws Throwable {
        flushLight(16);
    }

    void flushLight(int margin) throws Throwable {
        var chunks = level.getChunkSource();
        var light = chunks.getLightEngine();
        var box = margin > 0 ? area().inflatedBy(margin, 0, margin) : area();
        var futures = new ArrayList<CompletableFuture<?>>();
        box.intersectingChunks().forEach(chunk -> futures.add(light.waitForPendingTasks(chunk.x(), chunk.z())));
        var all = CompletableFuture.allOf(futures.toArray(CompletableFuture[]::new));
        long start = System.nanoTime();
        while (!all.isDone() || light.hasLightWork()) {
            check(elapsed(start) < 30000, "Light engine never settled");
            while (chunks.pollTask()) {}
            light.tryScheduleUpdate();
            Thread.sleep(1);
        }
        all.join();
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
        // Back-to-back ticks leave no idle time for portal chunks to load.
        for (var dimension : level.getServer().getAllLevels()) {
            var chunks = dimension.getChunkSource();
            if (chunks.getPendingTasksCount() == 0) {
                chunks.getLightEngine().tryScheduleUpdate();
                continue;
            }
            while (chunks.pollTask()) {}
        }
    }

    void step(int ticks) throws Throwable {
        check(ticks >= 0, "Expected a nonnegative tick count");
        for (int i = 0; i < ticks; i++) step();
    }

    Vec3i place(Path file) throws Throwable {
        return place(file, 0);
    }

    Vec3i place(Path file, int margin) throws Throwable {
        var data = NbtIo.readCompressed(file, NbtAccounter.unlimitedHeap());
        var lookup = level.registryAccess().lookupOrThrow(Registries.BLOCK);
        var load = StructureTemplate.class.getMethod("load", net.minecraft.core.HolderGetter.class, net.minecraft.nbt.CompoundTag.class);
        StructureTemplate template;
        if (load.getReturnType() == void.class) {
            template = StructureTemplate.class.getConstructor().newInstance();
            load.invoke(template, lookup, data);
        } else {
            template = (StructureTemplate)load.invoke(null, lookup, data);
        }
        var size = template.getSize();
        var corner = ORIGIN.offset(Math.max(0, size.getX() - 1), Math.max(0, size.getY() - 1), Math.max(0, size.getZ() - 1));
        check(corner.getY() <= level.getMaxY(), "Structure exceeds world height");
        boolean expanded = !area().isInside(corner);
        if (expanded) end = BlockPos.max(end, corner);
        if (expanded || margin > 0) loadChunks(margin > 0 ? area().inflatedBy(margin, 0, margin) : area());
        var before = entities();
        paste(template, file);
        // Filled containers are pasted last, so dust standing on one drops off before it arrives. Paste again with everything in place.
        var pasted = entities();
        pasted.removeAll(before);
        if (pasted.stream().anyMatch(ItemEntity.class::isInstance)) {
            pasted.forEach(Entity::discard);
            paste(template, file);
        }
        return size;
    }

    private void paste(StructureTemplate template, Path file) {
        check(template.placeInWorld(level, ORIGIN, ORIGIN, new StructurePlaceSettings(),
            level.getRandom(), Block.UPDATE_CLIENTS), "Placement failed for " + file);
    }

    private ArrayList<Entity> entities() {
        var all = new ArrayList<Entity>();
        level.getAllEntities().forEach(all::add);
        return all;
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
        entities().forEach(Entity::discard);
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
