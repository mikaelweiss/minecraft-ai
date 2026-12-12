import {
  type BlockSpec,
  type BlockStates,
  type BoundingBox,
  type Direction,
  type EntitySpec,
  type Facing6,
  type MirrorAxis,
  type NbtCompound,
  type Rotation,
  VoxelGrid,
  isAirId,
  mirrorDirection,
  normalizeBlockId,
  oppositeDir,
  parseBlockString,
  rotateDirection,
  rotationBetween,
  transformBlockStates,
} from "./voxel";

export type Pos3 = [number, number, number];
export type BlockInput = string | [string, BlockStates];
export type AlignMode = "start" | "center" | "end";
export type VerticalAlign = "bottom" | "center" | "top";
export type MirrorPivot = "origin" | "bounds";

export type AnchorMode =
  | "on_top_of"
  | "below"
  | "flush_north"
  | "flush_south"
  | "flush_east"
  | "flush_west"
  | "centered_on"
  | "inside";

export interface SocketInfo {
  name: string;
  pos: Pos3;
  facing?: Facing6;
}

export interface BoxHandle extends BoundingBox {
  readonly width: number;
  readonly height: number;
  readonly depth: number;
  readonly center: Pos3;
}

export interface PlacedHandle {
  readonly id: string;
  readonly path: string;
  readonly box: BoxHandle;
  readonly sockets: Record<string, SocketInfo>;
  readonly instances: PlacedHandle[];
  socket(name: string): SocketInfo;
}

export interface SetOptions {
  overwrite?: boolean;
  nbt?: NbtCompound;
}

export interface FillOptions {
  mode?: "solid" | "hollow" | "walls" | "outline";
  states?: BlockStates;
  replace?: string;
  overwrite?: boolean;
}

export type WeightedPalette = Array<[BlockInput, number]> | Record<string, number>;

export interface GeometryOptions {
  hollow?: boolean;
  wallThickness?: number;
  states?: BlockStates;
  overwrite?: boolean;
  palette?: WeightedPalette;
  seed?: number;
}

export interface ConeOptions extends GeometryOptions {
  topRadius?: number;
}

export interface SphereOptions extends GeometryOptions {
  dome?: "upper" | "lower";
}

export interface ArchOptions extends GeometryOptions {
  carveOpening?: boolean;
  legHeight?: number;
}

export interface ScatterOptions {
  mode?: "solid" | "hollow" | "walls" | "outline";
  seed?: number;
  overwrite?: boolean;
}

export interface LayerOptions {
  origin?: [number, number];
  overwrite?: boolean;
}

export interface FacadeOptions {
  origin?: [number, number];
  overwrite?: boolean;
}

export interface AlignOptions {
  to: PlacedHandle;
  mode: AnchorMode;
  alignX?: AlignMode;
  alignY?: VerticalAlign;
  alignZ?: AlignMode;
  offset?: Pos3;
}

export interface SnapOptions {
  mySocket: string;
  to: PlacedHandle;
  socket: string;
  autoRotate?: boolean;
  matchFacing?: boolean;
  offset?: Pos3;
}

export interface RepeatOptions {
  count: number;
  step: Pos3;
  rotateStep?: Rotation;
}

export interface PlaceOptions {
  at?: Pos3;
  rotate?: Rotation;
  mirror?: MirrorAxis;
  mirrorPivot?: MirrorPivot;
  align?: AlignOptions;
  snap?: SnapOptions;
  repeat?: RepeatOptions;
  overwrite?: boolean;
}

export interface SymmetryDecl {
  axis: MirrorAxis;
  center?: number;
}

export interface InteriorZone {
  path: string;
  box: BoundingBox;
}

export interface PartDef {
  readonly __mcaiPart: true;
  readonly name: string;
  readonly build: (b: PartBuilder) => void;
}

export interface CompiledBuild {
  name: string;
  grid: VoxelGrid;
  root: PlacedHandle;
  interiors: InteriorZone[];
  symmetry?: SymmetryDecl;
  errors: string[];
}

interface RawOp {
  kind: "set" | "carve";
  x: number;
  y: number;
  z: number;
  block?: BlockSpec;
  relPath: string;
  overwrite: boolean;
}

interface RawEntityOp {
  id: string;
  pos: Pos3;
  nbt?: NbtCompound;
  relPath: string;
}

interface BuiltBlueprint {
  name: string;
  ops: RawOp[];
  entities: RawEntityOp[];
  sockets: Map<string, SocketInfo>;
  interiors: InteriorZone[];
  symmetry?: SymmetryDecl;
  bounds: BoundingBox;
}

function makeBoxHandle(b: BoundingBox): BoxHandle {
  return {
    ...b,
    width: b.maxX - b.minX + 1,
    height: b.maxY - b.minY + 1,
    depth: b.maxZ - b.minZ + 1,
    center: [
      Math.floor((b.minX + b.maxX) / 2),
      Math.floor((b.minY + b.maxY) / 2),
      Math.floor((b.minZ + b.maxZ) / 2),
    ],
  };
}

function parseBlockInput(input: BlockInput, extraStates?: BlockStates, nbt?: NbtCompound): BlockSpec {
  if (Array.isArray(input)) {
    const parsed = parseBlockString(input[0]);
    const states = { ...parsed.states, ...input[1], ...(extraStates ?? {}) };
    return {
      id: parsed.id,
      states: Object.keys(states).length > 0 ? states : undefined,
      nbt: nbt ? structuredClone(nbt) : undefined,
    };
  }
  const parsed = parseBlockString(input);
  const states = { ...parsed.states, ...(extraStates ?? {}) };
  return {
    id: parsed.id,
    states: Object.keys(states).length > 0 ? states : undefined,
    nbt: nbt ? structuredClone(nbt) : undefined,
  };
}

function normalizePalette(palette: WeightedPalette): Array<{ input: BlockInput; weight: number }> {
  if (Array.isArray(palette)) {
    return palette.filter(([, w]) => w > 0).map(([input, weight]) => ({ input, weight }));
  }
  return Object.entries(palette)
    .filter(([, w]) => w > 0)
    .map(([input, weight]) => ({ input, weight }));
}

function pickPaletteBlock(
  entries: Array<{ input: BlockInput; weight: number }>,
  totalWeight: number,
  x: number,
  y: number,
  z: number,
  seed: number,
): BlockInput {
  let h = (Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647) ^ Math.imul(seed, 1274126177)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  const r = (h / 0x100000000) * totalWeight;
  let acc = 0;
  for (const e of entries) {
    acc += e.weight;
    if (r < acc) return e.input;
  }
  return entries[entries.length - 1].input;
}

function align1D(refMin: number, refMax: number, size: number, mode: AlignMode): number {
  if (mode === "start") return refMin;
  if (mode === "end") return refMax - size + 1;
  return Math.floor((refMin + refMax + 1 - size) / 2);
}

function alignY1D(refMin: number, refMax: number, size: number, mode: VerticalAlign): number {
  if (mode === "bottom") return refMin;
  if (mode === "top") return refMax - size + 1;
  return Math.floor((refMin + refMax + 1 - size) / 2);
}

function transformPos(
  x: number,
  y: number,
  z: number,
  cb: BoundingBox,
  rotation: Rotation,
  mirror?: MirrorAxis,
  mirrorPivot: MirrorPivot = "origin",
): Pos3 {
  let tx = x;
  let tz = z;
  if (mirror === "x") {
    tx = mirrorPivot === "bounds" ? cb.minX + cb.maxX - tx : -tx;
  } else if (mirror === "z") {
    tz = mirrorPivot === "bounds" ? cb.minZ + cb.maxZ - tz : -tz;
  }

  // Update effective bounds after origin-mirror before applying CW rotation
  const effMinX = mirror === "x" && mirrorPivot === "origin" ? -cb.maxX : cb.minX;
  const effMaxX = mirror === "x" && mirrorPivot === "origin" ? -cb.minX : cb.maxX;
  const effMinZ = mirror === "z" && mirrorPivot === "origin" ? -cb.maxZ : cb.minZ;
  const effMaxZ = mirror === "z" && mirrorPivot === "origin" ? -cb.minZ : cb.maxZ;

  if (rotation === 90) {
    const rx = effMaxZ - tz + effMinX;
    const rz = tx - effMinX + effMinZ;
    tx = rx;
    tz = rz;
  } else if (rotation === 180) {
    tx = effMinX + effMaxX - tx;
    tz = effMinZ + effMaxZ - tz;
  } else if (rotation === 270) {
    const rx = tz - effMinZ + effMinX;
    const rz = effMaxX - tx + effMinZ;
    tx = rx;
    tz = rz;
  }
  return [tx, y, tz];
}

function transformFloatPos(
  x: number,
  y: number,
  z: number,
  cb: BoundingBox,
  rotation: Rotation,
  mirror?: MirrorAxis,
  mirrorPivot: MirrorPivot = "origin",
): Pos3 {
  let tx = x;
  let tz = z;
  if (mirror === "x") {
    tx = mirrorPivot === "bounds" ? cb.minX + cb.maxX + 1 - tx : 1 - tx;
  } else if (mirror === "z") {
    tz = mirrorPivot === "bounds" ? cb.minZ + cb.maxZ + 1 - tz : 1 - tz;
  }

  const effMinX = mirror === "x" && mirrorPivot === "origin" ? -cb.maxX : cb.minX;
  const effMaxX = mirror === "x" && mirrorPivot === "origin" ? -cb.minX : cb.maxX;
  const effMinZ = mirror === "z" && mirrorPivot === "origin" ? -cb.maxZ : cb.minZ;
  const effMaxZ = mirror === "z" && mirrorPivot === "origin" ? -cb.minZ : cb.maxZ;

  if (rotation === 90) {
    const rx = effMaxZ + 1 - tz + effMinX;
    const rz = tx - effMinX + effMinZ;
    tx = rx;
    tz = rz;
  } else if (rotation === 180) {
    tx = effMinX + effMaxX + 1 - tx;
    tz = effMinZ + effMaxZ + 1 - tz;
  } else if (rotation === 270) {
    const rx = tz - effMinZ + effMinX;
    const rz = effMaxX + 1 - tx + effMinZ;
    tx = rx;
    tz = rz;
  }
  return [tx, y, tz];
}

function transformEntityNbt(
  nbt: NbtCompound | undefined,
  rotation: Rotation,
  mirror?: MirrorAxis,
): NbtCompound | undefined {
  if (!nbt) return undefined;
  const next = structuredClone(nbt);
  if (Array.isArray(next.Motion) && next.Motion.length === 3) {
    let [mx, my, mz] = next.Motion.map(Number);
    if (mirror === "x") mx = -mx;
    if (mirror === "z") mz = -mz;
    if (rotation === 90) {
      const rx = -mz;
      const rz = mx;
      mx = rx;
      mz = rz;
    } else if (rotation === 180) {
      mx = -mx;
      mz = -mz;
    } else if (rotation === 270) {
      const rx = mz;
      const rz = -mx;
      mx = rx;
      mz = rz;
    }
    next.Motion = [mx, my, mz];
  }
  return next;
}

function transformBox(
  cb: BoundingBox,
  rotation: Rotation,
  mirror?: MirrorAxis,
  mirrorPivot: MirrorPivot = "origin",
): BoundingBox {
  const c1 = transformPos(cb.minX, cb.minY, cb.minZ, cb, rotation, mirror, mirrorPivot);
  const c2 = transformPos(cb.maxX, cb.maxY, cb.maxZ, cb, rotation, mirror, mirrorPivot);
  return {
    minX: Math.min(c1[0], c2[0]),
    minY: Math.min(c1[1], c2[1]),
    minZ: Math.min(c1[2], c2[2]),
    maxX: Math.max(c1[0], c2[0]),
    maxY: Math.max(c1[1], c2[1]),
    maxZ: Math.max(c1[2], c2[2]),
  };
}

function transformFacing(f: Facing6 | undefined, rotation: Rotation, mirror?: MirrorAxis): Facing6 | undefined {
  if (!f) return undefined;
  let next = f;
  if (mirror) next = mirrorDirection(next, mirror);
  if (rotation !== 0) next = rotateDirection(next, rotation);
  return next;
}

export class PartBuilder {
  private ops: RawOp[] = [];
  private entities: RawEntityOp[] = [];
  private sockets = new Map<string, SocketInfo>();
  private interiors: InteriorZone[] = [];
  private symmetryDecl?: SymmetryDecl;
  private errors: string[] = [];

  constructor(
    private readonly scopePath: string,
    private readonly onError?: (msg: string) => void,
  ) {}

  private pushError(msg: string): void {
    this.errors.push(msg);
    this.onError?.(msg);
  }

  set(
    pos: Pos3,
    block: BlockInput,
    states?: BlockStates,
    options?: SetOptions,
  ): this {
    const spec = parseBlockInput(block, states, options?.nbt);
    const [x, y, z] = pos.map((n) => Math.round(n)) as Pos3;
    if (isAirId(spec.id)) {
      this.ops.push({ kind: "carve", x, y, z, relPath: this.scopePath, overwrite: true });
    } else {
      this.ops.push({
        kind: "set",
        x,
        y,
        z,
        block: spec,
        relPath: this.scopePath,
        overwrite: options?.overwrite ?? false,
      });
    }
    return this;
  }

  entity(id: string, pos: Pos3, nbt?: NbtCompound): this {
    this.entities.push({
      id: normalizeBlockId(id),
      pos: [pos[0], pos[1], pos[2]],
      nbt: nbt ? structuredClone(nbt) : undefined,
      relPath: this.scopePath,
    });
    return this;
  }

  carve(pos: Pos3): this {
    const [x, y, z] = pos.map((n) => Math.round(n)) as Pos3;
    this.ops.push({ kind: "carve", x, y, z, relPath: this.scopePath, overwrite: true });
    return this;
  }

  carveBox(from: Pos3, to: Pos3): this {
    const minX = Math.min(Math.round(from[0]), Math.round(to[0]));
    const maxX = Math.max(Math.round(from[0]), Math.round(to[0]));
    const minY = Math.min(Math.round(from[1]), Math.round(to[1]));
    const maxY = Math.max(Math.round(from[1]), Math.round(to[1]));
    const minZ = Math.min(Math.round(from[2]), Math.round(to[2]));
    const maxZ = Math.max(Math.round(from[2]), Math.round(to[2]));
    for (let y = minY; y <= maxY; y++) {
      for (let z = minZ; z <= maxZ; z++) {
        for (let x = minX; x <= maxX; x++) {
          this.ops.push({ kind: "carve", x, y, z, relPath: this.scopePath, overwrite: true });
        }
      }
    }
    return this;
  }

  fill(from: Pos3, to: Pos3, block: BlockInput, options?: FillOptions): this {
    const mode = options?.mode ?? "solid";
    const spec = parseBlockInput(block, options?.states);
    const minX = Math.min(Math.round(from[0]), Math.round(to[0]));
    const maxX = Math.max(Math.round(from[0]), Math.round(to[0]));
    const minY = Math.min(Math.round(from[1]), Math.round(to[1]));
    const maxY = Math.max(Math.round(from[1]), Math.round(to[1]));
    const minZ = Math.min(Math.round(from[2]), Math.round(to[2]));
    const maxZ = Math.max(Math.round(from[2]), Math.round(to[2]));

    for (let y = minY; y <= maxY; y++) {
      for (let z = minZ; z <= maxZ; z++) {
        for (let x = minX; x <= maxX; x++) {
          const onX = x === minX || x === maxX;
          const onY = y === minY || y === maxY;
          const onZ = z === minZ || z === maxZ;

          if (mode === "walls" && !onX && !onZ) continue;
          if (mode === "hollow" && !onX && !onY && !onZ) {
            this.carve([x, y, z]);
            continue;
          }
          if (mode === "outline") {
            const edges = (onX ? 1 : 0) + (onY ? 1 : 0) + (onZ ? 1 : 0);
            if (edges < 2) continue;
          }
          this.set([x, y, z], [spec.id, spec.states ?? {}], undefined, {
            overwrite: options?.overwrite,
          });
        }
      }
    }
    return this;
  }

  line(from: Pos3, to: Pos3, block: BlockInput, states?: BlockStates): this {
    const [x0, y0, z0] = from.map((n) => Math.round(n));
    const [x1, y1, z1] = to.map((n) => Math.round(n));
    const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0));
    if (steps === 0) {
      this.set([x0, y0, z0], block, states);
      return this;
    }
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const x = Math.round(x0 + (x1 - x0) * t);
      const y = Math.round(y0 + (y1 - y0) * t);
      const z = Math.round(z0 + (z1 - z0) * t);
      this.set([x, y, z], block, states, { overwrite: true });
    }
    return this;
  }

  door(
    pos: Pos3,
    block: string,
    facing: Direction,
    options?: { hinge?: "left" | "right"; open?: boolean },
  ): this {
    const [x, y, z] = pos.map((n) => Math.round(n)) as Pos3;
    const hinge = options?.hinge ?? "left";
    const open = options?.open ? "true" : "false";
    this.set([x, y, z], block, { facing, half: "lower", hinge, open }, { overwrite: true });
    this.set([x, y + 1, z], block, { facing, half: "upper", hinge, open }, { overwrite: true });
    return this;
  }

  /**
   * Places a 2-wide double door with hinges guaranteed on the outer doorframe.
   * `pos` is the lower-coordinate corner: (x,y,z)+(x+1,y,z) for north/south,
   * or (x,y,z)+(x,y,z+1) for east/west.
   */
  doubleDoor(
    pos: Pos3,
    block: string,
    facing: Direction,
    options?: { open?: boolean; carvePassage?: boolean },
  ): this {
    const [x, y, z] = pos.map((n) => Math.round(n)) as Pos3;
    const open = options?.open ?? false;
    const isNS = facing === "north" || facing === "south";
    const p1: Pos3 = [x, y, z];
    const p2: Pos3 = isNS ? [x + 1, y, z] : [x, y, z + 1];

    // Outer hinges depend on facing: looking along facing, north/east put p1 on the left; south/west put p1 on the right.
    const h1: "left" | "right" = facing === "north" || facing === "east" ? "left" : "right";
    const h2: "left" | "right" = h1 === "left" ? "right" : "left";

    this.door(p1, block, facing, { hinge: h1, open });
    this.door(p2, block, facing, { hinge: h2, open });

    if (options?.carvePassage) {
      const [dx, dz] =
        facing === "north" ? [0, -1]
        : facing === "south" ? [0, 1]
        : facing === "east" ? [1, 0]
        : [-1, 0];
      for (const p of [p1, p2]) {
        for (const dy of [0, 1]) {
          this.carve([p[0] + dx, p[1] + dy, p[2] + dz]);
          this.carve([p[0] - dx, p[1] + dy, p[2] - dz]);
        }
      }
    }
    return this;
  }

  scatter(from: Pos3, to: Pos3, palette: WeightedPalette, options?: ScatterOptions): this {
    const entries = normalizePalette(palette);
    if (entries.length === 0) return this;
    const totalWeight = entries.reduce((s, e) => s + e.weight, 0);
    const mode = options?.mode ?? "solid";
    const seed = options?.seed ?? 1337;
    const minX = Math.min(Math.round(from[0]), Math.round(to[0]));
    const maxX = Math.max(Math.round(from[0]), Math.round(to[0]));
    const minY = Math.min(Math.round(from[1]), Math.round(to[1]));
    const maxY = Math.max(Math.round(from[1]), Math.round(to[1]));
    const minZ = Math.min(Math.round(from[2]), Math.round(to[2]));
    const maxZ = Math.max(Math.round(from[2]), Math.round(to[2]));

    for (let y = minY; y <= maxY; y++) {
      for (let z = minZ; z <= maxZ; z++) {
        for (let x = minX; x <= maxX; x++) {
          const onX = x === minX || x === maxX;
          const onY = y === minY || y === maxY;
          const onZ = z === minZ || z === maxZ;
          if (mode === "walls" && !onX && !onZ) continue;
          if (mode === "hollow" && !onX && !onY && !onZ) {
            this.carve([x, y, z]);
            continue;
          }
          if (mode === "outline") {
            const edges = (onX ? 1 : 0) + (onY ? 1 : 0) + (onZ ? 1 : 0);
            if (edges < 2) continue;
          }
          const picked = pickPaletteBlock(entries, totalWeight, x, y, z, seed);
          this.set([x, y, z], picked, undefined, { overwrite: options?.overwrite });
        }
      }
    }
    return this;
  }

  cylinder(
    center: Pos3,
    radius: number,
    height: number,
    block: BlockInput,
    options?: GeometryOptions,
  ): this {
    const [cx, baseY, cz] = center;
    const iy0 = Math.round(baseY);
    const h = Math.max(1, Math.round(height));
    const hollow = options?.hollow ?? false;
    const thickness = Math.max(1, options?.wallThickness ?? 1);
    const outerR = radius + 0.35;
    const innerR = Math.max(0, radius - thickness + 0.35);
    const pal = options?.palette ? normalizePalette(options.palette) : null;
    const totalW = pal ? pal.reduce((s, e) => s + e.weight, 0) : 0;
    const seed = options?.seed ?? 1337;

    const minX = Math.floor(cx - radius - 1);
    const maxX = Math.ceil(cx + radius + 1);
    const minZ = Math.floor(cz - radius - 1);
    const maxZ = Math.ceil(cz + radius + 1);

    for (let dy = 0; dy < h; dy++) {
      const y = iy0 + dy;
      for (let z = minZ; z <= maxZ; z++) {
        for (let x = minX; x <= maxX; x++) {
          const dist = Math.hypot(x - cx, z - cz);
          if (dist > outerR) continue;
          if (hollow && dist < innerR) {
            this.carve([x, y, z]);
            continue;
          }
          const chosen = pal && pal.length > 0 ? pickPaletteBlock(pal, totalW, x, y, z, seed) : block;
          this.set([x, y, z], chosen, options?.states, { overwrite: options?.overwrite });
        }
      }
    }
    return this;
  }

  cone(
    center: Pos3,
    baseRadius: number,
    height: number,
    block: BlockInput,
    options?: ConeOptions,
  ): this {
    const [cx, baseY, cz] = center;
    const iy0 = Math.round(baseY);
    const h = Math.max(1, Math.round(height));
    const topR = options?.topRadius ?? 0;
    const hollow = options?.hollow ?? false;
    const thickness = Math.max(1, options?.wallThickness ?? 1.15);
    const pal = options?.palette ? normalizePalette(options.palette) : null;
    const totalW = pal ? pal.reduce((s, e) => s + e.weight, 0) : 0;
    const seed = options?.seed ?? 1337;

    for (let dy = 0; dy < h; dy++) {
      const t = h === 1 ? 0 : dy / (h - 1);
      const r = baseRadius + (topR - baseRadius) * t;
      const outerR = r + 0.35;
      const innerR = Math.max(0, r - thickness + 0.35);
      const y = iy0 + dy;
      const minX = Math.floor(cx - r - 1);
      const maxX = Math.ceil(cx + r + 1);
      const minZ = Math.floor(cz - r - 1);
      const maxZ = Math.ceil(cz + r + 1);

      for (let z = minZ; z <= maxZ; z++) {
        for (let x = minX; x <= maxX; x++) {
          const dist = Math.hypot(x - cx, z - cz);
          if (dist > outerR) continue;
          if (hollow && dist < innerR && dy < h - 1) continue;
          const chosen = pal && pal.length > 0 ? pickPaletteBlock(pal, totalW, x, y, z, seed) : block;
          this.set([x, y, z], chosen, options?.states, { overwrite: options?.overwrite });
        }
      }
    }
    return this;
  }

  sphere(
    center: Pos3,
    radius: number,
    block: BlockInput,
    options?: SphereOptions,
  ): this {
    const [cx, cy, cz] = center;
    const hollow = options?.hollow ?? false;
    const thickness = Math.max(1, options?.wallThickness ?? 1.15);
    const outerR = radius + 0.35;
    const innerR = Math.max(0, radius - thickness + 0.35);
    const pal = options?.palette ? normalizePalette(options.palette) : null;
    const totalW = pal ? pal.reduce((s, e) => s + e.weight, 0) : 0;
    const seed = options?.seed ?? 1337;

    const minX = Math.floor(cx - radius - 1);
    const maxX = Math.ceil(cx + radius + 1);
    const minY = options?.dome === "upper" ? Math.floor(cy) : Math.floor(cy - radius - 1);
    const maxY = options?.dome === "lower" ? Math.ceil(cy) : Math.ceil(cy + radius + 1);
    const minZ = Math.floor(cz - radius - 1);
    const maxZ = Math.ceil(cz + radius + 1);

    for (let y = minY; y <= maxY; y++) {
      for (let z = minZ; z <= maxZ; z++) {
        for (let x = minX; x <= maxX; x++) {
          const dist = Math.hypot(x - cx, y - cy, z - cz);
          if (dist > outerR) continue;
          if (hollow && dist < innerR) continue;
          const chosen = pal && pal.length > 0 ? pickPaletteBlock(pal, totalW, x, y, z, seed) : block;
          this.set([x, y, z], chosen, options?.states, { overwrite: options?.overwrite });
        }
      }
    }
    return this;
  }

  arch(
    center: Pos3,
    radius: number,
    depth: number,
    axis: "x" | "z",
    block: BlockInput,
    options?: ArchOptions,
  ): this {
    const [cx, baseY, cz] = center;
    const legH = Math.max(0, Math.round(options?.legHeight ?? 0));
    const springY = Math.round(baseY) + legH;
    const dCount = Math.max(1, Math.round(depth));
    const thickness = Math.max(1, options?.wallThickness ?? 1);
    const carveOpening = options?.carveOpening ?? true;
    const outerR = radius + 0.35;
    const innerR = Math.max(0, radius - thickness + 0.35);
    const pal = options?.palette ? normalizePalette(options.palette) : null;
    const totalW = pal ? pal.reduce((s, e) => s + e.weight, 0) : 0;
    const seed = options?.seed ?? 1337;

    const spanMin = Math.floor(-radius - 1);
    const spanMax = Math.ceil(radius + 1);

    for (let d = 0; d < dCount; d++) {
      // Straight vertical legs under the arch curve
      for (let dy = 0; dy < legH; dy++) {
        const y = Math.round(baseY) + dy;
        for (let s = spanMin; s <= spanMax; s++) {
          const dist = Math.abs(s);
          if (dist > outerR) continue;
          const x = axis === "x" ? Math.round(cx + s) : Math.round(cx) + d;
          const z = axis === "x" ? Math.round(cz) + d : Math.round(cz + s);
          if (dist < innerR) {
            if (carveOpening) this.carve([x, y, z]);
            continue;
          }
          const chosen = pal && pal.length > 0 ? pickPaletteBlock(pal, totalW, x, y, z, seed) : block;
          this.set([x, y, z], chosen, options?.states, { overwrite: options?.overwrite ?? true });
        }
      }

      // Semicircular arch ring
      for (let dy = 0; dy <= Math.ceil(radius + 1); dy++) {
        const y = springY + dy;
        for (let s = spanMin; s <= spanMax; s++) {
          const dist = Math.hypot(s, dy);
          if (dist > outerR) continue;
          const x = axis === "x" ? Math.round(cx + s) : Math.round(cx) + d;
          const z = axis === "x" ? Math.round(cz) + d : Math.round(cz + s);
          if (dist < innerR) {
            if (carveOpening) this.carve([x, y, z]);
            continue;
          }
          const chosen = pal && pal.length > 0 ? pickPaletteBlock(pal, totalW, x, y, z, seed) : block;
          this.set([x, y, z], chosen, options?.states, { overwrite: options?.overwrite ?? true });
        }
      }
    }
    return this;
  }

  layer(
    y: number,
    legend: Record<string, BlockInput>,
    rows: string[],
    options?: LayerOptions,
  ): this {
    const [ox, oz] = options?.origin ?? [0, 0];
    const iy = Math.round(y);
    for (let r = 0; r < rows.length; r++) {
      const row = rows[r];
      const hasMulti = Object.keys(legend).some((k) => k.length > 1);
      const cells = hasMulti ? row.trim().split(/\s+/) : [...row];
      for (let c = 0; c < cells.length; c++) {
        const ch = cells[c];
        if (ch === "." || ch === " ") continue;
        if (ch === "_") {
          this.carve([ox + c, iy, oz + r]);
          continue;
        }
        const entry = legend[ch];
        if (!entry) {
          this.pushError(`layer y=${iy} row ${r} col ${c}: unknown symbol "${ch}".`);
          continue;
        }
        this.set([ox + c, iy, oz + r], entry, undefined, { overwrite: options?.overwrite });
      }
    }
    return this;
  }

  facade(
    plane: "xy" | "zy",
    fixedCoord: number,
    legend: Record<string, BlockInput>,
    rows: string[],
    options?: FacadeOptions,
  ): this {
    const [oh, oy] = options?.origin ?? [0, 0];
    const fixed = Math.round(fixedCoord);
    const height = rows.length;
    const hasMulti = Object.keys(legend).some((k) => k.length > 1);
    for (let r = 0; r < height; r++) {
      const y = oy + (height - 1 - r);
      const cells = hasMulti ? rows[r].trim().split(/\s+/) : [...rows[r]];
      for (let c = 0; c < cells.length; c++) {
        const ch = cells[c];
        if (ch === "." || ch === " ") continue;
        const pos: Pos3 = plane === "xy" ? [oh + c, y, fixed] : [fixed, y, oh + c];
        if (ch === "_") {
          this.carve(pos);
          continue;
        }
        const entry = legend[ch];
        if (!entry) {
          this.pushError(`facade ${plane}=${fixed} row ${r} col ${c}: unknown symbol "${ch}".`);
          continue;
        }
        this.set(pos, entry, undefined, { overwrite: options?.overwrite });
      }
    }
    return this;
  }

  socket(name: string, pos: Pos3, facing?: Facing6): this {
    this.sockets.set(name, {
      name,
      pos: [Math.round(pos[0]), Math.round(pos[1]), Math.round(pos[2])],
      facing,
    });
    return this;
  }

  markInterior(from: Pos3, to: Pos3): this {
    this.interiors.push({
      path: this.scopePath,
      box: {
        minX: Math.min(Math.round(from[0]), Math.round(to[0])),
        minY: Math.min(Math.round(from[1]), Math.round(to[1])),
        minZ: Math.min(Math.round(from[2]), Math.round(to[2])),
        maxX: Math.max(Math.round(from[0]), Math.round(to[0])),
        maxY: Math.max(Math.round(from[1]), Math.round(to[1])),
        maxZ: Math.max(Math.round(from[2]), Math.round(to[2])),
      },
    });
    return this;
  }

  symmetry(axis: MirrorAxis, center?: number): this {
    this.symmetryDecl = { axis, center };
    return this;
  }

  group(id: string, fn: (b: PartBuilder) => void): PlacedHandle {
    const childPath = this.scopePath ? `${this.scopePath}/${id}` : id;
    const sub = new PartBuilder(childPath, (m) => this.pushError(m));
    fn(sub);
    const bp = sub.finalize(id);
    for (const op of bp.ops) this.ops.push(op);
    for (const ent of bp.entities) this.entities.push(ent);
    for (const zone of bp.interiors) this.interiors.push(zone);

    const socketsObj: Record<string, SocketInfo> = {};
    for (const [k, v] of bp.sockets) {
      socketsObj[k] = { ...v, pos: [...v.pos] };
    }
    return {
      id,
      path: childPath,
      box: makeBoxHandle(bp.bounds),
      sockets: socketsObj,
      instances: [],
      socket(name: string) {
        const s = socketsObj[name];
        if (!s) throw new Error(`Socket "${name}" not found on group "${childPath}".`);
        return s;
      },
    };
  }

  place(id: string, childPart: PartDef, options?: PlaceOptions): PlacedHandle {
    const bp = evaluateBlueprint(childPart, (m) => this.pushError(m));
    const repeat = options?.repeat;
    const count = repeat?.count ?? 1;
    const step = repeat?.step ?? [0, 0, 0];
    const rotateStep = repeat?.rotateStep ?? 0;
    const mirrorPivot: MirrorPivot = options?.mirrorPivot ?? "origin";

    const placeOne = (instId: string, iter: number): PlacedHandle => {
      const childPath = this.scopePath ? `${this.scopePath}/${instId}` : instId;
      const mirror = options?.mirror;
      let rotation: Rotation = ((((options?.rotate ?? 0) + iter * rotateStep) % 360) + 360) % 360 as Rotation;

      if (options?.snap) {
        const mySock = bp.sockets.get(options.snap.mySocket);
        const targetSock = options.snap.to.sockets[options.snap.socket];
        if (!mySock) {
          this.pushError(`Part "${instId}": unknown socket "${options.snap.mySocket}" on "${childPart.name}".`);
        } else if (!targetSock) {
          this.pushError(`Part "${instId}": unknown target socket "${options.snap.socket}" on "${options.snap.to.path}".`);
        } else if (
          options.snap.autoRotate &&
          mySock.facing &&
          targetSock.facing &&
          mySock.facing !== "up" &&
          mySock.facing !== "down" &&
          targetSock.facing !== "up" &&
          targetSock.facing !== "down"
        ) {
          const baseFacing = mirror ? (mirrorDirection(mySock.facing, mirror) as Direction) : mySock.facing;
          const desiredFacing = options.snap.matchFacing
            ? targetSock.facing
            : oppositeDir(targetSock.facing);
          rotation = rotationBetween(baseFacing, desiredFacing);
        }
      }

      const tBox = transformBox(bp.bounds, rotation, mirror, mirrorPivot);
      let dx = 0;
      let dy = 0;
      let dz = 0;

      if (options?.snap) {
        const mySock = bp.sockets.get(options.snap.mySocket);
        const targetSock = options.snap.to.sockets[options.snap.socket];
        if (mySock && targetSock) {
          const [sx, sy, sz] = transformPos(
            mySock.pos[0],
            mySock.pos[1],
            mySock.pos[2],
            bp.bounds,
            rotation,
            mirror,
            mirrorPivot,
          );
          const [ox, oy, oz] = options.snap.offset ?? [0, 0, 0];
          dx = targetSock.pos[0] - sx + ox;
          dy = targetSock.pos[1] - sy + oy;
          dz = targetSock.pos[2] - sz + oz;
        }
      } else if (options?.align) {
        const ref = options.align.to.box;
        const w = tBox.maxX - tBox.minX + 1;
        const h = tBox.maxY - tBox.minY + 1;
        const d = tBox.maxZ - tBox.minZ + 1;
        const ax = options.align.alignX ?? "center";
        const ay = options.align.alignY ?? "bottom";
        const az = options.align.alignZ ?? "center";
        const [ox, oy, oz] = options.align.offset ?? [0, 0, 0];

        let targetMinX = align1D(ref.minX, ref.maxX, w, ax);
        let targetMinY = alignY1D(ref.minY, ref.maxY, h, ay);
        let targetMinZ = align1D(ref.minZ, ref.maxZ, d, az);

        switch (options.align.mode) {
          case "on_top_of":
          case "centered_on":
            targetMinY = ref.maxY + 1;
            break;
          case "below":
            targetMinY = ref.minY - h;
            break;
          case "flush_north":
            targetMinZ = ref.minZ - d;
            break;
          case "flush_south":
            targetMinZ = ref.maxZ + 1;
            break;
          case "flush_east":
            targetMinX = ref.maxX + 1;
            break;
          case "flush_west":
            targetMinX = ref.minX - w;
            break;
          case "inside":
            targetMinX = ref.minX + 1;
            targetMinY = ref.minY + 1;
            targetMinZ = ref.minZ + 1;
            break;
        }

        dx = targetMinX - tBox.minX + ox;
        dy = targetMinY - tBox.minY + oy;
        dz = targetMinZ - tBox.minZ + oz;
      } else if (options?.at) {
        dx = Math.round(options.at[0]);
        dy = Math.round(options.at[1]);
        dz = Math.round(options.at[2]);
      }

      dx += Math.round(step[0] * iter);
      dy += Math.round(step[1] * iter);
      dz += Math.round(step[2] * iter);

      for (const op of bp.ops) {
        const [tx, ty, tz] = transformPos(op.x, op.y, op.z, bp.bounds, rotation, mirror, mirrorPivot);
        const relSuffix = op.relPath ? `/${op.relPath}` : "";
        const fullPath = `${childPath}${relSuffix}`;
        if (op.kind === "carve") {
          this.ops.push({
            kind: "carve",
            x: tx + dx,
            y: ty + dy,
            z: tz + dz,
            relPath: fullPath,
            overwrite: true,
          });
        } else if (op.block) {
          this.ops.push({
            kind: "set",
            x: tx + dx,
            y: ty + dy,
            z: tz + dz,
            block: {
              id: op.block.id,
              states: transformBlockStates(op.block.states, rotation, mirror, op.block.id),
              nbt: op.block.nbt ? structuredClone(op.block.nbt) : undefined,
            },
            relPath: fullPath,
            overwrite: options?.overwrite ?? op.overwrite,
          });
        }
      }

      for (const ent of bp.entities) {
        const [tx, ty, tz] = transformFloatPos(
          ent.pos[0],
          ent.pos[1],
          ent.pos[2],
          bp.bounds,
          rotation,
          mirror,
          mirrorPivot,
        );
        const relSuffix = ent.relPath ? `/${ent.relPath}` : "";
        this.entities.push({
          id: ent.id,
          pos: [tx + dx, ty + dy, tz + dz],
          nbt: transformEntityNbt(ent.nbt, rotation, mirror),
          relPath: `${childPath}${relSuffix}`,
        });
      }

      for (const zone of bp.interiors) {
        const zb = transformBox(zone.box, rotation, mirror, mirrorPivot);
        this.interiors.push({
          path: zone.path ? `${childPath}/${zone.path}` : childPath,
          box: {
            minX: zb.minX + dx,
            minY: zb.minY + dy,
            minZ: zb.minZ + dz,
            maxX: zb.maxX + dx,
            maxY: zb.maxY + dy,
            maxZ: zb.maxZ + dz,
          },
        });
      }

      const socketsObj: Record<string, SocketInfo> = {};
      for (const [sName, s] of bp.sockets) {
        const [sx, sy, sz] = transformPos(
          s.pos[0],
          s.pos[1],
          s.pos[2],
          bp.bounds,
          rotation,
          mirror,
          mirrorPivot,
        );
        socketsObj[sName] = {
          name: sName,
          pos: [sx + dx, sy + dy, sz + dz],
          facing: transformFacing(s.facing, rotation, mirror),
        };
      }

      const finalBox: BoundingBox = {
        minX: tBox.minX + dx,
        minY: tBox.minY + dy,
        minZ: tBox.minZ + dz,
        maxX: tBox.maxX + dx,
        maxY: tBox.maxY + dy,
        maxZ: tBox.maxZ + dz,
      };

      return {
        id: instId,
        path: childPath,
        box: makeBoxHandle(finalBox),
        sockets: socketsObj,
        instances: [],
        socket(name: string) {
          const found = socketsObj[name];
          if (!found) {
            throw new Error(
              `Socket "${name}" not found on "${childPath}". Available: ${Object.keys(socketsObj).join(", ") || "(none)"}`,
            );
          }
          return found;
        },
      };
    };

    if (count <= 1) {
      return placeOne(id, 0);
    }

    const instances: PlacedHandle[] = [];
    let minX = Infinity;
    let minY = Infinity;
    let minZ = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let maxZ = -Infinity;
    for (let i = 0; i < count; i++) {
      const h = placeOne(`${id}_${i}`, i);
      instances.push(h);
      minX = Math.min(minX, h.box.minX);
      minY = Math.min(minY, h.box.minY);
      minZ = Math.min(minZ, h.box.minZ);
      maxX = Math.max(maxX, h.box.maxX);
      maxY = Math.max(maxY, h.box.maxY);
      maxZ = Math.max(maxZ, h.box.maxZ);
    }
    const last = instances[instances.length - 1];
    return {
      id,
      path: this.scopePath ? `${this.scopePath}/${id}` : id,
      box: makeBoxHandle({ minX, minY, minZ, maxX, maxY, maxZ }),
      sockets: last.sockets,
      instances,
      socket(name: string) {
        return last.socket(name);
      },
    };
  }

  finalize(name: string): BuiltBlueprint {
    let minX = Infinity;
    let minY = Infinity;
    let minZ = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let maxZ = -Infinity;

    for (const op of this.ops) {
      if (op.kind !== "set") continue;
      if (op.x < minX) minX = op.x;
      if (op.y < minY) minY = op.y;
      if (op.z < minZ) minZ = op.z;
      if (op.x > maxX) maxX = op.x;
      if (op.y > maxY) maxY = op.y;
      if (op.z > maxZ) maxZ = op.z;
    }

    const bounds: BoundingBox = Number.isFinite(minX)
      ? { minX, minY, minZ, maxX, maxY, maxZ }
      : { minX: 0, minY: 0, minZ: 0, maxX: 0, maxY: 0, maxZ: 0 };

    return {
      name,
      ops: this.ops,
      entities: this.entities,
      sockets: this.sockets,
      interiors: this.interiors,
      symmetry: this.symmetryDecl,
      bounds,
    };
  }
}

function evaluateBlueprint(def: PartDef, onError: (msg: string) => void): BuiltBlueprint {
  const b = new PartBuilder("", onError);
  def.build(b);
  return b.finalize(def.name);
}

export function part(name: string, build: (b: PartBuilder) => void): PartDef {
  return { __mcaiPart: true, name, build };
}

export function isPartDef(value: unknown): value is PartDef {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as Record<string, unknown>).__mcaiPart === true &&
    typeof (value as Record<string, unknown>).build === "function"
  );
}

export function compilePart(def: PartDef): CompiledBuild {
  const errors: string[] = [];
  const rootBuilder = new PartBuilder(def.name, (m) => errors.push(m));
  def.build(rootBuilder);
  const bp = rootBuilder.finalize(def.name);

  const grid = new VoxelGrid();
  for (const op of bp.ops) {
    if (op.kind === "carve") {
      grid.carve(op.x, op.y, op.z);
    } else if (op.block) {
      grid.set(
        op.x,
        op.y,
        op.z,
        {
          id: op.block.id,
          states: op.block.states,
          nbt: op.block.nbt,
          path: op.relPath || def.name,
        },
        { allowOverwrite: op.overwrite },
      );
    }
  }
  for (const ent of bp.entities) {
    const entitySpec: EntitySpec = {
      id: ent.id,
      pos: ent.pos,
      nbt: ent.nbt,
      path: ent.relPath || def.name,
    };
    grid.addEntity(entitySpec);
  }
  grid.applyAutoConnections();

  const socketsObj: Record<string, SocketInfo> = {};
  for (const [k, v] of bp.sockets) socketsObj[k] = v;

  const finalBounds = grid.bounds() ?? bp.bounds;
  const root: PlacedHandle = {
    id: def.name,
    path: def.name,
    box: makeBoxHandle(finalBounds),
    sockets: socketsObj,
    instances: [],
    socket(name: string) {
      const s = socketsObj[name];
      if (!s) throw new Error(`Socket "${name}" not found on root "${def.name}".`);
      return s;
    },
  };

  return {
    name: def.name,
    grid,
    root,
    interiors: bp.interiors,
    symmetry: bp.symmetry,
    errors,
  };
}
