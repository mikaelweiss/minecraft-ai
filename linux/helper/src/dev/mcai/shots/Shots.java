package dev.mcai.shots;

import com.google.gson.Gson;
import com.google.gson.JsonObject;
import com.mojang.blaze3d.platform.InputConstants;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.CompletableFuture;
import net.fabricmc.api.ClientModInitializer;
import net.fabricmc.fabric.api.client.event.lifecycle.v1.ClientTickEvents;
import net.fabricmc.fabric.api.client.rendering.v1.level.LevelRenderEvents;
import net.minecraft.client.KeyMapping;
import net.minecraft.client.Minecraft;
import net.minecraft.client.Screenshot;
import net.minecraft.client.gui.screens.TitleScreen;
import net.minecraft.core.BlockPos;
import net.minecraft.core.Vec3i;
import net.minecraft.core.registries.Registries;
import net.minecraft.nbt.NbtAccounter;
import net.minecraft.nbt.NbtIo;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.util.Util;
import net.minecraft.world.entity.Entity;
import net.minecraft.world.entity.item.ItemEntity;
import net.minecraft.world.entity.player.Player;
import net.minecraft.world.level.GameType;
import net.minecraft.world.level.LevelSettings;
import net.minecraft.world.level.WorldDataConfiguration;
import net.minecraft.world.level.block.Block;
import net.minecraft.world.level.chunk.status.ChunkStatus;
import net.minecraft.world.level.gamerules.GameRules;
import net.minecraft.world.level.levelgen.WorldOptions;
import net.minecraft.world.level.levelgen.presets.WorldPresets;
import net.minecraft.world.level.levelgen.structure.BoundingBox;
import net.minecraft.world.level.levelgen.structure.templatesystem.StructurePlaceSettings;
import net.minecraft.world.level.levelgen.structure.templatesystem.StructureTemplate;
import net.minecraft.world.phys.AABB;
import net.minecraft.world.phys.Vec3;

/**
 * Runs the JSON orders a script drops in the folder named by -Dmcai.shots, one at a time and in name order.
 * NAME.json is answered with NAME.done, which holds {"ok":true,...} or {"ok":false,"error":"..."}.
 */
public final class Shots implements ClientModInitializer {
    private static final Gson GSON = new Gson();
    /** Room around a build for things that spread out of it, such as water. */
    private static final int MARGIN = 8;
    private static final long TIMEOUT_MS = 60_000;
    private static final int STEADY_FRAMES = 5;

    private interface Job {
        /** Called every client tick until it returns the answer. */
        JsonObject tick(Minecraft mc) throws Exception;
    }

    private record Before(ServerLevel level, BlockPos corner, StructureTemplate blocks) {}

    private final Path inbox = Path.of(System.getProperty("mcai.shots", "shots"));
    private Path order;
    private Job job;
    private long started;
    private int frames;
    private boolean ready;
    private Before before;

    @Override public void onInitializeClient() {
        LevelRenderEvents.END_MAIN.register(ctx -> frames++);
        ClientTickEvents.END_CLIENT_TICK.register(this::tick);
    }

    private void tick(Minecraft mc) {
        try {
            if (!ready) {
                String create = System.getProperty("mcai.createFlat");
                if (create != null && mc.level == null && mc.gui.overlay() == null && mc.gui.screen() instanceof TitleScreen) {
                    createFlat(mc, create);
                    return;
                }
                if (mc.level == null || mc.player == null || mc.gui.overlay() != null || frames == 0) return;
                if (create != null) quietRules(mc);
                Files.createDirectories(inbox);
                Files.writeString(inbox.resolve("ready"), "");
                ready = true;
            }
            if (job == null) next(mc);
            if (job == null) return;
            var answer = job.tick(mc);
            if (answer == null && Util.getMillis() - started > TIMEOUT_MS) {
                var screen = mc.gui.screen();
                throw new IllegalStateException("Not finished after " + TIMEOUT_MS / 1000 + " seconds"
                    + (screen == null ? "" : " with " + screen.getClass().getSimpleName() + " open"));
            }
            if (answer != null) finish(answer);
        } catch (Throwable e) {
            if (order == null) throw new RuntimeException(e);
            var cause = e instanceof java.util.concurrent.CompletionException && e.getCause() != null ? e.getCause() : e;
            var answer = new JsonObject();
            answer.addProperty("ok", false);
            answer.addProperty("error", cause.getMessage() == null ? cause.toString() : cause.getMessage());
            finish(answer);
        }
    }

    private void next(Minecraft mc) throws Exception {
        try (var files = Files.list(inbox)) {
            order = files.filter(f -> f.toString().endsWith(".json")).min(Comparator.naturalOrder()).orElse(null);
        }
        if (order == null) return;
        started = Util.getMillis();
        var in = GSON.fromJson(Files.readString(order), JsonObject.class);
        job = switch (in.get("do").getAsString()) {
            case "place" -> place(mc, in);
            case "shot" -> shot(mc, in);
            case "command" -> command(mc, in.get("command").getAsString());
            case "key" -> key(in.get("key").getAsString());
            case "stop" -> client -> { client.stop(); return ok(); };
            case String other -> throw new IllegalArgumentException("Unknown order " + other);
        };
    }

    private void finish(JsonObject answer) {
        try {
            var name = order.getFileName().toString().replaceFirst("\\.json$", ".done");
            var partial = inbox.resolve(name + ".partial");
            Files.writeString(partial, GSON.toJson(answer));
            Files.delete(order);
            Files.move(partial, inbox.resolve(name), StandardCopyOption.ATOMIC_MOVE);
        } catch (Exception e) { throw new RuntimeException(e); }
        order = null;
        job = null;
    }

    private static JsonObject ok() {
        var answer = new JsonObject();
        answer.addProperty("ok", true);
        return answer;
    }

    private static void createFlat(Minecraft mc, String name) {
        var settings = new LevelSettings(name, GameType.CREATIVE, LevelSettings.DifficultySettings.DEFAULT, true, WorldDataConfiguration.DEFAULT);
        mc.createWorldOpenFlows().createFreshLevel(name, settings, new WorldOptions(0, false, false),
            registries -> registries.lookupOrThrow(Registries.WORLD_PRESET).getOrThrow(WorldPresets.FLAT).value().createWorldDimensions(),
            mc.gui.screen());
    }

    /** Keeps the light, the weather and the mobs the same in every picture. */
    private static void quietRules(Minecraft mc) {
        var server = mc.getSingleplayerServer();
        server.executeBlocking(() -> {
            var rules = server.getGameRules();
            rules.set(GameRules.ADVANCE_TIME, false, server);
            rules.set(GameRules.ADVANCE_WEATHER, false, server);
            rules.set(GameRules.SPAWN_MOBS, false, server);
            // Killing a slime would leave small ones behind.
            var mobs = new ArrayList<Entity>();
            for (var entity : player(mc).level().getAllEntities()) if (!(entity instanceof Player)) mobs.add(entity);
            mobs.forEach(Entity::discard);
        });
    }

    private static ServerPlayer player(Minecraft mc) {
        return mc.getSingleplayerServer().getPlayerList().getPlayer(mc.player.getUUID());
    }

    private static Job when(CompletableFuture<JsonObject> work) {
        return mc -> work.isDone() ? work.join() : null;
    }

    private static Job command(Minecraft mc, String text) {
        var server = mc.getSingleplayerServer();
        return when(server.submit(() -> {
            boolean[] worked = { false };
            server.getCommands().performPrefixedCommand(server.createCommandSourceStack().withCallback((success, result) -> worked[0] = success), text);
            if (!worked[0]) throw new IllegalArgumentException("The game refused the command \"" + text + "\". The reason is in the client log.");
            return ok();
        }));
    }

    /** Presses a key the way the game does it, so the mod under test sees a normal key press. */
    private static Job key(String name) {
        KeyMapping.click(InputConstants.getKey(name));
        return mc -> ok();
    }

    /** Puts back what the last build covered, then places a vanilla structure file with its lowest corner at x y z. */
    private Job place(Minecraft mc, JsonObject in) throws Exception {
        var data = NbtIo.readCompressed(Path.of(in.get("file").getAsString()), NbtAccounter.unlimitedHeap());
        var corner = new BlockPos(in.get("x").getAsInt(), in.get("y").getAsInt(), in.get("z").getAsInt());
        var server = mc.getSingleplayerServer();
        var placed = server.submit(() -> {
            var level = player(mc).level();
            if (before != null) {
                clearEntities(before.level, before.corner, before.blocks.getSize());
                restore(before);
                before = null;
            }
            var build = StructureTemplate.load(level.registryAccess().lookupOrThrow(Registries.BLOCK), data);
            var size = build.getSize();
            if (corner.getY() < level.getMinY() || corner.getY() + size.getY() - 1 > level.getMaxY())
                throw new IllegalArgumentException("The build does not fit between y " + level.getMinY() + " and " + level.getMaxY());
            int low = Math.max(level.getMinY(), corner.getY() - MARGIN);
            int high = Math.min(level.getMaxY(), corner.getY() + size.getY() - 1 + MARGIN);
            var from = new BlockPos(corner.getX() - MARGIN, low, corner.getZ() - MARGIN);
            var area = new Vec3i(size.getX() + 2 * MARGIN, high - low + 1, size.getZ() + 2 * MARGIN);
            before = new Before(level, from, StructureTemplate.createFromWorld(level, from, area, "", true, List.of()));

            paste(level, corner, build);
            // Filled containers arrive last, so dust on top of one drops off. Paste again with everything in place, like TestWorld does.
            var items = level.getEntitiesOfClass(ItemEntity.class, box(from, area));
            if (!items.isEmpty()) {
                clearEntities(level, corner, size);
                paste(level, corner, build);
            }
            var answer = ok();
            answer.add("size", GSON.toJsonTree(new int[] { size.getX(), size.getY(), size.getZ() }));
            return answer;
        });
        return new Job() {
            private int ticks;

            @Override public JsonObject tick(Minecraft mc) {
                // The client hears of the change a tick later. Then the last build's smoke and flames can go.
                if (!placed.isDone() || ticks++ < 2) return null;
                mc.particleEngine.clearParticles();
                return placed.join();
            }
        };
    }

    private static AABB box(BlockPos corner, Vec3i size) {
        return AABB.of(BoundingBox.fromCorners(corner, corner.offset(size.getX() - 1, size.getY() - 1, size.getZ() - 1)));
    }

    private static void clearEntities(ServerLevel level, BlockPos corner, Vec3i size) {
        level.getEntitiesOfClass(Entity.class, box(corner, size), e -> !(e instanceof Player)).forEach(Entity::discard);
    }

    /** Swaps the blocks without the drops and neighbor updates of breaking them. */
    private static void restore(Before before) {
        before.blocks.placeInWorld(before.level, before.corner, before.corner, new StructurePlaceSettings().setKnownShape(true),
            before.level.getRandom(), Block.UPDATE_CLIENTS | Block.UPDATE_SKIP_ALL_SIDEEFFECTS);
    }

    private static void paste(ServerLevel level, BlockPos corner, StructureTemplate blocks) {
        if (!blocks.placeInWorld(level, corner, corner, new StructurePlaceSettings(), level.getRandom(), Block.UPDATE_CLIENTS))
            throw new IllegalStateException("The game refused to place the build");
    }

    /** Moves the player's eyes to x y z, waits until the view stops changing and saves what the game drew. */
    private Job shot(Minecraft mc, JsonObject in) {
        var file = Path.of(in.get("file").getAsString());
        boolean interfaceShown = in.has("interface") && in.get("interface").getAsBoolean();
        boolean moves = in.has("x");
        int wait = in.has("ticks") ? in.get("ticks").getAsInt() : 0;
        if (!interfaceShown) {
            mc.gui.setScreen(null);
            mc.gui.toastManager().clear();
        }
        if (mc.gui.hud.isHidden() == interfaceShown) mc.gui.hud.toggle();

        Vec3 feet = moves ? new Vec3(in.get("x").getAsDouble(), in.get("y").getAsDouble() - mc.player.getEyeHeight(), in.get("z").getAsDouble()) : null;
        float yaw = moves ? in.get("yaw").getAsFloat() : 0, pitch = moves ? in.get("pitch").getAsFloat() : 0;
        if (moves) mc.getSingleplayerServer().execute(() -> {
            var player = player(mc);
            player.getAbilities().flying = true;
            player.onUpdateAbilities();
            player.teleportTo(player.level(), feet.x, feet.y, feet.z, Set.of(), yaw, pitch, true);
        });

        var saved = new CompletableFuture<JsonObject>();
        return new Job() {
            private int ticks, sections = -1, steadySince;
            private boolean taken;

            @Override public JsonObject tick(Minecraft mc) {
                if (taken) return saved.isDone() ? saved.join() : null;
                ticks++;
                if (moves) {
                    if (mc.player.position().distanceToSqr(feet) > 1) return null;
                    mc.player.getAbilities().flying = true;
                    mc.player.setDeltaMovement(Vec3.ZERO);
                    mc.player.snapTo(feet.x, feet.y, feet.z, yaw, pitch);
                }
                if (ticks < wait || !chunksArrived(mc)) {
                    steadySince = frames;
                    return null;
                }
                int now = mc.levelExtractor.countRenderedSections();
                if (now != sections || !mc.levelRenderer.hasRenderedAllSections()) {
                    sections = now;
                    steadySince = frames;
                }
                if (frames - steadySince < STEADY_FRAMES) return null;
                taken = true;
                Screenshot.takeScreenshot(mc.gameRenderer.mainRenderTarget(), image -> Util.ioPool().execute(() -> {
                    try (image) {
                        image.writeToFile(file);
                        var answer = ok();
                        answer.addProperty("sections", now);
                        saved.complete(answer);
                    } catch (Throwable e) { saved.completeExceptionally(e); }
                }));
                return null;
            }
        };
    }

    private static boolean chunksArrived(Minecraft mc) {
        int radius = mc.options.getEffectiveRenderDistance() - 1;
        var at = mc.player.chunkPosition();
        for (int x = -radius; x <= radius; x++)
            for (int z = -radius; z <= radius; z++)
                if (x * x + z * z <= radius * radius
                    && mc.level.getChunkSource().getChunk(at.x() + x, at.z() + z, ChunkStatus.FULL, false) == null) return false;
        return true;
    }
}
