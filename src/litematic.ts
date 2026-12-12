import { DATA_VERSION } from "./mojang";
import {
  TAG_COMPOUND,
  TAG_DOUBLE,
  TAG_END,
  TAG_INT,
  TAG_LIST,
  TAG_LONG,
  TAG_LONG_ARRAY,
  TAG_STRING,
  type TypedTag,
  inferTag,
  readNbtBuffer,
  writeNbtBuffer,
} from "./nbt";
import {
  type BlockStates,
  type NbtCompound,
  VoxelGrid,
  normalizeBlockId,
} from "./voxel";

export interface WriteLitematicOptions {
  name?: string;
  author?: string;
  description?: string;
  regionName?: string;
  dataVersion?: number;
}

export function writeLitematic(grid: VoxelGrid, options?: WriteLitematicOptions): Buffer {
  const b = grid.bounds() ?? { minX: 0, minY: 0, minZ: 0, maxX: 0, maxY: 0, maxZ: 0 };
  const sx = b.maxX - b.minX + 1;
  const sy = b.maxY - b.minY + 1;
  const sz = b.maxZ - b.minZ + 1;
  const vol = sx * sy * sz;

  const paletteTags: TypedTag[] = [
    {
      tag: TAG_COMPOUND,
      value: { Name: { tag: TAG_STRING, value: "minecraft:air" } },
    },
  ];
  const paletteIndex = new Map<string, number>([["air|", 0]]);

  const getPaletteIdx = (id: string, states?: BlockStates): number => {
    const normId = normalizeBlockId(id);
    const sortedKeys = Object.keys(states ?? {}).sort();
    const key = `${normId}|${sortedKeys.map((k) => `${k}=${states![k]}`).join(",")}`;
    const hit = paletteIndex.get(key);
    if (hit !== undefined) return hit;

    const entry: Record<string, TypedTag> = {
      Name: { tag: TAG_STRING, value: `minecraft:${normId}` },
    };
    if (sortedKeys.length > 0) {
      const props: Record<string, TypedTag> = {};
      for (const k of sortedKeys) {
        props[k] = { tag: TAG_STRING, value: String(states![k]) };
      }
      entry.Properties = { tag: TAG_COMPOUND, value: props };
    }
    const idx = paletteTags.length;
    paletteTags.push({ tag: TAG_COMPOUND, value: entry });
    paletteIndex.set(key, idx);
    return idx;
  };

  const indices = new Int32Array(vol);
  const tileEntityTags: TypedTag[] = [];
  let nonAirCount = 0;

  for (const e of grid.entries()) {
    const lx = e.x - b.minX;
    const ly = e.y - b.minY;
    const lz = e.z - b.minZ;
    const palIdx = getPaletteIdx(e.block.id, e.block.states);
    indices[(ly * sz + lz) * sx + lx] = palIdx;
    nonAirCount++;

    if (e.block.nbt && Object.keys(e.block.nbt).length > 0) {
      const teTag = inferTag(e.block.nbt);
      if (teTag.tag === TAG_COMPOUND) {
        teTag.value.x = { tag: TAG_INT, value: lx };
        teTag.value.y = { tag: TAG_INT, value: ly };
        teTag.value.z = { tag: TAG_INT, value: lz };
        if (!teTag.value.id) {
          teTag.value.id = { tag: TAG_STRING, value: `minecraft:${normalizeBlockId(e.block.id)}` };
        }
        tileEntityTags.push(teTag);
      }
    }
  }

  const bits = Math.max(2, Math.ceil(Math.log2(paletteTags.length)));
  const numLongs = Math.ceil((vol * bits) / 64);
  const rawLongs = new BigUint64Array(numLongs);
  const mask = (1n << BigInt(bits)) - 1n;

  for (let i = 0; i < vol; i++) {
    const val = BigInt(indices[i]) & mask;
    if (val === 0n) continue;
    const startBit = i * bits;
    const startLong = Math.floor(startBit / 64);
    const bitOff = startBit % 64;
    rawLongs[startLong] |= BigInt.asUintN(64, val << BigInt(bitOff));
    if (bitOff + bits > 64) {
      rawLongs[startLong + 1] |= val >> BigInt(64 - bitOff);
    }
  }

  const signedLongs = new BigInt64Array(numLongs);
  for (let i = 0; i < numLongs; i++) {
    signedLongs[i] = BigInt.asIntN(64, rawLongs[i]);
  }

  const entityTags: TypedTag[] = [];
  for (const ent of grid.entities) {
    const map: Record<string, TypedTag> = {};
    if (ent.nbt) {
      for (const [k, v] of Object.entries(ent.nbt)) {
        map[k] = inferTag(v, k);
      }
    }
    map.id = { tag: TAG_STRING, value: `minecraft:${normalizeBlockId(ent.id)}` };
    map.Pos = {
      tag: TAG_LIST,
      elemTag: TAG_DOUBLE,
      value: [
        { tag: TAG_DOUBLE, value: ent.pos[0] - b.minX },
        { tag: TAG_DOUBLE, value: ent.pos[1] - b.minY },
        { tag: TAG_DOUBLE, value: ent.pos[2] - b.minZ },
      ],
    };
    entityTags.push({ tag: TAG_COMPOUND, value: map });
  }

  const now = BigInt(Date.now());
  const regionName = options?.regionName ?? options?.name ?? "Main";

  const vec3Tag = (x: number, y: number, z: number): TypedTag => ({
    tag: TAG_COMPOUND,
    value: {
      x: { tag: TAG_INT, value: x },
      y: { tag: TAG_INT, value: y },
      z: { tag: TAG_INT, value: z },
    },
  });

  const root: Record<string, TypedTag> = {
    Version: { tag: TAG_INT, value: 6 },
    SubVersion: { tag: TAG_INT, value: 1 },
    MinecraftDataVersion: { tag: TAG_INT, value: options?.dataVersion ?? DATA_VERSION },
    Metadata: {
      tag: TAG_COMPOUND,
      value: {
        Name: { tag: TAG_STRING, value: options?.name ?? "mcai_build" },
        Author: { tag: TAG_STRING, value: options?.author ?? "mcai" },
        Description: { tag: TAG_STRING, value: options?.description ?? "" },
        RegionCount: { tag: TAG_INT, value: 1 },
        TimeCreated: { tag: TAG_LONG, value: now },
        TimeModified: { tag: TAG_LONG, value: now },
        TotalBlocks: { tag: TAG_INT, value: nonAirCount },
        TotalVolume: { tag: TAG_INT, value: vol },
        EnclosingSize: vec3Tag(sx, sy, sz),
      },
    },
    Regions: {
      tag: TAG_COMPOUND,
      value: {
        [regionName]: {
          tag: TAG_COMPOUND,
          value: {
            Position: vec3Tag(0, 0, 0),
            Size: vec3Tag(sx, sy, sz),
            BlockStatePalette: { tag: TAG_LIST, elemTag: TAG_COMPOUND, value: paletteTags },
            BlockStates: { tag: TAG_LONG_ARRAY, value: signedLongs },
            TileEntities: { tag: TAG_LIST, elemTag: TAG_COMPOUND, value: tileEntityTags },
            Entities: { tag: TAG_LIST, elemTag: TAG_COMPOUND, value: entityTags },
            PendingBlockTicks: { tag: TAG_LIST, elemTag: TAG_END, value: [] },
            PendingFluidTicks: { tag: TAG_LIST, elemTag: TAG_END, value: [] },
          },
        },
      },
    },
  };

  return writeNbtBuffer(root);
}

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

  return grid;
}
