import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync, gzipSync, inflateSync } from "node:zlib";
import { DATA_VERSION } from "./mojang";
import {
  type BlockStates,
  type NbtCompound,
  type NbtValue,
  VoxelGrid,
  normalizeBlockId,
} from "./voxel";

export const TAG_END = 0;
export const TAG_BYTE = 1;
export const TAG_SHORT = 2;
export const TAG_INT = 3;
export const TAG_LONG = 4;
export const TAG_FLOAT = 5;
export const TAG_DOUBLE = 6;
export const TAG_BYTE_ARRAY = 7;
export const TAG_STRING = 8;
export const TAG_LIST = 9;
export const TAG_COMPOUND = 10;
export const TAG_INT_ARRAY = 11;
export const TAG_LONG_ARRAY = 12;

export type TypedTag =
  | { tag: typeof TAG_BYTE; value: number }
  | { tag: typeof TAG_SHORT; value: number }
  | { tag: typeof TAG_INT; value: number }
  | { tag: typeof TAG_LONG; value: bigint }
  | { tag: typeof TAG_FLOAT; value: number }
  | { tag: typeof TAG_DOUBLE; value: number }
  | { tag: typeof TAG_BYTE_ARRAY; value: Int8Array }
  | { tag: typeof TAG_STRING; value: string }
  | { tag: typeof TAG_LIST; elemTag: number; value: TypedTag[] }
  | { tag: typeof TAG_COMPOUND; value: Record<string, TypedTag> }
  | { tag: typeof TAG_INT_ARRAY; value: Int32Array }
  | { tag: typeof TAG_LONG_ARRAY; value: BigInt64Array };

class ByteWriter {
  private chunks: Buffer[] = [];

  u8(v: number): void {
    const b = Buffer.allocUnsafe(1);
    b.writeUInt8(v & 0xff, 0);
    this.chunks.push(b);
  }
  i8(v: number): void {
    const b = Buffer.allocUnsafe(1);
    b.writeInt8(v, 0);
    this.chunks.push(b);
  }
  u16(v: number): void {
    const b = Buffer.allocUnsafe(2);
    b.writeUInt16BE(v & 0xffff, 0);
    this.chunks.push(b);
  }
  i16(v: number): void {
    const b = Buffer.allocUnsafe(2);
    b.writeInt16BE(v, 0);
    this.chunks.push(b);
  }
  i32(v: number): void {
    const b = Buffer.allocUnsafe(4);
    b.writeInt32BE(v, 0);
    this.chunks.push(b);
  }
  i64(v: bigint): void {
    const b = Buffer.allocUnsafe(8);
    b.writeBigInt64BE(v, 0);
    this.chunks.push(b);
  }
  f32(v: number): void {
    const b = Buffer.allocUnsafe(4);
    b.writeFloatBE(v, 0);
    this.chunks.push(b);
  }
  f64(v: number): void {
    const b = Buffer.allocUnsafe(8);
    b.writeDoubleBE(v, 0);
    this.chunks.push(b);
  }
  str(s: string): void {
    const buf = Buffer.from(s, "utf8");
    this.u16(buf.length);
    this.chunks.push(buf);
  }
  bytes(b: Uint8Array): void {
    this.chunks.push(Buffer.from(b));
  }
  finish(): Buffer {
    return Buffer.concat(this.chunks);
  }
}

function writePayload(w: ByteWriter, t: TypedTag): void {
  switch (t.tag) {
    case TAG_BYTE:
      w.i8(t.value);
      break;
    case TAG_SHORT:
      w.i16(t.value);
      break;
    case TAG_INT:
      w.i32(t.value);
      break;
    case TAG_LONG:
      w.i64(t.value);
      break;
    case TAG_FLOAT:
      w.f32(t.value);
      break;
    case TAG_DOUBLE:
      w.f64(t.value);
      break;
    case TAG_BYTE_ARRAY:
      w.i32(t.value.length);
      w.bytes(new Uint8Array(t.value.buffer, t.value.byteOffset, t.value.byteLength));
      break;
    case TAG_STRING:
      w.str(t.value);
      break;
    case TAG_LIST:
      w.u8(t.value.length === 0 ? TAG_END : t.elemTag);
      w.i32(t.value.length);
      for (const item of t.value) writePayload(w, item);
      break;
    case TAG_COMPOUND:
      for (const [k, v] of Object.entries(t.value)) {
        w.u8(v.tag);
        w.str(k);
        writePayload(w, v);
      }
      w.u8(TAG_END);
      break;
    case TAG_INT_ARRAY:
      w.i32(t.value.length);
      for (let i = 0; i < t.value.length; i++) w.i32(t.value[i]);
      break;
    case TAG_LONG_ARRAY:
      w.i32(t.value.length);
      for (let i = 0; i < t.value.length; i++) w.i64(t.value[i]);
      break;
  }
}

function needsLong(value: number): boolean {
  return value < -2147483648 || value > 2147483647;
}

export function inferTag(v: NbtValue, keyHint?: string): TypedTag {
  if (typeof v === "boolean") return { tag: TAG_BYTE, value: v ? 1 : 0 };
  if (typeof v === "string") return { tag: TAG_STRING, value: v };
  if (typeof v === "number") {
    if (keyHint === "Slot" || keyHint === "count" || keyHint === "Count") {
      return { tag: TAG_BYTE, value: Math.round(v) };
    }
    if (Number.isInteger(v) && keyHint !== "Motion" && keyHint !== "Pos" && keyHint !== "Rotation") {
      if (needsLong(v)) return { tag: TAG_LONG, value: BigInt(v) };
      return { tag: TAG_INT, value: v };
    }
    return { tag: TAG_DOUBLE, value: v };
  }
  if (Array.isArray(v)) {
    if (v.length === 0) return { tag: TAG_LIST, elemTag: TAG_END, value: [] };
    const isFloatVec = keyHint === "Rotation";
    const isDoubleVec = keyHint === "Motion" || keyHint === "Pos";
    if (v.every((el) => typeof el === "number")) {
      if (isFloatVec || isDoubleVec || !v.every(Number.isInteger)) {
        const tag = isFloatVec ? TAG_FLOAT : TAG_DOUBLE;
        return { tag: TAG_LIST, elemTag: tag, value: v.map((value) => ({ tag, value })) };
      }
      if (v.some(needsLong)) {
        return { tag: TAG_LIST, elemTag: TAG_LONG, value: v.map((el) => ({ tag: TAG_LONG, value: BigInt(el) })) };
      }
    }
    const items = v.map((el) => inferTag(el));
    return { tag: TAG_LIST, elemTag: items[0].tag, value: items };
  }
  const map: Record<string, TypedTag> = {};
  for (const [k, val] of Object.entries(v)) {
    map[k] = inferTag(val, k);
  }
  return { tag: TAG_COMPOUND, value: map };
}

class ByteReader {
  public offset = 0;
  constructor(private readonly buf: Buffer) {}

  u8(): number {
    return this.buf.readUInt8(this.offset++);
  }
  i8(): number {
    return this.buf.readInt8(this.offset++);
  }
  u16(): number {
    const v = this.buf.readUInt16BE(this.offset);
    this.offset += 2;
    return v;
  }
  i16(): number {
    const v = this.buf.readInt16BE(this.offset);
    this.offset += 2;
    return v;
  }
  i32(): number {
    const v = this.buf.readInt32BE(this.offset);
    this.offset += 4;
    return v;
  }
  i64(): bigint {
    const v = this.buf.readBigInt64BE(this.offset);
    this.offset += 8;
    return v;
  }
  f32(): number {
    const v = this.buf.readFloatBE(this.offset);
    this.offset += 4;
    return v;
  }
  f64(): number {
    const v = this.buf.readDoubleBE(this.offset);
    this.offset += 8;
    return v;
  }
  str(): string {
    const len = this.u16();
    const s = this.buf.subarray(this.offset, this.offset + len).toString("utf8");
    this.offset += len;
    return s;
  }
}

function readPayload(r: ByteReader, tag: number): unknown {
  switch (tag) {
    case TAG_BYTE:
      return r.i8();
    case TAG_SHORT:
      return r.i16();
    case TAG_INT:
      return r.i32();
    case TAG_LONG:
      return Number(r.i64());
    case TAG_FLOAT:
      return r.f32();
    case TAG_DOUBLE:
      return r.f64();
    case TAG_BYTE_ARRAY: {
      const len = r.i32();
      const out: number[] = [];
      for (let i = 0; i < len; i++) out.push(r.i8());
      return out;
    }
    case TAG_STRING:
      return r.str();
    case TAG_LIST: {
      const elemTag = r.u8();
      const len = r.i32();
      const out: unknown[] = [];
      for (let i = 0; i < len; i++) out.push(readPayload(r, elemTag));
      return out;
    }
    case TAG_COMPOUND: {
      const obj: Record<string, unknown> = {};
      while (true) {
        const t = r.u8();
        if (t === TAG_END) break;
        const name = r.str();
        obj[name] = readPayload(r, t);
      }
      return obj;
    }
    case TAG_INT_ARRAY: {
      const len = r.i32();
      const out: number[] = [];
      for (let i = 0; i < len; i++) out.push(r.i32());
      return out;
    }
    case TAG_LONG_ARRAY: {
      const len = r.i32();
      const out: bigint[] = [];
      for (let i = 0; i < len; i++) out.push(r.i64());
      return out;
    }
    default:
      throw new Error(`Unsupported NBT tag id ${tag}`);
  }
}

export function writeNbtBuffer(root: Record<string, TypedTag>): Buffer {
  const writer = new ByteWriter();
  writer.u8(TAG_COMPOUND);
  writer.str("");
  writePayload(writer, { tag: TAG_COMPOUND, value: root });
  return gzipSync(writer.finish());
}

export function writeStructureNbt(
  grid: VoxelGrid,
  options?: { dataVersion?: number; includeAir?: boolean },
): { buffer: Buffer; origin: [number, number, number]; size: [number, number, number] } {
  const b = grid.bounds() ?? { minX: 0, minY: 0, minZ: 0, maxX: 0, maxY: 0, maxZ: 0 };
  const sx = b.maxX - b.minX + 1;
  const sy = b.maxY - b.minY + 1;
  const sz = b.maxZ - b.minZ + 1;

  const paletteIndex = new Map<string, number>();
  const paletteTags: TypedTag[] = [];

  const getPaletteIdx = (id: string, states?: BlockStates): number => {
    const sortedKeys = Object.keys(states ?? {}).sort();
    const key = `${id}|${sortedKeys.map((k) => `${k}=${states![k]}`).join(",")}`;
    const hit = paletteIndex.get(key);
    if (hit !== undefined) return hit;

    const entry: Record<string, TypedTag> = {
      id: { tag: TAG_STRING, value: `minecraft:${normalizeBlockId(id)}` },
    };
    if (sortedKeys.length > 0) {
      const props: Record<string, TypedTag> = {};
      for (const k of sortedKeys) props[k] = { tag: TAG_STRING, value: String(states![k]) };
      entry.properties = { tag: TAG_COMPOUND, value: props };
    }
    const idx = paletteTags.length;
    paletteTags.push({ tag: TAG_COMPOUND, value: entry });
    paletteIndex.set(key, idx);
    return idx;
  };

  const blockTags: TypedTag[] = [];
  if (options?.includeAir) {
    const airIdx = getPaletteIdx("air");
    for (let y = b.minY; y <= b.maxY; y++) {
      for (let z = b.minZ; z <= b.maxZ; z++) {
        for (let x = b.minX; x <= b.maxX; x++) {
          const blk = grid.get(x, y, z);
          const stateIdx = blk ? getPaletteIdx(blk.id, blk.states) : airIdx;
          const entry: Record<string, TypedTag> = {
            pos: {
              tag: TAG_LIST,
              elemTag: TAG_INT,
              value: [
                { tag: TAG_INT, value: x - b.minX },
                { tag: TAG_INT, value: y - b.minY },
                { tag: TAG_INT, value: z - b.minZ },
              ],
            },
            state: { tag: TAG_INT, value: stateIdx },
          };
          if (blk?.nbt && Object.keys(blk.nbt).length > 0) {
            entry.nbt = inferTag(blk.nbt);
          }
          blockTags.push({ tag: TAG_COMPOUND, value: entry });
        }
      }
    }
  } else {
    for (const e of grid.entries()) {
      const stateIdx = getPaletteIdx(e.block.id, e.block.states);
      const entry: Record<string, TypedTag> = {
        pos: {
          tag: TAG_LIST,
          elemTag: TAG_INT,
          value: [
            { tag: TAG_INT, value: e.x - b.minX },
            { tag: TAG_INT, value: e.y - b.minY },
            { tag: TAG_INT, value: e.z - b.minZ },
          ],
        },
        state: { tag: TAG_INT, value: stateIdx },
      };
      if (e.block.nbt && Object.keys(e.block.nbt).length > 0) {
        entry.nbt = inferTag(e.block.nbt);
      }
      blockTags.push({ tag: TAG_COMPOUND, value: entry });
    }
  }

  const entityTags: TypedTag[] = grid.entities.map((ent) => {
    const rx = ent.pos[0] - b.minX;
    const ry = ent.pos[1] - b.minY;
    const rz = ent.pos[2] - b.minZ;
    const nbtObj: NbtCompound = {
      ...(ent.nbt ?? {}),
      id: `minecraft:${normalizeBlockId(ent.id)}`,
    };
    return {
      tag: TAG_COMPOUND,
      value: {
        pos: {
          tag: TAG_LIST,
          elemTag: TAG_DOUBLE,
          value: [
            { tag: TAG_DOUBLE, value: rx },
            { tag: TAG_DOUBLE, value: ry },
            { tag: TAG_DOUBLE, value: rz },
          ],
        },
        blockPos: {
          tag: TAG_LIST,
          elemTag: TAG_INT,
          value: [
            { tag: TAG_INT, value: Math.floor(rx) },
            { tag: TAG_INT, value: Math.floor(ry) },
            { tag: TAG_INT, value: Math.floor(rz) },
          ],
        },
        nbt: inferTag(nbtObj),
      },
    };
  });

  const root: TypedTag = {
    tag: TAG_COMPOUND,
    value: {
      DataVersion: { tag: TAG_INT, value: options?.dataVersion ?? DATA_VERSION },
      size: {
        tag: TAG_LIST,
        elemTag: TAG_INT,
        value: [
          { tag: TAG_INT, value: sx },
          { tag: TAG_INT, value: sy },
          { tag: TAG_INT, value: sz },
        ],
      },
      palette: { tag: TAG_LIST, elemTag: TAG_COMPOUND, value: paletteTags },
      blocks: { tag: TAG_LIST, elemTag: TAG_COMPOUND, value: blockTags },
      entities: { tag: TAG_LIST, elemTag: TAG_COMPOUND, value: entityTags },
    },
  };

  const w = new ByteWriter();
  w.u8(TAG_COMPOUND);
  w.str("");
  writePayload(w, root);
  return {
    buffer: gzipSync(w.finish()),
    origin: [b.minX, b.minY, b.minZ],
    size: [sx, sy, sz],
  };
}

export interface ParsedStructureNbt {
  dataVersion: number;
  size: [number, number, number];
  grid: VoxelGrid;
  rawBlocks: { pos: [number, number, number]; id: string; states: BlockStates; nbt?: Record<string, unknown> }[];
  rawEntities: { pos: [number, number, number]; id: string; nbt: Record<string, unknown> }[];
}

export function readStructureNbt(buf: Buffer): ParsedStructureNbt {
  const isGzip = buf.length >= 2 && buf[0] === 0x1f && buf[1] === 0x8b;
  const raw = isGzip ? gunzipSync(buf) : buf;
  const r = new ByteReader(raw);
  const rootTag = r.u8();
  if (rootTag !== TAG_COMPOUND) {
    throw new Error(`Invalid NBT root tag ${rootTag}`);
  }
  r.str(); // root name
  const doc = readPayload(r, TAG_COMPOUND) as Record<string, unknown>;

  const dataVersion = Number(doc.DataVersion ?? 0);
  const sizeArr = (doc.size as number[] | undefined) ?? [0, 0, 0];
  const size: [number, number, number] = [sizeArr[0] ?? 0, sizeArr[1] ?? 0, sizeArr[2] ?? 0];

  const parsePaletteEntry = (p: unknown): { id: string; states: BlockStates } => {
    if (typeof p === "string") {
      return { id: normalizeBlockId(p), states: {} };
    }
    const obj = (p as Record<string, unknown>) ?? {};
    const name = obj.id ?? obj.Name ?? obj[""] ?? "air";
    const props = (obj.properties ?? obj.Properties ?? {}) as BlockStates;
    return { id: normalizeBlockId(String(name)), states: { ...props } };
  };

  const palette = ((doc.palette as unknown[] | undefined) ?? []).map(parsePaletteEntry);

  const grid = new VoxelGrid();
  const rawBlocks: ParsedStructureNbt["rawBlocks"] = [];
  const blocks = (doc.blocks as Record<string, unknown>[] | undefined) ?? [];

  for (const b of blocks) {
    const pos = (b.pos as number[]) ?? [0, 0, 0];
    const p = palette[Number(b.state ?? 0)];
    if (!p) continue;
    const nbt = b.nbt as Record<string, unknown> | undefined;
    rawBlocks.push({
      pos: [pos[0], pos[1], pos[2]],
      id: p.id,
      states: { ...p.states },
      nbt,
    });
    if (p.id !== "air" && p.id !== "cave_air" && p.id !== "void_air" && p.id !== "structure_void") {
      grid.set(
        pos[0],
        pos[1],
        pos[2],
        {
          id: p.id,
          states: Object.keys(p.states).length > 0 ? { ...p.states } : undefined,
          nbt: nbt as NbtCompound | undefined,
        },
        { allowOverwrite: true },
      );
    }
  }

  const rawEntities: ParsedStructureNbt["rawEntities"] = [];
  const entities = (doc.entities as Record<string, unknown>[] | undefined) ?? [];
  for (const e of entities) {
    const pos = (e.pos as number[]) ?? [0, 0, 0];
    const nbt = (e.nbt as Record<string, unknown>) ?? {};
    const id = normalizeBlockId(String(nbt.id ?? "unknown"));
    rawEntities.push({
      pos: [pos[0], pos[1], pos[2]],
      id,
      nbt,
    });
    grid.addEntity({
      id,
      pos: [pos[0], pos[1], pos[2]],
      nbt: nbt as NbtCompound,
    });
  }

  return { dataVersion, size, grid, rawBlocks, rawEntities };
}

export function readNbtBuffer(buf: Buffer): Record<string, unknown> {
  const isGzip = buf.length >= 2 && buf[0] === 0x1f && buf[1] === 0x8b;
  const raw = isGzip ? gunzipSync(buf) : buf;
  return readNbtDocument(raw);
}

function readNbtDocument(raw: Buffer): Record<string, unknown> {
  const r = new ByteReader(raw);
  const rootTag = r.u8();
  if (rootTag !== TAG_COMPOUND) {
    throw new Error(`Invalid NBT root tag ${rootTag}`);
  }
  r.str();
  return readPayload(r, TAG_COMPOUND) as Record<string, unknown>;
}

function readChunkFromMca(mcaBuf: Buffer, cx: number, cz: number): Record<string, unknown> | null {
  if (mcaBuf.length < 8192) return null;
  const localX = ((cx % 32) + 32) % 32;
  const localZ = ((cz % 32) + 32) % 32;
  const headerIdx = (localX + localZ * 32) * 4;
  const loc = mcaBuf.readUInt32BE(headerIdx);
  const sectorOffset = loc >>> 8;
  const sectorCount = loc & 0xff;
  if (sectorOffset === 0 || sectorCount === 0) return null;

  const byteOffset = sectorOffset * 4096;
  if (byteOffset + 5 > mcaBuf.length) return null;
  const length = mcaBuf.readInt32BE(byteOffset);
  const compression = mcaBuf.readUInt8(byteOffset + 4);
  if (length <= 1 || byteOffset + 4 + length > mcaBuf.length) return null;

  const compressed = mcaBuf.subarray(byteOffset + 5, byteOffset + 4 + length);
  let raw: Buffer;
  if (compression === 1) raw = gunzipSync(compressed);
  else if (compression === 2) raw = inflateSync(compressed);
  else if (compression === 3) raw = compressed;
  else return null;

  return readNbtDocument(raw);
}

export function readAnvilRegion(
  worldDir: string,
  at: [number, number, number],
  size: [number, number, number],
): ParsedStructureNbt {
  const [x0, y0, z0] = at;
  const [sx, sy, sz] = size;
  const x1 = x0 + sx - 1;
  const y1 = y0 + sy - 1;
  const z1 = z0 + sz - 1;

  const overworldDir = existsSync(join(worldDir, "dimensions", "minecraft", "overworld", "region"))
    ? join(worldDir, "dimensions", "minecraft", "overworld")
    : worldDir;
  const regionDir = join(overworldDir, "region");
  const entitiesDir = join(overworldDir, "entities");

  const minCX = Math.floor(x0 / 16);
  const maxCX = Math.floor(x1 / 16);
  const minCZ = Math.floor(z0 / 16);
  const maxCZ = Math.floor(z1 / 16);

  const mcaCache = new Map<string, Buffer | null>();
  const getMca = (dir: string, rx: number, rz: number): Buffer | null => {
    const p = join(dir, `r.${rx}.${rz}.mca`);
    if (mcaCache.has(p)) return mcaCache.get(p)!;
    if (!existsSync(p)) {
      mcaCache.set(p, null);
      return null;
    }
    const buf = readFileSync(p);
    mcaCache.set(p, buf);
    return buf;
  };

  const grid = new VoxelGrid();
  const rawBlocks: ParsedStructureNbt["rawBlocks"] = [];
  const rawEntities: ParsedStructureNbt["rawEntities"] = [];
  const blockEntityMap = new Map<string, Record<string, unknown>>();
  let dataVersion = DATA_VERSION;

  for (let cz = minCZ; cz <= maxCZ; cz++) {
    for (let cx = minCX; cx <= maxCX; cx++) {
      const rx = Math.floor(cx / 32);
      const rz = Math.floor(cz / 32);

      // 1. Blocks and block entities from region/*.mca
      const regMca = getMca(regionDir, rx, rz);
      if (regMca) {
        const chunk = readChunkFromMca(regMca, cx, cz);
        if (chunk) {
          if (chunk.DataVersion) dataVersion = Number(chunk.DataVersion);
          const bes = (chunk.block_entities as Record<string, unknown>[] | undefined) ?? [];
          for (const be of bes) {
            const bx = Number(be.x);
            const by = Number(be.y);
            const bz = Number(be.z);
            blockEntityMap.set(`${bx},${by},${bz}`, be);
          }

          const sections = (chunk.sections as Record<string, unknown>[] | undefined) ?? [];
          for (const sec of sections) {
            const secY = Number(sec.Y) * 16;
            if (secY + 15 < y0 || secY > y1) continue;
            const bs = sec.block_states as Record<string, unknown> | undefined;
            if (!bs) continue;
            const palette = ((bs.palette as unknown[] | undefined) ?? []).map((p) => {
              if (typeof p === "string") {
                return { id: normalizeBlockId(p), states: {} as BlockStates };
              }
              const obj = (p as Record<string, unknown>) ?? {};
              const name = obj.id ?? obj.Name ?? obj[""] ?? "air";
              const props = (obj.properties ?? obj.Properties ?? {}) as BlockStates;
              return { id: normalizeBlockId(String(name)), states: { ...props } };
            });
            if (palette.length === 0) continue;

            const data = bs.data as bigint[] | undefined;
            const bits = Math.max(4, Math.ceil(Math.log2(palette.length)));
            const perLong = Math.floor(64 / bits);
            const mask = (1n << BigInt(bits)) - 1n;

            const lyStart = Math.max(0, y0 - secY);
            const lyEnd = Math.min(15, y1 - secY);
            const lzStart = Math.max(0, z0 - cz * 16);
            const lzEnd = Math.min(15, z1 - cz * 16);
            const lxStart = Math.max(0, x0 - cx * 16);
            const lxEnd = Math.min(15, x1 - cx * 16);

            for (let ly = lyStart; ly <= lyEnd; ly++) {
              const wy = secY + ly;
              for (let lz = lzStart; lz <= lzEnd; lz++) {
                const wz = cz * 16 + lz;
                for (let lx = lxStart; lx <= lxEnd; lx++) {
                  const wx = cx * 16 + lx;
                  let palIdx = 0;
                  if (palette.length > 1 && data && data.length > 0) {
                    const idx = (ly << 8) | (lz << 4) | lx;
                    const longIdx = Math.floor(idx / perLong);
                    const bitOffset = BigInt((idx % perLong) * bits);
                    const word = BigInt.asUintN(64, data[longIdx] ?? 0n);
                    palIdx = Number((word >> bitOffset) & mask);
                  }
                  const entry = palette[palIdx];
                  if (!entry || entry.id === "air" || entry.id === "cave_air" || entry.id === "void_air") {
                    continue;
                  }
                  const nbt = blockEntityMap.get(`${wx},${wy},${wz}`);
                  const relPos: [number, number, number] = [wx - x0, wy - y0, wz - z0];
                  rawBlocks.push({
                    pos: relPos,
                    id: entry.id,
                    states: { ...entry.states },
                    nbt,
                  });
                  grid.set(
                    relPos[0],
                    relPos[1],
                    relPos[2],
                    {
                      id: entry.id,
                      states: Object.keys(entry.states).length > 0 ? { ...entry.states } : undefined,
                      nbt: nbt as NbtCompound | undefined,
                    },
                    { allowOverwrite: true },
                  );
                }
              }
            }
          }
        }
      }

      // 2. Entities from entities/*.mca
      const entMca = getMca(entitiesDir, rx, rz);
      if (entMca) {
        const entChunk = readChunkFromMca(entMca, cx, cz);
        const ents = (entChunk?.Entities as Record<string, unknown>[] | undefined) ?? [];
        for (const e of ents) {
          const pos = (e.Pos as number[] | undefined) ?? [0, 0, 0];
          const ex = Number(pos[0]);
          const ey = Number(pos[1]);
          const ez = Number(pos[2]);
          if (ex < x0 || ex > x1 + 1 || ey < y0 || ey > y1 + 1 || ez < z0 || ez > z1 + 1) continue;
          const id = normalizeBlockId(String(e.id ?? "unknown"));
          const relPos: [number, number, number] = [ex - x0, ey - y0, ez - z0];
          rawEntities.push({ pos: relPos, id, nbt: e });
          grid.addEntity({ id, pos: relPos, nbt: e as NbtCompound });
        }
      }
    }
  }

  return { dataVersion, size, grid, rawBlocks, rawEntities };
}
