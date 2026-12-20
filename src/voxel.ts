export type Direction = "north" | "south" | "east" | "west";
export type Facing6 = Direction | "up" | "down";
export type Axis = "x" | "y" | "z";
export type Rotation = 0 | 90 | 180 | 270;
export type MirrorAxis = "x" | "z";
export type BlockStates = Record<string, string>;
export type BlockStateInput = Record<string, string | number | boolean>;

export function coerceBlockStates(states?: BlockStateInput): BlockStates | undefined {
  if (!states) return undefined;
  const out: BlockStates = {};
  for (const [k, v] of Object.entries(states)) {
    if (v !== undefined && v !== null) out[k] = String(v);
  }
  return Object.keys(out).length > 0 ? out : undefined;
}
export type NbtValue =
  | string
  | number
  | boolean
  | NbtValue[]
  | { [key: string]: NbtValue };
export type NbtCompound = Record<string, NbtValue>;

export interface BlockSpec {
  id: string;
  states?: BlockStates;
  nbt?: NbtCompound;
  path?: string;
}

export interface EntitySpec {
  id: string;
  pos: [number, number, number];
  nbt?: NbtCompound;
  path?: string;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface BoundingBox {
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
}

export interface OverlapRecord {
  x: number;
  y: number;
  z: number;
  prevPath: string;
  nextPath: string;
  prevBlock: string;
  nextBlock: string;
}

export interface VoxelEntry {
  x: number;
  y: number;
  z: number;
  block: BlockSpec;
}

const CLOCKWISE: Direction[] = ["north", "east", "south", "west"];

export function normalizeBlockId(raw: string): string {
  return raw.trim().replace(/^minecraft:/, "");
}

export function parseBlockString(raw: string): { id: string; states: BlockStates } {
  const trimmed = raw.trim();
  const bracketIdx = trimmed.indexOf("[");
  if (bracketIdx === -1) {
    return { id: normalizeBlockId(trimmed), states: {} };
  }
  const id = normalizeBlockId(trimmed.slice(0, bracketIdx));
  const statePart = trimmed.slice(bracketIdx + 1, trimmed.endsWith("]") ? -1 : undefined);
  const states: BlockStates = {};
  for (const pair of statePart.split(",")) {
    const eq = pair.indexOf("=");
    if (eq > 0) {
      states[pair.slice(0, eq).trim()] = pair.slice(eq + 1).trim();
    }
  }
  return { id, states };
}

export function formatSnbt(value: NbtValue): string {
  if (typeof value === "boolean") return value ? "1b" : "0b";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "0";
  if (typeof value === "string") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((v) => formatSnbt(v)).join(",")}]`;
  const entries = Object.entries(value).map(([k, v]) => {
    const key = /^[a-zA-Z0-9_+-]+$/.test(k) ? k : JSON.stringify(k);
    return `${key}:${formatSnbt(v)}`;
  });
  return `{${entries.join(",")}}`;
}

export function formatBlockString(block: BlockSpec): string {
  const id = `minecraft:${normalizeBlockId(block.id)}`;
  const keys = Object.keys(block.states ?? {}).sort();
  const stateStr =
    keys.length === 0 ? "" : `[${keys.map((k) => `${k}=${block.states![k]}`).join(",")}]`;
  const nbtStr = block.nbt && Object.keys(block.nbt).length > 0 ? formatSnbt(block.nbt) : "";
  return `${id}${stateStr}${nbtStr}`;
}

export function dirVector(dir: Facing6): Vec3 {
  switch (dir) {
    case "north":
      return { x: 0, y: 0, z: -1 };
    case "south":
      return { x: 0, y: 0, z: 1 };
    case "east":
      return { x: 1, y: 0, z: 0 };
    case "west":
      return { x: -1, y: 0, z: 0 };
    case "up":
      return { x: 0, y: 1, z: 0 };
    case "down":
      return { x: 0, y: -1, z: 0 };
  }
}

export function oppositeDir(dir: Direction): Direction {
  switch (dir) {
    case "north":
      return "south";
    case "south":
      return "north";
    case "east":
      return "west";
    case "west":
      return "east";
  }
}

export function leftOf(dir: Direction): Direction {
  const idx = CLOCKWISE.indexOf(dir);
  return CLOCKWISE[(idx + 3) % 4];
}

export function rightOf(dir: Direction): Direction {
  const idx = CLOCKWISE.indexOf(dir);
  return CLOCKWISE[(idx + 1) % 4];
}

export function rotateDirection(dir: Facing6, rotation: Rotation): Facing6 {
  if (dir === "up" || dir === "down") return dir;
  const steps = ((rotation / 90) % 4 + 4) % 4;
  const idx = CLOCKWISE.indexOf(dir);
  return CLOCKWISE[(idx + steps) % 4];
}

export function mirrorDirection(dir: Facing6, axis: MirrorAxis): Facing6 {
  if (axis === "x") {
    if (dir === "east") return "west";
    if (dir === "west") return "east";
  } else {
    if (dir === "north") return "south";
    if (dir === "south") return "north";
  }
  return dir;
}

export function rotationBetween(from: Direction, to: Direction): Rotation {
  const a = CLOCKWISE.indexOf(from);
  const b = CLOCKWISE.indexOf(to);
  return ((((b - a) % 4) + 4) % 4) * 90 as Rotation;
}

// In Minecraft, repeater and comparator `facing` points toward the input side,
// so the redstone signal travels in the opposite direction.
export function visualArrowDirection(block: BlockSpec): Facing6 | undefined {
  const facing = block.states?.facing as Facing6 | undefined;
  if (!facing) return undefined;
  if (
    (block.id === "repeater" || block.id === "comparator") &&
    (facing === "north" || facing === "south" || facing === "east" || facing === "west")
  ) {
    return oppositeDir(facing);
  }
  return facing;
}

function flipLeftRight(val: string): string {
  if (val === "left") return "right";
  if (val === "right") return "left";
  if (val === "outer_left") return "outer_right";
  if (val === "outer_right") return "outer_left";
  if (val === "inner_left") return "inner_right";
  if (val === "inner_right") return "inner_left";
  return val;
}

function transformRailShape(shape: string, rotation: Rotation, mirror?: MirrorAxis): string {
  const mapDir = (d: Direction): Direction => {
    let next: Facing6 = d;
    if (mirror) next = mirrorDirection(next, mirror);
    if (rotation !== 0) next = rotateDirection(next, rotation);
    return next as Direction;
  };
  if (shape.startsWith("ascending_")) {
    const d = shape.slice("ascending_".length) as Direction;
    return `ascending_${mapDir(d)}`;
  }
  const parts = shape.split("_") as Direction[];
  if (parts.length === 2 && CLOCKWISE.includes(parts[0]) && CLOCKWISE.includes(parts[1])) {
    const a = mapDir(parts[0]);
    const b = mapDir(parts[1]);
    const pair = [a, b];
    const order = ["north", "south", "east", "west"];
    pair.sort((u, v) => order.indexOf(u) - order.indexOf(v));
    return `${pair[0]}_${pair[1]}`;
  }
  return shape;
}

export function transformBlockStates(
  states: BlockStates | undefined,
  rotation: Rotation,
  mirror?: MirrorAxis,
  blockId?: string,
): BlockStates | undefined {
  if (!states || Object.keys(states).length === 0) return undefined;
  let next: BlockStates = { ...states };
  const isRail = blockId ? isRailId(blockId) : false;

  if (mirror) {
    const m: BlockStates = {};
    for (const [k, v] of Object.entries(next)) {
      if (k === "facing" && (v === "north" || v === "south" || v === "east" || v === "west" || v === "up" || v === "down")) {
        m[k] = mirrorDirection(v, mirror);
      } else if (k === "hinge" || (k === "shape" && !isRail) || (k === "type" && (v === "left" || v === "right"))) {
        m[k] = flipLeftRight(v);
      } else if (k === "shape" && isRail) {
        m[k] = transformRailShape(v, 0, mirror);
      } else if (k === "north" || k === "south" || k === "east" || k === "west") {
        m[mirrorDirection(k, mirror)] = v;
      } else if (k === "rotation" && /^\d+$/.test(v)) {
        const r = Number(v);
        m[k] = String(mirror === "x" ? (16 - r) % 16 : (8 - r + 16) % 16);
      } else {
        m[k] = v;
      }
    }
    next = m;
  }

  if (rotation !== 0) {
    const steps = ((rotation / 90) % 4 + 4) % 4;
    const r: BlockStates = {};
    for (const [k, v] of Object.entries(next)) {
      if (k === "facing" && (v === "north" || v === "south" || v === "east" || v === "west" || v === "up" || v === "down")) {
        r[k] = rotateDirection(v, rotation);
      } else if (k === "axis" && (v === "x" || v === "z") && steps % 2 === 1) {
        r[k] = v === "x" ? "z" : "x";
      } else if (k === "shape" && isRail) {
        r[k] = transformRailShape(v, rotation);
      } else if (k === "north" || k === "south" || k === "east" || k === "west") {
        r[rotateDirection(k, rotation)] = v;
      } else if (k === "rotation" && /^\d+$/.test(v)) {
        r[k] = String((Number(v) + steps * 4) % 16);
      } else {
        r[k] = v;
      }
    }
    next = r;
  }

  return next;
}

export function isAirId(id: string): boolean {
  const clean = normalizeBlockId(id);
  return clean === "air" || clean === "cave_air" || clean === "void_air";
}

export function isRailId(id: string): boolean {
  const clean = normalizeBlockId(id);
  return clean === "rail" || clean.endsWith("_rail");
}

export function isStairsId(id: string): boolean {
  return normalizeBlockId(id).endsWith("_stairs");
}

export function isSlabId(id: string): boolean {
  return normalizeBlockId(id).endsWith("_slab");
}

export function isDoorId(id: string): boolean {
  return normalizeBlockId(id).endsWith("_door");
}

export function isTrapdoorId(id: string): boolean {
  return normalizeBlockId(id).endsWith("_trapdoor");
}

export function isFenceId(id: string): boolean {
  const clean = normalizeBlockId(id);
  return clean.endsWith("_fence") || clean === "iron_bars";
}

export function isPaneId(id: string): boolean {
  const clean = normalizeBlockId(id);
  return clean.endsWith("_pane") || clean === "glass_pane";
}

export function isGlassId(id: string): boolean {
  return normalizeBlockId(id).includes("glass");
}

export function isLogId(id: string): boolean {
  const clean = normalizeBlockId(id);
  return clean.endsWith("_log") || clean.endsWith("_stem") || clean.endsWith("_wood");
}

export function isFluidId(id: string): boolean {
  const clean = normalizeBlockId(id);
  return clean === "water" || clean === "lava";
}

export function isDirectionalRedstoneId(id: string): boolean {
  const clean = normalizeBlockId(id);
  return (
    clean === "repeater" ||
    clean === "comparator" ||
    clean === "observer" ||
    clean === "piston" ||
    clean === "sticky_piston" ||
    clean === "dropper" ||
    clean === "dispenser" ||
    clean === "hopper" ||
    clean === "crafter"
  );
}

export function isFloorSupportedRedstoneId(id: string): boolean {
  const clean = normalizeBlockId(id);
  return (
    clean === "redstone_wire" ||
    clean === "repeater" ||
    clean === "comparator" ||
    clean === "redstone_torch" ||
    clean.endsWith("_pressure_plate") ||
    isRailId(clean)
  );
}

export function isRedstoneRelatedId(id: string): boolean {
  const clean = normalizeBlockId(id);
  return (
    isDirectionalRedstoneId(clean) ||
    isFloorSupportedRedstoneId(clean) ||
    clean === "redstone_block" ||
    clean === "redstone_lamp" ||
    clean === "redstone_wall_torch" ||
    clean === "lever" ||
    clean === "target" ||
    clean === "slime_block" ||
    clean === "honey_block" ||
    clean === "daylight_detector" ||
    clean === "note_block" ||
    clean.endsWith("_button")
  );
}

export function isLightFixtureId(id: string): boolean {
  const clean = normalizeBlockId(id);
  return (
    clean.includes("lantern") ||
    clean.includes("torch") ||
    clean === "chain" ||
    clean === "iron_chain" ||
    clean === "flower_pot" ||
    clean === "campfire" ||
    clean === "soul_campfire"
  );
}

export function isOpaqueBlockId(id: string): boolean {
  const clean = normalizeBlockId(id);
  return (
    !isAirId(clean) &&
    !isGlassId(clean) &&
    !isFenceId(clean) &&
    !isPaneId(clean) &&
    !isDoorId(clean) &&
    !isTrapdoorId(clean) &&
    !isLightFixtureId(clean) &&
    !isFluidId(clean) &&
    clean !== "redstone_wire" &&
    clean !== "repeater" &&
    clean !== "comparator"
  );
}

export function keyOf(x: number, y: number, z: number): string {
  return `${x},${y},${z}`;
}

export function parseKey(key: string): Vec3 {
  const [x, y, z] = key.split(",").map(Number);
  return { x, y, z };
}

export function topSegment(path: string | undefined, focusPrefix?: string): string | undefined {
  if (!path) return undefined;
  let rel = path;
  if (focusPrefix) {
    if (rel === focusPrefix) return focusPrefix.split("/").pop();
    if (rel.startsWith(`${focusPrefix}/`)) {
      rel = rel.slice(focusPrefix.length + 1);
    }
  }
  const parts = rel.split("/").filter(Boolean);
  if (parts.length === 0) return undefined;
  if (!focusPrefix && parts.length >= 2) return parts[1];
  return parts[0];
}

export class VoxelGrid {
  private blocks = new Map<string, BlockSpec>();
  private carved = new Map<string, string | undefined>();
  public entities: EntitySpec[] = [];
  public overlaps: OverlapRecord[] = [];
  public pathBoxes = new Map<string, BoundingBox>();

  set(
    x: number,
    y: number,
    z: number,
    block: BlockSpec,
    options?: { allowOverwrite?: boolean },
  ): void {
    const ix = Math.round(x);
    const iy = Math.round(y);
    const iz = Math.round(z);
    const key = keyOf(ix, iy, iz);
    const cleanId = normalizeBlockId(block.id);

    if (isAirId(cleanId)) {
      this.blocks.delete(key);
      this.carved.set(key, block.path);
      return;
    }

    this.carved.delete(key);

    const existing = this.blocks.get(key);
    if (
      existing &&
      !options?.allowOverwrite &&
      existing.path &&
      block.path &&
      existing.path !== block.path &&
      !block.path.startsWith(`${existing.path}/`) &&
      !existing.path.startsWith(`${block.path}/`)
    ) {
      this.overlaps.push({
        x: ix,
        y: iy,
        z: iz,
        prevPath: existing.path,
        nextPath: block.path,
        prevBlock: existing.id,
        nextBlock: cleanId,
      });
    }

    this.blocks.set(key, {
      id: cleanId,
      states: block.states ? { ...block.states } : undefined,
      nbt: block.nbt ? structuredClone(block.nbt) : undefined,
      path: block.path,
    });
  }

  addEntity(entity: EntitySpec): void {
    this.entities.push({
      id: normalizeBlockId(entity.id),
      pos: [entity.pos[0], entity.pos[1], entity.pos[2]],
      nbt: entity.nbt ? structuredClone(entity.nbt) : undefined,
      path: entity.path,
    });
  }

  carve(x: number, y: number, z: number, path?: string): void {
    const key = keyOf(Math.round(x), Math.round(y), Math.round(z));
    this.blocks.delete(key);
    this.carved.set(key, path);
  }

  isCarved(x: number, y: number, z: number): boolean {
    return this.carved.has(keyOf(Math.round(x), Math.round(y), Math.round(z)));
  }

  get carvedCount(): number {
    return this.carved.size;
  }

  carvedEntries(): Array<{ x: number; y: number; z: number; path?: string }> {
    const out: Array<{ x: number; y: number; z: number; path?: string }> = [];
    for (const [key, path] of this.carved) {
      const { x, y, z } = parseKey(key);
      out.push(path !== undefined ? { x, y, z, path } : { x, y, z });
    }
    return out;
  }

  get(x: number, y: number, z: number): BlockSpec | undefined {
    return this.blocks.get(keyOf(Math.round(x), Math.round(y), Math.round(z)));
  }

  has(x: number, y: number, z: number): boolean {
    return this.blocks.has(keyOf(Math.round(x), Math.round(y), Math.round(z)));
  }

  get size(): number {
    return this.blocks.size;
  }

  entries(): VoxelEntry[] {
    const out: VoxelEntry[] = [];
    for (const [key, block] of this.blocks) {
      const { x, y, z } = parseKey(key);
      out.push({ x, y, z, block });
    }
    return out;
  }

  bounds(): BoundingBox | null {
    if (this.blocks.size === 0) return null;
    let minX = Infinity;
    let minY = Infinity;
    let minZ = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let maxZ = -Infinity;
    for (const key of this.blocks.keys()) {
      const { x, y, z } = parseKey(key);
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (z < minZ) minZ = z;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
      if (z > maxZ) maxZ = z;
    }
    return { minX, minY, minZ, maxX, maxY, maxZ };
  }

  registerPathBox(path: string, box: BoundingBox): void {
    this.pathBoxes.set(path, { ...box });
  }

  filter(options: { focus?: string; maxY?: number; minY?: number }): VoxelGrid {
    const sub = new VoxelGrid();
    const focus = options.focus?.replace(/^#/, "").replace(/^\/+|\/+$/g, "");
    const matchPath = (p: string) => {
      if (!focus) return true;
      return (
        p === focus ||
        p.startsWith(`${focus}/`) ||
        p.endsWith(`/${focus}`) ||
        p.includes(`/${focus}/`)
      );
    };

    for (const e of this.entries()) {
      if (options.maxY !== undefined && e.y > options.maxY) continue;
      if (options.minY !== undefined && e.y < options.minY) continue;
      if (!matchPath(e.block.path ?? "")) continue;
      sub.set(e.x, e.y, e.z, e.block, { allowOverwrite: true });
    }

    for (const c of this.carvedEntries()) {
      if (options.maxY !== undefined && c.y > options.maxY) continue;
      if (options.minY !== undefined && c.y < options.minY) continue;
      if (!matchPath(c.path ?? "")) continue;
      sub.carve(c.x, c.y, c.z, c.path);
    }

    for (const ent of this.entities) {
      if (options.maxY !== undefined && ent.pos[1] > options.maxY + 1) continue;
      if (options.minY !== undefined && ent.pos[1] < options.minY) continue;
      if (!matchPath(ent.path ?? "")) continue;
      sub.addEntity(ent);
    }

    for (const [p, box] of this.pathBoxes) {
      if (matchPath(p)) sub.registerPathBox(p, box);
    }
    return sub;
  }

  listPaths(): { path: string; blockCount: number; box: BoundingBox }[] {
    const map = new Map<string, { count: number; box: BoundingBox }>();
    for (const e of this.entries()) {
      if (!e.block.path) continue;
      const segs = e.block.path.split("/").filter(Boolean);
      let cur = "";
      for (const seg of segs) {
        cur = cur ? `${cur}/${seg}` : seg;
        const entry = map.get(cur);
        if (!entry) {
          map.set(cur, {
            count: 1,
            box: { minX: e.x, minY: e.y, minZ: e.z, maxX: e.x, maxY: e.y, maxZ: e.z },
          });
        } else {
          entry.count++;
          if (e.x < entry.box.minX) entry.box.minX = e.x;
          if (e.y < entry.box.minY) entry.box.minY = e.y;
          if (e.z < entry.box.minZ) entry.box.minZ = e.z;
          if (e.x > entry.box.maxX) entry.box.maxX = e.x;
          if (e.y > entry.box.maxY) entry.box.maxY = e.y;
          if (e.z > entry.box.maxZ) entry.box.maxZ = e.z;
        }
      }
    }
    return [...map.entries()]
      .map(([path, v]) => ({ path, blockCount: v.count, box: v.box }))
      .sort((a, b) => a.path.localeCompare(b.path));
  }

  cloneWithVisualAutoConnections(): VoxelGrid {
    const copy = new VoxelGrid();
    for (const e of this.entries()) {
      copy.set(
        e.x,
        e.y,
        e.z,
        {
          id: e.block.id,
          states: e.block.states ? { ...e.block.states } : undefined,
          nbt: e.block.nbt,
          path: e.block.path,
        },
        { allowOverwrite: true },
      );
    }
    for (const c of this.carvedEntries()) copy.carve(c.x, c.y, c.z, c.path);
    for (const ent of this.entities) copy.addEntity(ent);
    copy.applyAutoConnections();
    return copy;
  }

  applyAutoConnections(): void {
    const dirs: Direction[] = ["north", "south", "east", "west"];
    for (const { x, y, z, block } of this.entries()) {
      if (isFenceId(block.id) || isPaneId(block.id)) {
        const states: BlockStates = { ...(block.states ?? {}) };
        for (const d of dirs) {
          if (states[d] !== undefined) continue;
          const v = dirVector(d);
          const neighbor = this.get(x + v.x, y, z + v.z);
          const connects =
            neighbor !== undefined &&
            (isOpaqueBlockId(neighbor.id) ||
              (isFenceId(block.id) && isFenceId(neighbor.id)) ||
              (isPaneId(block.id) && (isPaneId(neighbor.id) || isGlassId(neighbor.id))));
          states[d] = connects ? "true" : "false";
        }
        block.states = states;
      } else if (isStairsId(block.id)) {
        const facing = block.states?.facing as Direction | undefined;
        if (!facing) continue;
        const half = block.states?.half ?? "bottom";
        if (!block.states?.shape) {
          const frontVec = dirVector(facing);
          const backVec = dirVector(oppositeDir(facing));
          const front = this.get(x + frontVec.x, y, z + frontVec.z);
          const back = this.get(x + backVec.x, y, z + backVec.z);
          let shape = "straight";
          if (front && isStairsId(front.id) && (front.states?.half ?? "bottom") === half) {
            const ff = front.states?.facing as Direction | undefined;
            if (ff === leftOf(facing)) shape = "outer_left";
            else if (ff === rightOf(facing)) shape = "outer_right";
          } else if (back && isStairsId(back.id) && (back.states?.half ?? "bottom") === half) {
            const bf = back.states?.facing as Direction | undefined;
            if (bf === leftOf(facing)) shape = "inner_left";
            else if (bf === rightOf(facing)) shape = "inner_right";
          }
          block.states = { ...(block.states ?? {}), facing, half, shape };
        }
      } else if (block.id === "redstone_wire") {
        const states: BlockStates = { ...(block.states ?? {}) };
        for (const d of dirs) {
          if (states[d] !== undefined) continue;
          const v = dirVector(d);
          const same = this.get(x + v.x, y, z + v.z);
          const up = this.get(x + v.x, y + 1, z + v.z);
          const down = this.get(x + v.x, y - 1, z + v.z);
          const connectsSame =
            same !== undefined &&
            (same.id === "redstone_wire" || isRedstoneRelatedId(same.id));
          const connectsUp = up !== undefined && up.id === "redstone_wire";
          const connectsDown = down !== undefined && down.id === "redstone_wire";
          states[d] = connectsUp ? "up" : connectsSame || connectsDown ? "side" : "none";
        }
        block.states = states;
      }
    }
  }

  toMcfunction(): string {
    const b = this.bounds();
    if (!b && this.entities.length === 0) return "# Empty build\n";
    const lines: string[] = [
      `# Generated by mcai (${this.size} blocks, ${this.entities.length} entities)`,
    ];
    if (b) {
      lines.push(`# Bounds: (${b.minX}, ${b.minY}, ${b.minZ}) to (${b.maxX}, ${b.maxY}, ${b.maxZ})`);
      lines.push(`fill ~${b.minX} ~${b.minY} ~${b.minZ} ~${b.maxX} ~${b.maxY} ~${b.maxZ} minecraft:air`);
    }

    const sorted = this.entries().sort((a, c) => a.y - c.y || a.z - c.z || a.x - c.x);
    const rails: VoxelEntry[] = [];
    for (const entry of sorted) {
      lines.push(`setblock ~${entry.x} ~${entry.y} ~${entry.z} ${formatBlockString(entry.block)}`);
      if (isRailId(entry.block.id) && entry.block.states?.shape) {
        rails.push(entry);
      }
    }

    // Second pass restores explicit rail shapes that Minecraft auto-curved when adjacent rails were placed
    if (rails.length > 0) {
      lines.push("# Restore explicit rail shapes");
      for (const entry of rails) {
        lines.push(`setblock ~${entry.x} ~${entry.y} ~${entry.z} ${formatBlockString(entry.block)}`);
      }
    }

    if (this.entities.length > 0) {
      lines.push("# Entities");
      for (const ent of this.entities) {
        const nbt = ent.nbt && Object.keys(ent.nbt).length > 0 ? ` ${formatSnbt(ent.nbt)}` : "";
        lines.push(
          `summon minecraft:${ent.id} ~${ent.pos[0]} ~${ent.pos[1]} ~${ent.pos[2]}${nbt}`,
        );
      }
    }
    return lines.join("\n") + "\n";
  }
}
