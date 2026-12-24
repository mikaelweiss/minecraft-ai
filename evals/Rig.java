import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.UUID;
import java.util.stream.Collectors;

import net.minecraft.core.BlockPos;
import net.minecraft.core.Vec3i;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.resources.Identifier;
import net.minecraft.world.Container;
import net.minecraft.world.entity.Entity;
import net.minecraft.world.entity.EntitySpawnReason;
import net.minecraft.world.entity.EntityTypes;
import net.minecraft.world.entity.LivingEntity;
import net.minecraft.world.entity.ai.attributes.Attributes;
import net.minecraft.world.entity.item.ItemEntity;
import net.minecraft.world.item.Item;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.level.block.Blocks;
import net.minecraft.world.level.block.ButtonBlock;
import net.minecraft.world.level.block.ChestBlock;
import net.minecraft.world.level.block.DoorBlock;
import net.minecraft.world.level.block.FenceGateBlock;
import net.minecraft.world.level.block.LeverBlock;
import net.minecraft.world.level.block.TrapDoorBlock;
import net.minecraft.world.level.block.entity.BarrelBlockEntity;
import net.minecraft.world.level.block.entity.ChestBlockEntity;
import net.minecraft.world.level.block.entity.ShulkerBoxBlockEntity;
import net.minecraft.world.level.block.state.properties.BlockStateProperties;
import net.minecraft.world.level.gamerules.GameRules;

/** Runs a script against a finished build and prints one JSON line per measurement. The agent being scored never sees it. */
public class Rig {
    private static final int GROUND = 8;
    private final TestWorld world;
    private final List<String> out = new ArrayList<>();
    private final Map<String, ArrayDeque<ItemStack>> queues = new LinkedHashMap<>();
    private final Map<String, BlockPos> roles = new LinkedHashMap<>();
    private Vec3i size = new Vec3i(1, 1, 1);
    private long ticks;

    private Rig(TestWorld world) { this.world = world; }

    public static void main(String[] args) throws Throwable {
        TestWorld.launch(world -> {
            var rig = new Rig(world);
            for (var line : Files.readAllLines(Path.of("script.txt"))) if (!line.isBlank()) rig.run(line.strip().split("\t"));
            Files.write(Path.of("result.jsonl"), rig.out);
        });
    }

    private void run(String[] a) throws Throwable {
        switch (a[0]) {
            case "place" -> place(a[1], Boolean.parseBoolean(a[2]));
            case "role" -> roles.put(a[1].toLowerCase(), pos(a, 2));
            case "summon" -> summon(a[1], Integer.parseInt(a[2]), a);
            case "put" -> put(pos(a, 1), a[4], Integer.parseInt(a[5]));
            case "set" -> command("setblock " + spot(pos(a, 1)) + " " + a[4]);
            case "use" -> use(pos(a, 1));
            case "wait" -> step(Integer.parseInt(a[1]));
            case "feed" -> feed(a[1], a[2], Integer.parseInt(a[3]));
            case "fill" -> fill(a[1], a[2]);
            case "flow" -> flow(Integer.parseInt(a[1]), Integer.parseInt(a[2]), a.length > 3 ? a[3] : "");
            case "report" -> report(a[1]);
            case "farm" -> farm(Integer.parseInt(a[1]), Integer.parseInt(a[2]), a[3]);
            case "lamp" -> lamp(Integer.parseInt(a[1]));
            case "walk" -> walk(pos(a, 1), pos(a, 4));
            default -> throw new IllegalArgumentException("Unknown command " + a[0]);
        }
    }

    private static BlockPos pos(String[] a, int i) {
        return TestWorld.ORIGIN.offset(Integer.parseInt(a[i]), Integer.parseInt(a[i + 1]), Integer.parseInt(a[i + 2]));
    }

    private static String spot(BlockPos p) { return p.getX() + " " + p.getY() + " " + p.getZ(); }

    private void command(String text) {
        var server = world.level.getServer();
        server.getCommands().performPrefixedCommand(server.createCommandSourceStack().withLevel(world.level), text);
    }

    private void summon(String type, int count, String[] a) {
        for (int i = 0; i < count; i++)
            command("summon " + type + " " + (TestWorld.ORIGIN.getX() + Double.parseDouble(a[3])) + " " + (TestWorld.ORIGIN.getY() + Double.parseDouble(a[4]))
                + " " + (TestWorld.ORIGIN.getZ() + Double.parseDouble(a[5])));
    }

    private void put(BlockPos p, String id, int count) {
        if (!(world.level.getBlockEntity(p) instanceof Container c)) return;
        int max = new ItemStack(item(id)).getMaxStackSize();
        for (int i = 0; i < c.getContainerSize() && count > 0; i++) {
            if (!c.getItem(i).isEmpty()) continue;
            c.setItem(i, new ItemStack(item(id), Math.min(max, count)));
            count -= max;
        }
        c.setChanged();
    }

    private void use(BlockPos p) {
        var state = world.level.getBlockState(p);
        if (state.getBlock() instanceof LeverBlock lever) lever.pull(state, world.level, p, null);
        else if (state.getBlock() instanceof ButtonBlock button) button.press(state, world.level, p, null);
        else if (state.getBlock() instanceof DoorBlock door) door.setOpen(null, world.level, state, p, !door.isOpen(state));
        else if (state.getBlock() instanceof TrapDoorBlock || state.getBlock() instanceof FenceGateBlock) world.level.setBlock(p, state.cycle(BlockStateProperties.OPEN), 3);
        else throw new IllegalArgumentException("Nothing to use at " + p.subtract(TestWorld.ORIGIN).toShortString() + ": " + state);
    }

    private void place(String file, boolean ground) throws Throwable {
        if (ground) {
            // Load a wide enough area, then lay flat ground under and around the build.
            world.place(Path.of(file), GROUND);
            size = world.place(Path.of(file), GROUND);
            world.reset();
            for (var p : BlockPos.betweenClosed(TestWorld.ORIGIN.offset(-GROUND, -2, -GROUND),
                    TestWorld.ORIGIN.offset(size.getX() + GROUND, -1, size.getZ() + GROUND)))
                world.level.setBlock(p, p.getY() == TestWorld.ORIGIN.getY() - 1 ? Blocks.GRASS_BLOCK.defaultBlockState() : Blocks.STONE.defaultBlockState(), 2);
        }
        world.level.getServer().getGameRules().set(GameRules.ADVANCE_TIME, true, world.level.getServer());
        world.setTime(1000);
        size = world.place(Path.of(file), GROUND);
        // Filled containers are pasted last, so dust standing on one drops off before it arrives. Paste again with everything in place.
        if (items() > 0) {
            var dropped = new ArrayList<Entity>();
            world.level.getAllEntities().forEach(dropped::add);
            for (var e : dropped) e.discard();
            world.place(Path.of(file), GROUND);
        }
        world.flushLight(GROUND);
        // Blocks placed by hand update their neighbors. Pasted ones do not, which leaves redstone in whatever state it was saved.
        var placed = new ArrayList<BlockPos>();
        for (var p : BlockPos.betweenClosed(TestWorld.ORIGIN, TestWorld.ORIGIN.offset(size)))
            if (!world.level.getBlockState(p).isAir()) placed.add(p.immutable());
        for (var p : placed) world.level.updateNeighborsAt(p, world.level.getBlockState(p).getBlock());
        step(1);
    }

    private void step(int n) throws Throwable {
        for (int i = 0; i < n; i++) { world.step(); ticks++; }
    }

    private static Item item(String id) {
        return BuiltInRegistries.ITEM.getOptional(Identifier.parse(id)).orElseThrow(() -> new IllegalArgumentException("Unknown item " + id));
    }

    private static String id(ItemStack stack) {
        return BuiltInRegistries.ITEM.getKey(stack.getItem()).getPath();
    }

    /** The containers the player would call Input, Output and so on. Both halves of a double chest count as one. */
    private Map<String, Container> named() {
        var found = new LinkedHashMap<String, Container>();
        for (var role : roles.entrySet()) {
            var be = world.level.getBlockEntity(role.getValue());
            if (!(be instanceof Container c)) continue;
            Container whole = c;
            if (be.getBlockState().getBlock() instanceof ChestBlock chest) {
                var both = ChestBlock.getContainer(chest, be.getBlockState(), world.level, be.getBlockPos(), true);
                if (both != null) whole = both;
            }
            found.put(role.getKey(), whole);
        }
        return found;
    }

    private void feed(String name, String id, int count) {
        var queue = queues.computeIfAbsent(name.toLowerCase(), k -> new ArrayDeque<>());
        int max = new ItemStack(item(id)).getMaxStackSize();
        for (int left = count; left > 0; left -= max) queue.add(new ItemStack(item(id), Math.min(max, left)));
    }

    private void fill(String name, String id) {
        var c = named().get(name.toLowerCase());
        if (c == null) return;
        for (int i = 0; i < c.getContainerSize(); i++) {
            var there = c.getItem(i);
            if (there.isEmpty() || id(there).equals(id)) c.setItem(i, new ItemStack(item(id), new ItemStack(item(id)).getMaxStackSize()));
        }
        c.setChanged();
    }

    private void topUp(Map<String, Container> named) {
        for (var e : queues.entrySet()) {
            var c = named.get(e.getKey());
            if (c == null) continue;
            boolean changed = false;
            for (int i = 0; i < c.getContainerSize() && !e.getValue().isEmpty(); i++)
                if (c.getItem(i).isEmpty()) { c.setItem(i, e.getValue().poll()); changed = true; }
            if (changed) c.setChanged();
        }
    }

    private static void count(Container c, Map<String, Integer> into) {
        for (int i = 0; i < c.getContainerSize(); i++) {
            var s = c.getItem(i);
            if (!s.isEmpty()) into.merge(id(s), s.getCount(), Integer::sum);
        }
    }

    /** Feeds queued items until the watched containers stop changing. Records when each share of the output had arrived. */
    private void flow(int max, int idle, String watch) throws Throwable {
        long start = ticks, last = ticks;
        String before = "";
        var arrivals = new ArrayList<String>();
        while (ticks - start < max && ticks - last < idle) {
            var named = named();
            topUp(named);
            var now = new TreeMap<String, Map<String, Integer>>();
            named.forEach((n, c) -> { var m = new TreeMap<String, Integer>(); count(c, m); now.put(n, m); });
            boolean queued = queues.entrySet().stream().anyMatch(q -> named.containsKey(q.getKey()) && !q.getValue().isEmpty());
            if (!now.toString().equals(before)) {
                before = now.toString();
                last = ticks;
                if (!watch.isEmpty() && now.containsKey(watch.toLowerCase())) {
                    int total = now.get(watch.toLowerCase()).values().stream().mapToInt(i -> i).sum();
                    arrivals.add("[" + (ticks - start) + "," + total + "]");
                }
            } else if (queued && ticks - last >= idle) break;
            step(8);
        }
        out.add("{\"kind\":\"flow\",\"ticks\":" + (last - start) + ",\"timedOut\":" + (ticks - start >= max)
            + ",\"unfed\":" + queues.values().stream().flatMap(ArrayDeque::stream).mapToInt(ItemStack::getCount).sum()
            + ",\"arrivals\":[" + String.join(",", arrivals) + "]}");
        queues.clear();
    }

    private static String json(Map<String, Integer> m) {
        return m.entrySet().stream().map(e -> "\"" + e.getKey() + "\":" + e.getValue()).collect(Collectors.joining(",", "{", "}"));
    }

    private void report(String label) {
        var named = named();
        var parts = new ArrayList<String>();
        named.forEach((n, c) -> { var m = new TreeMap<String, Integer>(); count(c, m); parts.add("\"" + n.replace("\"", "") + "\":" + json(m)); });
        var all = new TreeMap<String, Integer>();
        for (var be : world.blockEntities()) if (be instanceof Container c) count(c, all);
        var loose = new TreeMap<String, Integer>();
        for (var e : world.level.getAllEntities()) {
            if (e instanceof ItemEntity i) loose.merge(id(i.getItem()), i.getItem().getCount(), Integer::sum);
            else if (e instanceof Container c) count(c, all);
        }
        out.add("{\"kind\":\"report\",\"label\":\"" + label + "\",\"named\":{" + String.join(",", parts) + "},\"all\":" + json(all) + ",\"loose\":" + json(loose) + "}");
    }

    private record Seen(int age, int count, boolean burning) {}

    /** Emptying chests before they fill keeps a small chest from hiding how fast a farm really is. */
    private void farm(int warm, int length, String products) throws Throwable {
        var worth = new HashMap<String, Integer>();
        for (var p : products.split(",")) worth.put(p.split(":")[0], Integer.parseInt(p.split(":")[1]));
        long removed = 0, begin = 0, despawned = 0, burned = 0;
        int filled = 0;
        var seen = new HashMap<UUID, Seen>();
        int mobsAtStart = mobs();
        var samples = new ArrayList<String>();
        long from = ticks, end = ticks + warm + length;
        boolean started = false;
        while (ticks < end) {
            if (!started && end - ticks <= length) { begin = stored(worth) + removed; started = true; despawned = burned = 0; }
            if ((ticks - from) % 200 == 0) {
                for (var be : world.blockEntities()) {
                    if (!(be instanceof ChestBlockEntity || be instanceof BarrelBlockEntity || be instanceof ShulkerBoxBlockEntity)) continue;
                    var c = (Container)be;
                    int free = 0;
                    for (int i = 0; i < c.getContainerSize(); i++) if (c.getItem(i).isEmpty()) free++;
                    if (free > 4) continue;
                    filled++;
                    int kept = 0;
                    for (int i = 0; i < c.getContainerSize(); i++) {
                        var s = c.getItem(i);
                        Integer w = s.isEmpty() ? null : worth.get(id(s));
                        if (w == null || kept++ < c.getContainerSize() / 2) continue;
                        removed += (long)w * s.getCount();
                        c.setItem(i, ItemStack.EMPTY);
                    }
                }
            }
            if ((ticks - from) % 12000 == 0) samples.add("[" + (ticks - from) + "," + (stored(worth) + removed) + "," + mobs() + "]");
            var now = new HashMap<UUID, Seen>();
            for (var e : world.level.getAllEntities())
                if (e instanceof ItemEntity i && worth.containsKey(id(i.getItem())))
                    now.put(i.getUUID(), new Seen(i.getAge(), i.getItem().getCount() * worth.get(id(i.getItem())), i.isOnFire() || i.isInLava()));
            for (var old : seen.entrySet()) {
                if (now.containsKey(old.getKey())) continue;
                if (old.getValue().age >= 5980) despawned += old.getValue().count;
                else if (old.getValue().burning) burned += old.getValue().count;
            }
            seen = now;
            step(10);
        }
        long made = stored(worth) + removed - begin;
        long loose = seen.values().stream().mapToLong(Seen::count).sum();
        out.add("{\"kind\":\"farm\",\"perHour\":" + Math.round(made * 72000.0 / length * 10) / 10.0 + ",\"made\":" + made + ",\"hours\":" + length / 72000.0
            + ",\"despawned\":" + despawned + ",\"burned\":" + burned + ",\"loose\":" + loose + ",\"mobsAtStart\":" + mobsAtStart + ",\"mobsAtEnd\":" + mobs()
            + ",\"emptied\":" + filled + ",\"samples\":[" + String.join(",", samples) + "]}");
    }

    private int items() {
        int n = 0;
        for (var e : world.level.getAllEntities()) if (e instanceof ItemEntity) n++;
        return n;
    }

    private int mobs() {
        int n = 0;
        for (var e : world.level.getAllEntities()) if (e instanceof LivingEntity) n++;
        return n;
    }

    private long stored(Map<String, Integer> worth) {
        long total = 0;
        var all = new HashMap<String, Integer>();
        for (var be : world.blockEntities())
            if (be instanceof ChestBlockEntity || be instanceof BarrelBlockEntity || be instanceof ShulkerBoxBlockEntity) count((Container)be, all);
        for (var e : all.entrySet()) total += (long)worth.getOrDefault(e.getKey(), 0) * e.getValue();
        return total;
    }

    private void lamp(int length) throws Throwable {
        var lamps = new ArrayList<BlockPos>();
        for (var p : BlockPos.betweenClosed(TestWorld.ORIGIN, TestWorld.ORIGIN.offset(size)))
            if (world.level.getBlockState(p).is(Blocks.REDSTONE_LAMP)) lamps.add(p.immutable());
        var changes = new ArrayList<String>();
        boolean was = false;
        for (int t = 0; t < length; t++) {
            boolean lit = lamps.stream().anyMatch(p -> world.level.getBlockState(p).is(Blocks.REDSTONE_LAMP) && world.level.getBlockState(p).getValue(BlockStateProperties.LIT));
            if (lit != was) { changes.add("[" + t + "," + lit + "]"); was = lit; }
            step(1);
        }
        out.add("{\"kind\":\"lamp\",\"lamps\":" + lamps.size() + ",\"changes\":[" + String.join(",", changes) + "]}");
    }

    private void walk(BlockPos from, BlockPos to) throws Throwable {
        boolean[] ok = new boolean[2];
        for (int i = 0; i < 2; i++) {
            var a = i == 0 ? from : to;
            var b = i == 0 ? to : from;
            var mob = EntityTypes.ZOMBIE.create(world.level, EntitySpawnReason.COMMAND);
            mob.getAttribute(Attributes.FOLLOW_RANGE).setBaseValue(128);
            mob.snapTo(a.getX() + 0.5, a.getY(), a.getZ() + 0.5, 0, 0);
            mob.setPersistenceRequired();
            mob.setNoAi(true);
            world.level.addFreshEntity(mob);
            step(2);
            mob.setOnGround(true);
            mob.getNavigation().setMaxVisitedNodesMultiplier(20);
            var path = mob.getNavigation().createPath(b, 0);
            ok[i] = path != null && path.canReach();
            mob.discard();
        }
        out.add("{\"kind\":\"walk\",\"there\":" + ok[0] + ",\"back\":" + ok[1] + "}");
    }
}
