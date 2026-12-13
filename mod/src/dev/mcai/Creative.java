package dev.mcai;

import java.util.*;
import net.minecraft.core.BlockPos;
import net.minecraft.world.level.block.Block;
import net.minecraft.world.level.block.Blocks;
import net.minecraft.world.level.block.state.BlockState;

final class Creative {
    private final Map<String,Deque<Map<BlockPos,BlockState>>> history = new HashMap<>();
    boolean editing;

    boolean canUndo(String here) { return history.containsKey(here) && !history.get(here).isEmpty(); }

    void edit(Session s, Session.Request req, boolean undo) {
        var mc = s.mc;
        var server = mc.getSingleplayerServer();
        String here = Area.dimension(mc);
        if (editing || server == null || !mc.player.isCreative() || (undo ? !canUndo(here) : !s.allowBuild || !s.talking()))
            throw new IllegalStateException("Enable Build for this request in single-player Creative.");
        var preview = s.placements.latest();
        if (!undo && preview == null) throw new IllegalStateException("Show a preview first");
        var edits = history.computeIfAbsent(here, ignored -> new ArrayDeque<>());
        var states = undo ? edits.getFirst() : preview.blocks();
        var placementId = undo ? null : preview.placement.getHashId();
        var key = mc.level.dimension();
        var id = mc.player.getUUID();
        editing = true;
        if (!undo) s.allowBuild = false;
        server.execute(() -> {
            var level = server.getLevel(key);
            var player = server.getPlayerList().getPlayer(id);
            var changed = new ArrayList<BlockPos>();
            try {
                if (s.closed || player == null || player.level() != level || !player.isCreative() || server.isPublished())
                    throw new IllegalStateException("A private single-player Creative world is required.");
                for (var entry : states.entrySet()) {
                    var p = entry.getKey();
                    if (!level.isInWorldBounds(p) || !level.hasChunkAt(p) || !level.getWorldBorder().isWithinBounds(p))
                        throw new IllegalArgumentException("Outside loaded world at " + p.toShortString());
                    var actual = level.getBlockState(p);
                    if (undo ? !actual.is(entry.getValue().getBlock()) : !actual.isAir())
                        throw new IllegalArgumentException("Occupied or changed block at " + p.toShortString());
                    if (undo && level.getBlockEntity(p) instanceof net.minecraft.world.Container c && !c.isEmpty())
                        throw new IllegalArgumentException("Empty containers before undo.");
                }
                var order = new ArrayList<>(states.entrySet());
                if (undo) order.sort(Comparator.comparingInt(entry -> -entry.getKey().getY()));
                int flags = undo ? Block.UPDATE_CLIENTS | Block.UPDATE_KNOWN_SHAPE | Block.UPDATE_SUPPRESS_DROPS : Block.UPDATE_CLIENTS;
                for (var entry : order) {
                    var p = entry.getKey();
                    if (!level.setBlock(p, undo ? Blocks.AIR.defaultBlockState() : entry.getValue(), flags, Block.UPDATE_LIMIT))
                        throw new IllegalStateException("Placement failed at " + p.toShortString());
                    changed.add(p);
                }
                mc.execute(() -> {
                    editing = false;
                    if (undo) edits.removeFirst();
                    else edits.addFirst(states);
                    s.status = (undo ? "Removed " : "Placed ") + states.size() + " blocks";
                    if (!undo) s.hide(placementId);
                    Workspace.reply(s.dir, req.id(), true, s.status);
                });
            } catch (Exception e) {
                for (var p : changed) level.setBlock(p, undo ? states.get(p) : Blocks.AIR.defaultBlockState(), Block.UPDATE_CLIENTS | Block.UPDATE_KNOWN_SHAPE, Block.UPDATE_LIMIT);
                mc.execute(() -> { editing = false; s.error(req, e); });
            }
        });
    }
}
