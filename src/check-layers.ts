import {
  type BlockSpec,
  type BoundingBox,
  VoxelGrid,
  isAirId,
  isDoorId,
  isRailId,
  isSlabId,
  isStairsId,
  isTrapdoorId,
  normalizeBlockId,
} from "./voxel";

export type Pos3 = [number, number, number];

export interface LayerGroup {
  id: number;
  blockCount: number;
  bounds: BoundingBox;
  sample: Pos3;
  blocks: Pos3[];
}

export interface LayerCheckResult {
  y: number;
  blockCount: number;
  connected: boolean;
  groups: LayerGroup[];
  bridges: Pos3[];
  unreachable?: boolean;
}

export interface LayersReport {
  ok: boolean;
  bounds: BoundingBox | null;
  totalLayers: number;
  disconnectedLayers: number;
  totalBridges: number;
  layers: LayerCheckResult[];
}

export interface CheckLayersOptions {
  y?: number;
  ground?: boolean;
}

// Heights are stored in 1/80th-block units so Minecraft 1/16th block shapes (5 units)
// and player height 1.8 blocks (144 units) are exact integers.
const UNIT = 80;
const PLAYER_HEIGHT = 144; // 1.8 blocks
const MAX_STEP_UP = 100; // 1.25 blocks (normal jump; blocks 1.5-tall fences)
const MAX_SAFE_DROP = 240; // 3.0 blocks (max drop without fall damage)

const F_PRESENT = 1 << 0;
const F_PASSABLE = 1 << 1;
const F_CLIMBABLE = 1 << 2;
const F_SOLID_FACE = 1 << 3;
const F_TALL_ACCESS = 1 << 4;
const F_HAZARD = 1 << 5;

const HAZARD_IDS = new Set([
  "lava",
  "fire",
  "soul_fire",
  "cactus",
  "sweet_berry_bush",
  "wither_rose",
  "powder_snow",
]);

const PASSABLE_NON_STANDABLE = new Set([
  "light",
  "structure_void",
  "redstone_wire",
  "redstone_torch",
  "redstone_wall_torch",
  "repeater",
  "comparator",
  "lever",
  "tripwire",
  "tripwire_hook",
  "string",
  "torch",
  "soul_torch",
  "wall_torch",
  "soul_wall_torch",
  "copper_torch",
  "copper_wall_torch",
  "cobweb",
  "nether_portal",
  "end_portal",
  "end_gateway",
  "dandelion",
  "poppy",
  "blue_orchid",
  "allium",
  "azure_bluet",
  "oxeye_daisy",
  "cornflower",
  "lily_of_the_valley",
  "torchflower",
  "pitcher_plant",
  "pitcher_crop",
  "torchflower_crop",
  "sunflower",
  "lilac",
  "peony",
  "rose_bush",
  "dead_bush",
  "bush",
  "firefly_bush",
  "sugar_cane",
  "bamboo_sapling",
  "kelp",
  "kelp_plant",
  "seagrass",
  "tall_seagrass",
  "sea_pickle",
  "wheat",
  "carrots",
  "potatoes",
  "beetroots",
  "nether_wart",
  "melon_stem",
  "pumpkin_stem",
  "attached_melon_stem",
  "attached_pumpkin_stem",
  "glow_lichen",
  "sculk_vein",
  "spore_blossom",
  "small_dripleaf",
  "big_dripleaf_stem",
  "frogspawn",
  "pink_petals",
  "leaf_litter",
  "wildflowers",
  "cactus_flower",
  "short_dry_grass",
  "tall_dry_grass",
  "dry_short_grass",
  "dry_tall_grass",
  "eyeblossom",
  "open_eyeblossom",
  "closed_eyeblossom",
  "resin_clump",
  "hanging_roots",
  "nether_sprouts",
  "crimson_roots",
  "warped_roots",
  "crimson_fungus",
  "warped_fungus",
  "brown_mushroom",
  "red_mushroom",
  "short_grass",
  "tall_grass",
  "fern",
  "large_fern",
]);

const PASSABLE_SUFFIXES = [
  "_button",
  "_pressure_plate",
  "_sign",
  "_banner",
  "_carpet",
  "_sapling",
  "_tulip",
  "_coral",
  "_coral_fan",
  "_coral_wall_fan",
  "_flower",
  "_petals",
];

const CLIMBABLE_IDS = new Set([
  "ladder",
  "vine",
  "twisting_vines",
  "twisting_vines_plant",
  "weeping_vines",
  "weeping_vines_plant",
  "cave_vines",
  "cave_vines_plant",
]);

interface ClassifiedBlock {
  top: number; // -1 if not standable, else top offset in 1/80ths
  bot: number; // collision bottom offset in 1/80ths
  entry: number; // step-in height in 1/80ths (equals top except bottom stairs)
  flags: number;
}

function solidBlock(top: number, bot = 0, entry = top, extraFlags = 0): ClassifiedBlock {
  return { top, bot, entry, flags: F_PRESENT | F_SOLID_FACE | extraFlags };
}

export function classifyBlock(block: BlockSpec): ClassifiedBlock {
  const id = normalizeBlockId(block.id);
  const s = block.states ?? {};

  if (isAirId(id)) return { top: -1, bot: 0, entry: -1, flags: F_PASSABLE };
  if (HAZARD_IDS.has(id)) {
    return { top: -1, bot: 0, entry: -1, flags: F_PRESENT | F_HAZARD };
  }
  if (id === "campfire" || id === "soul_campfire") {
    if (s.lit === "false") return solidBlock(35); // 7/16
    return { top: -1, bot: 0, entry: -1, flags: F_PRESENT | F_HAZARD };
  }
  if (id === "water" || id === "bubble_column") {
    return { top: -1, bot: 0, entry: -1, flags: F_PRESENT | F_PASSABLE | F_CLIMBABLE };
  }
  if (id === "scaffolding") {
    return { top: UNIT, bot: 0, entry: UNIT, flags: F_PRESENT | F_PASSABLE | F_CLIMBABLE | F_SOLID_FACE };
  }
  if (CLIMBABLE_IDS.has(id)) {
    return { top: -1, bot: 0, entry: -1, flags: F_PRESENT | F_PASSABLE | F_CLIMBABLE };
  }
  if (isDoorId(id)) {
    const openable = id !== "iron_door" || s.open === "true";
    return { top: -1, bot: 0, entry: -1, flags: F_PRESENT | (openable ? F_PASSABLE : F_SOLID_FACE) };
  }
  if (id.endsWith("_fence_gate")) {
    return { top: -1, bot: 0, entry: -1, flags: F_PRESENT | F_PASSABLE };
  }
  if (isTrapdoorId(id)) {
    if (s.open === "true") return { top: -1, bot: 0, entry: -1, flags: F_PRESENT | F_PASSABLE };
    if (s.half === "top") return solidBlock(UNIT, 65); // 13/16..16/16
    return solidBlock(15); // 0..3/16
  }
  if (id.endsWith("_fence") || id.endsWith("_wall")) {
    return solidBlock(120, 0, 120, F_TALL_ACCESS); // 1.5 blocks tall
  }
  if (id === "snow") {
    const layers = Number(s.layers ?? 1);
    if (!Number.isFinite(layers) || layers <= 1) {
      return { top: -1, bot: 0, entry: -1, flags: F_PRESENT | F_PASSABLE };
    }
    const top = layers >= 8 ? UNIT : (layers - 1) * 10; // (layers - 1) * 2/16
    return solidBlock(top);
  }
  if (
    isRailId(id) ||
    PASSABLE_NON_STANDABLE.has(id) ||
    PASSABLE_SUFFIXES.some((suf) => id.endsWith(suf)) ||
    id.startsWith("potted_")
  ) {
    return { top: -1, bot: 0, entry: -1, flags: F_PRESENT | F_PASSABLE };
  }
  if (id === "lantern" || id === "soul_lantern" || id === "copper_lantern") {
    if (s.hanging === "true") {
      return { top: -1, bot: 0, entry: -1, flags: F_PRESENT | F_PASSABLE };
    }
    return solidBlock(45); // 9/16
  }
  if (isSlabId(id)) {
    if (s.type === "double") return solidBlock(UNIT);
    if (s.type === "top") return solidBlock(UNIT, 40); // 8/16..16/16
    return solidBlock(40); // 0..8/16
  }
  if (isStairsId(id)) {
    if (s.half === "top") return solidBlock(UNIT);
    return solidBlock(UNIT, 0, 40); // bottom stairs have 0.5-block step-in
  }
  if (id === "lily_pad") return { top: 5, bot: 0, entry: 5, flags: F_PRESENT }; // 1/16
  if (id === "daylight_detector" || id === "flower_pot") return solidBlock(30); // 6/16
  if (id === "cake" || id.endsWith("_cake")) return solidBlock(40); // 8/16
  if (id.endsWith("_bed") || id === "stonecutter") return solidBlock(45); // 9/16
  if (id === "enchanting_table") return solidBlock(60); // 12/16
  if (id === "end_portal_frame") return solidBlock(65); // 13/16
  if (id === "chest" || id === "trapped_chest" || id === "ender_chest" || id === "soul_sand" || id === "mud") {
    return solidBlock(70); // 14/16
  }
  if (id === "farmland" || id === "dirt_path") return solidBlock(75); // 15/16

  return solidBlock(UNIT);
}

interface Volume {
  ox: number;
  oy: number;
  oz: number;
  sx: number;
  sy: number;
  sz: number;
  layerStride: number;
  top: Int16Array;
  bot: Int16Array;
  entry: Int16Array;
  flags: Uint8Array;
  layerCells: number[][];
}

function buildVolume(grid: VoxelGrid, bounds: BoundingBox, ground: boolean): Volume {
  const ox = bounds.minX - 1;
  const oy = ground ? bounds.minY - 1 : bounds.minY;
  const oz = bounds.minZ - 1;
  const sx = bounds.maxX - bounds.minX + 3;
  const numLayers = bounds.maxY - oy + 1;
  const sy = numLayers + 3;
  const sz = bounds.maxZ - bounds.minZ + 3;
  const layerStride = sx * sz;
  const total = sy * layerStride;

  const top = new Int16Array(total).fill(-1);
  const bot = new Int16Array(total);
  const entry = new Int16Array(total).fill(-1);
  const flags = new Uint8Array(total).fill(F_PASSABLE);
  const layerCells: number[][] = Array.from({ length: numLayers }, () => []);

  if (ground) {
    for (let lz = 0; lz < sz; lz++) {
      const row = lz * sx;
      for (let lx = 0; lx < sx; lx++) {
        const ci = row + lx;
        top[ci] = UNIT;
        bot[ci] = 0;
        entry[ci] = UNIT;
        flags[ci] = F_PRESENT | F_SOLID_FACE;
      }
    }
  }

  for (const e of grid.entries()) {
    const lx = e.x - ox;
    const ly = e.y - oy;
    const lz = e.z - oz;
    const ci = ly * layerStride + lz * sx + lx;
    const c = classifyBlock(e.block);
    top[ci] = c.top;
    bot[ci] = c.bot;
    entry[ci] = c.entry;
    flags[ci] = c.flags;
    if (c.flags & F_PRESENT) layerCells[ly].push(ci);
  }

  return { ox, oy, oz, sx, sy, sz, layerStride, top, bot, entry, flags, layerCells };
}

const CARDINAL_2D: [number, number][] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

const NEIGHBORS_8: [number, number][] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];

const NEIGHBORS_6: [number, number, number][] = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1],
];

function hasSolidFace(vol: Volume, lx: number, ly: number, lz: number, maxLy: number): boolean {
  if (ly < 0 || ly > maxLy || lx < 0 || lx >= vol.sx || lz < 0 || lz >= vol.sz) return false;
  return (vol.flags[ly * vol.layerStride + lz * vol.sx + lx] & F_SOLID_FACE) !== 0;
}

function columnClear(
  vol: Volume,
  lx: number,
  lz: number,
  minY: number,
  maxY: number,
  maxLy: number,
  skipLy: number,
): boolean {
  const startCy = Math.max(0, Math.floor(minY / UNIT) - 1);
  const endCy = Math.min(maxLy, Math.floor((maxY - 1) / UNIT));
  const colBase = lz * vol.sx + lx;
  for (let cy = startCy; cy <= endCy; cy++) {
    if (cy === skipLy) continue;
    const ci = cy * vol.layerStride + colBase;
    const fl = vol.flags[ci];
    if (fl & F_HAZARD) {
      const bBot = cy * UNIT;
      const bTop = bBot + UNIT;
      if (bBot < maxY && bTop > minY) return false;
      continue;
    }
    if (fl & F_PASSABLE) continue;
    const bBot = cy * UNIT + vol.bot[ci];
    const t = vol.top[ci];
    const bTop = cy * UNIT + (t >= 0 ? t : UNIT);
    if (bBot < maxY && bTop > minY) return false;
  }
  return true;
}

function canWalkStep(
  vol: Volume,
  maxLy: number,
  ax: number,
  ay: number,
  az: number,
  surfA: number,
  entryA: number,
  kindA: number,
  bx: number,
  by: number,
  bz: number,
  surfB: number,
  entryB: number,
  kindB: number,
  bidirectional: boolean,
): boolean {
  if (bidirectional) {
    if (entryB - surfA > MAX_STEP_UP) return false;
    if (entryA - surfB > MAX_STEP_UP) return false;
  } else {
    if (entryB - surfA > MAX_STEP_UP) return false;
    if (surfA - surfB > MAX_SAFE_DROP) return false;
  }
  const highSurf = surfA > surfB ? surfA : surfB;
  const maxHead = highSurf + PLAYER_HEIGHT;
  if (!columnClear(vol, ax, az, surfA, maxHead, maxLy, kindA === 0 ? ay : -1)) return false;
  if (!columnClear(vol, bx, bz, surfB, maxHead, maxLy, kindB === 0 ? by : -1)) return false;
  if (ax !== bx && az !== bz) {
    const minSurf = surfA < surfB ? surfA : surfB;
    if (!columnClear(vol, bx, az, minSurf, maxHead, maxLy, -1)) return false;
    if (!columnClear(vol, ax, bz, minSurf, maxHead, maxLy, -1)) return false;
  }
  return true;
}

interface WalkGraph {
  nodeCount: number;
  nodeX: Int32Array;
  nodeY: Int32Array;
  nodeZ: Int32Array;
  nodeSurf: Int32Array;
  nodeEntry: Int32Array;
  nodeKind: Uint8Array;
  standAt: Int32Array;
  climbAt: Int32Array;
  sccOf: Int32Array;
  numSCCs: number;
  sccNodeOffsets: Int32Array;
  sccNodes: Int32Array;
}

function buildWalkGraphAndSCCs(vol: Volume, maxLy: number): WalkGraph {
  const activeVol = (maxLy + 1) * vol.layerStride;
  const standAt = new Int32Array(activeVol).fill(-1);
  const climbAt = new Int32Array(activeVol).fill(-1);

  const xs: number[] = [];
  const ys: number[] = [];
  const zs: number[] = [];
  const surfs: number[] = [];
  const entries: number[] = [];
  const kinds: number[] = [];

  for (let ly = 0; ly <= maxLy; ly++) {
    const baseY = ly * vol.layerStride;
    for (let lz = 0; lz < vol.sz; lz++) {
      const baseZ = baseY + lz * vol.sx;
      for (let lx = 0; lx < vol.sx; lx++) {
        const ci = baseZ + lx;
        const fl = vol.flags[ci];
        if ((fl & F_PRESENT) === 0) continue;
        const t = vol.top[ci];
        if (t >= 0) {
          const surf = ly * UNIT + t;
          if (columnClear(vol, lx, lz, surf, surf + PLAYER_HEIGHT, maxLy, ly)) {
            standAt[ci] = xs.length;
            xs.push(lx);
            ys.push(ly);
            zs.push(lz);
            surfs.push(surf);
            entries.push(ly * UNIT + vol.entry[ci]);
            kinds.push(0);
          }
        }
        if (
          (fl & F_CLIMBABLE) !== 0 &&
          columnClear(vol, lx, lz, ly * UNIT, ly * UNIT + PLAYER_HEIGHT, maxLy, -1)
        ) {
          climbAt[ci] = xs.length;
          xs.push(lx);
          ys.push(ly);
          zs.push(lz);
          surfs.push(ly * UNIT);
          entries.push(ly * UNIT);
          kinds.push(1);
        }
      }
    }
  }

  const nodeCount = xs.length;
  const nodeX = Int32Array.from(xs);
  const nodeY = Int32Array.from(ys);
  const nodeZ = Int32Array.from(zs);
  const nodeSurf = Int32Array.from(surfs);
  const nodeEntry = Int32Array.from(entries);
  const nodeKind = Uint8Array.from(kinds);

  const adjOffsets = new Int32Array(nodeCount + 1);
  const adjList: number[] = [];

  for (let u = 0; u < nodeCount; u++) {
    adjOffsets[u] = adjList.length;
    const lx = nodeX[u];
    const ly = nodeY[u];
    const lz = nodeZ[u];
    const surfU = nodeSurf[u];
    const entryU = nodeEntry[u];
    const kindU = nodeKind[u];
    const ci = ly * vol.layerStride + lz * vol.sx + lx;

    if (kindU === 0) {
      if (climbAt[ci] >= 0) adjList.push(climbAt[ci]);
      if (ly + 1 <= maxLy) {
        const aboveClimb = climbAt[ci + vol.layerStride];
        if (aboveClimb >= 0 && nodeSurf[aboveClimb] - surfU <= MAX_STEP_UP) {
          adjList.push(aboveClimb);
        }
      }
    } else {
      if (standAt[ci] >= 0) adjList.push(standAt[ci]);
      if (ly > 0 && standAt[ci - vol.layerStride] >= 0) adjList.push(standAt[ci - vol.layerStride]);
      if (ly + 1 <= maxLy && climbAt[ci + vol.layerStride] >= 0) adjList.push(climbAt[ci + vol.layerStride]);
      if (ly > 0 && climbAt[ci - vol.layerStride] >= 0) adjList.push(climbAt[ci - vol.layerStride]);
    }

    const minNy = Math.max(0, Math.floor((surfU - MAX_SAFE_DROP - 120) / UNIT));
    const maxNy = Math.min(maxLy, Math.floor((surfU + MAX_STEP_UP) / UNIT));

    for (const [dx, dz] of NEIGHBORS_8) {
      const nx = lx + dx;
      const nz = lz + dz;
      if (nx < 0 || nx >= vol.sx || nz < 0 || nz >= vol.sz) continue;
      for (let ny = minNy; ny <= maxNy; ny++) {
        const nci = ny * vol.layerStride + nz * vol.sx + nx;
        const sv = standAt[nci];
        if (sv >= 0) {
          if (
            canWalkStep(
              vol,
              maxLy,
              lx,
              ly,
              lz,
              surfU,
              entryU,
              kindU,
              nx,
              ny,
              nz,
              nodeSurf[sv],
              nodeEntry[sv],
              0,
              false,
            )
          ) {
            adjList.push(sv);
          }
        }
        const cv = climbAt[nci];
        if (cv >= 0) {
          if (
            canWalkStep(
              vol,
              maxLy,
              lx,
              ly,
              lz,
              surfU,
              entryU,
              kindU,
              nx,
              ny,
              nz,
              nodeSurf[cv],
              nodeEntry[cv],
              1,
              false,
            )
          ) {
            adjList.push(cv);
          }
        }
      }
    }
  }
  adjOffsets[nodeCount] = adjList.length;
  const adj = Int32Array.from(adjList);

  // Iterative Tarjan's SCC algorithm
  const disc = new Int32Array(nodeCount).fill(-1);
  const low = new Int32Array(nodeCount);
  const onStack = new Uint8Array(nodeCount);
  const tarjanStack = new Int32Array(nodeCount);
  let tarjanTop = 0;

  const callNode = new Int32Array(nodeCount);
  const callEdge = new Int32Array(nodeCount);
  let callTop = 0;

  const sccOf = new Int32Array(nodeCount).fill(-1);
  let numSCCs = 0;
  let timer = 0;

  for (let start = 0; start < nodeCount; start++) {
    if (disc[start] !== -1) continue;
    disc[start] = low[start] = timer++;
    tarjanStack[tarjanTop++] = start;
    onStack[start] = 1;
    callNode[callTop] = start;
    callEdge[callTop] = adjOffsets[start];
    callTop++;

    while (callTop > 0) {
      const topIdx = callTop - 1;
      const u = callNode[topIdx];
      const e = callEdge[topIdx];
      if (e < adjOffsets[u + 1]) {
        callEdge[topIdx] = e + 1;
        const v = adj[e];
        if (disc[v] === -1) {
          disc[v] = low[v] = timer++;
          tarjanStack[tarjanTop++] = v;
          onStack[v] = 1;
          callNode[callTop] = v;
          callEdge[callTop] = adjOffsets[v];
          callTop++;
        } else if (onStack[v]) {
          if (disc[v] < low[u]) low[u] = disc[v];
        }
      } else {
        callTop--;
        if (low[u] === disc[u]) {
          while (true) {
            const w = tarjanStack[--tarjanTop];
            onStack[w] = 0;
            sccOf[w] = numSCCs;
            if (w === u) break;
          }
          numSCCs++;
        }
        if (callTop > 0) {
          const parent = callNode[callTop - 1];
          if (low[u] < low[parent]) low[parent] = low[u];
        }
      }
    }
  }

  const sccCounts = new Int32Array(numSCCs);
  for (let u = 0; u < nodeCount; u++) sccCounts[sccOf[u]]++;
  const sccNodeOffsets = new Int32Array(numSCCs + 1);
  for (let i = 0; i < numSCCs; i++) sccNodeOffsets[i + 1] = sccNodeOffsets[i] + sccCounts[i];
  const sccNodes = new Int32Array(nodeCount);
  const cursor = sccNodeOffsets.slice();
  for (let u = 0; u < nodeCount; u++) sccNodes[cursor[sccOf[u]]++] = u;

  return {
    nodeCount,
    nodeX,
    nodeY,
    nodeZ,
    nodeSurf,
    nodeEntry,
    nodeKind,
    standAt,
    climbAt,
    sccOf,
    numSCCs,
    sccNodeOffsets,
    sccNodes,
  };
}

interface GroupedLayer {
  groups: LayerGroup[];
  groupSCCs: number[];
  syntheticCells: Map<number, number[]>;
}

function groupLayerBlocks(vol: Volume, maxLy: number, wg: WalkGraph): GroupedLayer {
  const cells = vol.layerCells[maxLy];
  const blockAccess: { ci: number; sccs: number[] }[] = [];
  const syntheticCells = new Map<number, number[]>();
  let nextSyntheticSCC = wg.numSCCs;

  const collectAdjacentSCCs = (lx: number, lz: number): number[] => {
    const set = new Set<number>();
    for (const [dx, dz] of CARDINAL_2D) {
      const nx = lx + dx;
      const nz = lz + dz;
      if (nx < 0 || nx >= vol.sx || nz < 0 || nz >= vol.sz) continue;
      for (let ny = Math.max(0, maxLy - 1); ny <= maxLy; ny++) {
        const nci = ny * vol.layerStride + nz * vol.sx + nx;
        const sn = wg.standAt[nci];
        if (sn >= 0 && (vol.flags[nci] & F_TALL_ACCESS) === 0) set.add(wg.sccOf[sn]);
        const cn = wg.climbAt[nci];
        if (cn >= 0) set.add(wg.sccOf[cn]);
      }
    }
    return [...set];
  };

  for (const ci of cells) {
    const fl = vol.flags[ci];
    const rem = ci - maxLy * vol.layerStride;
    const lz = Math.floor(rem / vol.sx);
    const lx = rem % vol.sx;

    const sn = wg.standAt[ci];
    const cn = wg.climbAt[ci];
    let sccs: number[];

    if (sn >= 0 && (fl & F_TALL_ACCESS) === 0) {
      sccs = [wg.sccOf[sn]];
    } else if (cn >= 0) {
      sccs = [wg.sccOf[cn]];
    } else if ((fl & F_TALL_ACCESS) !== 0) {
      const adj = collectAdjacentSCCs(lx, lz);
      sccs = adj.length > 0 ? adj : sn >= 0 ? [wg.sccOf[sn]] : [];
    } else {
      const belowStand = (fl & F_PASSABLE) !== 0 && maxLy > 0 ? wg.standAt[ci - vol.layerStride] : -1;
      if (belowStand >= 0) {
        sccs = [wg.sccOf[belowStand]];
      } else {
        sccs = collectAdjacentSCCs(lx, lz);
        if (sccs.length === 0 && (fl & F_PASSABLE) !== 0 && maxLy >= 2) {
          const midCi = ci - vol.layerStride;
          if ((vol.flags[midCi] & F_PASSABLE) !== 0) {
            const twoBelow = wg.standAt[ci - 2 * vol.layerStride];
            if (twoBelow >= 0) sccs = [wg.sccOf[twoBelow]];
          }
        }
      }
    }

    if (sccs.length === 0) {
      const synId = nextSyntheticSCC++;
      sccs = [synId];
      syntheticCells.set(synId, [ci]);
    }
    blockAccess.push({ ci, sccs });
  }

  const assigned = new Map<number, number[]>();
  const unassigned: { ci: number; sccs: number[] }[] = [];

  for (const item of blockAccess) {
    if (item.sccs.length === 1) {
      const id = item.sccs[0];
      let list = assigned.get(id);
      if (!list) {
        list = [];
        assigned.set(id, list);
      }
      list.push(item.ci);
    } else {
      unassigned.push(item);
    }
  }

  const stillUnassigned: { ci: number; sccs: number[] }[] = [];
  for (const item of unassigned) {
    let bestId = -1;
    let bestCount = -1;
    for (const id of item.sccs) {
      const existing = assigned.get(id);
      if (existing && existing.length > bestCount) {
        bestCount = existing.length;
        bestId = id;
      }
    }
    if (bestId !== -1) {
      assigned.get(bestId)!.push(item.ci);
    } else {
      stillUnassigned.push(item);
    }
  }

  while (stillUnassigned.length > 0) {
    const freq = new Map<number, number>();
    for (const item of stillUnassigned) {
      for (const id of item.sccs) freq.set(id, (freq.get(id) ?? 0) + 1);
    }
    let bestId = -1;
    let bestFreq = -1;
    for (const [id, f] of freq) {
      if (f > bestFreq || (f === bestFreq && id < bestId)) {
        bestFreq = f;
        bestId = id;
      }
    }
    const list: number[] = [];
    assigned.set(bestId, list);
    for (let i = stillUnassigned.length - 1; i >= 0; i--) {
      if (stillUnassigned[i].sccs.includes(bestId)) {
        list.push(stillUnassigned[i].ci);
        stillUnassigned.splice(i, 1);
      }
    }
  }

  const rawGroups: { sccId: number; group: LayerGroup }[] = [];
  for (const [sccId, ciList] of assigned) {
    let minX = Infinity;
    let minZ = Infinity;
    let maxX = -Infinity;
    let maxZ = -Infinity;
    const blocks: Pos3[] = [];
    const worldY = maxLy + vol.oy;

    for (const ci of ciList) {
      const rem = ci - maxLy * vol.layerStride;
      const lz = Math.floor(rem / vol.sx);
      const lx = rem % vol.sx;
      const wx = lx + vol.ox;
      const wz = lz + vol.oz;
      blocks.push([wx, worldY, wz]);
      if (wx < minX) minX = wx;
      if (wz < minZ) minZ = wz;
      if (wx > maxX) maxX = wx;
      if (wz > maxZ) maxZ = wz;
    }

    blocks.sort((a, b) => a[2] - b[2] || a[0] - b[0]);
    rawGroups.push({
      sccId,
      group: {
        id: 0,
        blockCount: blocks.length,
        bounds: { minX, minY: worldY, minZ, maxX, maxY: worldY, maxZ },
        sample: blocks[0],
        blocks,
      },
    });
  }

  rawGroups.sort(
    (a, b) => a.group.sample[2] - b.group.sample[2] || a.group.sample[0] - b.group.sample[0],
  );

  const groups: LayerGroup[] = [];
  const groupSCCs: number[] = [];
  for (let i = 0; i < rawGroups.length; i++) {
    rawGroups[i].group.id = i + 1;
    groups.push(rawGroups[i].group);
    groupSCCs.push(rawGroups[i].sccId);
  }

  return { groups, groupSCCs, syntheticCells };
}

// Fast 2D self-connectivity check on layer maxLy alone: if every block on maxLy is a standable
// block with top in [0.5, 1.0] (above any 1.5-tall fence on maxLy - 1) and forms 1 connected
// component on maxLy alone, it is guaranteed to be connected in the full 3D walk graph too.
function isTriviallySelfConnected(vol: Volume, maxLy: number): boolean {
  const cells = vol.layerCells[maxLy];
  if (cells.length <= 1) return true;

  const base = maxLy * vol.layerStride;
  const present = new Uint8Array(vol.layerStride);
  for (const ci of cells) {
    const fl = vol.flags[ci];
    if ((fl & (F_TALL_ACCESS | F_CLIMBABLE | F_HAZARD)) !== 0) return false;
    const t = vol.top[ci];
    if (t < 40 || t > UNIT) return false;
    present[ci - base] = 1;
  }

  const visited = new Uint8Array(vol.layerStride);
  const queue = new Int32Array(cells.length);
  let head = 0;
  let tail = 0;
  const start = cells[0] - base;
  visited[start] = 1;
  queue[tail++] = start;

  while (head < tail) {
    const p = queue[head++];
    const lz = Math.floor(p / vol.sx);
    const lx = p % vol.sx;
    const surfA = maxLy * UNIT + vol.top[base + p];
    const entryA = maxLy * UNIT + vol.entry[base + p];

    for (const [dx, dz] of NEIGHBORS_8) {
      const nx = lx + dx;
      const nz = lz + dz;
      if (nx < 0 || nx >= vol.sx || nz < 0 || nz >= vol.sz) continue;
      const np = nz * vol.sx + nx;
      if (!present[np] || visited[np]) continue;
      const surfB = maxLy * UNIT + vol.top[base + np];
      const entryB = maxLy * UNIT + vol.entry[base + np];
      if (entryB - surfA > MAX_STEP_UP || entryA - surfB > MAX_STEP_UP) continue;
      if (dx !== 0 && dz !== 0) {
        const minSurf = surfA < surfB ? surfA : surfB;
        const c1 = base + lz * vol.sx + nx;
        const c2 = base + nz * vol.sx + lx;
        if ((vol.flags[c1] & F_PASSABLE) === 0 && maxLy * UNIT + vol.top[c1] > minSurf) continue;
        if ((vol.flags[c2] & F_PASSABLE) === 0 && maxLy * UNIT + vol.top[c2] > minSurf) continue;
      }
      visited[np] = 1;
      queue[tail++] = np;
    }
  }

  return tail === cells.length;
}

// Bridge graph:
// Nodes 0 .. numBaseNodes - 1: SCC supernodes (real SCCs 0..wg.numSCCs-1 + synthetic terminals), cost 0
// Nodes numBaseNodes .. totalNodes - 1: candidate air positions p = (lx, ly, lz), cost 1
interface BridgeGraph {
  numBaseNodes: number;
  totalNodes: number;
  tempCellOf: Int32Array;
  tempNodeAt: Int32Array;
  tempHasSupport: Uint8Array;
  tempYOf: Int32Array;
  forbiddenCells: Uint8Array | null;
  wg: WalkGraph;
  vol: Volume;
  maxLy: number;
  syntheticCells: Map<number, number[]>;
}

function buildBridgeGraph(
  vol: Volume,
  maxLy: number,
  wg: WalkGraph,
  syntheticCells: Map<number, number[]>,
  forbiddenCells: Uint8Array | null = null,
): BridgeGraph {
  const numBaseNodes = wg.numSCCs + syntheticCells.size;
  const activeVol = (maxLy + 1) * vol.layerStride;
  const tempNodeAt = new Int32Array(activeVol).fill(-1);
  const tempCells: number[] = [];
  const tempSupports: number[] = [];
  const tempYs: number[] = [];

  for (let ly = 0; ly <= maxLy; ly++) {
    const baseY = ly * vol.layerStride;
    for (let lz = 0; lz < vol.sz; lz++) {
      const baseZ = baseY + lz * vol.sx;
      for (let lx = 0; lx < vol.sx; lx++) {
        const ci = baseZ + lx;
        if ((vol.flags[ci] & F_PRESENT) !== 0) continue;
        if (forbiddenCells && forbiddenCells[ci]) continue;
        const surf = ly * UNIT + UNIT;
        if (!columnClear(vol, lx, lz, surf, surf + PLAYER_HEIGHT, maxLy, ly)) continue;

        let supported = 0;
        for (const [dx, dy, dz] of NEIGHBORS_6) {
          if (hasSolidFace(vol, lx + dx, ly + dy, lz + dz, maxLy)) {
            supported = 1;
            break;
          }
        }
        tempNodeAt[ci] = numBaseNodes + tempCells.length;
        tempCells.push(ci);
        tempSupports.push(supported);
        tempYs.push(ly);
      }
    }
  }

  return {
    numBaseNodes,
    totalNodes: numBaseNodes + tempCells.length,
    tempCellOf: Int32Array.from(tempCells),
    tempNodeAt,
    tempHasSupport: Uint8Array.from(tempSupports),
    tempYOf: Int32Array.from(tempYs),
    forbiddenCells,
    wg,
    vol,
    maxLy,
    syntheticCells,
  };
}

// Iterate outgoing neighbors (v, weight, supportCell) of bridge node u, enforcing face-placeable
// bridges. supportCell >= 0 indicates a cost-2 mid-air step placing a support block underneath.
function forEachBridgeNeighbor(
  bg: BridgeGraph,
  u: number,
  visit: (v: number, w: number, supportCell: number) => void,
): void {
  const { vol, maxLy, wg, numBaseNodes, tempNodeAt, tempCellOf, tempHasSupport, forbiddenCells } = bg;

  if (u < wg.numSCCs) {
    const start = wg.sccNodeOffsets[u];
    const end = wg.sccNodeOffsets[u + 1];

    for (let pass = 0; pass < 2; pass++) {
      for (let i = start; i < end; i++) {
        const wn = wg.sccNodes[i];
        const lx = wg.nodeX[wn];
        const ly = wg.nodeY[wn];
        const lz = wg.nodeZ[wn];
        const surfW = wg.nodeSurf[wn];
        const entryW = wg.nodeEntry[wn];
        const kindW = wg.nodeKind[wn];
        const wci = ly * vol.layerStride + lz * vol.sx + lx;
        const wSolid = kindW === 0 && (vol.flags[wci] & F_SOLID_FACE) !== 0;

        const minNy = Math.max(0, Math.floor((surfW - MAX_STEP_UP - UNIT) / UNIT));
        const maxNy = Math.min(maxLy, Math.floor((surfW + MAX_STEP_UP - UNIT) / UNIT));

        for (let di = 0; di < NEIGHBORS_8.length; di++) {
          const isCardinal = di < 4;
          const [dx, dz] = NEIGHBORS_8[di];
          const nx = lx + dx;
          const nz = lz + dz;
          if (nx < 0 || nx >= vol.sx || nz < 0 || nz >= vol.sz) continue;

          for (let ny = minNy; ny <= maxNy; ny++) {
            const isFlatCardinal = isCardinal && ny === ly;
            if ((pass === 0) !== isFlatCardinal) continue;

            const nci = ny * vol.layerStride + nz * vol.sx + nx;
            const tn = tempNodeAt[nci];
            if (tn < 0) continue;

            const surfT = ny * UNIT + UNIT;
            if (!canWalkStep(vol, maxLy, lx, ly, lz, surfW, entryW, kindW, nx, ny, nz, surfT, surfT, 0, true)) {
              continue;
            }

            const is6Adj = isFlatCardinal && wSolid;
            if (is6Adj || tempHasSupport[tn - numBaseNodes]) {
              visit(tn, 1, -1);
            } else if (isCardinal && wSolid && ny === ly + 1) {
              const sCi = ly * vol.layerStride + nz * vol.sx + nx;
              if ((vol.flags[sCi] & F_PRESENT) === 0 && (!forbiddenCells || !forbiddenCells[sCi])) {
                visit(tn, 2, sCi);
              }
            } else if (isCardinal && wSolid && ny === ly - 1) {
              const sCi = (ly - 1) * vol.layerStride + lz * vol.sx + lx;
              if ((vol.flags[sCi] & F_PRESENT) === 0 && (!forbiddenCells || !forbiddenCells[sCi])) {
                visit(tn, 2, sCi);
              }
            }
          }
        }
      }
    }
    return;
  }

  if (u < numBaseNodes) {
    const cells = bg.syntheticCells.get(u);
    if (!cells) return;
    for (const ci of cells) {
      const rem = ci - maxLy * vol.layerStride;
      const lz = Math.floor(rem / vol.sx);
      const lx = rem % vol.sx;
      for (const [dx, dz] of CARDINAL_2D) {
        const nx = lx + dx;
        const nz = lz + dz;
        if (nx < 0 || nx >= vol.sx || nz < 0 || nz >= vol.sz) continue;
        for (let ny = maxLy; ny >= Math.max(0, maxLy - 1); ny--) {
          const tn = tempNodeAt[ny * vol.layerStride + nz * vol.sx + nx];
          if (tn >= 0 && tempHasSupport[tn - numBaseNodes]) visit(tn, 1, -1);
        }
      }
      if (maxLy > 0 && (vol.flags[ci] & F_PASSABLE) !== 0) {
        const tn = tempNodeAt[ci - vol.layerStride];
        if (tn >= 0 && tempHasSupport[tn - numBaseNodes]) visit(tn, 1, -1);
      }
    }
    return;
  }

  const ti = u - numBaseNodes;
  const ci = tempCellOf[ti];
  const ly = Math.floor(ci / vol.layerStride);
  const rem = ci - ly * vol.layerStride;
  const lz = Math.floor(rem / vol.sx);
  const lx = rem % vol.sx;
  const surfU = ly * UNIT + UNIT;

  const minNy = Math.max(0, Math.floor((surfU - MAX_STEP_UP - 120) / UNIT));
  const maxNy = Math.min(maxLy, Math.floor((surfU + MAX_STEP_UP) / UNIT));

  if (ly + 1 <= maxLy) {
    const cn = wg.climbAt[ci + vol.layerStride];
    if (cn >= 0) visit(wg.sccOf[cn], 0, -1);
  }

  for (const [dx, dz] of NEIGHBORS_8) {
    const nx = lx + dx;
    const nz = lz + dz;
    if (nx < 0 || nx >= vol.sx || nz < 0 || nz >= vol.sz) continue;
    for (let ny = minNy; ny <= maxNy; ny++) {
      const nci = ny * vol.layerStride + nz * vol.sx + nx;
      const sn = wg.standAt[nci];
      if (sn >= 0) {
        if (
          canWalkStep(vol, maxLy, lx, ly, lz, surfU, surfU, 0, nx, ny, nz, wg.nodeSurf[sn], wg.nodeEntry[sn], 0, true)
        ) {
          visit(wg.sccOf[sn], 0, -1);
        }
      }
      const cn = wg.climbAt[nci];
      if (cn >= 0) {
        if (
          canWalkStep(vol, maxLy, lx, ly, lz, surfU, surfU, 0, nx, ny, nz, wg.nodeSurf[cn], wg.nodeEntry[cn], 1, true)
        ) {
          visit(wg.sccOf[cn], 0, -1);
        }
      }
    }
  }

  if (bg.syntheticCells.size > 0 && (ly === maxLy || ly === maxLy - 1)) {
    for (const [synId, cells] of bg.syntheticCells) {
      for (const sci of cells) {
        const srem = sci - maxLy * vol.layerStride;
        const slz = Math.floor(srem / vol.sx);
        const slx = srem % vol.sx;
        const manh = Math.abs(slx - lx) + Math.abs(slz - lz);
        if (manh === 1 || (manh === 0 && ly === maxLy - 1 && (vol.flags[sci] & F_PASSABLE) !== 0)) {
          visit(synId, 0, -1);
        }
      }
    }
  }

  for (let pass = 0; pass < 2; pass++) {
    for (let di = 0; di < NEIGHBORS_8.length; di++) {
      const isCardinal = di < 4;
      const [dx, dz] = NEIGHBORS_8[di];
      const nx = lx + dx;
      const nz = lz + dz;
      if (nx < 0 || nx >= vol.sx || nz < 0 || nz >= vol.sz) continue;

      for (let ny = Math.max(0, ly - 1); ny <= Math.min(maxLy, ly + 1); ny++) {
        const isFlatCardinal = isCardinal && ny === ly;
        if ((pass === 0) !== isFlatCardinal) continue;

        const nci = ny * vol.layerStride + nz * vol.sx + nx;
        const tn = tempNodeAt[nci];
        if (tn < 0) continue;

        const surfV = ny * UNIT + UNIT;
        if (!canWalkStep(vol, maxLy, lx, ly, lz, surfU, surfU, 0, nx, ny, nz, surfV, surfV, 0, true)) {
          continue;
        }

        if (isFlatCardinal || tempHasSupport[tn - numBaseNodes]) {
          visit(tn, 1, -1);
        } else if (isCardinal && ny === ly + 1) {
          const sCi = ly * vol.layerStride + nz * vol.sx + nx;
          if ((vol.flags[sCi] & F_PRESENT) === 0 && (!forbiddenCells || !forbiddenCells[sCi])) {
            visit(tn, 2, sCi);
          }
        } else if (isCardinal && ny === ly - 1) {
          const sCi = (ly - 1) * vol.layerStride + lz * vol.sx + lx;
          if ((vol.flags[sCi] & F_PRESENT) === 0 && (!forbiddenCells || !forbiddenCells[sCi])) {
            visit(tn, 2, sCi);
          }
        }
      }
    }
  }
}

const INF = 0x3fffffff;

function runDialBfs(
  bg: BridgeGraph,
  sources: number[],
  zeroCostCells?: Uint8Array,
  stopTarget?: number,
): { dist: Int32Array; prev: Int32Array; prevSup: Int32Array } {
  const n = bg.totalNodes;
  const dist = new Int32Array(n).fill(INF);
  const prev = new Int32Array(n).fill(-1);
  const prevSup = new Int32Array(n).fill(-1);

  const buckets: number[][] = [[]];
  const push = (d: number, v: number) => {
    while (buckets.length <= d) buckets.push([]);
    buckets[d].push(v);
  };

  for (const s of sources) {
    if (dist[s] > 0) {
      dist[s] = 0;
      buckets[0].push(s);
    }
  }

  for (let d = 0; d < buckets.length; d++) {
    const bucket = buckets[d];
    if (!bucket || bucket.length === 0) continue;
    for (let i = 0; i < bucket.length; i++) {
      const u = bucket[i];
      if (dist[u] !== d) continue;
      if (stopTarget !== undefined && u === stopTarget) {
        return { dist, prev, prevSup };
      }

      forEachBridgeNeighbor(bg, u, (v, rawW, supCell) => {
        let w = rawW;
        if (zeroCostCells && v >= bg.numBaseNodes) {
          const vCell = bg.tempCellOf[v - bg.numBaseNodes];
          if (rawW === 1) {
            if (zeroCostCells[vCell]) w = 0;
          } else if (rawW === 2) {
            w = (zeroCostCells[vCell] ? 0 : 1) + (supCell >= 0 && zeroCostCells[supCell] ? 0 : 1);
          }
        }
        const nd = d + w;
        if (nd < dist[v]) {
          dist[v] = nd;
          prev[v] = u;
          prevSup[v] = supCell;
          push(nd, v);
        }
      });
    }
  }

  return { dist, prev, prevSup };
}

function runMultiInitBfs(
  bg: BridgeGraph,
  dist: Int32Array,
  prev: Int32Array,
  prevSup: Int32Array,
  splitMask?: Int32Array,
): void {
  const n = bg.totalNodes;
  let minInit = INF;
  for (let i = 0; i < n; i++) {
    if (dist[i] < minInit) minInit = dist[i];
  }
  if (minInit === INF) return;

  const buckets: number[][] = [];
  const pushBucket = (d: number, v: number) => {
    while (buckets.length <= d) buckets.push([]);
    buckets[d].push(v);
  };

  for (let i = 0; i < n; i++) {
    if (dist[i] < INF) pushBucket(dist[i], i);
  }

  for (let d = minInit; d < buckets.length; d++) {
    const b = buckets[d];
    if (!b) continue;
    for (let idx = 0; idx < b.length; idx++) {
      const u = b[idx];
      if (dist[u] !== d) continue;
      forEachBridgeNeighbor(bg, u, (v, w, supCell) => {
        const nd = d + w;
        if (nd < dist[v]) {
          dist[v] = nd;
          prev[v] = u;
          prevSup[v] = supCell;
          if (splitMask) splitMask[v] = 0;
          pushBucket(nd, v);
        }
      });
    }
  }
}

function collectPathCells(
  bg: BridgeGraph,
  prev: Int32Array,
  prevSup: Int32Array,
  target: number,
  out: Set<number>,
): void {
  let cur = target;
  while (cur !== -1) {
    if (cur >= bg.numBaseNodes) {
      out.add(bg.tempCellOf[cur - bg.numBaseNodes]);
    }
    const sup = prevSup[cur];
    if (sup >= 0) out.add(sup);
    cur = prev[cur];
  }
}

function solveMinBridgeCells(bg: BridgeGraph, terminals: number[]): Set<number> | null {
  const k = terminals.length;
  if (k <= 1) return new Set();

  if (k === 2) {
    const { dist, prev, prevSup } = runDialBfs(bg, [terminals[0]], undefined, terminals[1]);
    if (dist[terminals[1]] >= INF) return null;
    const out = new Set<number>();
    collectPathCells(bg, prev, prevSup, terminals[1], out);
    return out;
  }

  if (k === 3) {
    const r0 = runDialBfs(bg, [terminals[0]]);
    const r1 = runDialBfs(bg, [terminals[1]]);
    const r2 = runDialBfs(bg, [terminals[2]]);

    let bestV = -1;
    let bestCost = INF;
    let bestTie = -1;

    for (let v = 0; v < bg.totalNodes; v++) {
      const d0 = r0.dist[v];
      const d1 = r1.dist[v];
      const d2 = r2.dist[v];
      if (d0 >= INF || d1 >= INF || d2 >= INF) continue;
      const wv = v >= bg.numBaseNodes ? 1 : 0;
      const cost = d0 + d1 + d2 - 2 * wv;
      const tie = v < bg.numBaseNodes ? 1000000 : bg.tempYOf[v - bg.numBaseNodes];
      if (cost < bestCost || (cost === bestCost && tie > bestTie)) {
        bestCost = cost;
        bestV = v;
        bestTie = tie;
      }
    }

    if (bestV === -1) return null;
    const out = new Set<number>();
    collectPathCells(bg, r0.prev, r0.prevSup, bestV, out);
    collectPathCells(bg, r1.prev, r1.prevSup, bestV, out);
    collectPathCells(bg, r2.prev, r2.prevSup, bestV, out);
    return out;
  }

  const n = bg.totalNodes;
  if (k <= 6 && (1 << k) * n <= 1_500_000) {
    const fullMask = (1 << k) - 1;
    const dp: Int32Array[] = new Array(1 << k);
    const prevArr: Int32Array[] = new Array(1 << k);
    const prevSupArr: Int32Array[] = new Array(1 << k);
    const splitArr: Int32Array[] = new Array(1 << k);

    for (let i = 0; i < k; i++) {
      const mask = 1 << i;
      const res = runDialBfs(bg, [terminals[i]]);
      dp[mask] = res.dist;
      prevArr[mask] = res.prev;
      prevSupArr[mask] = res.prevSup;
      splitArr[mask] = new Int32Array(n);
    }

    for (let mask = 1; mask <= fullMask; mask++) {
      if ((mask & (mask - 1)) === 0) continue;
      const dist = new Int32Array(n).fill(INF);
      const prev = new Int32Array(n).fill(-1);
      const prevSup = new Int32Array(n).fill(-1);
      const split = new Int32Array(n);

      for (let sub = (mask - 1) & mask; sub > 0; sub = (sub - 1) & mask) {
        const comp = mask ^ sub;
        if (sub > comp) continue;
        const dSub = dp[sub];
        const dComp = dp[comp];
        for (let v = 0; v < n; v++) {
          const a = dSub[v];
          const b = dComp[v];
          if (a >= INF || b >= INF) continue;
          const wv = v >= bg.numBaseNodes ? 1 : 0;
          const cand = a + b - wv;
          if (cand < dist[v]) {
            dist[v] = cand;
            split[v] = sub;
            prev[v] = -1;
            prevSup[v] = -1;
          }
        }
      }

      if (mask < fullMask) {
        runMultiInitBfs(bg, dist, prev, prevSup, split);
      }
      dp[mask] = dist;
      prevArr[mask] = prev;
      prevSupArr[mask] = prevSup;
      splitArr[mask] = split;
    }

    let bestV = -1;
    let bestCost = INF;
    let bestTie = -1;
    const finalDist = dp[fullMask];
    for (let v = 0; v < n; v++) {
      const c = finalDist[v];
      if (c >= INF) continue;
      const tie = v < bg.numBaseNodes ? 1000000 : bg.tempYOf[v - bg.numBaseNodes];
      if (c < bestCost || (c === bestCost && tie > bestTie)) {
        bestCost = c;
        bestV = v;
        bestTie = tie;
      }
    }

    if (bestV === -1) return null;

    const out = new Set<number>();
    const visited = new Set<string>();
    const stack: [number, number][] = [[fullMask, bestV]];
    while (stack.length > 0) {
      const [m, v] = stack.pop()!;
      const key = `${m}:${v}`;
      if (visited.has(key)) continue;
      visited.add(key);
      if (v >= bg.numBaseNodes) out.add(bg.tempCellOf[v - bg.numBaseNodes]);
      const sub = splitArr[m][v];
      if (sub > 0) {
        stack.push([sub, v]);
        stack.push([m ^ sub, v]);
      } else {
        const sup = prevSupArr[m][v];
        if (sup >= 0) out.add(sup);
        const p = prevArr[m][v];
        if (p >= 0) stack.push([m, p]);
      }
    }
    return out;
  }

  // Fallback for large k or very large grids: iterative Steiner Prim
  const connected = new Set<number>([terminals[0]]);
  const remaining = new Set<number>(terminals.slice(1));
  const chosenCells = new Set<number>();
  const chosenNodes = new Set<number>();
  const zeroCostCells = new Uint8Array((bg.maxLy + 1) * bg.vol.layerStride);

  while (remaining.size > 0) {
    const sources = [...connected, ...chosenNodes];
    const { dist, prev, prevSup } = runDialBfs(bg, sources, zeroCostCells);

    let bestT = -1;
    let bestD = INF;
    for (const t of remaining) {
      if (dist[t] < bestD) {
        bestD = dist[t];
        bestT = t;
      }
    }
    if (bestT === -1) return null;

    let cur = bestT;
    while (cur !== -1) {
      if (cur >= bg.numBaseNodes) {
        const cell = bg.tempCellOf[cur - bg.numBaseNodes];
        chosenCells.add(cell);
        chosenNodes.add(cur);
        zeroCostCells[cell] = 1;
      }
      const sup = prevSup[cur];
      if (sup >= 0) {
        chosenCells.add(sup);
        zeroCostCells[sup] = 1;
      }
      cur = prev[cur];
    }
    connected.add(bestT);
    remaining.delete(bestT);
  }

  return chosenCells;
}

function isBridgeFaceSupported(vol: Volume, maxLy: number, cells: Set<number>): boolean {
  if (cells.size === 0) return true;
  const visited = new Set<number>();
  const queue: number[] = [];

  for (const ci of cells) {
    const ly = Math.floor(ci / vol.layerStride);
    const rem = ci - ly * vol.layerStride;
    const lz = Math.floor(rem / vol.sx);
    const lx = rem % vol.sx;
    for (const [dx, dy, dz] of NEIGHBORS_6) {
      if (hasSolidFace(vol, lx + dx, ly + dy, lz + dz, maxLy)) {
        visited.add(ci);
        queue.push(ci);
        break;
      }
    }
  }

  for (let head = 0; head < queue.length; head++) {
    const ci = queue[head];
    const ly = Math.floor(ci / vol.layerStride);
    const rem = ci - ly * vol.layerStride;
    const lz = Math.floor(rem / vol.sx);
    const lx = rem % vol.sx;
    for (const [dx, dy, dz] of NEIGHBORS_6) {
      const nx = lx + dx;
      const ny = ly + dy;
      const nz = lz + dz;
      if (nx < 0 || nx >= vol.sx || ny < 0 || ny > maxLy || nz < 0 || nz >= vol.sz) continue;
      const nci = ny * vol.layerStride + nz * vol.sx + nx;
      if (cells.has(nci) && !visited.has(nci)) {
        visited.add(nci);
        queue.push(nci);
      }
    }
  }

  return visited.size === cells.size;
}

function cellsToCoords(vol: Volume, cells: Iterable<number>): Pos3[] {
  const coords: Pos3[] = [];
  for (const ci of cells) {
    const ly = Math.floor(ci / vol.layerStride);
    const rem = ci - ly * vol.layerStride;
    const lz = Math.floor(rem / vol.sx);
    const lx = rem % vol.sx;
    coords.push([lx + vol.ox, ly + vol.oy, lz + vol.oz]);
  }
  coords.sort((a, b) => a[1] - b[1] || a[2] - b[2] || a[0] - b[0]);
  return coords;
}

function verifyBridges(vol: Volume, maxLy: number, cells: Set<number>): boolean {
  if (!isBridgeFaceSupported(vol, maxLy, cells)) return false;

  const saved: { ci: number; top: number; bot: number; entry: number; flags: number }[] = [];
  try {
    for (const ci of cells) {
      saved.push({ ci, top: vol.top[ci], bot: vol.bot[ci], entry: vol.entry[ci], flags: vol.flags[ci] });
      vol.top[ci] = UNIT;
      vol.bot[ci] = 0;
      vol.entry[ci] = UNIT;
      vol.flags[ci] = F_PRESENT | F_SOLID_FACE;
    }
    const checkWg = buildWalkGraphAndSCCs(vol, maxLy);
    const checkGrouped = groupLayerBlocks(vol, maxLy, checkWg);
    return checkGrouped.groups.length <= 1;
  } finally {
    for (let i = saved.length - 1; i >= 0; i--) {
      const s = saved[i];
      vol.top[s.ci] = s.top;
      vol.bot[s.ci] = s.bot;
      vol.entry[s.ci] = s.entry;
      vol.flags[s.ci] = s.flags;
    }
  }
}

function pruneRedundantCells(vol: Volume, maxLy: number, cells: Set<number>): Set<number> {
  if (cells.size <= 1 || cells.size > 48) return cells;
  const list = [...cells];
  const current = new Set(list);
  for (let i = list.length - 1; i >= 0; i--) {
    const ci = list[i];
    current.delete(ci);
    if (!verifyBridges(vol, maxLy, current)) {
      current.add(ci);
    }
  }
  return current;
}

function solveAndVerifyBridges(
  vol: Volume,
  maxLy: number,
  wg: WalkGraph,
  grouped: GroupedLayer,
): { bridges: Pos3[]; unreachable: boolean } {
  const activeVol = (maxLy + 1) * vol.layerStride;
  let forbidden: Uint8Array | null = null;
  let initialCells: Set<number> | null = null;

  for (let attempt = 0; attempt < 5; attempt++) {
    const bg = buildBridgeGraph(vol, maxLy, wg, grouped.syntheticCells, forbidden);
    const candidate = solveMinBridgeCells(bg, grouped.groupSCCs);
    if (!candidate) break;
    if (attempt === 0) initialCells = candidate;

    if (verifyBridges(vol, maxLy, candidate)) {
      const pruned = pruneRedundantCells(vol, maxLy, candidate);
      return { bridges: cellsToCoords(vol, pruned), unreachable: false };
    }

    // Headroom conflict retry: forbid bridge blocks sitting 1..2 blocks directly above a standable cell or bridge cell
    if (!forbidden) forbidden = new Uint8Array(activeVol);
    let addedForbid = false;
    for (const ci of candidate) {
      const ly = Math.floor(ci / vol.layerStride);
      const below1 = ly >= 1 ? ci - vol.layerStride : -1;
      const below2 = ly >= 2 ? ci - 2 * vol.layerStride : -1;
      const blocksOtherBridge = (below1 >= 0 && candidate.has(below1)) || (below2 >= 0 && candidate.has(below2));
      const blocksExistingStand =
        (below1 >= 0 && wg.standAt[below1] >= 0) || (below2 >= 0 && wg.standAt[below2] >= 0);
      if (blocksOtherBridge || blocksExistingStand) {
        forbidden[ci] = 1;
        addedForbid = true;
      }
    }
    if (!addedForbid) break;
  }

  // Fallback: greedily augment initialCells if conflict retry could not avoid interference
  if (initialCells) {
    const allCells = new Set(initialCells);
    const saved: { ci: number; top: number; bot: number; entry: number; flags: number }[] = [];
    const applyTemp = (ci: number) => {
      saved.push({ ci, top: vol.top[ci], bot: vol.bot[ci], entry: vol.entry[ci], flags: vol.flags[ci] });
      vol.top[ci] = UNIT;
      vol.bot[ci] = 0;
      vol.entry[ci] = UNIT;
      vol.flags[ci] = F_PRESENT | F_SOLID_FACE;
    };
    const restore = () => {
      for (let i = saved.length - 1; i >= 0; i--) {
        const s = saved[i];
        vol.top[s.ci] = s.top;
        vol.bot[s.ci] = s.bot;
        vol.entry[s.ci] = s.entry;
        vol.flags[s.ci] = s.flags;
      }
    };

    try {
      for (const ci of allCells) applyTemp(ci);
      for (let attempt = 0; attempt < 3; attempt++) {
        const checkWg = buildWalkGraphAndSCCs(vol, maxLy);
        const checkGrouped = groupLayerBlocks(vol, maxLy, checkWg);
        if (checkGrouped.groups.length <= 1) {
          restore();
          saved.length = 0;
          if (isBridgeFaceSupported(vol, maxLy, allCells)) {
            const pruned = pruneRedundantCells(vol, maxLy, allCells);
            return { bridges: cellsToCoords(vol, pruned), unreachable: false };
          }
          break;
        }
        const nextBg = buildBridgeGraph(vol, maxLy, checkWg, checkGrouped.syntheticCells);
        const extra = solveMinBridgeCells(nextBg, checkGrouped.groupSCCs);
        if (!extra || extra.size === 0) break;
        for (const ci of extra) {
          if (!allCells.has(ci)) {
            allCells.add(ci);
            applyTemp(ci);
          }
        }
      }
    } finally {
      restore();
    }
    return { bridges: cellsToCoords(vol, initialCells), unreachable: true };
  }

  return { bridges: [], unreachable: true };
}

function checkSingleLayer(vol: Volume, maxLy: number): LayerCheckResult {
  const worldY = maxLy + vol.oy;
  const cells = vol.layerCells[maxLy];
  if (cells.length === 0) {
    return { y: worldY, blockCount: 0, connected: true, groups: [], bridges: [] };
  }

  if (isTriviallySelfConnected(vol, maxLy)) {
    let minX = Infinity;
    let minZ = Infinity;
    let maxX = -Infinity;
    let maxZ = -Infinity;
    const blocks: Pos3[] = [];
    for (const ci of cells) {
      const rem = ci - maxLy * vol.layerStride;
      const lz = Math.floor(rem / vol.sx);
      const lx = rem % vol.sx;
      const wx = lx + vol.ox;
      const wz = lz + vol.oz;
      blocks.push([wx, worldY, wz]);
      if (wx < minX) minX = wx;
      if (wz < minZ) minZ = wz;
      if (wx > maxX) maxX = wx;
      if (wz > maxZ) maxZ = wz;
    }
    blocks.sort((a, b) => a[2] - b[2] || a[0] - b[0]);
    return {
      y: worldY,
      blockCount: blocks.length,
      connected: true,
      groups: [
        {
          id: 1,
          blockCount: blocks.length,
          bounds: { minX, minY: worldY, minZ, maxX, maxY: worldY, maxZ },
          sample: blocks[0],
          blocks,
        },
      ],
      bridges: [],
    };
  }

  const wg = buildWalkGraphAndSCCs(vol, maxLy);
  const grouped = groupLayerBlocks(vol, maxLy, wg);
  if (grouped.groups.length <= 1) {
    return {
      y: worldY,
      blockCount: cells.length,
      connected: true,
      groups: grouped.groups,
      bridges: [],
    };
  }

  const { bridges, unreachable } = solveAndVerifyBridges(vol, maxLy, wg, grouped);
  return {
    y: worldY,
    blockCount: cells.length,
    connected: false,
    groups: grouped.groups,
    bridges,
    ...(unreachable ? { unreachable: true } : {}),
  };
}

export function checkLayers(grid: VoxelGrid, options?: CheckLayersOptions): LayersReport {
  const bounds = grid.bounds();
  if (!bounds) {
    return { ok: true, bounds: null, totalLayers: 0, disconnectedLayers: 0, totalBridges: 0, layers: [] };
  }

  const ground = options?.ground === true;
  const vol = buildVolume(grid, bounds, ground);
  const startLy = ground ? 1 : 0;
  const numLayers = vol.layerCells.length;
  const layers: LayerCheckResult[] = [];

  if (options?.y !== undefined) {
    const ly = options.y - vol.oy;
    if (ly >= startLy && ly < numLayers) {
      layers.push(checkSingleLayer(vol, ly));
    } else {
      layers.push({ y: options.y, blockCount: 0, connected: true, groups: [], bridges: [] });
    }
  } else {
    for (let ly = startLy; ly < numLayers; ly++) {
      if (vol.layerCells[ly].length === 0) continue;
      layers.push(checkSingleLayer(vol, ly));
    }
  }

  let disconnectedLayers = 0;
  let totalBridges = 0;
  for (const layer of layers) {
    if (!layer.connected) {
      disconnectedLayers++;
      totalBridges += layer.bridges.length;
    }
  }

  return {
    ok: disconnectedLayers === 0,
    bounds,
    totalLayers: layers.length,
    disconnectedLayers,
    totalBridges,
    layers,
  };
}

function fmtPos(p: Pos3): string {
  return `(${p[0]}, ${p[1]}, ${p[2]})`;
}

export function formatLayersReport(
  report: LayersReport,
  label: string,
  meta?: { mode?: string; blockCount?: number; showAll?: boolean },
): string {
  if (!report.bounds || report.totalLayers === 0) {
    return `Layer check: ${label} (empty)`;
  }

  const metaParts: string[] = [];
  if (meta?.mode) metaParts.push(meta.mode);
  if (meta?.blockCount !== undefined) metaParts.push(`${meta.blockCount} blocks`);
  metaParts.push(`y=${report.bounds.minY}..${report.bounds.maxY}`);

  const lines: string[] = [`Layer check: ${label} (${metaParts.join(", ")})`];
  if (report.disconnectedLayers === 0) {
    lines.push(`All ${report.totalLayers} layer(s) walkable (0 temporary bridge blocks needed)`);
  } else {
    lines.push(
      `${report.disconnectedLayers} of ${report.totalLayers} layer(s) disconnected (${report.totalBridges} temporary bridge block(s) total)`,
    );
  }

  for (const layer of report.layers) {
    if (layer.connected) {
      if (meta?.showAll) {
        lines.push(`  y=${layer.y}: ok (${layer.groups.length} group, ${layer.blockCount} blocks)`);
      }
      continue;
    }

    lines.push("");
    const bridgeLabel = layer.unreachable
      ? "no bridge within y<=layer"
      : `${layer.bridges.length} bridge block(s)`;
    lines.push(`  y=${layer.y}: ${layer.groups.length} groups, ${bridgeLabel}`);
    for (const g of layer.groups) {
      const b = g.bounds;
      if (g.blockCount === 1) {
        lines.push(`    group ${g.id}: 1 block at ${fmtPos(g.sample)}`);
      } else {
        lines.push(
          `    group ${g.id}: ${g.blockCount} blocks [${b.minX},${b.minZ}]..[${b.maxX},${b.maxZ}] (sample ${fmtPos(g.sample)})`,
        );
      }
    }
    if (layer.bridges.length > 0) {
      lines.push(`    bridges: ${layer.bridges.map(fmtPos).join(", ")}`);
    }
  }

  return lines.join("\n");
}
