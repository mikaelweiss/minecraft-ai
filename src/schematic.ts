import { readNbtBuffer } from "./nbt";
import {
  type NbtCompound,
  VoxelGrid,
  isAirId,
  normalizeBlockId,
  parseBlockString,
} from "./voxel";

function decodeVarInts(bytes: number[], expectedCount: number): number[] {
  const out = new Array<number>(expectedCount);
  let idx = 0;
  let i = 0;
  while (i < bytes.length && idx < expectedCount) {
    let val = 0;
    let shift = 0;
    while (i < bytes.length) {
      const b = bytes[i++] & 0xff;
      val |= (b & 0x7f) << shift;
      if ((b & 0x80) === 0) break;
      shift += 7;
    }
    out[idx++] = val;
  }
  return out;
}

export function readSpongeSchematic(buf: Buffer): VoxelGrid {
  const root = readNbtBuffer(buf);
  const schem = (root.Schematic && typeof root.Schematic === "object"
    ? root.Schematic
    : root) as Record<string, unknown>;

  const width = Number(schem.Width ?? 0);
  const height = Number(schem.Height ?? 0);
  const length = Number(schem.Length ?? 0);
  if (width <= 0 || height <= 0 || length <= 0) {
    throw new Error(`Invalid Sponge schematic dimensions: ${width}x${height}x${length}`);
  }

  const blocksObj = (schem.Blocks && typeof schem.Blocks === "object"
    ? schem.Blocks
    : schem) as Record<string, unknown>;

  const paletteMap = (blocksObj.Palette ?? {}) as Record<string, number>;
  const paletteById = new Map<number, string>();
  for (const [blockStr, id] of Object.entries(paletteMap)) {
    paletteById.set(Number(id), blockStr);
  }

  const rawData = (blocksObj.Data ?? blocksObj.BlockData ?? []) as number[];
  const indices = decodeVarInts(rawData, width * height * length);

  const beMap = new Map<string, NbtCompound>();
  const blockEntities = (blocksObj.BlockEntities ?? schem.BlockEntities ?? []) as Record<string, unknown>[];
  for (const be of blockEntities) {
    const pos = be.Pos as number[] | undefined;
    if (!Array.isArray(pos) || pos.length !== 3) continue;
    const data = (be.Data && typeof be.Data === "object" ? be.Data : be) as Record<string, unknown>;
    const cleaned: NbtCompound = {};
    for (const [k, v] of Object.entries(data)) {
      if (k === "Pos" || k === "Id" || k === "id") continue;
      cleaned[k] = v as NbtCompound[string];
    }
    if (Object.keys(cleaned).length > 0) {
      beMap.set(`${pos[0]},${pos[1]},${pos[2]}`, cleaned);
    }
  }

  const grid = new VoxelGrid();
  const vol = width * height * length;
  for (let i = 0; i < vol && i < indices.length; i++) {
    const blockStr = paletteById.get(indices[i]);
    if (!blockStr) continue;
    const parsed = parseBlockString(blockStr);
    if (isAirId(parsed.id)) continue;
    const y = Math.floor(i / (width * length));
    const rem = i % (width * length);
    const z = Math.floor(rem / width);
    const x = rem % width;
    const nbt = beMap.get(`${x},${y},${z}`);
    grid.set(
      x,
      y,
      z,
      {
        id: parsed.id,
        states: parsed.states,
        nbt,
        path: "schematic",
      },
      { allowOverwrite: true },
    );
  }

  const entities = (schem.Entities ?? []) as Record<string, unknown>[];
  for (const ent of entities) {
    const pos = ent.Pos as number[] | undefined;
    if (!Array.isArray(pos) || pos.length !== 3) continue;
    const rawId = String(ent.Id ?? ent.id ?? "");
    if (!rawId) continue;
    const data = (ent.Data && typeof ent.Data === "object" ? ent.Data : ent) as Record<string, unknown>;
    const cleaned: NbtCompound = {};
    for (const [k, v] of Object.entries(data)) {
      if (k === "Pos" || k === "Id" || k === "id") continue;
      cleaned[k] = v as NbtCompound[string];
    }
    grid.addEntity({
      id: normalizeBlockId(rawId),
      pos: [Number(pos[0]), Number(pos[1]), Number(pos[2])],
      nbt: Object.keys(cleaned).length > 0 ? cleaned : undefined,
      path: "schematic",
    });
  }

  return grid;
}
