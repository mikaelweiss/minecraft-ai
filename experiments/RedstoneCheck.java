import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Queue;
import java.util.Set;

import com.google.gson.Gson;
import net.minecraft.core.BlockPos;
import net.minecraft.core.Direction;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.world.Container;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.level.ChunkPos;
import net.minecraft.world.level.block.Block;
import net.minecraft.world.level.block.Blocks;
import net.minecraft.world.level.block.ChestBlock;
import net.minecraft.world.level.block.ComparatorBlock;
import net.minecraft.world.level.block.ComposterBlock;
import net.minecraft.world.level.block.CopperBulbBlock;
import net.minecraft.world.level.block.CrafterBlock;
import net.minecraft.world.level.block.DispenserBlock;
import net.minecraft.world.level.block.DropperBlock;
import net.minecraft.world.level.block.HopperBlock;
import net.minecraft.world.level.block.NoteBlock;
import net.minecraft.world.level.block.ObserverBlock;
import net.minecraft.world.level.block.RedstoneLampBlock;
import net.minecraft.world.level.block.RedstoneTorchBlock;
import net.minecraft.world.level.block.RepeaterBlock;
import net.minecraft.world.level.block.entity.BlockEntity;
import net.minecraft.world.level.block.entity.ComparatorBlockEntity;
import net.minecraft.world.level.block.piston.PistonBaseBlock;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.block.state.properties.BlockStateProperties;
import net.minecraft.world.level.block.state.properties.ChestType;
import net.minecraft.world.level.block.state.properties.IntegerProperty;
import net.minecraft.world.level.block.state.properties.Property;
import net.minecraft.world.level.chunk.LevelChunk;
import net.minecraft.world.level.levelgen.structure.BoundingBox;
import net.minecraft.world.ticks.LevelChunkTicks;
import net.minecraft.world.ticks.ScheduledTick;

public class RedstoneCheck {
    private record ComponentEvent(
        int tick, String block, int x, int y, int z, String action, String detail
    ) {}

    private record HopperTransfer(
        int tick, int[] from, int[] to, String item, int count
    ) {}

    private record BlockChange(
        int tick, int x, int y, int z, String from, String to
    ) {}

    private record HopperInfo(
        BlockPos pos, Direction facing, boolean enabled
    ) {}

    private record HopperEdge(
        BlockPos fromCanon, BlockPos toCanon, BlockPos fromPos, BlockPos toPos, boolean push
    ) {}

    private record Use(int[] pos, int tick) {}

    private record Extras(List<Use> use, int[] why, int whyTick) {}

    public static void main(String[] args) throws Throwable {
        TestWorld.check(args.length >= 6, "Expected originX originY originZ sizeX sizeY sizeZ [ticks] [outFile] [extrasFile]");
        int originX = Integer.parseInt(args[0]);
        int originY = Integer.parseInt(args[1]);
        int originZ = Integer.parseInt(args[2]);
        int sx = Integer.parseInt(args[3]);
        int sy = Integer.parseInt(args[4]);
        int sz = Integer.parseInt(args[5]);
        int ticks = args.length > 6 ? Integer.parseInt(args[6]) : 400;
        Path outFile = Path.of(args.length > 7 ? args[7] : "result.json");
        var extras = args.length > 8 ? new Gson().fromJson(Files.readString(Path.of(args[8])), Extras.class) : null;
        TestWorld.check(sx > 0 && sy > 0 && sz > 0, "Expected positive schematic dimensions");
        TestWorld.check(ticks >= 1, "Expected ticks >= 1");

        TestWorld.launch(world -> {
            ServerLevel level = world.level;
            BlockPos o = TestWorld.ORIGIN;
            BoundingBox box = new BoundingBox(
                o.getX(), o.getY(), o.getZ(),
                o.getX() + sx - 1, o.getY() + sy - 1, o.getZ() + sz - 1
            );
            world.loadChunks(box);
            world.place(Path.of("input.nbt"));
            BlockPos zero = o.offset(-originX, -originY, -originZ);
            Actions actions = new Actions(level, zero);
            Causes causes = extras == null ? null : new Causes(level);
            if (causes != null) causes.start(box.inflatedBy(2), zero);

            List<ChunkPos> chunks = box.intersectingChunks().toList();
            int vol = sx * sy * sz;
            BlockState[] prevStates = new BlockState[vol];
            Block[] prevLogical = new Block[vol];
            int[] prevCompSig = new int[vol];
            int[] prevAges = new int[vol];
            BlockPos.MutableBlockPos cursor = new BlockPos.MutableBlockPos();

            for (int ly = 0; ly < sy; ly++) {
                int wy = o.getY() + ly;
                for (int lz = 0; lz < sz; lz++) {
                    int wz = o.getZ() + lz;
                    for (int lx = 0; lx < sx; lx++) {
                        int wx = o.getX() + lx;
                        int idx = (ly * sz + lz) * sx + lx;
                        cursor.set(wx, wy, wz);
                        BlockState st = level.getBlockState(cursor);
                        prevStates[idx] = st;
                        prevLogical[idx] = isTransientPiston(st.getBlock()) ? Blocks.AIR : st.getBlock();
                        prevCompSig[idx] = readComparatorSignal(level, cursor, st);
                        prevAges[idx] = readAge(st);
                    }
                }
            }

            Map<BlockPos, BlockPos> prevCanonMap = buildCanonicalMap(level, box);
            Map<BlockPos, Map<String, Integer>> prevContainers = snapshotContainers(level, box, prevCanonMap);
            Map<BlockPos, HopperInfo> prevHoppers = snapshotHoppers(level, box);
            Map<BlockPos, Integer> prevComposters = snapshotComposters(level, box);

            List<ComponentEvent> compEvents = new ArrayList<>();
            List<HopperTransfer> transfers = new ArrayList<>();
            List<BlockChange> blockChanges = new ArrayList<>();

            for (int tick = 1; tick <= ticks; tick++) {
                if (extras != null)
                    for (Use use : extras.use())
                        if (use.tick() == tick - 1)
                            causes.because("you used " + use.pos()[0] + "," + use.pos()[1] + "," + use.pos()[2], actions.at(use.pos()), () -> actions.use(use.pos()));
                long nextGameTime = level.getGameTime() + 1;
                Set<BlockPos> firingDispensers = collectDueDispensers(level, chunks, box, nextGameTime);

                world.step();
                if (causes != null) causes.ticked(tick);

                Map<BlockPos, BlockPos> curCanonMap = buildCanonicalMap(level, box);
                Map<BlockPos, Map<String, Integer>> curContainers = snapshotContainers(level, box, curCanonMap);
                Map<BlockPos, HopperInfo> curHoppers = snapshotHoppers(level, box);
                Map<BlockPos, Integer> curComposters = snapshotComposters(level, box);

                // Compute container item deltas (canonical container -> item -> delta)
                Map<BlockPos, Map<String, Integer>> deltas = computeDeltas(prevContainers, curContainers);

                // 1. Dispenser / Dropper / Crafter fires
                List<BlockPos> sortedFires = new ArrayList<>(firingDispensers);
                sortedFires.sort(RedstoneCheck::comparePos);
                for (BlockPos pos : sortedFires) {
                    BlockState st = level.getBlockState(pos);
                    Block b = st.getBlock();
                    if (!(b instanceof DispenserBlock) && !(b instanceof CrafterBlock)) continue;
                    String blockName = blockPath(b);
                    String firedItem = null;

                    // Account for item leaving dispenser/dropper/crafter so hopper transfer matching isn't confused
                    BlockPos canonSelf = curCanonMap.getOrDefault(pos, pos);
                    Map<String, Integer> selfDelta = deltas.get(canonSelf);
                    Direction outDir = (b instanceof CrafterBlock)
                        ? st.getValue(BlockStateProperties.ORIENTATION).front()
                        : st.getValue(DispenserBlock.FACING);
                    BlockPos targetPos = pos.relative(outDir);
                    BlockPos canonTarget = curCanonMap.getOrDefault(targetPos, targetPos);
                    Map<String, Integer> targetDelta = deltas.get(canonTarget);

                    if (selfDelta != null) {
                        for (Map.Entry<String, Integer> entry : selfDelta.entrySet()) {
                            if (entry.getValue() < 0) {
                                String item = entry.getKey();
                                firedItem = item;
                                entry.setValue(entry.getValue() + 1);
                                if (targetDelta != null && targetDelta.getOrDefault(item, 0) > 0) {
                                    targetDelta.put(item, targetDelta.get(item) - 1);
                                }
                                break;
                            }
                        }
                    }

                    compEvents.add(new ComponentEvent(
                        tick,
                        blockName,
                        pos.getX() - o.getX() + originX,
                        pos.getY() - o.getY() + originY,
                        pos.getZ() - o.getZ() + originZ,
                        "fire",
                        firedItem
                    ));
                }

                // 2. Scan block states for component events & block changes
                for (int ly = 0; ly < sy; ly++) {
                    int wy = o.getY() + ly;
                    for (int lz = 0; lz < sz; lz++) {
                        int wz = o.getZ() + lz;
                        for (int lx = 0; lx < sx; lx++) {
                            int wx = o.getX() + lx;
                            int idx = (ly * sz + lz) * sx + lx;
                            cursor.set(wx, wy, wz);
                            BlockState prev = prevStates[idx];
                            BlockState cur = level.getBlockState(cursor);

                            int rx = lx + originX;
                            int ry = ly + originY;
                            int rz = lz + originZ;

                            Block prevBlock = prev.getBlock();
                            Block curBlock = cur.getBlock();

                            if (prevBlock == curBlock) {
                                if (curBlock instanceof PistonBaseBlock) {
                                    boolean wasExt = prev.getValue(PistonBaseBlock.EXTENDED);
                                    boolean nowExt = cur.getValue(PistonBaseBlock.EXTENDED);
                                    if (wasExt != nowExt) {
                                        compEvents.add(new ComponentEvent(
                                            tick, blockPath(curBlock), rx, ry, rz,
                                            nowExt ? "extend" : "retract", null
                                        ));
                                    }
                                } else if (curBlock instanceof ObserverBlock) {
                                    boolean wasPow = prev.getValue(ObserverBlock.POWERED);
                                    boolean nowPow = cur.getValue(ObserverBlock.POWERED);
                                    if (!wasPow && nowPow) {
                                        compEvents.add(new ComponentEvent(
                                            tick, "observer", rx, ry, rz, "pulse", null
                                        ));
                                    }
                                } else if (curBlock instanceof RepeaterBlock) {
                                    boolean wasPow = prev.getValue(RepeaterBlock.POWERED);
                                    boolean nowPow = cur.getValue(RepeaterBlock.POWERED);
                                    if (wasPow != nowPow) {
                                        compEvents.add(new ComponentEvent(
                                            tick, "repeater", rx, ry, rz,
                                            nowPow ? "on" : "off", null
                                        ));
                                    }
                                } else if (curBlock instanceof ComparatorBlock) {
                                    int oldSig = prevCompSig[idx];
                                    int newSig = readComparatorSignal(level, cursor, cur);
                                    if (oldSig != newSig) {
                                        compEvents.add(new ComponentEvent(
                                            tick, "comparator", rx, ry, rz,
                                            "signal", oldSig + "->" + newSig
                                        ));
                                        prevCompSig[idx] = newSig;
                                    }
                                } else if (curBlock instanceof RedstoneTorchBlock) {
                                    boolean wasLit = prev.getValue(RedstoneTorchBlock.LIT);
                                    boolean nowLit = cur.getValue(RedstoneTorchBlock.LIT);
                                    if (wasLit != nowLit) {
                                        compEvents.add(new ComponentEvent(
                                            tick, blockPath(curBlock), rx, ry, rz,
                                            nowLit ? "on" : "off", null
                                        ));
                                    }
                                } else if (curBlock instanceof CopperBulbBlock) {
                                    boolean wasLit = prev.getValue(CopperBulbBlock.LIT);
                                    boolean nowLit = cur.getValue(CopperBulbBlock.LIT);
                                    if (wasLit != nowLit) {
                                        compEvents.add(new ComponentEvent(
                                            tick, blockPath(curBlock), rx, ry, rz,
                                            nowLit ? "on" : "off", null
                                        ));
                                    }
                                } else if (curBlock instanceof RedstoneLampBlock) {
                                    boolean wasLit = prev.getValue(RedstoneLampBlock.LIT);
                                    boolean nowLit = cur.getValue(RedstoneLampBlock.LIT);
                                    if (wasLit != nowLit) {
                                        compEvents.add(new ComponentEvent(
                                            tick, "redstone_lamp", rx, ry, rz,
                                            nowLit ? "on" : "off", null
                                        ));
                                    }
                                } else if (curBlock instanceof NoteBlock) {
                                    boolean wasPow = prev.getValue(NoteBlock.POWERED);
                                    boolean nowPow = cur.getValue(NoteBlock.POWERED);
                                    if (!wasPow && nowPow) {
                                        boolean audible = cur.getValue(NoteBlock.INSTRUMENT).worksAboveNoteBlock()
                                            || level.getBlockState(cursor.above()).isAir();
                                        compEvents.add(new ComponentEvent(
                                            tick, "note_block", rx, ry, rz,
                                            audible ? "play" : "muted", null
                                        ));
                                    }
                                } else if (curBlock instanceof HopperBlock) {
                                    boolean wasEn = prev.getValue(HopperBlock.ENABLED);
                                    boolean nowEn = cur.getValue(HopperBlock.ENABLED);
                                    if (wasEn != nowEn) {
                                        compEvents.add(new ComponentEvent(
                                            tick, "hopper", rx, ry, rz,
                                            nowEn ? "unlock" : "lock", null
                                        ));
                                    }
                                }

                                // Track crop / plant age growth
                                int oldAge = prevAges[idx];
                                int newAge = readAge(cur);
                                if (oldAge >= 0 && newAge >= 0 && oldAge != newAge) {
                                    String name = blockPath(curBlock);
                                    blockChanges.add(new BlockChange(
                                        tick, rx, ry, rz,
                                        name + "[age=" + oldAge + "]",
                                        name + "[age=" + newAge + "]"
                                    ));
                                }
                                prevAges[idx] = newAge;
                            } else {
                                prevCompSig[idx] = readComparatorSignal(level, cursor, cur);
                                prevAges[idx] = readAge(cur);

                                // Piston retraction replaces the piston base with MOVING_PISTON on the retract tick
                                if (prevBlock instanceof PistonBaseBlock && prev.getValue(PistonBaseBlock.EXTENDED)
                                    && curBlock == Blocks.MOVING_PISTON) {
                                    compEvents.add(new ComponentEvent(
                                        tick, blockPath(prevBlock), rx, ry, rz, "retract", null
                                    ));
                                } else if (prevBlock == Blocks.MOVING_PISTON && curBlock instanceof PistonBaseBlock
                                    && cur.getValue(PistonBaseBlock.EXTENDED)) {
                                    compEvents.add(new ComponentEvent(
                                        tick, blockPath(curBlock), rx, ry, rz, "extend", null
                                    ));
                                }

                                if (curBlock instanceof ObserverBlock && cur.getValue(ObserverBlock.POWERED)) {
                                    compEvents.add(new ComponentEvent(
                                        tick, "observer", rx, ry, rz, "pulse", null
                                    ));
                                }

                                if (!isTransientPiston(curBlock)) {
                                    if (curBlock != prevLogical[idx]) {
                                        blockChanges.add(new BlockChange(
                                            tick, rx, ry, rz,
                                            blockPath(prevLogical[idx]),
                                            blockPath(curBlock)
                                        ));
                                        prevLogical[idx] = curBlock;
                                    }
                                }
                            }

                            prevStates[idx] = cur;
                        }
                    }
                }

                // 3. Hopper item transfers
                matchHopperTransfers(
                    tick, deltas, prevHoppers, curHoppers, curCanonMap,
                    prevComposters, curComposters, box, o, originX, originY, originZ, transfers
                );

                prevCanonMap = curCanonMap;
                prevContainers = curContainers;
                prevHoppers = curHoppers;
                prevComposters = curComposters;
            }

            if (extras != null && extras.why() != null)
                Files.write(Path.of("why.txt"), causes.why(actions.at(extras.why()), extras.whyTick()));
            Files.writeString(outFile, toJson(
                level.dimension().identifier().toString(),
                ticks,
                compEvents,
                transfers,
                blockChanges
            ));
        });
    }

    private static boolean isTransientPiston(Block b) {
        return b == Blocks.MOVING_PISTON || b == Blocks.PISTON_HEAD;
    }

    private static String blockPath(Block b) {
        return BuiltInRegistries.BLOCK.getKey(b).getPath();
    }

    private static int readComparatorSignal(ServerLevel level, BlockPos pos, BlockState state) {
        if (!(state.getBlock() instanceof ComparatorBlock)) return -1;
        BlockEntity be = level.getBlockEntity(pos);
        if (be instanceof ComparatorBlockEntity cbe) return cbe.getOutputSignal();
        return state.getValue(ComparatorBlock.POWERED) ? 15 : 0;
    }

    private static int readAge(BlockState state) {
        for (Property<?> prop : state.getProperties()) {
            if (prop instanceof IntegerProperty ip && prop.getName().equals("age")) {
                return state.getValue(ip);
            }
        }
        return -1;
    }

    private static Set<BlockPos> collectDueDispensers(
        ServerLevel level, List<ChunkPos> chunks, BoundingBox box, long nextGameTime
    ) {
        Set<BlockPos> firing = new HashSet<>();
        for (ChunkPos cp : chunks) {
            LevelChunk chunk = level.getChunk(cp.x(), cp.z());
            if (chunk.getBlockTicks() instanceof LevelChunkTicks<Block> lct) {
                lct.getAll().forEach((ScheduledTick<Block> st) -> {
                    if (st.triggerTick() <= nextGameTime && box.isInside(st.pos())) {
                        Block b = st.type();
                        if (b instanceof DispenserBlock || b instanceof CrafterBlock) {
                            firing.add(st.pos().immutable());
                        }
                    }
                });
            }
        }
        return firing;
    }

    private static Map<BlockPos, BlockPos> buildCanonicalMap(ServerLevel level, BoundingBox box) {
        Map<BlockPos, BlockPos> map = new HashMap<>();
        for (BlockPos p : BlockPos.betweenClosed(
            box.minX(), box.minY(), box.minZ(), box.maxX(), box.maxY(), box.maxZ()
        )) {
            BlockState st = level.getBlockState(p);
            if (st.getBlock() instanceof ChestBlock && st.getValue(ChestBlock.TYPE) != ChestType.SINGLE) {
                Direction connected = ChestBlock.getConnectedDirection(st);
                BlockPos other = p.relative(connected);
                BlockPos imm = p.immutable();
                BlockPos canon = comparePos(imm, other) <= 0 ? imm : other.immutable();
                map.put(imm, canon);
            }
        }
        return map;
    }

    private static int comparePos(BlockPos a, BlockPos b) {
        int c = Integer.compare(a.getY(), b.getY());
        if (c != 0) return c;
        c = Integer.compare(a.getZ(), b.getZ());
        if (c != 0) return c;
        return Integer.compare(a.getX(), b.getX());
    }

    private static Map<BlockPos, Map<String, Integer>> snapshotContainers(
        ServerLevel level, BoundingBox box, Map<BlockPos, BlockPos> canonMap
    ) {
        Map<BlockPos, Map<String, Integer>> result = new HashMap<>();
        for (BlockPos p : BlockPos.betweenClosed(
            box.minX(), box.minY(), box.minZ(), box.maxX(), box.maxY(), box.maxZ()
        )) {
            BlockState st = level.getBlockState(p);
            if (!st.hasBlockEntity()) continue;
            BlockEntity be = level.getBlockEntity(p);
            if (!(be instanceof Container container)) continue;
            BlockPos imm = p.immutable();
            BlockPos canon = canonMap.getOrDefault(imm, imm);
            Map<String, Integer> counts = result.computeIfAbsent(canon, k -> new HashMap<>());
            for (int i = 0; i < container.getContainerSize(); i++) {
                ItemStack stack = container.getItem(i);
                if (stack.isEmpty()) continue;
                String item = BuiltInRegistries.ITEM.getKey(stack.getItem()).getPath();
                counts.merge(item, stack.getCount(), Integer::sum);
            }
        }
        return result;
    }

    private static Map<BlockPos, HopperInfo> snapshotHoppers(ServerLevel level, BoundingBox box) {
        Map<BlockPos, HopperInfo> result = new LinkedHashMap<>();
        for (BlockPos p : BlockPos.betweenClosed(
            box.minX(), box.minY(), box.minZ(), box.maxX(), box.maxY(), box.maxZ()
        )) {
            BlockState st = level.getBlockState(p);
            if (st.getBlock() instanceof HopperBlock) {
                BlockPos imm = p.immutable();
                result.put(imm, new HopperInfo(
                    imm,
                    st.getValue(HopperBlock.FACING),
                    st.getValue(HopperBlock.ENABLED)
                ));
            }
        }
        return result;
    }

    private static Map<BlockPos, Integer> snapshotComposters(ServerLevel level, BoundingBox box) {
        Map<BlockPos, Integer> result = new HashMap<>();
        for (BlockPos p : BlockPos.betweenClosed(
            box.minX(), box.minY(), box.minZ(), box.maxX(), box.maxY(), box.maxZ()
        )) {
            BlockState st = level.getBlockState(p);
            if (st.getBlock() == Blocks.COMPOSTER) {
                result.put(p.immutable(), st.getValue(ComposterBlock.LEVEL));
            }
        }
        return result;
    }

    private static Map<BlockPos, Map<String, Integer>> computeDeltas(
        Map<BlockPos, Map<String, Integer>> prev,
        Map<BlockPos, Map<String, Integer>> cur
    ) {
        Set<BlockPos> allPos = new HashSet<>(prev.keySet());
        allPos.addAll(cur.keySet());
        Map<BlockPos, Map<String, Integer>> deltas = new HashMap<>();
        for (BlockPos pos : allPos) {
            Map<String, Integer> before = prev.getOrDefault(pos, Map.of());
            Map<String, Integer> after = cur.getOrDefault(pos, Map.of());
            Set<String> items = new HashSet<>(before.keySet());
            items.addAll(after.keySet());
            Map<String, Integer> d = new HashMap<>();
            for (String item : items) {
                int diff = after.getOrDefault(item, 0) - before.getOrDefault(item, 0);
                if (diff != 0) d.put(item, diff);
            }
            if (!d.isEmpty()) deltas.put(pos, d);
        }
        return deltas;
    }

    private static void matchHopperTransfers(
        int tick,
        Map<BlockPos, Map<String, Integer>> deltas,
        Map<BlockPos, HopperInfo> prevHoppers,
        Map<BlockPos, HopperInfo> curHoppers,
        Map<BlockPos, BlockPos> canonMap,
        Map<BlockPos, Integer> prevComposters,
        Map<BlockPos, Integer> curComposters,
        BoundingBox box,
        BlockPos o,
        int originX,
        int originY,
        int originZ,
        List<HopperTransfer> transfers
    ) {
        if (deltas.isEmpty()) return;

        // Collect all hoppers that were enabled before or after the tick
        List<HopperInfo> activeHoppers = new ArrayList<>();
        Set<BlockPos> seenHoppers = new HashSet<>();
        for (HopperInfo hi : curHoppers.values()) {
            HopperInfo prev = prevHoppers.get(hi.pos());
            if (hi.enabled() || (prev != null && prev.enabled())) {
                activeHoppers.add(hi);
                seenHoppers.add(hi.pos());
            }
        }
        for (HopperInfo hi : prevHoppers.values()) {
            if (!seenHoppers.contains(hi.pos()) && hi.enabled()) {
                activeHoppers.add(hi);
            }
        }
        if (activeHoppers.isEmpty()) return;

        // Build directed edges for push (hopper -> target) and pull (above -> hopper)
        List<HopperEdge> pushEdges = new ArrayList<>();
        List<HopperEdge> pullEdges = new ArrayList<>();
        Map<BlockPos, List<HopperEdge>> adj = new HashMap<>();

        for (HopperInfo hi : activeHoppers) {
            BlockPos hPos = hi.pos();
            BlockPos targetPos = hPos.relative(hi.facing());
            if (box.isInside(targetPos)) {
                BlockPos targetCanon = canonMap.getOrDefault(targetPos, targetPos);
                HopperEdge e = new HopperEdge(hPos, targetCanon, hPos, targetPos, true);
                pushEdges.add(e);
                adj.computeIfAbsent(hPos, k -> new ArrayList<>()).add(e);
            }
            BlockPos abovePos = hPos.above();
            if (box.isInside(abovePos)) {
                BlockPos aboveCanon = canonMap.getOrDefault(abovePos, abovePos);
                HopperEdge e = new HopperEdge(aboveCanon, hPos, abovePos, hPos, false);
                pullEdges.add(e);
                adj.computeIfAbsent(aboveCanon, k -> new ArrayList<>()).add(e);
            }
        }

        // Collect all items with any non-zero delta
        Set<String> items = new HashSet<>();
        for (Map<String, Integer> d : deltas.values()) {
            for (Map.Entry<String, Integer> e : d.entrySet()) {
                if (e.getValue() != 0) items.add(e.getKey());
            }
        }

        Set<HopperEdge> usedEdges = new HashSet<>();
        for (String item : items) {
            // 1. Direct push edges
            for (HopperEdge e : pushEdges) {
                if (usedEdges.contains(e)) continue;
                int srcD = getDelta(deltas, e.fromCanon(), item);
                int dstD = getDelta(deltas, e.toCanon(), item);
                if (srcD < 0 && dstD > 0) {
                    addDelta(deltas, e.fromCanon(), item, 1);
                    addDelta(deltas, e.toCanon(), item, -1);
                    usedEdges.add(e);
                    transfers.add(makeTransfer(tick, e.fromPos(), e.toPos(), item, 1, o, originX, originY, originZ));
                }
            }

            // 2. Direct pull edges
            for (HopperEdge e : pullEdges) {
                if (usedEdges.contains(e)) continue;
                int srcD = getDelta(deltas, e.fromCanon(), item);
                int dstD = getDelta(deltas, e.toCanon(), item);
                if (srcD < 0 && dstD > 0) {
                    addDelta(deltas, e.fromCanon(), item, 1);
                    addDelta(deltas, e.toCanon(), item, -1);
                    usedEdges.add(e);
                    transfers.add(makeTransfer(tick, e.fromPos(), e.toPos(), item, 1, o, originX, originY, originZ));
                }
            }

            // 3. Pass-through chains via BFS along unused hopper edges
            boolean progress = true;
            while (progress) {
                progress = false;
                for (BlockPos src : new ArrayList<>(deltas.keySet())) {
                    if (getDelta(deltas, src, item) >= 0) continue;
                    List<HopperEdge> path = findPath(src, item, deltas, adj, usedEdges);
                    if (path != null) {
                        addDelta(deltas, src, item, 1);
                        addDelta(deltas, path.get(path.size() - 1).toCanon(), item, -1);
                        for (HopperEdge e : path) {
                            usedEdges.add(e);
                            transfers.add(makeTransfer(tick, e.fromPos(), e.toPos(), item, 1, o, originX, originY, originZ));
                        }
                        progress = true;
                        break;
                    }
                }
            }

            // 4. Composter target (hopper lost item into a composter)
            for (HopperInfo hi : activeHoppers) {
                BlockPos hPos = hi.pos();
                if (getDelta(deltas, hPos, item) >= 0) continue;
                BlockPos targetPos = hPos.relative(hi.facing());
                if (curComposters.containsKey(targetPos) || prevComposters.containsKey(targetPos)) {
                    addDelta(deltas, hPos, item, 1);
                    transfers.add(makeTransfer(tick, hPos, targetPos, item, 1, o, originX, originY, originZ));
                }
            }

            // 5. Remaining positive delta at an active hopper = item entity sucked from world
            for (HopperInfo hi : activeHoppers) {
                BlockPos hPos = hi.pos();
                int gain = getDelta(deltas, hPos, item);
                if (gain > 0) {
                    addDelta(deltas, hPos, item, -gain);
                    transfers.add(new HopperTransfer(
                        tick,
                        null,
                        new int[] {
                            hPos.getX() - o.getX() + originX,
                            hPos.getY() - o.getY() + originY,
                            hPos.getZ() - o.getZ() + originZ
                        },
                        item,
                        gain
                    ));
                }
            }
        }
    }

    private static List<HopperEdge> findPath(
        BlockPos start,
        String item,
        Map<BlockPos, Map<String, Integer>> deltas,
        Map<BlockPos, List<HopperEdge>> adj,
        Set<HopperEdge> usedEdges
    ) {
        Queue<BlockPos> queue = new ArrayDeque<>();
        Map<BlockPos, HopperEdge> parentEdge = new HashMap<>();
        Set<BlockPos> visited = new HashSet<>();
        queue.add(start);
        visited.add(start);

        while (!queue.isEmpty()) {
            BlockPos u = queue.poll();
            List<HopperEdge> edges = adj.get(u);
            if (edges == null) continue;
            for (HopperEdge e : edges) {
                if (usedEdges.contains(e)) continue;
                BlockPos v = e.toCanon();
                if (visited.contains(v)) continue;
                visited.add(v);
                parentEdge.put(v, e);
                if (getDelta(deltas, v, item) > 0) {
                    List<HopperEdge> path = new ArrayList<>();
                    BlockPos cur = v;
                    while (!cur.equals(start)) {
                        HopperEdge pe = parentEdge.get(cur);
                        path.add(pe);
                        cur = pe.fromCanon();
                    }
                    java.util.Collections.reverse(path);
                    return path;
                }
                queue.add(v);
            }
        }
        return null;
    }

    private static int getDelta(Map<BlockPos, Map<String, Integer>> deltas, BlockPos pos, String item) {
        Map<String, Integer> d = deltas.get(pos);
        return d == null ? 0 : d.getOrDefault(item, 0);
    }

    private static void addDelta(Map<BlockPos, Map<String, Integer>> deltas, BlockPos pos, String item, int amount) {
        Map<String, Integer> d = deltas.get(pos);
        if (d == null) return;
        d.put(item, d.getOrDefault(item, 0) + amount);
    }

    private static HopperTransfer makeTransfer(
        int tick, BlockPos from, BlockPos to, String item, int count,
        BlockPos o, int originX, int originY, int originZ
    ) {
        return new HopperTransfer(
            tick,
            new int[] { from.getX() - o.getX() + originX, from.getY() - o.getY() + originY, from.getZ() - o.getZ() + originZ },
            new int[] { to.getX() - o.getX() + originX, to.getY() - o.getY() + originY, to.getZ() - o.getZ() + originZ },
            item,
            count
        );
    }

    private static String toJson(
        String dimension,
        int ticks,
        List<ComponentEvent> compEvents,
        List<HopperTransfer> transfers,
        List<BlockChange> blockChanges
    ) {
        StringBuilder sb = new StringBuilder();
        sb.append('{');
        sb.append("\"dimension\":").append(jsonString(dimension));
        sb.append(",\"ticks\":").append(ticks);
        sb.append(",\"componentEvents\":[");
        for (int i = 0; i < compEvents.size(); i++) {
            if (i > 0) sb.append(',');
            ComponentEvent e = compEvents.get(i);
            sb.append("{\"tick\":").append(e.tick());
            sb.append(",\"block\":").append(jsonString(e.block()));
            sb.append(",\"pos\":[").append(e.x()).append(',').append(e.y()).append(',').append(e.z()).append(']');
            sb.append(",\"action\":").append(jsonString(e.action()));
            if (e.detail() != null) {
                sb.append(",\"detail\":").append(jsonString(e.detail()));
            }
            sb.append('}');
        }
        sb.append("],\"hopperTransfers\":[");
        for (int i = 0; i < transfers.size(); i++) {
            if (i > 0) sb.append(',');
            HopperTransfer t = transfers.get(i);
            sb.append("{\"tick\":").append(t.tick());
            if (t.from() != null) {
                sb.append(",\"from\":[").append(t.from()[0]).append(',').append(t.from()[1]).append(',').append(t.from()[2]).append(']');
            } else {
                sb.append(",\"from\":null");
            }
            sb.append(",\"to\":[").append(t.to()[0]).append(',').append(t.to()[1]).append(',').append(t.to()[2]).append(']');
            sb.append(",\"item\":").append(jsonString(t.item()));
            sb.append(",\"count\":").append(t.count()).append('}');
        }
        sb.append("],\"blockChanges\":[");
        for (int i = 0; i < blockChanges.size(); i++) {
            if (i > 0) sb.append(',');
            BlockChange b = blockChanges.get(i);
            sb.append("{\"tick\":").append(b.tick());
            sb.append(",\"pos\":[").append(b.x()).append(',').append(b.y()).append(',').append(b.z()).append(']');
            sb.append(",\"from\":").append(jsonString(b.from()));
            sb.append(",\"to\":").append(jsonString(b.to())).append('}');
        }
        sb.append("]}\n");
        return sb.toString();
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
