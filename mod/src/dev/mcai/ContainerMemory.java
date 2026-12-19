package dev.mcai;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.*;
import java.util.function.Predicate;
import net.fabricmc.fabric.api.client.networking.v1.ClientPlayConnectionEvents;
import net.fabricmc.fabric.api.client.screen.v1.ScreenEvents;
import net.fabricmc.fabric.api.event.client.player.ClientPlayerBlockBreakEvents;
import net.fabricmc.fabric.api.event.player.UseBlockCallback;
import net.fabricmc.fabric.api.event.player.UseEntityCallback;
import net.fabricmc.fabric.api.event.player.UseItemCallback;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.screens.inventory.AbstractContainerScreen;
import net.minecraft.client.multiplayer.ClientLevel;
import net.minecraft.core.BlockPos;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.resources.Identifier;
import net.minecraft.world.InteractionResult;
import net.minecraft.world.entity.player.Player;
import net.minecraft.world.inventory.*;
import net.minecraft.world.level.Level;
import net.minecraft.world.level.block.*;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.block.state.properties.ChestType;
import net.minecraft.world.level.storage.LevelResource;
import net.minecraft.world.phys.BlockHitResult;
import net.minecraft.world.phys.HitResult;

final class ContainerMemory {
    static final int DEFAULT_RADIUS = 64;
    static final int MAX_ENTRIES = 4096;
    private static final int PAGE = 256;
    private static final long CLICK_WINDOW_MS = 3000;
    private static final long EMPTY_FALLBACK_MS = 500;
    private static final long FLUSH_INTERVAL_MS = 2000;

    enum Kind {
        CHEST(27),
        DOUBLE_CHEST(54),
        BARREL(27),
        HOPPER(5),
        DISPENSER(9),
        DROPPER(9),
        SHULKER_BOX(27),
        FURNACE(3),
        BLAST_FURNACE(3),
        SMOKER(3),
        CRAFTER(9);

        final int slots;

        Kind(int slots) { this.slots = slots; }

        boolean matches(AbstractContainerMenu menu) {
            return switch (this) {
                case CHEST, BARREL -> menu instanceof ChestMenu cm && cm.getRowCount() == 3;
                case DOUBLE_CHEST -> menu instanceof ChestMenu cm && cm.getRowCount() == 6;
                case HOPPER -> menu instanceof HopperMenu;
                case DISPENSER, DROPPER -> menu instanceof DispenserMenu;
                case SHULKER_BOX -> menu instanceof ShulkerBoxMenu;
                case FURNACE -> menu instanceof FurnaceMenu;
                case BLAST_FURNACE -> menu instanceof BlastFurnaceMenu;
                case SMOKER -> menu instanceof SmokerMenu;
                case CRAFTER -> menu instanceof CrafterMenu;
            };
        }
    }

    record Target(Kind kind, String block, List<BlockPos> positions) {}
    record Entry(String dimension, String block, List<int[]> positions, long seenAt, Map<String, Integer> items) {}
    record StoreData(String server, List<Entry> entries) {}

    private record Pending(BlockPos pos, ClientLevel level, long time) {}

    private static final class Open {
        final AbstractContainerScreen<?> screen;
        final AbstractContainerMenu menu;
        final ClientLevel level;
        final Target target;
        final String dimension;
        final long openedAt;
        boolean synced;
        Map<String, Integer> lastItems;

        Open(AbstractContainerScreen<?> screen, AbstractContainerMenu menu, ClientLevel level, Target target, String dimension, long openedAt) {
            this.screen = screen;
            this.menu = menu;
            this.level = level;
            this.target = target;
            this.dimension = dimension;
            this.openedAt = openedAt;
        }
    }

    static final class Store {
        final Path file;
        final String server;
        final List<Entry> entries = new ArrayList<>();
        boolean dirty;
        long lastSave;

        Store(Path file, String server) {
            this.file = file;
            this.server = server;
        }

        static Store load(Path file, String server) {
            var store = new Store(file, server);
            if (!Files.isRegularFile(file, LinkOption.NOFOLLOW_LINKS)) return store;
            try {
                var data = Workspace.JSON.fromJson(Files.readString(file), StoreData.class);
                if (data != null && data.entries() != null) {
                    for (var entry : data.entries()) {
                        if (isWellFormed(entry)) store.entries.add(normalize(entry));
                    }
                }
            } catch (Exception ex) {
                System.err.println("Minecraft AI: could not read container memory " + file + ": " + ex.getMessage());
            }
            return store;
        }

        private static boolean isWellFormed(Entry e) {
            if (e == null || e.dimension() == null || e.block() == null || e.positions() == null
                    || e.positions().isEmpty() || e.positions().size() > 2) return false;
            for (var p : e.positions()) if (p == null || p.length != 3) return false;
            return true;
        }

        private static Entry normalize(Entry e) {
            var items = new TreeMap<String, Integer>();
            if (e.items() != null) {
                for (var kv : e.items().entrySet()) {
                    if (kv.getKey() != null && kv.getValue() != null && kv.getValue() > 0) items.put(kv.getKey(), kv.getValue());
                }
            }
            return new Entry(e.dimension(), e.block(), e.positions(), e.seenAt(), items);
        }

        void upsert(Entry entry) {
            entries.removeIf(existing -> existing.dimension().equals(entry.dimension()) && overlaps(existing.positions(), entry.positions()));
            entries.add(entry);
            if (entries.size() > MAX_ENTRIES) {
                entries.sort(Comparator.comparingLong(Entry::seenAt));
                entries.subList(0, entries.size() - MAX_ENTRIES).clear();
            }
            dirty = true;
        }

        boolean removeAt(String dimension, BlockPos pos) {
            boolean removed = entries.removeIf(e -> e.dimension().equals(dimension) && contains(e.positions(), pos));
            if (removed) dirty = true;
            return removed;
        }

        boolean removeAll(Set<Entry> toRemove) {
            if (toRemove.isEmpty()) return false;
            boolean removed = entries.removeAll(toRemove);
            if (removed) dirty = true;
            return removed;
        }

        Entry findAt(String dimension, BlockPos pos) {
            for (var e : entries) {
                if (e.dimension().equals(dimension) && contains(e.positions(), pos)) return e;
            }
            return null;
        }

        void save() throws IOException {
            if (!dirty) return;
            Path parent = file.getParent();
            if (parent != null) Files.createDirectories(parent);
            Path temp = Files.createTempFile(parent, ".containers", ".tmp");
            try {
                Files.writeString(temp, Workspace.JSON.toJson(new StoreData(server, entries)));
                Files.move(temp, file, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
            } catch (IOException ex) {
                Files.deleteIfExists(temp);
                throw ex;
            }
            dirty = false;
            lastSave = System.currentTimeMillis();
        }

        void saveQuietly(boolean force) {
            if (!dirty) return;
            if (!force && System.currentTimeMillis() - lastSave < FLUSH_INTERVAL_MS) return;
            try { save(); }
            catch (IOException ex) { System.err.println("Minecraft AI: could not save container memory: " + ex.getMessage()); }
        }
    }

    private static Store store;
    private static String storeKey;
    private static Pending pending;
    private static Open active;
    private static ClientLevel lastLevel;

    static void register() {
        UseBlockCallback.EVENT.register((player, level, hand, hit) -> {
            if (!level.isClientSide() || !(level instanceof ClientLevel clientLevel)) return InteractionResult.PASS;
            var mc = Minecraft.getInstance();
            if (player != mc.player || clientLevel != mc.level) return InteractionResult.PASS;
            if (!player.isSpectator() && player.isSecondaryUseActive()
                    && (!player.getMainHandItem().isEmpty() || !player.getOffhandItem().isEmpty())) {
                pending = null;
                return InteractionResult.PASS;
            }
            if (hit.getType() != HitResult.Type.BLOCK) {
                pending = null;
                return InteractionResult.PASS;
            }
            BlockPos pos = hit.getBlockPos().immutable();
            pending = resolveBlock(clientLevel, pos) != null ? new Pending(pos, clientLevel, System.currentTimeMillis()) : null;
            return InteractionResult.PASS;
        });
        UseEntityCallback.EVENT.register((player, level, hand, entity, hit) -> {
            if (level.isClientSide() && player == Minecraft.getInstance().player) pending = null;
            return InteractionResult.PASS;
        });
        UseItemCallback.EVENT.register((player, level, hand) -> {
            if (level.isClientSide() && player == Minecraft.getInstance().player) pending = null;
            return InteractionResult.PASS;
        });
        ClientPlayerBlockBreakEvents.AFTER.register((level, player, pos, state) -> {
            var mc = Minecraft.getInstance();
            if (mc.level == null || player != mc.player || level != mc.level) return;
            var current = storeFor(mc);
            if (current != null && current.removeAt(Area.dimension(mc), pos)) current.saveQuietly(true);
        });
        ScreenEvents.AFTER_INIT.register((mc, screen, width, height) -> {
            if (!(screen instanceof AbstractContainerScreen<?> cs)) {
                pending = null;
                return;
            }
            var menu = cs.getMenu();
            if (menu.containerId == 0) {
                pending = null;
                return;
            }
            if (active != null && active.menu == menu) return;
            if (active != null) closeActive(mc, true);
            Pending click = pending;
            pending = null;
            if (mc.level == null || mc.player == null) return;
            Target target = matchPending(mc, menu, click);
            if (target == null) target = matchSpectator(mc, menu);
            if (target != null) {
                active = new Open(cs, menu, mc.level, target, Area.dimension(mc), System.currentTimeMillis());
                ScreenEvents.remove(cs).register(removed -> {
                    if (active != null && active.screen == cs) closeActive(mc, true);
                });
            }
        });
        ClientPlayConnectionEvents.DISCONNECT.register((listener, mc) -> {
            if (active != null) closeActive(mc, false);
            if (store != null) store.saveQuietly(true);
            store = null;
            storeKey = null;
            pending = null;
            active = null;
            lastLevel = null;
        });
    }

    static void tick(Minecraft mc) {
        if (lastLevel != mc.level) {
            if (active != null) closeActive(mc, false);
            pending = null;
            lastLevel = mc.level;
        }
        if (active != null) {
            if (mc.level != active.level || mc.player == null || mc.player.containerMenu != active.menu || mc.gui.screen() != active.screen) {
                closeActive(mc, mc.level == active.level && mc.player != null);
            } else {
                sample(mc, false, false);
            }
        }
        if (store != null) store.saveQuietly(false);
    }

    private static Target matchPending(Minecraft mc, AbstractContainerMenu menu, Pending click) {
        if (click == null || click.level != mc.level || System.currentTimeMillis() - click.time > CLICK_WINDOW_MS) return null;
        Target target = resolveBlock(mc.level, click.pos);
        return target != null && target.kind.matches(menu) && withinReach(mc.player, target.positions) ? target : null;
    }

    private static Target matchSpectator(Minecraft mc, AbstractContainerMenu menu) {
        if (!mc.player.isSpectator() || !(mc.hitResult instanceof BlockHitResult hit) || hit.getType() != HitResult.Type.BLOCK) return null;
        Target target = resolveBlock(mc.level, hit.getBlockPos().immutable());
        return target != null && target.kind.matches(menu) && withinReach(mc.player, target.positions) ? target : null;
    }

    private static void closeActive(Minecraft mc, boolean allowEmptyFallback) {
        if (active == null) return;
        sample(mc, true, allowEmptyFallback);
        active = null;
        if (store != null) store.saveQuietly(true);
    }

    private static void sample(Minecraft mc, boolean closing, boolean allowEmptyFallback) {
        if (active == null || mc.level != active.level || mc.player == null) return;
        var items = readItems(active.menu, active.target.kind.slots);
        if (!active.synced) {
            if (active.menu.getStateId() != 0 || !items.isEmpty()
                    || (closing && allowEmptyFallback && System.currentTimeMillis() - active.openedAt >= EMPTY_FALLBACK_MS)) {
                active.synced = true;
            } else {
                return;
            }
        }
        boolean firstSync = active.lastItems == null;
        if (closing || firstSync || !items.equals(active.lastItems)) {
            var current = storeFor(mc);
            if (current != null) {
                current.upsert(new Entry(active.dimension, active.target.block, toCoords(active.target.positions),
                    System.currentTimeMillis(), items));
                if (firstSync) current.saveQuietly(true);
            }
            active.lastItems = items;
        }
    }

    static TreeMap<String, Integer> readItems(AbstractContainerMenu menu, int slotCount) {
        var items = new TreeMap<String, Integer>();
        int limit = Math.min(slotCount, menu.slots.size());
        for (int i = 0; i < limit; i++) {
            var stack = menu.slots.get(i).getItem();
            if (!stack.isEmpty()) items.merge(BuiltInRegistries.ITEM.getKey(stack.getItem()).toString(), stack.getCount(), Integer::sum);
        }
        return items;
    }

    static Target resolveBlock(Level level, BlockPos pos) {
        if (!level.isInWorldBounds(pos) || !level.hasChunkAt(pos)) return null;
        BlockState state = level.getBlockState(pos);
        Block block = state.getBlock();
        String id = BuiltInRegistries.BLOCK.getKey(block).toString();
        if (block instanceof ChestBlock chest) {
            ChestType type = state.getValue(ChestBlock.TYPE);
            if (type != ChestType.SINGLE) {
                BlockPos other = ChestBlock.getConnectedBlockPos(pos, state).immutable();
                if (level.hasChunkAt(other)) {
                    BlockState otherState = level.getBlockState(other);
                    if (chest.chestCanConnectTo(otherState)
                            && otherState.hasProperty(ChestBlock.TYPE)
                            && otherState.hasProperty(ChestBlock.FACING)
                            && otherState.getValue(ChestBlock.TYPE) == type.getOpposite()
                            && otherState.getValue(ChestBlock.FACING) == state.getValue(ChestBlock.FACING)) {
                        return new Target(Kind.DOUBLE_CHEST, id, canonical(pos.immutable(), other));
                    }
                }
            }
            return new Target(Kind.CHEST, id, List.of(pos.immutable()));
        }
        if (block instanceof BarrelBlock) return new Target(Kind.BARREL, id, List.of(pos.immutable()));
        if (block instanceof HopperBlock) return new Target(Kind.HOPPER, id, List.of(pos.immutable()));
        if (block instanceof DropperBlock) return new Target(Kind.DROPPER, id, List.of(pos.immutable()));
        if (block instanceof DispenserBlock) return new Target(Kind.DISPENSER, id, List.of(pos.immutable()));
        if (block instanceof ShulkerBoxBlock) return new Target(Kind.SHULKER_BOX, id, List.of(pos.immutable()));
        if (block instanceof FurnaceBlock) return new Target(Kind.FURNACE, id, List.of(pos.immutable()));
        if (block instanceof BlastFurnaceBlock) return new Target(Kind.BLAST_FURNACE, id, List.of(pos.immutable()));
        if (block instanceof SmokerBlock) return new Target(Kind.SMOKER, id, List.of(pos.immutable()));
        if (block instanceof CrafterBlock) return new Target(Kind.CRAFTER, id, List.of(pos.immutable()));
        return null;
    }

    static Map<String, Object> query(Minecraft mc, BlockPos pos) {
        if (active != null) sample(mc, false, false);
        var current = storeFor(mc);
        String dim = Area.dimension(mc);
        Entry entry = current == null ? null : current.findAt(dim, pos);
        if (entry != null && !isValidInWorld(mc.level, entry)) {
            current.removeAt(dim, pos);
            current.saveQuietly(true);
            if (resolveBlock(mc.level, pos) != null)
                throw new IllegalArgumentException("Remembered container changed. Open it again.");
            throw new IllegalArgumentException("No container at that position.");
        }
        if (entry == null) {
            if (mc.level.hasChunkAt(pos)) {
                if (resolveBlock(mc.level, pos) != null)
                    throw new IllegalArgumentException("No remembered contents for that container. Open it first.");
                throw new IllegalArgumentException("No container at that position.");
            }
            throw new IllegalArgumentException("No remembered container at that position.");
        }
        long now = System.currentTimeMillis();
        var out = new LinkedHashMap<String, Object>();
        out.put("remembered", true);
        out.put("server", current.server);
        out.put("dimension", entry.dimension());
        out.put("block", entry.block());
        out.put("positions", entry.positions());
        out.put("seenAt", formatTime(entry.seenAt()));
        out.put("ageSeconds", Math.max(0L, (now - entry.seenAt()) / 1000L));
        out.put("items", entry.items());
        return out;
    }

    static Map<String, Object> nearby(Minecraft mc, int radius) {
        if (active != null) sample(mc, false, false);
        var current = storeFor(mc);
        String dim = Area.dimension(mc);
        BlockPos center = mc.player.blockPosition();
        long now = System.currentTimeMillis();
        var stale = new HashSet<Entry>();
        var result = nearbyEntries(current == null ? List.of() : current.entries,
            current == null ? null : current.server, dim, center, radius, now,
            entry -> {
                boolean valid = isValidInWorld(mc.level, entry);
                if (!valid) stale.add(entry);
                return valid;
            });
        if (current != null && current.removeAll(stale)) current.saveQuietly(true);
        return result;
    }

    static Map<String, Object> nearbyEntries(List<Entry> entries, String server, String dimension, BlockPos center,
            int radius, long now, Predicate<Entry> validator) {
        record Match(Entry entry, double distSq) {}
        double maxDistSq = (double) radius * radius;
        var matches = new ArrayList<Match>();
        for (var entry : entries) {
            if (!entry.dimension().equals(dimension)) continue;
            double distSq = minDistSq(center, entry.positions());
            if (distSq > maxDistSq) continue;
            if (validator != null && !validator.test(entry)) continue;
            matches.add(new Match(entry, distSq));
        }
        matches.sort(Comparator.comparingDouble(Match::distSq)
            .thenComparing(Comparator.comparingLong((Match m) -> m.entry().seenAt()).reversed()));
        var totals = new TreeMap<String, Integer>();
        var list = new ArrayList<Map<String, Object>>(Math.min(matches.size(), PAGE));
        for (var m : matches) {
            var e = m.entry();
            e.items().forEach((item, count) -> totals.merge(item, count, Integer::sum));
            if (list.size() < PAGE) {
                var item = new LinkedHashMap<String, Object>();
                item.put("block", e.block());
                item.put("positions", e.positions());
                item.put("distance", Math.round(Math.sqrt(m.distSq()) * 10.0) / 10.0);
                item.put("seenAt", formatTime(e.seenAt()));
                item.put("ageSeconds", Math.max(0L, (now - e.seenAt()) / 1000L));
                item.put("items", e.items());
                list.add(item);
            }
        }
        var out = new LinkedHashMap<String, Object>();
        if (server != null) out.put("server", server);
        out.put("dimension", dimension);
        out.put("center", Area.xyz(center));
        out.put("radius", radius);
        out.put("total", matches.size());
        if (matches.size() > PAGE) out.put("truncated", true);
        out.put("totals", totals);
        out.put("containers", list);
        return out;
    }

    static boolean isValidInWorld(ClientLevel level, Entry entry) {
        if (level == null) return true;
        boolean doubleChest = entry.positions().size() == 2;
        for (var p : entry.positions()) {
            BlockPos bp = new BlockPos(p[0], p[1], p[2]);
            if (!level.isInWorldBounds(bp)) return false;
            if (!level.hasChunkAt(bp)) continue;
            BlockState state = level.getBlockState(bp);
            if (doubleChest) {
                if (!(state.getBlock() instanceof ChestBlock)) return false;
                if (!sameBlock(entry.block(), BuiltInRegistries.BLOCK.getKey(state.getBlock()).toString())) return false;
                if (state.getValue(ChestBlock.TYPE) == ChestType.SINGLE) return false;
                BlockPos other = ChestBlock.getConnectedBlockPos(bp, state);
                if (!contains(entry.positions(), other)) return false;
                if (level.hasChunkAt(other)) {
                    Target live = resolveBlock(level, bp);
                    if (live == null || live.kind != Kind.DOUBLE_CHEST || !samePositions(entry.positions(), live.positions)) return false;
                }
            } else {
                if (state.getBlock() instanceof ChestBlock && state.getValue(ChestBlock.TYPE) != ChestType.SINGLE) return false;
                Target live = resolveBlock(level, bp);
                if (live == null || live.positions.size() != 1 || !sameBlock(entry.block(), live.block)) return false;
            }
        }
        return true;
    }

    static boolean sameBlock(String saved, String live) {
        if (saved.equals(live)) return true;
        Identifier savedId = Identifier.tryParse(saved);
        Identifier liveId = Identifier.tryParse(live);
        if (savedId == null || liveId == null) return false;
        Block savedBlock = BuiltInRegistries.BLOCK.getOptional(savedId).orElse(null);
        Block liveBlock = BuiltInRegistries.BLOCK.getOptional(liveId).orElse(null);
        return savedBlock instanceof CopperChestBlock && liveBlock instanceof CopperChestBlock;
    }

    static String formatTime(long epochMs) {
        return Instant.ofEpochMilli(epochMs).truncatedTo(ChronoUnit.SECONDS).toString();
    }

    private static Store storeFor(Minecraft mc) {
        if (mc.level == null) return null;
        var server = mc.getSingleplayerServer();
        String key;
        String label;
        if (server != null) {
            Path root = server.getWorldPath(LevelResource.ROOT).toAbsolutePath().normalize();
            key = "local:" + root;
            label = "singleplayer:" + (root.getFileName() == null ? root.toString() : root.getFileName().toString());
        } else {
            var data = mc.getCurrentServer();
            String raw = data == null || data.ip == null || data.ip.isBlank() ? "unknown" : data.ip.strip();
            key = "remote:" + raw.toLowerCase(Locale.ROOT);
            label = raw;
        }
        if (store != null && key.equals(storeKey)) return store;
        if (store != null) store.saveQuietly(true);
        storeKey = key;
        Path file = Workspace.ROOT.resolve("containers").resolve(UUID.nameUUIDFromBytes(key.getBytes(StandardCharsets.UTF_8)) + ".json");
        store = Store.load(file, label);
        return store;
    }

    private static boolean withinReach(Player player, List<BlockPos> positions) {
        for (var p : positions) {
            if (player.isWithinBlockInteractionRange(p, 4.0)) return true;
        }
        return false;
    }

    static List<BlockPos> canonical(BlockPos a, BlockPos b) {
        int cmp = Integer.compare(a.getX(), b.getX());
        if (cmp == 0) cmp = Integer.compare(a.getY(), b.getY());
        if (cmp == 0) cmp = Integer.compare(a.getZ(), b.getZ());
        return cmp <= 0 ? List.of(a, b) : List.of(b, a);
    }

    static List<int[]> toCoords(List<BlockPos> positions) {
        var list = new ArrayList<int[]>(positions.size());
        for (var p : positions) list.add(new int[]{p.getX(), p.getY(), p.getZ()});
        return list;
    }

    static boolean contains(List<int[]> positions, BlockPos pos) {
        for (var p : positions) {
            if (p.length == 3 && p[0] == pos.getX() && p[1] == pos.getY() && p[2] == pos.getZ()) return true;
        }
        return false;
    }

    static boolean overlaps(List<int[]> a, List<int[]> b) {
        for (var pa : a) {
            for (var pb : b) {
                if (pa.length == 3 && pb.length == 3 && pa[0] == pb[0] && pa[1] == pb[1] && pa[2] == pb[2]) return true;
            }
        }
        return false;
    }

    static boolean samePositions(List<int[]> saved, List<BlockPos> live) {
        if (saved.size() != live.size()) return false;
        for (var p : live) if (!contains(saved, p)) return false;
        return true;
    }

    private static double minDistSq(BlockPos center, List<int[]> positions) {
        double best = Double.MAX_VALUE;
        for (var p : positions) {
            double dx = (double) p[0] - center.getX();
            double dy = (double) p[1] - center.getY();
            double dz = (double) p[2] - center.getZ();
            double d = dx * dx + dy * dy + dz * dz;
            if (d < best) best = d;
        }
        return best;
    }
}
