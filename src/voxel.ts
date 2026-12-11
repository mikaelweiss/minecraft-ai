export type Direction = "north" | "south" | "east" | "west";
export type Axis = "x" | "y" | "z";
export type BlockStates = Record<string, string>;

export interface BlockSpec {
  id: string;
  states?: BlockStates;
  partId?: string;
  role?: string;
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
  prevPartId: string;
  nextPartId: string;
  prevBlock: string;
  nextBlock: string;
}

export interface VoxelEntry {
  x: number;
  y: number;
  z: number;
  block: BlockSpec;
}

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

export function formatBlockString(block: BlockSpec): string {
  const id = `minecraft:${normalizeBlockId(block.id)}`;
  const keys = Object.keys(block.states ?? {}).sort();
  if (keys.length === 0) return id;
  const pairs = keys.map((k) => `${k}=${block.states![k]}`).join(",");
  return `${id}[${pairs}]`;
}

export function dirVector(dir: Direction): Vec3 {
  switch (dir) {
    case "north":
      return { x: 0, y: 0, z: -1 };
    case "south":
      return { x: 0, y: 0, z: 1 };
    case "east":
      return { x: 1, y: 0, z: 0 };
    case "west":
      return { x: -1, y: 0, z: 0 };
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
  switch (dir) {
    case "north":
      return "west";
    case "west":
      return "south";
    case "south":
      return "east";
    case "east":
      return "north";
  }
}

export function rightOf(dir: Direction): Direction {
  return oppositeDir(leftOf(dir));
}

export function isAirId(id: string): boolean {
  const clean = normalizeBlockId(id);
  return clean === "air" || clean === "cave_air" || clean === "void_air";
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
  const clean = normalizeBlockId(id);
  return clean.includes("glass");
}

export function isLogId(id: string): boolean {
  const clean = normalizeBlockId(id);
  return clean.endsWith("_log") || clean.endsWith("_stem") || clean.endsWith("_wood");
}

export function isLightFixtureId(id: string): boolean {
  const clean = normalizeBlockId(id);
  return (
    clean.includes("lantern") ||
    clean.includes("torch") ||
    clean === "chain" ||
    clean === "flower_pot" ||
    clean === "campfire" ||
    clean === "soul_campfire"
  );
}

export function isWalkThroughId(id: string): boolean {
  const clean = normalizeBlockId(id);
  return (
    isAirId(clean) ||
    isDoorId(clean) ||
    clean.includes("torch") ||
    clean.includes("carpet") ||
    clean.includes("sign") ||
    clean === "ladder"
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
    !isLightFixtureId(clean)
  );
}

export function keyOf(x: number, y: number, z: number): string {
  return `${x},${y},${z}`;
}

export function parseKey(key: string): Vec3 {
  const [x, y, z] = key.split(",").map(Number);
  return { x, y, z };
}

export class VoxelGrid {
  private blocks = new Map<string, BlockSpec>();
  public overlaps: OverlapRecord[] = [];
  public partBoxes = new Map<string, BoundingBox>();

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
      return;
    }

    const existing = this.blocks.get(key);
    if (
      existing &&
      !options?.allowOverwrite &&
      existing.partId &&
      block.partId &&
      existing.partId !== block.partId
    ) {
      this.overlaps.push({
        x: ix,
        y: iy,
        z: iz,
        prevPartId: existing.partId,
        nextPartId: block.partId,
        prevBlock: existing.id,
        nextBlock: cleanId,
      });
    }

    this.blocks.set(key, {
      id: cleanId,
      states: block.states ? { ...block.states } : undefined,
      partId: block.partId,
      role: block.role,
    });
  }

  carve(x: number, y: number, z: number): void {
    this.blocks.delete(keyOf(Math.round(x), Math.round(y), Math.round(z)));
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

  registerPartBox(partId: string, box: BoundingBox): void {
    this.partBoxes.set(partId, { ...box });
  }

  computePartBounds(): Map<string, BoundingBox> {
    const result = new Map<string, BoundingBox>();
    for (const { x, y, z, block } of this.entries()) {
      if (!block.partId) continue;
      const cur = result.get(block.partId);
      if (!cur) {
        result.set(block.partId, { minX: x, minY: y, minZ: z, maxX: x, maxY: y, maxZ: z });
      } else {
        if (x < cur.minX) cur.minX = x;
        if (y < cur.minY) cur.minY = y;
        if (z < cur.minZ) cur.minZ = z;
        if (x > cur.maxX) cur.maxX = x;
        if (y > cur.maxY) cur.maxY = y;
        if (z > cur.maxZ) cur.maxZ = z;
      }
    }
    for (const [partId, box] of this.partBoxes) {
      if (!result.has(partId)) {
        result.set(partId, { ...box });
      }
    }
    return result;
  }

  applyAutoConnections(): void {
    const dirs: Direction[] = ["north", "south", "east", "west"];
    for (const { x, y, z, block } of this.entries()) {
      if (isFenceId(block.id) || isPaneId(block.id)) {
        const states: BlockStates = { ...(block.states ?? {}) };
        for (const d of dirs) {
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
      }
    }
  }

  toMcfunction(): string {
    const b = this.bounds();
    if (!b) return "# Empty build\n";
    const lines: string[] = [
      `# Generated by mcai (${this.size} blocks)`,
      `# Bounds: (${b.minX}, ${b.minY}, ${b.minZ}) to (${b.maxX}, ${b.maxY}, ${b.maxZ})`,
      `fill ~${b.minX} ~${b.minY} ~${b.minZ} ~${b.maxX} ~${b.maxY} ~${b.maxZ} minecraft:air`,
    ];
    const sorted = this.entries().sort((a, c) => a.y - c.y || a.z - c.z || a.x - c.x);
    for (const { x, y, z, block } of sorted) {
      lines.push(`setblock ~${x} ~${y} ~${z} ${formatBlockString(block)}`);
    }
    return lines.join("\n") + "\n";
  }
}
