import type { VoxelGrid } from "./voxel";

const MAGIC = Buffer.from([0x4d, 0x43, 0x41, 0x49]); // "MCAI"
const VERSION = 1;

function writeVarint(out: number[], value: number): void {
  let v = value >>> 0;
  while (v >= 0x80) {
    out.push((v & 0x7f) | 0x80);
    v >>>= 7;
  }
  out.push(v);
}

/**
 * Encodes a compact binary RLE leave-alone mask covering the schematic's Litematica bounds.
 * Bit 1 = untouched air (leave whatever is in the world alone).
 * Bit 0 = touched cell (either contains a block or was explicitly carved).
 * Indexing matches writeLitematic: (ly * sz + lz) * sx + lx.
 */
export function writeLeaveAloneMask(grid: VoxelGrid): Buffer {
  const b = grid.bounds() ?? { minX: 0, minY: 0, minZ: 0, maxX: 0, maxY: 0, maxZ: 0 };
  const sx = b.maxX - b.minX + 1;
  const sy = b.maxY - b.minY + 1;
  const sz = b.maxZ - b.minZ + 1;
  const vol = sx * sy * sz;

  // Start with all cells untouched (1), then clear (0) every placed block and every carved cell.
  const untouched = new Uint8Array(vol);
  untouched.fill(1);

  for (const e of grid.entries()) {
    const lx = e.x - b.minX;
    const ly = e.y - b.minY;
    const lz = e.z - b.minZ;
    if (lx >= 0 && lx < sx && ly >= 0 && ly < sy && lz >= 0 && lz < sz) {
      untouched[(ly * sz + lz) * sx + lx] = 0;
    }
  }
  for (const c of grid.carvedEntries()) {
    const lx = c.x - b.minX;
    const ly = c.y - b.minY;
    const lz = c.z - b.minZ;
    if (lx >= 0 && lx < sx && ly >= 0 && ly < sy && lz >= 0 && lz < sz) {
      untouched[(ly * sz + lz) * sx + lx] = 0;
    }
  }

  const header = Buffer.alloc(18);
  MAGIC.copy(header, 0);
  header[4] = VERSION;
  header.writeUInt32BE(sx, 5);
  header.writeUInt32BE(sy, 9);
  header.writeUInt32BE(sz, 13);
  const startBit = vol > 0 ? untouched[0] : 0;
  header[17] = startBit;

  const rle: number[] = [];
  if (vol > 0) {
    let cur = startBit;
    let run = 0;
    for (let i = 0; i < vol; i++) {
      if (untouched[i] === cur) {
        run++;
      } else {
        writeVarint(rle, run);
        cur = untouched[i];
        run = 1;
      }
    }
    if (run > 0) writeVarint(rle, run);
  }

  return Buffer.concat([header, Buffer.from(rle)]);
}

export interface DecodedMask {
  size: [number, number, number];
  /** 1 = untouched (leave alone), 0 = touched (block or carved). */
  untouched: Uint8Array;
}

export function readLeaveAloneMask(buf: Buffer): DecodedMask {
  if (buf.length < 18 || buf.subarray(0, 4).compare(MAGIC) !== 0) {
    throw new Error("Invalid MCAI mask header");
  }
  const version = buf[4];
  if (version !== VERSION) {
    throw new Error(`Unsupported MCAI mask version: ${version}`);
  }
  const sx = buf.readUInt32BE(5);
  const sy = buf.readUInt32BE(9);
  const sz = buf.readUInt32BE(13);
  const startBit = buf[17];
  if (startBit !== 0 && startBit !== 1) {
    throw new Error(`Invalid MCAI mask start bit: ${startBit}`);
  }
  const vol = sx * sy * sz;
  const untouched = new Uint8Array(vol);

  let offset = 18;
  let idx = 0;
  let cur = startBit;
  while (idx < vol && offset < buf.length) {
    let run = 0;
    let shift = 0;
    while (offset < buf.length) {
      const byte = buf[offset++];
      run |= (byte & 0x7f) << shift;
      if ((byte & 0x80) === 0) break;
      shift += 7;
      if (shift > 28) throw new Error("MCAI mask varint overflow");
    }
    const end = Math.min(vol, idx + run);
    if (cur === 1) untouched.fill(1, idx, end);
    idx = end;
    cur = 1 - cur;
  }
  if (idx !== vol) {
    throw new Error(`MCAI mask truncated: decoded ${idx} of ${vol} cells`);
  }
  return { size: [sx, sy, sz], untouched };
}
