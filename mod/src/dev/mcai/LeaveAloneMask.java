package dev.mcai;

import fi.dy.masa.litematica.data.DataManager;
import fi.dy.masa.litematica.schematic.LitematicaSchematic;
import fi.dy.masa.litematica.schematic.placement.SchematicPlacement;
import fi.dy.masa.litematica.schematic.placement.SubRegionPlacement;
import fi.dy.masa.litematica.util.PositionUtils;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import net.minecraft.core.BlockPos;
import net.minecraft.world.level.block.Mirror;
import net.minecraft.world.level.block.Rotation;

public final class LeaveAloneMask {
    static final String EXT = ".mask";
    private static final int MAGIC = 0x4D434149; // "MCAI"
    private static final int VERSION = 1;

    static final class Mask {
        final int sx, sy, sz;
        private final BitSet untouched;

        Mask(int sx, int sy, int sz, BitSet untouched) {
            this.sx = sx;
            this.sy = sy;
            this.sz = sz;
            this.untouched = untouched;
        }

        boolean isUntouched(int lx, int ly, int lz) {
            if (lx < 0 || lx >= sx || ly < 0 || ly >= sy || lz < 0 || lz >= sz) return false;
            return untouched.get((ly * sz + lz) * sx + lx);
        }
    }

    private record Cached(long mtimeNanos, long size, Mask mask) {}

    private record ActiveRegion(
        int minX, int minY, int minZ,
        int maxX, int maxY, int maxZ,
        BlockPos origin,
        Mirror placementMirror, Rotation placementRotation,
        Mirror subMirror, Rotation subRotation,
        Mask mask // null if placement has no mask (blocks suppression on overlap)
    ) {
        boolean contains(int x, int y, int z) {
            return x >= minX && x <= maxX && y >= minY && y <= maxY && z >= minZ && z <= maxZ;
        }
    }

    private static final ConcurrentHashMap<Path, Cached> CACHE = new ConcurrentHashMap<>();
    private static volatile List<ActiveRegion> ACTIVE = List.of();

    private LeaveAloneMask() {}

    static Path sidecar(Path schematicFile) {
        if (schematicFile == null) return null;
        String name = schematicFile.getFileName().toString();
        String maskName = name.endsWith(Library.EXT)
            ? name.substring(0, name.length() - Library.EXT.length()) + EXT
            : name + EXT;
        return schematicFile.resolveSibling(maskName);
    }

    static void copySidecar(Path sourceSchematic, Path destSchematic) throws IOException {
        Path src = sidecar(sourceSchematic);
        Path dst = sidecar(destSchematic);
        if (src == null || dst == null) return;
        if (Files.isRegularFile(src, LinkOption.NOFOLLOW_LINKS)) {
            Files.copy(src, dst, StandardCopyOption.REPLACE_EXISTING);
        } else {
            Files.deleteIfExists(dst);
        }
        invalidate(destSchematic);
    }

    static void moveSidecar(Path sourceSchematic, Path destSchematic) throws IOException {
        Path src = sidecar(sourceSchematic);
        Path dst = sidecar(destSchematic);
        if (src == null || dst == null) return;
        if (Files.isRegularFile(src, LinkOption.NOFOLLOW_LINKS)) {
            Files.move(src, dst, StandardCopyOption.REPLACE_EXISTING);
        } else {
            Files.deleteIfExists(dst);
        }
        invalidate(sourceSchematic);
        invalidate(destSchematic);
    }

    static void deleteSidecar(Path schematicFile) throws IOException {
        Path mask = sidecar(schematicFile);
        if (mask != null) Files.deleteIfExists(mask);
        invalidate(schematicFile);
    }

    static void invalidate(Path schematicFile) {
        if (schematicFile == null) return;
        Path mask = sidecar(schematicFile);
        if (mask != null) {
            CACHE.remove(mask.toAbsolutePath().normalize());
            try { CACHE.remove(mask.toRealPath()); } catch (IOException ignored) {}
        }
    }

    static void clear() {
        ACTIVE = List.of();
        CACHE.clear();
    }

    static Mask decode(byte[] bytes) throws IOException {
        if (bytes == null || bytes.length < 18) throw new IOException("Truncated mask");
        ByteBuffer buf = ByteBuffer.wrap(bytes);
        if (buf.getInt() != MAGIC) throw new IOException("Invalid mask magic");
        int version = buf.get() & 0xFF;
        if (version != VERSION) throw new IOException("Unsupported mask version: " + version);
        int sx = buf.getInt();
        int sy = buf.getInt();
        int sz = buf.getInt();
        int startBit = buf.get() & 0xFF;
        if (sx < 0 || sy < 0 || sz < 0 || (startBit != 0 && startBit != 1)) {
            throw new IOException("Invalid mask dimensions or start bit");
        }
        long volLong = (long) sx * (long) sy * (long) sz;
        if (volLong > 64_000_000L) throw new IOException("Mask volume too large: " + volLong);
        int vol = (int) volLong;
        BitSet untouched = new BitSet(vol);

        int offset = 18;
        int idx = 0;
        int cur = startBit;
        while (idx < vol && offset < bytes.length) {
            int run = 0;
            int shift = 0;
            while (offset < bytes.length) {
                int b = bytes[offset++] & 0xFF;
                run |= (b & 0x7F) << shift;
                if ((b & 0x80) == 0) break;
                shift += 7;
                if (shift > 28) throw new IOException("Mask varint overflow");
            }
            if (run < 0) throw new IOException("Negative mask run");
            int end = (int) Math.min((long) vol, (long) idx + run);
            if (cur == 1 && end > idx) untouched.set(idx, end);
            idx = end;
            cur = 1 - cur;
        }
        if (idx != vol) throw new IOException("Mask truncated: " + idx + " of " + vol);
        return new Mask(sx, sy, sz, untouched);
    }

    static Mask loadFor(Path schematicFile) {
        Path maskPath = sidecar(schematicFile);
        if (maskPath == null) return null;
        Path key = maskPath.toAbsolutePath().normalize();
        try {
            if (!Files.isRegularFile(key, LinkOption.NOFOLLOW_LINKS)) {
                CACHE.remove(key);
                return null;
            }
            long mtime = Files.getLastModifiedTime(key, LinkOption.NOFOLLOW_LINKS).toInstant().toEpochMilli() * 1_000_000L
                + Files.getLastModifiedTime(key, LinkOption.NOFOLLOW_LINKS).toInstant().getNano();
            long size = Files.size(key);
            Cached cached = CACHE.get(key);
            if (cached != null && cached.mtimeNanos == mtime && cached.size == size) {
                return cached.mask;
            }
            Mask decoded = decode(Files.readAllBytes(key));
            CACHE.put(key, new Cached(mtime, size, decoded));
            return decoded;
        } catch (IOException e) {
            CACHE.remove(key);
            return null;
        }
    }

    static Mask maskFor(SchematicPlacement placement) {
        if (placement == null) return null;
        LitematicaSchematic schematic = placement.getSchematic();
        if (schematic == null || schematic.getSubRegionCount() != 1) return null;
        return loadFor(schematic.getFile());
    }

    /** Refreshes the immutable snapshot of enabled placements for lock-free render-thread queries. */
    static void sync() {
        var manager = DataManager.getSchematicPlacementManager();
        if (manager == null) {
            ACTIVE = List.of();
            return;
        }
        var placements = manager.getAllSchematicsPlacements();
        if (placements == null || placements.isEmpty()) {
            ACTIVE = List.of();
            return;
        }

        boolean anyMask = false;
        var regions = new ArrayList<ActiveRegion>();

        for (var p : placements) {
            if (p == null || !p.isEnabled() || !p.isRenderingEnabled()) continue;
            var schematic = p.getSchematic();
            if (schematic == null) continue;
            Mask mask = schematic.getSubRegionCount() == 1 ? loadFor(schematic.getFile()) : null;
            if (mask != null) anyMask = true;

            var subs = p.getEnabledRelativeSubRegionPlacements();
            if (subs == null || subs.isEmpty()) continue;
            for (var entry : subs.entrySet()) {
                String regionName = entry.getKey();
                SubRegionPlacement sub = entry.getValue();
                if (sub == null || !sub.isEnabled() || !sub.isRenderingEnabled()) continue;
                var container = schematic.getSubRegionContainer(regionName);
                if (container == null) continue;
                var size = container.getSize();
                int sx = size.getX(), sy = size.getY(), sz = size.getZ();
                if (sx <= 0 || sy <= 0 || sz <= 0) continue;

                Mask regionMask = (mask != null && mask.sx == sx && mask.sy == sy && mask.sz == sz) ? mask : null;
                BlockPos relOrigin = p.getOrigin().offset(
                    PositionUtils.getTransformedBlockPos(sub.getPos(), p.getMirror(), p.getRotation()));
                BlockPos opposite = PositionUtils.getTransformedPlacementPosition(
                    new BlockPos(sx - 1, sy - 1, sz - 1), p, sub);
                BlockPos c1 = relOrigin;
                BlockPos c2 = relOrigin.offset(opposite);
                regions.add(new ActiveRegion(
                    Math.min(c1.getX(), c2.getX()),
                    Math.min(c1.getY(), c2.getY()),
                    Math.min(c1.getZ(), c2.getZ()),
                    Math.max(c1.getX(), c2.getX()),
                    Math.max(c1.getY(), c2.getY()),
                    Math.max(c1.getZ(), c2.getZ()),
                    relOrigin,
                    p.getMirror(), p.getRotation(),
                    sub.getMirror(), sub.getRotation(),
                    regionMask
                ));
            }
        }

        ACTIVE = anyMask ? List.copyOf(regions) : List.of();
    }

    /**
     * Returns true iff worldPos lies inside at least one enabled masked placement that marks it
     * untouched, AND no overlapping enabled placement treats it as touched/unmasked.
     * Safe to call from any thread (chunk renderer workers or client thread).
     */
    public static boolean isUntouched(BlockPos worldPos) {
        var list = ACTIVE;
        if (list.isEmpty()) return false;
        int wx = worldPos.getX();
        int wy = worldPos.getY();
        int wz = worldPos.getZ();

        boolean matchedUntouched = false;
        for (int i = 0; i < list.size(); i++) {
            ActiveRegion r = list.get(i);
            if (!r.contains(wx, wy, wz)) continue;
            if (r.mask == null) return false;

            BlockPos delta = new BlockPos(wx - r.origin.getX(), wy - r.origin.getY(), wz - r.origin.getZ());
            if (r.subMirror != Mirror.NONE || r.subRotation != Rotation.NONE) {
                delta = PositionUtils.getReverseTransformedBlockPos(delta, r.subMirror, r.subRotation);
            }
            if (r.placementMirror != Mirror.NONE || r.placementRotation != Rotation.NONE) {
                delta = PositionUtils.getReverseTransformedBlockPos(delta, r.placementMirror, r.placementRotation);
            }
            if (!r.mask.isUntouched(delta.getX(), delta.getY(), delta.getZ())) {
                return false;
            }
            matchedUntouched = true;
        }
        return matchedUntouched;
    }
}
