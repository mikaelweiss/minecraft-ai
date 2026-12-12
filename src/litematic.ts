import { readNbtBuffer } from "./nbt";
import {
  type BlockStates,
  type NbtCompound,
  VoxelGrid,
  normalizeBlockId,
} from "./voxel";

export function readLitematic(buf: Buffer): VoxelGrid {
  const doc = readNbtBuffer(buf);
  const regions = (doc.Regions as Record<string, Record<string, unknown>> | undefined) ?? {};
  const grid = new VoxelGrid();

  for (const [regionName, reg] of Object.entries(regions)) {
    const pos = (reg.Position as Record<string, number> | undefined) ?? { x: 0, y: 0, z: 0 };
    const size = (reg.Size as Record<string, number> | undefined) ?? { x: 0, y: 0, z: 0 };
    const sx = Math.abs(Number(size.x ?? 0));
    const sy = Math.abs(Number(size.y ?? 0));
    const sz = Math.abs(Number(size.z ?? 0));
    const ox = Number(pos.x ?? 0) + (Number(size.x ?? 0) < 0 ? Number(size.x) + 1 : 0);
    const oy = Number(pos.y ?? 0) + (Number(size.y ?? 0) < 0 ? Number(size.y) + 1 : 0);
    const oz = Number(pos.z ?? 0) + (Number(size.z ?? 0) < 0 ? Number(size.z) + 1 : 0);

    const palette = ((reg.BlockStatePalette as Record<string, unknown>[] | undefined) ?? []).map((p) => ({
      id: normalizeBlockId(String(p.Name ?? p.id ?? "air")),
      states: ((p.Properties ?? p.properties) as BlockStates | undefined) ?? {},
    }));
    if (palette.length === 0 || sx === 0 || sy === 0 || sz === 0) continue;

    const tileEntities = new Map<string, Record<string, unknown>>();
    for (const te of (reg.TileEntities as Record<string, unknown>[] | undefined) ?? []) {
      const tx = Number(te.x ?? 0);
      const ty = Number(te.y ?? 0);
      const tz = Number(te.z ?? 0);
      tileEntities.set(`${tx},${ty},${tz}`, te);
    }

    const longs = (reg.BlockStates as bigint[] | undefined) ?? [];
    const bits = Math.max(2, Math.ceil(Math.log2(palette.length)));
    const mask = (1n << BigInt(bits)) - 1n;

    for (let y = 0; y < sy; y++) {
      for (let z = 0; z < sz; z++) {
        for (let x = 0; x < sx; x++) {
          let palIdx = 0;
          if (palette.length > 1 && longs.length > 0) {
            const idx = (y * sz + z) * sx + x;
            const startBit = idx * bits;
            const startLong = Math.floor(startBit / 64);
            const bitOff = startBit % 64;
            const low = BigInt.asUintN(64, longs[startLong] ?? 0n);
            if (bitOff + bits <= 64) {
              palIdx = Number((low >> BigInt(bitOff)) & mask);
            } else {
              const high = BigInt.asUintN(64, longs[startLong + 1] ?? 0n);
              const lowPart = low >> BigInt(bitOff);
              const highPart = high << BigInt(64 - bitOff);
              palIdx = Number((lowPart | highPart) & mask);
            }
          }
          const entry = palette[palIdx];
          if (!entry || entry.id === "air" || entry.id === "cave_air" || entry.id === "void_air") {
            continue;
          }
          const nbt = tileEntities.get(`${x},${y},${z}`);
          grid.set(
            ox + x,
            oy + y,
            oz + z,
            {
              id: entry.id,
              states: Object.keys(entry.states).length > 0 ? { ...entry.states } : undefined,
              nbt: nbt as NbtCompound | undefined,
              path: regionName,
            },
            { allowOverwrite: true },
          );
        }
      }
    }

    for (const ent of (reg.Entities as Record<string, unknown>[] | undefined) ?? []) {
      const ePos = (ent.Pos as number[] | undefined) ?? [0, 0, 0];
      const id = normalizeBlockId(String(ent.id ?? "unknown"));
      grid.addEntity({
        id,
        pos: [ox + Number(ePos[0] ?? 0), oy + Number(ePos[1] ?? 0), oz + Number(ePos[2] ?? 0)],
        nbt: ent as NbtCompound,
        path: regionName,
      });
    }
  }

  // Normalize min coordinates to (0, 0, 0) if negative region offsets were used
  grid.applyAutoConnections();
  return grid;
}
