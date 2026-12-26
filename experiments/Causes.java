import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.function.BiConsumer;
import java.util.function.BooleanSupplier;

import it.unimi.dsi.fastutil.objects.ObjectLinkedOpenHashSet;
import net.minecraft.core.BlockPos;
import net.minecraft.core.Direction;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.world.flag.FeatureFlags;
import net.minecraft.world.level.BlockEventData;
import net.minecraft.world.level.Level;
import net.minecraft.world.level.block.BasePressurePlateBlock;
import net.minecraft.world.level.block.Block;
import net.minecraft.world.level.block.Blocks;
import net.minecraft.world.level.block.ComparatorBlock;
import net.minecraft.world.level.block.DiodeBlock;
import net.minecraft.world.level.block.DispenserBlock;
import net.minecraft.world.level.block.TripWireBlock;
import net.minecraft.world.level.block.piston.PistonBaseBlock;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.block.state.properties.BlockStateProperties;
import net.minecraft.world.level.block.state.properties.Property;
import net.minecraft.world.level.levelgen.structure.BoundingBox;
import net.minecraft.world.level.material.Fluid;
import net.minecraft.world.level.redstone.CollectingNeighborUpdater;
import net.minecraft.world.level.redstone.ExperimentalRedstoneUtils;
import net.minecraft.world.level.redstone.NeighborUpdater;
import net.minecraft.world.level.redstone.Orientation;
import net.minecraft.world.ticks.LevelTicks;
import net.minecraft.world.ticks.ScheduledTick;

/**
 * Remembers which change led to which. The game queues every block update, scheduled tick and block event,
 * so each queue here keeps the change that filled it and hands it back when the entry runs.
 */
final class Causes {
    /** One link in a chain. from and to are null for things that are not a block change, such as using a lever. */
    private record Link(int tick, BlockPos pos, BlockState from, BlockState to, String text, Link cause) {}

    private static final int LONGEST = 24;
    private final ServerLevel level;
    private final Map<BlockPos, BlockState> states = new HashMap<>();
    private final Map<BlockPos, List<Link>> changes = new HashMap<>();
    private BlockPos[] watched = {};
    private BoundingBox box;
    private BlockPos zero = BlockPos.ZERO;
    private Link cause;
    private Link made;
    /** The block now being updated. It may have changed itself before telling anyone. */
    private BlockPos self;
    /** The tick now running, or about to run. */
    private int tick;
    private boolean recording;

    Causes(ServerLevel level) throws ReflectiveOperationException {
        this.level = level;
        int limit = level.getServer().getMaxChainedNeighborUpdates();
        replace(Level.class, "neighborUpdater", new Updates(level, limit));
        replace(ServerLevel.class, "blockTicks", copy(level.getBlockTicks(), new Ticks<Block>()));
        replace(ServerLevel.class, "fluidTicks", copy(level.getFluidTicks(), new Ticks<Fluid>()));
        replace(ServerLevel.class, "blockEvents", new Events());
    }

    private void replace(Class<?> owner, String name, Object value) throws ReflectiveOperationException {
        var field = owner.getDeclaredField(name);
        field.setAccessible(true);
        field.set(level, value);
    }

    /** Loaded chunks already registered with the old queue, so the new one takes over its collections. */
    private static <T> Ticks<T> copy(LevelTicks<T> from, Ticks<T> to) throws ReflectiveOperationException {
        for (var field : LevelTicks.class.getDeclaredFields()) {
            if (java.lang.reflect.Modifier.isStatic(field.getModifiers())) continue;
            field.setAccessible(true);
            field.set(to, field.get(from));
        }
        return to;
    }

    /** Starts recording the blocks in box. zero is where the build's 0,0,0 is in the world. */
    void start(BoundingBox box, BlockPos zero) {
        this.box = box;
        this.zero = zero;
        states.clear();
        changes.clear();
        for (var p : BlockPos.betweenClosed(box.minX(), box.minY(), box.minZ(), box.maxX(), box.maxY(), box.maxZ()))
            states.put(p.immutable(), level.getBlockState(p));
        watched = states.keySet().toArray(BlockPos[]::new);
        tick = 1;
        cause = made = null;
        recording = true;
    }

    void stop() {
        recording = false;
    }

    /** Call after every game tick, with how many have run. */
    void ticked(int now) {
        cause = made = null;
        self = null;
        // Every change that updates its neighbors has been seen by now. This finds the few that do not.
        for (var p : watched) note(p);
        tick = now + 1;
    }

    /** Everything the action changes is traced back to text. */
    void because(String text, BlockPos pos, Runnable action) {
        tick--;
        run(new Link(tick, null, null, null, text, null), pos, () -> { action.run(); return false; });
        tick++;
    }

    private boolean run(Link cause, BlockPos self, BooleanSupplier step) {
        var before = this.cause;
        var madeBefore = this.made;
        var selfBefore = this.self;
        this.cause = cause;
        this.made = null;
        this.self = self;
        try {
            return step.getAsBoolean();
        } finally {
            this.cause = before;
            this.made = madeBefore;
            this.self = selfBefore;
        }
    }

    private Link current() {
        if (self != null) note(self);
        return made != null ? made : cause;
    }

    private void note(BlockPos at) {
        if (!recording || !box.isInside(at)) return;
        var now = level.getBlockState(at);
        var was = states.get(at);
        if (now == was) return;
        var pos = at.immutable();
        states.put(pos, now);
        var from = cause;
        var past = changes.computeIfAbsent(pos, p -> new ArrayList<>());
        // A block that a piston carried lands a few ticks later. Whatever pushed it is what caused that.
        if (from == null && was.is(Blocks.MOVING_PISTON) && !past.isEmpty()) from = past.getLast().cause;
        if (from == null) from = new Link(tick, null, null, null, unprompted(now), null);
        made = new Link(tick, pos, was, now, null, from);
        past.add(made);
    }

    private static String unprompted(BlockState state) {
        if (state.getBlock() instanceof BasePressurePlateBlock || state.getBlock() instanceof TripWireBlock)
            return "a mob, player or item moved onto or off it";
        return "nothing in the circuit (growth, a mob, or the block itself)";
    }

    private final class Updates extends CollectingNeighborUpdater {
        private record Update(Link cause, BlockPos pos, BooleanSupplier step) {}
        private final ArrayDeque<Update> stack = new ArrayDeque<>();
        private final List<Update> added = new ArrayList<>();
        private final int limit;
        private int count;

        Updates(Level level, int limit) {
            super(level, limit);
            this.limit = limit;
        }

        @Override
        public void shapeUpdate(Direction direction, BlockState neighborState, BlockPos pos, BlockPos neighborPos, int flags, int updateLimit) {
            note(neighborPos);
            var p = pos.immutable();
            var n = neighborPos.immutable();
            add(current(), p, () -> { NeighborUpdater.executeShapeUpdate(level, direction, p, n, neighborState, flags, updateLimit); return false; });
        }

        @Override
        public void neighborChanged(BlockPos pos, Block block, Orientation orientation) {
            var p = pos.immutable();
            add(current(), p, () -> { NeighborUpdater.executeUpdate(level, level.getBlockState(p), p, block, orientation, false); return false; });
        }

        @Override
        public void neighborChanged(BlockState state, BlockPos pos, Block block, Orientation orientation, boolean movedByPiston) {
            var p = pos.immutable();
            var from = current();
            if (from == null && recording && state.getBlock() instanceof ComparatorBlock) from = contents(p, block);
            add(from, p, () -> { NeighborUpdater.executeUpdate(level, state, p, block, orientation, movedByPiston); return false; });
        }

        @Override
        public void updateNeighborsAtExceptFromFacing(BlockPos pos, Block block, Direction skip, Orientation orientation) {
            note(pos);
            var p = pos.immutable();
            var next = new int[1];
            var facing = new Orientation[] { orientation };
            if (NeighborUpdater.UPDATE_ORDER[0] == skip) next[0]++;
            add(current(), null, () -> {
                var direction = NeighborUpdater.UPDATE_ORDER[next[0]++];
                var target = p.relative(direction);
                self = target;
                Orientation front = null;
                if (level.enabledFeatures().contains(FeatureFlags.REDSTONE_EXPERIMENTS)) {
                    if (facing[0] == null) facing[0] = ExperimentalRedstoneUtils.initialOrientation(level, skip == null ? null : skip.getOpposite(), null);
                    front = facing[0].withFront(direction);
                }
                NeighborUpdater.executeUpdate(level, level.getBlockState(target), target, block, front, false);
                if (next[0] < NeighborUpdater.UPDATE_ORDER.length && NeighborUpdater.UPDATE_ORDER[next[0]] == skip) next[0]++;
                return next[0] < NeighborUpdater.UPDATE_ORDER.length;
            });
        }

        /** The same order as the game: what an update queues runs before the rest of the queue. */
        private void add(Link from, BlockPos pos, BooleanSupplier step) {
            boolean running = count > 0;
            boolean tooMany = limit >= 0 && count >= limit;
            count++;
            if (!tooMany) {
                if (running) added.add(new Update(from, pos, step));
                else stack.push(new Update(from, pos, step));
            }
            if (running) return;
            try {
                while (!stack.isEmpty() || !added.isEmpty()) {
                    for (int i = added.size() - 1; i >= 0; i--) stack.push(added.get(i));
                    added.clear();
                    var next = stack.peek();
                    while (added.isEmpty()) {
                        if (!run(next.cause, next.pos, next.step)) {
                            stack.pop();
                            break;
                        }
                    }
                }
            } finally {
                stack.clear();
                added.clear();
                count = 0;
            }
        }
    }

    /** Hoppers and other machines move items without changing a block, and only comparators hear about it. */
    private Link contents(BlockPos comparator, Block container) {
        for (var direction : Direction.Plane.HORIZONTAL)
            for (int away = 1; away <= 2; away++) {
                var pos = comparator.relative(direction, away);
                if (level.getBlockState(pos).is(container) && level.getBlockEntity(pos) != null)
                    return new Link(tick, null, null, null, "the contents of " + name(container) + " " + shown(pos) + " changed", null);
            }
        return null;
    }

    private final class Ticks<T> extends LevelTicks<T> {
        private record Key(BlockPos pos, Object type) {}
        private final Map<Key, Link> causes = new HashMap<>();

        Ticks() {
            super(chunk -> true);
        }

        @Override
        public void schedule(ScheduledTick<T> tick) {
            if (recording && !hasScheduledTick(tick.pos(), tick.type())) causes.put(new Key(tick.pos().immutable(), tick.type()), current());
            super.schedule(tick);
        }

        @Override
        public void tick(long now, int max, BiConsumer<BlockPos, T> output) {
            super.tick(now, max, (pos, type) -> {
                var key = new Key(pos, type);
                var from = causes.containsKey(key) ? causes.remove(key) : new Link(0, null, null, null, "the build was placed", null);
                Causes.this.run(from, pos, () -> { output.accept(pos, type); return false; });
            });
        }
    }

    private final class Events extends ObjectLinkedOpenHashSet<BlockEventData> {
        private final Map<BlockEventData, Link> causes = new HashMap<>();

        @Override
        public boolean add(BlockEventData event) {
            boolean added = super.add(event);
            if (added && recording) causes.put(event, current());
            return added;
        }

        @Override
        public BlockEventData removeFirst() {
            var event = super.removeFirst();
            cause = causes.remove(event);
            made = null;
            self = event.pos();
            if (event.block() instanceof PistonBaseBlock && recording) {
                var verb = event.paramA() == 0 ? " pushes" : level.getBlockState(event.pos()).is(Blocks.STICKY_PISTON) ? " pulls back" : " retracts";
                cause = new Link(tick, null, null, null, name(event.block()) + " " + shown(event.pos()) + verb, cause);
            }
            return event;
        }

        @Override
        public boolean isEmpty() {
            cause = made = null;
            self = null;
            return super.isEmpty();
        }
    }

    private String shown(BlockPos p) {
        return (p.getX() - zero.getX()) + "," + (p.getY() - zero.getY()) + "," + (p.getZ() - zero.getZ());
    }

    static String name(Block block) {
        return BuiltInRegistries.BLOCK.getKey(block).getPath();
    }

    static String name(BlockState state) {
        var text = state.toString().replaceFirst("^Block\\{([^}]*)}", "$1");
        return text.replaceFirst("^minecraft:", "");
    }

    private static <T extends Comparable<T>> String value(BlockState state, Property<T> property) {
        return property.getName(state.getValue(property));
    }

    private static String difference(BlockState from, BlockState to) {
        if (from.getBlock() != to.getBlock()) return name(from.getBlock()) + " → " + name(to);
        var parts = new ArrayList<String>();
        for (var property : to.getProperties())
            if (!Objects.equals(from.getValue(property), to.getValue(property)))
                parts.add(property.getName() + " " + value(from, property) + "→" + value(to, property));
        return String.join(", ", parts);
    }

    /** Why the block at pos last changed, up to and including tick at (or ever, when at is negative). */
    List<String> why(BlockPos pos, int at) {
        var past = changes.getOrDefault(pos, List.of()).stream()
            .filter(link -> (at < 0 || link.tick <= at) && !link.to.is(Blocks.MOVING_PISTON)).toList();
        var title = shown(pos) + " is now " + name(level.getBlockState(pos));
        if (past.isEmpty()) return still(pos, title + ", and nothing changed it" + (at < 0 ? "." : " by t=" + at + "."));
        var chain = new ArrayList<Link>();
        record Seen(BlockPos pos, BlockState to) {}
        var seen = new HashSet<Seen>();
        boolean loop = false;
        for (var link = past.getLast(); link != null; link = link.cause) {
            if (link.pos != null && !seen.add(new Seen(link.pos, link.to))) { loop = true; break; }
            chain.addFirst(link);
        }
        var out = new ArrayList<String>();
        out.add(title + ". What led to its " + (at < 0 ? "last change" : "last change by t=" + at) + ":");
        if (loop) out.add("  (this is a loop, shown once around)");
        for (int i = 0; i < chain.size(); i++) {
            var link = chain.get(i);
            int end = i;
            if (wire(link)) while (end + 1 < chain.size() && wire(chain.get(end + 1)) && chain.get(end + 1).tick == link.tick) end++;
            if (chain.size() > LONGEST && i >= LONGEST / 2 && end < chain.size() - LONGEST / 2) {
                if (!out.getLast().startsWith("  ...")) out.add("  ...");
                i = end;
                continue;
            }
            out.add("  t=" + link.tick + ": " + (end > i ? run(chain, i, end) : text(link)));
            i = end;
        }
        out.addAll(still(pos, null));
        return out;
    }

    private static boolean wire(Link link) {
        return link.to != null && link.to.is(Blocks.REDSTONE_WIRE) && link.from.is(Blocks.REDSTONE_WIRE);
    }

    private String text(Link link) {
        return link.text != null ? link.text : link.from.getBlock() == link.to.getBlock()
            ? name(link.to.getBlock()) + " " + shown(link.pos) + ": " + difference(link.from, link.to)
            : shown(link.pos) + ": " + difference(link.from, link.to);
    }

    private String run(List<Link> chain, int from, int to) {
        var first = chain.get(from);
        var last = chain.get(to);
        return "redstone_wire " + shown(first.pos) + " → " + shown(last.pos) + " (" + (to - from + 1) + " blocks): power "
            + first.to.getValue(BlockStateProperties.POWER) + " → " + last.to.getValue(BlockStateProperties.POWER);
    }

    /** What reaches pos now, and for a block that never changed, how close anything came. */
    private List<String> still(BlockPos pos, String title) {
        var out = new ArrayList<String>();
        if (title != null) out.add(title);
        var state = level.getBlockState(pos);
        if (state.getBlock() instanceof DiodeBlock) {
            var side = state.getValue(BlockStateProperties.HORIZONTAL_FACING);
            var input = pos.relative(side);
            out.add("  Its input side is " + side.getName() + ": " + shown(input) + " " + name(level.getBlockState(input)) + " gives power " + level.getSignal(input, side));
        } else if (redstone(state) || title != null) {
            out.add("  Power reaching it now: " + power(pos));
            if (state.getBlock() instanceof PistonBaseBlock || state.getBlock() instanceof DispenserBlock)
                out.add("  Power reaching the block above, which also triggers it: " + power(pos.above()));
        }
        if (title == null) return out;
        var near = new ArrayList<>(changes.entrySet());
        near.sort(Comparator.comparingInt((Map.Entry<BlockPos, List<Link>> e) -> e.getKey().distManhattan(pos)).thenComparing(Map.Entry::getKey));
        if (near.isEmpty()) out.add("  Nothing else in the build changed either.");
        else out.add("  Closest blocks that did change:");
        for (var e : near.subList(0, Math.min(3, near.size()))) {
            var link = e.getValue().getLast();
            out.add("    t=" + link.tick + ": " + text(link));
        }
        return out;
    }

    private static boolean redstone(BlockState state) {
        return state.hasProperty(BlockStateProperties.POWERED) || state.hasProperty(BlockStateProperties.LIT) || state.hasProperty(BlockStateProperties.EXTENDED)
            || state.hasProperty(BlockStateProperties.TRIGGERED) || state.hasProperty(BlockStateProperties.ENABLED);
    }

    private String power(BlockPos pos) {
        var parts = new ArrayList<String>();
        for (var direction : Direction.values()) {
            var from = pos.relative(direction);
            int signal = level.getSignal(from, direction);
            if (signal > 0) parts.add(signal + " from " + name(level.getBlockState(from).getBlock()) + " " + shown(from));
        }
        return parts.isEmpty() ? "none" : String.join(", ", parts);
    }
}
