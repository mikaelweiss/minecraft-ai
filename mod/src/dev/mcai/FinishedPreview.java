package dev.mcai;

import fi.dy.masa.litematica.data.DataManager;
import fi.dy.masa.litematica.schematic.LitematicaSchematic;
import fi.dy.masa.litematica.schematic.placement.SchematicPlacement;
import fi.dy.masa.litematica.schematic.placement.SubRegionPlacement;
import fi.dy.masa.litematica.util.PositionUtils;
import fi.dy.masa.litematica.util.SchematicWorldRefresher;
import java.util.*;
import net.minecraft.client.Minecraft;
import net.minecraft.client.multiplayer.ClientLevel;
import net.minecraft.core.BlockPos;
import net.minecraft.nbt.CompoundTag;
import net.minecraft.network.chat.Component;
import net.minecraft.util.ProblemReporter;
import net.minecraft.world.level.ChunkPos;
import net.minecraft.world.level.block.Block;
import net.minecraft.world.level.block.Mirror;
import net.minecraft.world.level.block.Rotation;
import net.minecraft.world.level.block.entity.BlockEntity;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.storage.TagValueInput;

/**
 * Client-only "show as built" toggle for the active preview placement.
 * Temporarily applies schematic block states directly to ClientLevel (skipping untouched cells
 * from LeaveAloneMask) without sending any packets to the server, tracks server block updates
 * so real server changes are never clobbered on restore, and auto-restores on toggle off,
 * dimension change, disconnect, or placement move/rotate/update/unload.
 */
public final class FinishedPreview {
    private static final int MAX_VOLUME = 262_144;
    private static final int CLIENT_FLAGS = Block.UPDATE_CLIENTS | Block.UPDATE_KNOWN_SHAPE | Block.UPDATE_SUPPRESS_DROPS;

    private record SavedCell(BlockState realState, CompoundTag realBeNbt, BlockState fakeState) {}

    private static boolean active;
    private static ClientLevel level;
    private static SchematicPlacement placement;
    private static String placementName = "";
    private static BlockPos origin;
    private static Rotation rotation;
    private static Mirror mirror;
    private static final Map<BlockPos, SavedCell> cells = new LinkedHashMap<>();
    private static final Set<Long> chunks = new HashSet<>();

    private FinishedPreview() {}

    static boolean isActive() {
        return active;
    }

    static String activeName() {
        return placementName;
    }

    static void toggle(Minecraft mc, Chats book) {
        if (mc == null || mc.level == null) return;
        if (active) {
            restore(mc, "Restored real blocks");
            return;
        }
        SchematicPlacement target = findActivePlacement(book);
        if (target == null) {
            notifyHud(mc, "No active preview placement");
            return;
        }
        apply(mc, target);
    }

    private static SchematicPlacement findActivePlacement(Chats book) {
        var loaded = Placements.loaded();
        if (book != null && book.active != null) {
            var latest = book.active.placements.latest();
            if (latest != null && latest.placement != null
                && loaded.contains(latest.placement) && latest.placement.isEnabled()) {
                return latest.placement;
            }
        }
        var manager = DataManager.getSchematicPlacementManager();
        if (manager != null) {
            var selected = manager.getSelectedSchematicPlacement();
            if (selected != null && selected.isEnabled() && loaded.contains(selected)) {
                return selected;
            }
        }
        if (book != null) {
            for (var s : book.sessions.values()) {
                if (!s.ready || s.closed) continue;
                var latest = s.placements.latest();
                if (latest != null && latest.placement != null
                    && loaded.contains(latest.placement) && latest.placement.isEnabled()) {
                    return latest.placement;
                }
            }
        }
        return null;
    }

    private static void apply(Minecraft mc, SchematicPlacement target) {
        ClientLevel world = mc.level;
        if (world == null) return;
        LitematicaSchematic schematic = target.getSchematic();
        if (schematic == null) {
            notifyHud(mc, "Placement has no schematic");
            return;
        }
        var subs = target.getEnabledRelativeSubRegionPlacements();
        if (subs == null || subs.isEmpty()) {
            notifyHud(mc, "Placement has no enabled regions");
            return;
        }

        long totalVolume = 0;
        for (String regionName : subs.keySet()) {
            var container = schematic.getSubRegionContainer(regionName);
            if (container == null) continue;
            var sz = container.getSize();
            totalVolume += (long) sz.getX() * (long) sz.getY() * (long) sz.getZ();
            if (totalVolume > MAX_VOLUME) {
                notifyHud(mc, "Schematic too large for client preview (max 262,144 blocks)");
                return;
            }
        }

        LeaveAloneMask.Mask mask = LeaveAloneMask.maskFor(target);
        cells.clear();
        chunks.clear();

        Mirror pMirror = target.getMirror();
        Rotation pRot = target.getRotation();
        BlockPos pOrigin = target.getOrigin();

        for (var entry : subs.entrySet()) {
            String regionName = entry.getKey();
            SubRegionPlacement sub = entry.getValue();
            if (sub == null || !sub.isEnabled() || !sub.isRenderingEnabled()) continue;
            var container = schematic.getSubRegionContainer(regionName);
            if (container == null) continue;
            var sz = container.getSize();
            int sx = sz.getX(), sy = sz.getY(), szz = sz.getZ();
            if (sx <= 0 || sy <= 0 || szz <= 0) continue;

            LeaveAloneMask.Mask regionMask = (mask != null && mask.sx == sx && mask.sy == sy && mask.sz == szz) ? mask : null;
            BlockPos relOrigin = pOrigin.offset(PositionUtils.getTransformedBlockPos(sub.getPos(), pMirror, pRot));
            Mirror sMirror = sub.getMirror();
            Rotation sRot = sub.getRotation();

            for (int ly = 0; ly < sy; ly++) {
                for (int lz = 0; lz < szz; lz++) {
                    for (int lx = 0; lx < sx; lx++) {
                        if (regionMask != null && regionMask.isUntouched(lx, ly, lz)) continue;
                        BlockPos transformed = PositionUtils.getTransformedPlacementPosition(new BlockPos(lx, ly, lz), target, sub);
                        BlockPos worldPos = relOrigin.offset(transformed);
                        if (!world.isInWorldBounds(worldPos) || !world.hasChunkAt(worldPos)) continue;

                        BlockState schemState = container.get(lx, ly, lz);
                        if (pMirror != Mirror.NONE) schemState = schemState.mirror(pMirror);
                        if (pRot != Rotation.NONE) schemState = schemState.rotate(pRot);
                        if (sMirror != Mirror.NONE) schemState = schemState.mirror(sMirror);
                        if (sRot != Rotation.NONE) schemState = schemState.rotate(sRot);

                        BlockState currentState = world.getBlockState(worldPos);
                        if (currentState.equals(schemState)) continue;

                        BlockPos imm = worldPos.immutable();
                        if (!cells.containsKey(imm)) {
                            CompoundTag beNbt = null;
                            if (currentState.hasBlockEntity()) {
                                BlockEntity be = world.getBlockEntity(imm);
                                if (be != null) {
                                    beNbt = be.saveWithoutMetadata(world.registryAccess());
                                }
                            }
                            cells.put(imm, new SavedCell(currentState, beNbt, schemState));
                            chunks.add(ChunkPos.pack(imm.getX() >> 4, imm.getZ() >> 4));
                        } else {
                            SavedCell prev = cells.get(imm);
                            cells.put(imm, new SavedCell(prev.realState, prev.realBeNbt, schemState));
                        }
                        world.setBlock(imm, schemState, CLIENT_FLAGS, 0);
                    }
                }
            }
        }

        if (cells.isEmpty()) {
            notifyHud(mc, "Build already matches world");
            return;
        }

        active = true;
        refreshOverlay(cells.keySet());
        level = world;
        placement = target;
        placementName = target.getName() == null || target.getName().isBlank() ? "Schematic" : target.getName();
        origin = pOrigin;
        rotation = pRot;
        mirror = pMirror;
        notifyHud(mc, "Showing as built: " + placementName + " (" + cells.size() + " blocks)");
    }

    static void restore(Minecraft mc, String reason) {
        if (!active) return;
        active = false;
        ClientLevel targetLevel = level;
        var savedCells = new ArrayList<>(cells.entrySet());
        cells.clear();
        chunks.clear();
        placement = null;
        level = null;
        placementName = "";
        origin = null;
        rotation = null;
        mirror = null;

        if (targetLevel != null && mc != null && mc.level == targetLevel) {
            for (var entry : savedCells) {
                BlockPos pos = entry.getKey();
                SavedCell saved = entry.getValue();
                if (!targetLevel.hasChunkAt(pos)) continue;
                // Accept any server state that overwrote the fake block since activation.
                if (!targetLevel.getBlockState(pos).equals(saved.fakeState)) continue;
                targetLevel.setBlock(pos, saved.realState, CLIENT_FLAGS, 0);
                if (saved.realBeNbt != null && saved.realState.hasBlockEntity()) {
                    BlockEntity be = targetLevel.getBlockEntity(pos);
                    if (be != null) {
                        be.loadWithComponents(TagValueInput.create(
                            ProblemReporter.DISCARDING, targetLevel.registryAccess(), saved.realBeNbt));
                    }
                }
            }
            refreshOverlay(savedCells.stream().map(Map.Entry::getKey).toList());
        }
        if (reason != null && mc != null && mc.level != null) {
            notifyHud(mc, reason);
        }
    }

    static void clearOnDisconnect() {
        active = false;
        cells.clear();
        chunks.clear();
        placement = null;
        level = null;
        placementName = "";
        origin = null;
        rotation = null;
        mirror = null;
    }

    static void onChunkEvent(ClientLevel chunkLevel, ChunkPos chunkPos) {
        if (!active || chunkLevel != level) return;
        long packed = chunkPos.pack();
        if (!chunks.remove(packed)) return;
        int cx = chunkPos.x(), cz = chunkPos.z();
        cells.keySet().removeIf(p -> (p.getX() >> 4) == cx && (p.getZ() >> 4) == cz);
        if (cells.isEmpty()) clearOnDisconnect();
    }

    /**
     * Called from ClientLevelMixin when the server sends an authoritative block update.
     * Drops the position from our restore map so toggling off never reverts the server's new state.
     */
    public static void onServerBlockUpdate(ClientLevel updateLevel, BlockPos pos) {
        if (!active || updateLevel != level || pos == null) return;
        cells.remove(pos);
    }

    static void tick(Minecraft mc) {
        if (!active) return;
        if (mc == null || mc.level == null || mc.level != level) {
            clearOnDisconnect();
            return;
        }
        if (placement == null || !Placements.loaded().contains(placement)
            || !placement.isEnabled() || !placement.isRenderingEnabled()) {
            restore(mc, "Preview ended (placement unloaded)");
            return;
        }
        if (!Objects.equals(origin, placement.getOrigin())
            || rotation != placement.getRotation()
            || mirror != placement.getMirror()) {
            restore(mc, "Preview ended (placement moved)");
        }
    }

    /** Litematica only redraws its overlay for blocks the server changes, so ask it to compare these again. */
    private static void refreshOverlay(Collection<BlockPos> changed) {
        var seen = new HashSet<Long>();
        for (BlockPos pos : changed) {
            int cx = pos.getX() >> 4, cz = pos.getZ() >> 4;
            if (seen.add(ChunkPos.pack(cx, cz))) SchematicWorldRefresher.INSTANCE.markSchematicChunksForRenderUpdate(cx, cz);
        }
    }

    private static void notifyHud(Minecraft mc, String message) {
        if (mc != null && mc.gui != null && mc.gui.hud != null) {
            mc.gui.hud.setOverlayMessage(Component.literal("Minecraft AI: " + message), false);
        }
    }
}
