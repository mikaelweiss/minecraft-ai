package dev.mcai;

import java.util.*;
import net.minecraft.client.Minecraft;
import net.minecraft.client.multiplayer.ClientLevel;
import net.minecraft.core.BlockPos;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.world.Container;
import net.minecraft.world.level.ChunkPos;
import net.minecraft.world.level.block.entity.RandomizableContainerBlockEntity;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.chunk.LevelChunk;
import net.minecraft.world.level.levelgen.Heightmap;

final class WorldQuery {
    static final Map<ClientLevel, Set<ChunkPos>> loaded = new WeakHashMap<>();
    private static final int PAGE = 512;

    static BlockPos pos(List<String> args, int start) {
        return new BlockPos(Integer.parseInt(args.get(start)), Integer.parseInt(args.get(start+1)), Integer.parseInt(args.get(start+2)));
    }

    static String id(BlockState state) { return BuiltInRegistries.BLOCK.getKey(state.getBlock()).toString(); }

    static Map<String,Object> describe(BlockPos p, BlockState state) {
        var props = new TreeMap<String,String>();
        state.getValues().forEach(v -> props.put(v.property().getName(), v.valueName()));
        return Map.of("pos", Area.xyz(p), "id", id(state), "states", props);
    }

    static void read(Session session, Session.Request req) {
        var mc = session.mc;
        var args = req.args();
        switch (req.action()) {
            case "find" -> session.search = new Search(mc, req);
            case "block", "inventory" -> {
                var p = pos(args, 0);
                if (!mc.level.isInWorldBounds(p) || !mc.level.hasChunkAt(p)) throw new IllegalArgumentException("Position unavailable");
                if (req.action().equals("block")) {
                    session.reply(req, describe(p, mc.level.getBlockState(p)));
                    return;
                }
                var server = mc.getSingleplayerServer();
                if (server == null) throw new IllegalArgumentException("Remote container contents are not available.");
                var key = mc.level.dimension();
                server.execute(() -> {
                    try {
                        var level = server.getLevel(key);
                        if (level == null || !level.hasChunkAt(p) || !(level.getBlockEntity(p) instanceof Container container))
                            throw new IllegalArgumentException("No loaded container at that position.");
                        if (container instanceof RandomizableContainerBlockEntity loot && loot.getLootTable() != null)
                            throw new IllegalArgumentException("Unopened loot container");
                        var items = new TreeMap<String,Integer>();
                        for (int i = 0; i < container.getContainerSize(); i++) {
                            var stack = container.getItem(i);
                            if (!stack.isEmpty()) items.merge(BuiltInRegistries.ITEM.getKey(stack.getItem()).toString(), stack.getCount(), Integer::sum);
                        }
                        session.reply(req, items);
                    } catch (Exception ex) { session.error(req, ex); }
                });
            }
            case "heightmap" -> {
                int x = Integer.parseInt(args.get(0)), z = Integer.parseInt(args.get(1));
                int width = Integer.parseInt(args.get(2)), depth = Integer.parseInt(args.get(3));
                int step = args.size() > 4 ? Integer.parseInt(args.get(4)) : 1;
                if (step < 1 || width < 1 || depth < 1 || (long)width * depth > 65536)
                    throw new IllegalArgumentException("Use positive dimensions, up to 65536 samples per call.");
                Integer[][] rows = new Integer[depth][width];
                for (int dz = 0; dz < depth; dz++) for (int dx = 0; dx < width; dx++) {
                    int px = Math.addExact(x, Math.multiplyExact(dx,step)), pz = Math.addExact(z, Math.multiplyExact(dz,step));
                    var chunk = mc.level.getChunkSource().getChunkNow(px >> 4, pz >> 4);
                    if (chunk != null) rows[dz][dx] = chunk.getHeight(Heightmap.Types.WORLD_SURFACE, px & 15, pz & 15);
                }
                session.reply(req, Map.of("surfaceY", rows, "step", step));
            }
            case "region" -> {
                var box = Area.box(mc, pos(args,0), pos(args,3));
                var end = box.min().offset(box.size()).offset(-1,-1,-1);
                if (!mc.level.hasChunksAt(box.min(), end)) throw new IllegalArgumentException("Region not loaded");
                var counts = new TreeMap<String,Integer>();
                var blocks = new ArrayList<Object>();
                int offset = args.size() > 6 ? Integer.parseInt(args.get(6)) : 0, count = 0;
                for (var p : BlockPos.betweenClosed(box.min(), end)) {
                    var state = mc.level.getBlockState(p);
                    if (state.isAir()) continue;
                    counts.merge(id(state), 1, Integer::sum);
                    if (count++ >= offset && blocks.size() < PAGE) blocks.add(describe(p, state));
                }
                session.reply(req, Map.of("counts", counts, "blocks", blocks, "total", count, "offset", offset));
            }
            default -> throw new IllegalArgumentException("Unknown action");
        }
    }

    static final class Search {
        final Session.Request request;
        final ClientLevel level;
        final String block;
        final net.minecraft.world.level.block.Block match;
        final int offset;
        final Iterator<ChunkPos> chunks;
        final List<int[]> positions = new ArrayList<>();
        int count, scanned, skipped;
        Search(Minecraft mc, Session.Request req) {
            request = req;
            level = mc.level;
            var key = req.args().getFirst();
            block = key.contains(":") ? key : "minecraft:" + key;
            match = BuiltInRegistries.BLOCK.getOptional(net.minecraft.resources.Identifier.parse(block))
                .orElseThrow(() -> new IllegalArgumentException("Unknown block " + block));
            if (match.defaultBlockState().isAir()) throw new IllegalArgumentException("Use region for empty spaces");
            offset = req.args().size() > 1 ? Integer.parseInt(req.args().get(1)) : 0;
            var list = new ArrayList<>(loaded.getOrDefault(level, Set.of()));
            list.sort(Comparator.comparingInt(ChunkPos::x).thenComparingInt(ChunkPos::z));
            chunks = list.iterator();
        }

        boolean step(Session session) {
            if (level != session.mc.level) throw new IllegalStateException("Dimension changed during search");
            long deadline = System.nanoTime() + 2_000_000;
            while (chunks.hasNext()) {
                var p = chunks.next();
                var chunk = level.getChunkSource().getChunkNow(p.x(), p.z());
                if (chunk == null) skipped++;
                else scan(chunk);
                if (System.nanoTime() > deadline) return false;
            }
            session.reply(request, Map.of("block", block, "positions", positions, "total", count,
                "offset", offset, "chunks", scanned, "unloaded", skipped));
            return true;
        }

        private void scan(LevelChunk chunk) {
            scanned++;
            var sections = chunk.getSections();
            for (int i = 0; i < sections.length; i++) {
                var section = sections[i];
                if (section.hasOnlyAir() || !section.maybeHas(s -> s.is(match))) continue;
                int y0 = chunk.getSectionYFromSectionIndex(i) * 16;
                for (int y=0; y<16; y++) for (int z=0; z<16; z++) for (int x=0; x<16; x++) {
                    if (!section.getBlockState(x,y,z).is(match)) continue;
                    if (count++ >= offset && positions.size() < PAGE)
                        positions.add(new int[]{chunk.getPos().getMinBlockX()+x, y0+y, chunk.getPos().getMinBlockZ()+z});
                }
            }
        }
    }
}
