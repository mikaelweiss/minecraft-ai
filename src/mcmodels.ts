import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { resolveAssetsDir } from "./assets";
import type { BlockSpec, BlockStates } from "./voxel";

export type Vec3Tuple = [number, number, number];
export type UVTuple = [number, number];

export interface ResolvedQuad {
  v: [Vec3Tuple, Vec3Tuple, Vec3Tuple, Vec3Tuple];
  uv: [UVTuple, UVTuple, UVTuple, UVTuple];
  normal: Vec3Tuple;
  texture: string; // e.g. "block/observer_front"
  tint?: [number, number, number]; // 0..1 RGB multiplier
  translucent?: boolean;
  doubleSided?: boolean;
  shade?: boolean;
  cullDir?: 0 | 1 | 2 | 3 | 4 | 5;
}

export interface ResolvedModel {
  key: string;
  quads: ResolvedQuad[];
  fullOpaque: boolean;
}

interface VariantApply {
  model: string;
  x?: number;
  y?: number;
  uvlock?: boolean;
}

interface MultipartWhen {
  OR?: MultipartWhen[];
  AND?: MultipartWhen[];
  [key: string]: string | MultipartWhen[] | undefined;
}

interface MultipartCase {
  when?: MultipartWhen;
  apply: VariantApply | VariantApply[];
}

interface BlockstateFile {
  variants?: Record<string, VariantApply | VariantApply[]>;
  multipart?: MultipartCase[];
}

interface FaceDef {
  uv?: [number, number, number, number];
  texture: string;
  cullface?: string;
  rotation?: number;
  tintindex?: number;
}

interface ElementRotation {
  origin: [number, number, number];
  axis: "x" | "y" | "z";
  angle: number;
  rescale?: boolean;
}

interface ElementDef {
  from: [number, number, number];
  to: [number, number, number];
  rotation?: ElementRotation;
  shade?: boolean;
  faces: Record<string, FaceDef>;
}

type TextureEntry = string | { sprite: string; force_translucent?: boolean };

interface ModelFile {
  parent?: string;
  textures?: Record<string, TextureEntry>;
  elements?: ElementDef[];
}

const DEFAULT_STATES: Record<string, string> = {
  extended: "false",
  powered: "false",
  lit: "false",
  open: "false",
  locked: "false",
  waterlogged: "false",
  in_wall: "false",
  attached: "false",
  triggered: "false",
  occupied: "false",
  hanging: "false",
  snowy: "false",
  conditional: "false",
  enabled: "true",
  half: "bottom",
  shape: "straight",
  type: "bottom",
  delay: "1",
  mode: "compare",
  hinge: "left",
  axis: "y",
  part: "foot",
  face: "wall",
  facing: "north",
  age: "0",
  power: "0",
  level: "0",
};

function stripNamespace(ref: string): string {
  return ref.replace(/^minecraft:/, "");
}

const NON_OPAQUE_CUBE_IDS = new Set([
  "water",
  "lava",
  "ice",
  "frosted_ice",
  "slime_block",
  "honey_block",
  "spawner",
  "trial_spawner",
  "mangrove_roots",
  "barrier",
  "light",
  "scaffolding",
  "mob_spawner",
  "beacon",
  "tinted_glass",
  "powder_snow",
  "mud",
  "soul_sand",
  "farmland",
  "dirt_path",
]);

function quadCullDir(corners: [Vec3Tuple, Vec3Tuple, Vec3Tuple, Vec3Tuple], normal: Vec3Tuple): 0 | 1 | 2 | 3 | 4 | 5 | undefined {
  const eps = 0.002;
  if (normal[0] > 0.99 && corners.every((c) => c[0] >= 1 - eps)) return 0;
  if (normal[0] < -0.99 && corners.every((c) => c[0] <= eps)) return 1;
  if (normal[1] > 0.99 && corners.every((c) => c[1] >= 1 - eps)) return 2;
  if (normal[1] < -0.99 && corners.every((c) => c[1] <= eps)) return 3;
  if (normal[2] > 0.99 && corners.every((c) => c[2] >= 1 - eps)) return 4;
  if (normal[2] < -0.99 && corners.every((c) => c[2] <= eps)) return 5;
  return undefined;
}

function isFullFaceQuad(corners: [Vec3Tuple, Vec3Tuple, Vec3Tuple, Vec3Tuple], dir: number): boolean {
  const axisA = dir < 2 ? 1 : 0;
  const axisB = dir < 4 ? 2 : 1;
  let minA = Infinity, maxA = -Infinity, minB = Infinity, maxB = -Infinity;
  for (const c of corners) {
    if (c[axisA] < minA) minA = c[axisA];
    if (c[axisA] > maxA) maxA = c[axisA];
    if (c[axisB] < minB) minB = c[axisB];
    if (c[axisB] > maxB) maxB = c[axisB];
  }
  return minA <= 0.002 && maxA >= 0.998 && minB <= 0.002 && maxB >= 0.998;
}

function computeFullOpaque(blockId: string, quads: ResolvedQuad[]): boolean {
  if (
    NON_OPAQUE_CUBE_IDS.has(blockId) ||
    blockId.includes("glass") ||
    blockId.includes("leaves") ||
    blockId.includes("grate") ||
    blockId.includes("bars") ||
    blockId.includes("pane") ||
    blockId.includes("fence") ||
    blockId.includes("wall") ||
    blockId.includes("door") ||
    blockId.includes("trapdoor") ||
    blockId.includes("stairs") ||
    blockId.includes("slab") ||
    blockId.includes("carpet") ||
    blockId.includes("bed") ||
    blockId.includes("chest") ||
    blockId.includes("banner") ||
    blockId.includes("sign") ||
    blockId.includes("lantern") ||
    blockId.includes("torch") ||
    blockId.includes("rail") ||
    blockId.includes("piston") ||
    blockId.includes("hopper") ||
    blockId.includes("cauldron") ||
    blockId.includes("anvil") ||
    blockId.includes("chain")
  ) {
    return false;
  }
  let mask = 0;
  for (const q of quads) {
    if (q.translucent) return false;
    if (q.cullDir !== undefined && isFullFaceQuad(q.v, q.cullDir)) {
      mask |= 1 << q.cullDir;
    }
  }
  return mask === 0b111111;
}

function defaultStateFor(blockId: string, prop: string): string | undefined {
  if (prop === "north" || prop === "south" || prop === "east" || prop === "west") {
    if (blockId === "redstone_wire") return "none";
    if (blockId.endsWith("_wall")) return "none";
    return "false";
  }
  if (prop === "up" && blockId.endsWith("_wall")) return "true";
  if (prop === "half" && blockId.endsWith("_door")) return "lower";
  if (prop === "facing" && blockId === "hopper") return "down";
  return DEFAULT_STATES[prop];
}

function getStateValue(block: BlockSpec, prop: string): string | undefined {
  return block.states?.[prop] ?? defaultStateFor(block.id, prop);
}

function matchesCondition(block: BlockSpec, when: MultipartWhen): boolean {
  if (when.OR) {
    return when.OR.some((sub) => matchesCondition(block, sub));
  }
  if (when.AND) {
    return when.AND.every((sub) => matchesCondition(block, sub));
  }
  for (const [prop, expected] of Object.entries(when)) {
    if (prop === "OR" || prop === "AND" || typeof expected !== "string") continue;
    const actual = getStateValue(block, prop);
    const allowed = expected.split("|");
    if (!actual || !allowed.includes(actual)) return false;
  }
  return true;
}

function pickVariant(
  block: BlockSpec,
  variants: Record<string, VariantApply | VariantApply[]>,
): VariantApply | null {
  if ("" in variants) {
    const v = variants[""];
    return Array.isArray(v) ? v[0] : v;
  }

  let best: VariantApply | null = null;
  let bestScore = -1;

  for (const [key, rawApply] of Object.entries(variants)) {
    const pairs = key.split(",").filter(Boolean);
    let ok = true;
    let explicitMatches = 0;

    for (const pair of pairs) {
      const eq = pair.indexOf("=");
      if (eq === -1) continue;
      const prop = pair.slice(0, eq);
      const val = pair.slice(eq + 1);
      const actual = getStateValue(block, prop);
      if (actual !== val) {
        ok = false;
        break;
      }
      if (block.states?.[prop] === val) explicitMatches += 2;
      else explicitMatches += 1;
    }

    if (ok && explicitMatches > bestScore) {
      bestScore = explicitMatches;
      best = Array.isArray(rawApply) ? rawApply[0] : rawApply;
    }
  }

  if (best) return best;
  const first = Object.values(variants)[0];
  return first ? (Array.isArray(first) ? first[0] : first) : null;
}

function tintForBlock(blockId: string, tintIndex: number | undefined): [number, number, number] | undefined {
  if (tintIndex === undefined || tintIndex < 0) return undefined;
  if (blockId === "redstone_wire") return [0.92, 0.16, 0.1];
  if (blockId === "water") return [0.24, 0.52, 0.95];
  if (
    blockId.includes("grass") ||
    blockId.includes("leaves") ||
    blockId === "sugar_cane" ||
    blockId.includes("fern") ||
    blockId.includes("vine")
  ) {
    return [0.56, 0.84, 0.42];
  }
  return undefined;
}

function defaultUV(face: string, from: Vec3Tuple, to: Vec3Tuple): [number, number, number, number] {
  const [x1, y1, z1] = from;
  const [x2, y2, z2] = to;
  switch (face) {
    case "north":
      return [16 - x2, 16 - y2, 16 - x1, 16 - y1];
    case "south":
      return [x1, 16 - y2, x2, 16 - y1];
    case "west":
      return [z1, 16 - y2, z2, 16 - y1];
    case "east":
      return [16 - z2, 16 - y2, 16 - z1, 16 - y1];
    case "up":
      return [x1, z1, x2, z2];
    case "down":
      return [x1, 16 - z2, x2, 16 - z1];
    default:
      return [0, 0, 16, 16];
  }
}

// 4 corners in CCW order when viewed from outside the face: TL, BL, BR, TR
function faceCorners(face: string, from: Vec3Tuple, to: Vec3Tuple): [Vec3Tuple, Vec3Tuple, Vec3Tuple, Vec3Tuple] {
  const x0 = from[0] / 16;
  const y0 = from[1] / 16;
  const z0 = from[2] / 16;
  const x1 = to[0] / 16;
  const y1 = to[1] / 16;
  const z1 = to[2] / 16;

  switch (face) {
    case "north": // -Z, viewed from -Z: left is +X, right is -X
      return [
        [x1, y1, z0],
        [x1, y0, z0],
        [x0, y0, z0],
        [x0, y1, z0],
      ];
    case "south": // +Z, viewed from +Z: left is -X, right is +X
      return [
        [x0, y1, z1],
        [x0, y0, z1],
        [x1, y0, z1],
        [x1, y1, z1],
      ];
    case "west": // -X, viewed from -X: left is -Z, right is +Z
      return [
        [x0, y1, z0],
        [x0, y0, z0],
        [x0, y0, z1],
        [x0, y1, z1],
      ];
    case "east": // +X, viewed from +X: left is +Z, right is -Z
      return [
        [x1, y1, z1],
        [x1, y0, z1],
        [x1, y0, z0],
        [x1, y1, z0],
      ];
    case "up": // +Y, viewed from +Y (north up): TL is (-X, -Z)
      return [
        [x0, y1, z0],
        [x0, y1, z1],
        [x1, y1, z1],
        [x1, y1, z0],
      ];
    case "down": // -Y, viewed from -Y: TL is (-X, +Z)
      return [
        [x0, y0, z1],
        [x0, y0, z0],
        [x1, y0, z0],
        [x1, y0, z1],
      ];
    default:
      return [
        [x0, y1, z1],
        [x0, y0, z1],
        [x1, y0, z1],
        [x1, y1, z1],
      ];
  }
}

function faceUVs(uv: [number, number, number, number], rotation = 0): [UVTuple, UVTuple, UVTuple, UVTuple] {
  const u0 = uv[0] / 16;
  const v0 = uv[1] / 16;
  const u1 = uv[2] / 16;
  const v1 = uv[3] / 16;
  // Matches TL, BL, BR, TR corner order
  const base: [UVTuple, UVTuple, UVTuple, UVTuple] = [
    [u0, v0],
    [u0, v1],
    [u1, v1],
    [u1, v0],
  ];
  const steps = ((((rotation ?? 0) / 90) % 4) + 4) % 4;
  if (steps === 0) return base;
  // Clockwise UV rotation shifts corners backward along CCW winding
  return [
    base[(0 + steps) % 4],
    base[(1 + steps) % 4],
    base[(2 + steps) % 4],
    base[(3 + steps) % 4],
  ];
}

function applyElementRotation(pt: Vec3Tuple, rot: ElementRotation): Vec3Tuple {
  const ox = rot.origin[0] / 16;
  const oy = rot.origin[1] / 16;
  const oz = rot.origin[2] / 16;
  let dx = pt[0] - ox;
  let dy = pt[1] - oy;
  let dz = pt[2] - oz;

  const rad = (rot.angle * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const scale = rot.rescale ? 1 / Math.max(Math.abs(c), Math.abs(s)) : 1;

  if (rot.axis === "x") {
    const ny = (dy * c - dz * s) * scale;
    const nz = (dy * s + dz * c) * scale;
    dy = ny;
    dz = nz;
  } else if (rot.axis === "y") {
    const nx = (dx * c + dz * s) * scale;
    const nz = (-dx * s + dz * c) * scale;
    dx = nx;
    dz = nz;
  } else {
    const nx = (dx * c - dy * s) * scale;
    const ny = (dx * s + dy * c) * scale;
    dx = nx;
    dy = ny;
  }

  return [ox + dx, oy + dy, oz + dz];
}

function applyVariantRotation(pt: Vec3Tuple, rxDeg: number, ryDeg: number): Vec3Tuple {
  let x = pt[0] - 0.5;
  let y = pt[1] - 0.5;
  let z = pt[2] - 0.5;

  if (rxDeg) {
    const rad = (rxDeg * Math.PI) / 180;
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    const ny = y * c + z * s;
    const nz = -y * s + z * c;
    y = ny;
    z = nz;
  }

  if (ryDeg) {
    const rad = (ryDeg * Math.PI) / 180;
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    const nx = x * c - z * s;
    const nz = x * s + z * c;
    x = nx;
    z = nz;
  }

  return [x + 0.5, y + 0.5, z + 0.5];
}

function computeNormal(v0: Vec3Tuple, v1: Vec3Tuple, v2: Vec3Tuple): Vec3Tuple {
  const ax = v1[0] - v0[0];
  const ay = v1[1] - v0[1];
  const az = v1[2] - v0[2];
  const bx = v2[0] - v0[0];
  const by = v2[1] - v0[1];
  const bz = v2[2] - v0[2];
  const nx = ay * bz - az * by;
  const ny = az * bx - ax * bz;
  const nz = ax * by - ay * bx;
  const len = Math.hypot(nx, ny, nz) || 1;
  return [nx / len, ny / len, nz / len];
}

function makeSimpleBoxQuads(
  from: Vec3Tuple,
  to: Vec3Tuple,
  texture: string,
  opts?: { tint?: [number, number, number]; translucent?: boolean },
): ResolvedQuad[] {
  const quads: ResolvedQuad[] = [];
  for (const face of ["north", "south", "east", "west", "up", "down"]) {
    const corners = faceCorners(face, from, to);
    const uv = faceUVs(defaultUV(face, from, to), 0);
    quads.push({
      v: corners,
      uv,
      normal: computeNormal(corners[0], corners[1], corners[2]),
      texture,
      tint: opts?.tint,
      translucent: opts?.translucent,
      shade: true,
    });
  }
  return quads;
}

function fallbackQuadsForEntityBlock(block: BlockSpec): ResolvedQuad[] | null {
  const id = block.id;
  if (id === "water") {
    return makeSimpleBoxQuads([0, 0, 0], [16, 14, 16], "block/water_still", {
      tint: [0.24, 0.52, 0.95],
      translucent: true,
    });
  }
  if (id === "lava") {
    return makeSimpleBoxQuads([0, 0, 0], [16, 14, 16], "block/lava_still");
  }
  if (id === "chest" || id === "trapped_chest" || id === "ender_chest") {
    return makeSimpleBoxQuads([1, 0, 1], [15, 14, 15], "block/oak_planks");
  }
  if (id === "decorated_pot") {
    const body = makeSimpleBoxQuads([1, 0, 1], [15, 16, 15], "entity/decorated_pot/decorated_pot_side");
    // The neck stands above the block, so it is made at the bottom, where its texture lands, and lifted.
    const top = makeSimpleBoxQuads([4, 1, 4], [12, 4, 12], "block/terracotta");
    const neck = makeSimpleBoxQuads([5, 0, 5], [11, 1, 11], "block/terracotta");
    for (const q of [...neck, ...top]) q.v = q.v.map(([x, y, z]) => [x, y + 1, z]) as ResolvedQuad["v"];
    return [...body, ...neck, ...top];
  }
  if (id.endsWith("_bed")) {
    const color = id.replace(/_bed$/, "");
    return makeSimpleBoxQuads([0, 3, 0], [16, 9, 16], `block/${color}_wool`);
  }
  if (id.endsWith("_banner") || id.endsWith("_wall_banner")) {
    const color = id.replace(/_(wall_)?banner$/, "");
    return makeSimpleBoxQuads([2, 0, 7], [14, 16, 9], `block/${color}_wool`);
  }
  return null;
}

export class MinecraftModelResolver {
  private blockstateCache = new Map<string, BlockstateFile | null>();
  private modelCache = new Map<string, ModelFile | null>();
  private resolvedCache = new Map<string, ResolvedModel>();

  private readonly assetsDir = resolveAssetsDir();

  private readBlockstate(blockId: string): BlockstateFile | null {
    const mapped = blockId === "chain" ? "iron_chain" : blockId;
    if (this.blockstateCache.has(mapped)) return this.blockstateCache.get(mapped)!;
    const p = join(this.assetsDir, "blockstates", `${mapped}.json`);
    if (!existsSync(p)) {
      this.blockstateCache.set(mapped, null);
      return null;
    }
    try {
      const parsed = JSON.parse(readFileSync(p, "utf8")) as BlockstateFile;
      this.blockstateCache.set(mapped, parsed);
      return parsed;
    } catch {
      this.blockstateCache.set(mapped, null);
      return null;
    }
  }

  private readRawModel(modelRef: string): ModelFile | null {
    const rel = stripNamespace(modelRef);
    if (this.modelCache.has(rel)) return this.modelCache.get(rel)!;
    const p = join(this.assetsDir, "models", `${rel}.json`);
    if (!existsSync(p)) {
      this.modelCache.set(rel, null);
      return null;
    }
    try {
      const parsed = JSON.parse(readFileSync(p, "utf8")) as ModelFile;
      this.modelCache.set(rel, parsed);
      return parsed;
    } catch {
      this.modelCache.set(rel, null);
      return null;
    }
  }

  private loadMergedModel(modelRef: string): {
    textures: Record<string, TextureEntry>;
    elements: ElementDef[];
  } {
    const chain: ModelFile[] = [];
    let cur: string | undefined = modelRef;
    let guard = 0;
    while (cur && guard++ < 12) {
      const m = this.readRawModel(cur);
      if (!m) break;
      chain.push(m);
      cur = m.parent;
    }
    chain.reverse(); // root parent first

    const textures: Record<string, TextureEntry> = {};
    let elements: ElementDef[] = [];
    for (const m of chain) {
      if (m.textures) {
        for (const [k, v] of Object.entries(m.textures)) {
          textures[k] = v;
        }
      }
      if (m.elements) {
        elements = m.elements;
      }
    }
    return { textures, elements };
  }

  private resolveTextureVar(
    ref: string,
    textures: Record<string, TextureEntry>,
  ): { sprite: string; forceTranslucent: boolean } | null {
    let cur: TextureEntry | undefined = ref;
    let forceTranslucent = false;
    let guard = 0;

    while (cur && guard++ < 10) {
      if (typeof cur === "object") {
        if (cur.force_translucent) forceTranslucent = true;
        cur = cur.sprite;
      }
      if (cur.startsWith("#")) {
        const key = cur.slice(1);
        cur = textures[key];
      } else {
        return { sprite: stripNamespace(cur), forceTranslucent };
      }
    }
    return null;
  }

  modelKey(block: BlockSpec): string {
    const st = block.states
      ? Object.entries(block.states)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([k, v]) => `${k}=${v}`)
          .join(",")
      : "";
    return st ? `${block.id}[${st}]` : block.id;
  }

  resolve(block: BlockSpec): ResolvedModel {
    const key = this.modelKey(block);
    const hit = this.resolvedCache.get(key);
    if (hit) return hit;

    const entityFallback = fallbackQuadsForEntityBlock(block);
    if (entityFallback) {
      for (const q of entityFallback) q.cullDir = quadCullDir(q.v, q.normal);
      const res: ResolvedModel = {
        key,
        quads: entityFallback,
        fullOpaque: computeFullOpaque(block.id, entityFallback),
      };
      this.resolvedCache.set(key, res);
      return res;
    }

    const bs = this.readBlockstate(block.id);
    const applies: VariantApply[] = [];
    if (bs?.variants) {
      const picked = pickVariant(block, bs.variants);
      if (picked) applies.push(picked);
    } else if (bs?.multipart) {
      for (const part of bs.multipart) {
        if (!part.when || matchesCondition(block, part.when)) {
          const list = Array.isArray(part.apply) ? part.apply : [part.apply];
          if (list[0]) applies.push(list[0]);
        }
      }
    }

    const quads: ResolvedQuad[] = [];
    const isGlassBlock = block.id.includes("glass");

    for (const apply of applies) {
      const merged = this.loadMergedModel(apply.model);
      const rx = apply.x ?? 0;
      const ry = apply.y ?? 0;

      for (let elemIdx = 0; elemIdx < merged.elements.length; elemIdx++) {
        const elem = merged.elements[elemIdx];
        const isThin =
          elem.from[0] === elem.to[0] ||
          elem.from[1] === elem.to[1] ||
          elem.from[2] === elem.to[2];

        for (const [faceName, faceDef] of Object.entries(elem.faces)) {
          const resolvedTex = this.resolveTextureVar(faceDef.texture, merged.textures);
          if (!resolvedTex) continue;

          // Slight vertical bias for coplanar overlay elements (e.g. redstone_dust_overlay)
          const biasY =
            elem.from[1] === elem.to[1] && elemIdx > 0 ? elemIdx * 0.03 : 0;
          const from: Vec3Tuple = [elem.from[0], elem.from[1] + biasY, elem.from[2]];
          const to: Vec3Tuple = [elem.to[0], elem.to[1] + biasY, elem.to[2]];

          let corners = faceCorners(faceName, from, to);
          const uvRect = faceDef.uv ?? defaultUV(faceName, elem.from, elem.to);
          const uvs = faceUVs(uvRect, faceDef.rotation ?? 0);

          if (elem.rotation) {
            corners = corners.map((c) => applyElementRotation(c, elem.rotation!)) as [
              Vec3Tuple,
              Vec3Tuple,
              Vec3Tuple,
              Vec3Tuple,
            ];
          }

          if (rx !== 0 || ry !== 0) {
            corners = corners.map((c) => applyVariantRotation(c, rx, ry)) as [
              Vec3Tuple,
              Vec3Tuple,
              Vec3Tuple,
              Vec3Tuple,
            ];
          }

          const normal = computeNormal(corners[0], corners[1], corners[2]);
          const tint = tintForBlock(block.id, faceDef.tintindex);

          quads.push({
            v: corners,
            uv: uvs,
            normal,
            texture: resolvedTex.sprite,
            tint,
            translucent: isGlassBlock || resolvedTex.forceTranslucent,
            doubleSided: isThin || Boolean(elem.rotation),
            shade: elem.shade !== false,
            cullDir: quadCullDir(corners, normal),
          });
        }
      }
    }

    // Fallback cube if a block had no elements (e.g. unknown or custom block)
    if (quads.length === 0) {
      const fallback = makeSimpleBoxQuads([0, 0, 0], [16, 16, 16], `block/${block.id}`);
      for (const q of fallback) q.cullDir = quadCullDir(q.v, q.normal);
      quads.push(...fallback);
    }

    const result: ResolvedModel = {
      key,
      quads,
      fullOpaque: computeFullOpaque(block.id, quads),
    };
    this.resolvedCache.set(key, result);
    return result;
  }
}
