import { part, type PartBuilder, type Pos3, type WeightedPalette } from "/Volumes/The Vault/mcai-bench/repo/src/index.ts";
import type { Direction } from "/Volumes/The Vault/mcai-bench/repo/src/voxel.ts";

// ---------------------------------------------------------------------------
// Palettes (weathered medieval stonework, dark deepslate roofs, warm timbers)
// ---------------------------------------------------------------------------
const WALL_PALETTE: WeightedPalette = {
  stone_bricks: 14,
  cracked_stone_bricks: 3,
  mossy_stone_bricks: 2,
  stone: 3,
  andesite: 2,
};

const BASE_PALETTE: WeightedPalette = {
  cobblestone: 6,
  mossy_cobblestone: 3,
  stone_bricks: 6,
  cobbled_deepslate: 4,
  andesite: 3,
};

const DUNGEON_PALETTE: WeightedPalette = {
  deepslate_bricks: 10,
  cracked_deepslate_bricks: 4,
  cobbled_deepslate: 4,
  mossy_stone_bricks: 2,
};

const ROOF_PALETTE: WeightedPalette = {
  deepslate_tiles: 12,
  cracked_deepslate_tiles: 3,
  deepslate_bricks: 3,
};

const COURTYARD_PALETTE: WeightedPalette = {
  cobblestone: 8,
  gravel: 5,
  andesite: 4,
  stone_bricks: 3,
  mossy_cobblestone: 2,
};

const PATH_PALETTE: WeightedPalette = {
  stone_bricks: 7,
  polished_andesite: 5,
  cobblestone: 3,
  mossy_stone_bricks: 1,
};

const GRASS_PALETTE: WeightedPalette = {
  grass_block: 14,
  moss_block: 3,
  coarse_dirt: 2,
};

// ---------------------------------------------------------------------------
// Geometry & Furniture Helpers
// ---------------------------------------------------------------------------
function dirVec(d: Direction): [number, number] {
  if (d === "north") return [0, -1];
  if (d === "south") return [0, 1];
  if (d === "east") return [1, 0];
  return [-1, 0];
}

function placeBed(b: PartBuilder, footPos: Pos3, facing: Direction, color: string) {
  const [x, y, z] = footPos;
  const [dx, dz] = dirVec(facing);
  b.set([x, y, z], `${color}_bed`, { facing, part: "foot" }, { overwrite: true });
  b.set([x + dx, y, z + dz], `${color}_bed`, { facing, part: "head" }, { overwrite: true });
}

function placeChandelier(b: PartBuilder, cx: number, ceilingY: number, cz: number, chainLen: number) {
  for (let i = 1; i <= chainLen; i++) {
    b.set([cx, ceilingY - i, cz], "iron_chain", { axis: "y" }, { overwrite: true });
  }
  const hubY = ceilingY - chainLen - 1;
  b.set([cx, hubY, cz], "dark_oak_fence", undefined, { overwrite: true });
  b.set([cx, hubY - 1, cz], "lantern", { hanging: "true" }, { overwrite: true });
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    b.set([cx + dx, hubY, cz + dz], "dark_oak_fence", undefined, { overwrite: true });
    b.set([cx + dx, hubY + 1, cz + dz], "lantern", { hanging: "false" }, { overwrite: true });
  }
}

function placeSmallChandelier(b: PartBuilder, cx: number, ceilingY: number, cz: number, chainLen: number) {
  for (let i = 1; i <= chainLen; i++) {
    b.set([cx, ceilingY - i, cz], "iron_chain", { axis: "y" }, { overwrite: true });
  }
  b.set([cx, ceilingY - chainLen - 1, cz], "lantern", { hanging: "true" }, { overwrite: true });
}

function placeTree(b: PartBuilder, tx: number, baseY: number, tz: number, height: number, leafBlock = "oak_leaves") {
  for (let dy = 0; dy < height; dy++) {
    b.set([tx, baseY + dy, tz], "oak_log", { axis: "y" }, { overwrite: true });
  }
  const crownY = baseY + height - 1;
  for (let dy = -1; dy <= 2; dy++) {
    const r = dy === 2 ? 1 : dy === 1 ? 1.6 : 2.3;
    for (let dz = -2; dz <= 2; dz++) {
      for (let dx = -2; dx <= 2; dx++) {
        if (dx === 0 && dz === 0 && dy <= 0) continue;
        if (Math.hypot(dx, dz) <= r) {
          b.set([tx + dx, crownY + dy, tz + dz], leafBlock, { persistent: "true" }, { overwrite: false });
        }
      }
    }
  }
}

function placeLampPost(b: PartBuilder, x: number, baseY: number, z: number, height = 4) {
  b.set([x, baseY, z], "stone_brick_wall", undefined, { overwrite: true });
  for (let dy = 1; dy < height; dy++) {
    b.set([x, baseY + dy, z], "spruce_fence", undefined, { overwrite: true });
  }
  b.set([x, baseY + height, z], "lantern", { hanging: "false" }, { overwrite: true });
}

function placeCrenelLineX(
  b: PartBuilder,
  x1: number,
  x2: number,
  y: number,
  z: number,
  outDir: "north" | "south",
  torchEvery = 6,
) {
  const stepZ = outDir === "north" ? -1 : 1;
  const corbelFacing: Direction = outDir === "north" ? "south" : "north";
  for (let x = x1; x <= x2; x++) {
    // Corbel machicolation underneath
    if ((x - x1) % 2 === 0) {
      b.set([x, y - 1, z + stepZ], "stone_brick_stairs", { facing: corbelFacing, half: "top" }, { overwrite: true });
    }
    b.set([x, y, z], "stone_bricks", undefined, { overwrite: true });
    const idx = x - x1;
    if (idx % 2 === 0) {
      b.set([x, y + 1, z], "stone_bricks", undefined, { overwrite: true });
      b.set([x, y + 2, z], "stone_brick_slab", { type: "bottom" }, { overwrite: true });
      if (torchEvery > 0 && idx % torchEvery === 0 && idx > 0 && x < x2 - 1) {
        b.set([x, y + 2, z], "lantern", { hanging: "false" }, { overwrite: true });
      }
    } else {
      b.set([x, y + 1, z], "stone_brick_slab", { type: "bottom" }, { overwrite: true });
    }
  }
}

function placeCrenelLineZ(
  b: PartBuilder,
  z1: number,
  z2: number,
  y: number,
  x: number,
  outDir: "west" | "east",
  torchEvery = 6,
) {
  const stepX = outDir === "west" ? -1 : 1;
  const corbelFacing: Direction = outDir === "west" ? "east" : "west";
  for (let z = z1; z <= z2; z++) {
    if ((z - z1) % 2 === 0) {
      b.set([x + stepX, y - 1, z], "stone_brick_stairs", { facing: corbelFacing, half: "top" }, { overwrite: true });
    }
    b.set([x, y, z], "stone_bricks", undefined, { overwrite: true });
    const idx = z - z1;
    if (idx % 2 === 0) {
      b.set([x, y + 1, z], "stone_bricks", undefined, { overwrite: true });
      b.set([x, y + 2, z], "stone_brick_slab", { type: "bottom" }, { overwrite: true });
      if (torchEvery > 0 && idx % torchEvery === 0 && idx > 0 && z < z2 - 1) {
        b.set([x, y + 2, z], "lantern", { hanging: "false" }, { overwrite: true });
      }
    } else {
      b.set([x, y + 1, z], "stone_brick_slab", { type: "bottom" }, { overwrite: true });
    }
  }
}

// ---------------------------------------------------------------------------
// Round Corner Tower Builder (with interior levels, arrow slits & spiral stair)
// ---------------------------------------------------------------------------
function buildCornerTower(
  b: PartBuilder,
  cx: number,
  cz: number,
  radius: number,
  wallWalkY: number,
  deckY: number,
  spireHeight: number,
  doorDir: Direction,
  seed: number,
) {
  // Solid plinth from y=0..6
  b.cylinder([cx, 0, cz], radius + 0.4, 7, "cobblestone", {
    palette: BASE_PALETTE,
    seed,
    overwrite: true,
  });

  // Main hollow stone cylinder from y=7..deckY
  b.cylinder([cx, 7, cz], radius, deckY - 6, "stone_bricks", {
    hollow: true,
    wallThickness: 1.5,
    palette: WALL_PALETTE,
    seed: seed + 11,
    overwrite: true,
  });

  // Corbeled overhanging battlement crown at deckY..deckY+1
  b.cylinder([cx, deckY, cz], radius + 1, 1, "stone_bricks", {
    hollow: true,
    wallThickness: 1.5,
    overwrite: true,
  });
  b.cylinder([cx, deckY + 1, cz], radius + 1, 1, "stone_bricks", {
    hollow: true,
    wallThickness: 1.3,
    palette: WALL_PALETTE,
    seed: seed + 22,
    overwrite: true,
  });

  // Interior floor slabs (placed AFTER hollow cylinders so top deck is solid!)
  for (const fy of [6, wallWalkY - 1, deckY]) {
    b.cylinder([cx, fy, cz], radius - 0.3, 1, "spruce_planks", { overwrite: true });
  }

  // Alternating crenellations around crown perimeter
  const outerR = radius + 1 + 0.35;
  const innerR = radius + 1 - 1.2 + 0.35;
  for (let z = Math.floor(cz - outerR - 1); z <= Math.ceil(cz + outerR + 1); z++) {
    for (let x = Math.floor(cx - outerR - 1); x <= Math.ceil(cx + outerR + 1); x++) {
      const dist = Math.hypot(x - cx, z - cz);
      if (dist <= outerR && dist >= innerR) {
        const angle = Math.atan2(z - cz, x - cx);
        const bucket = Math.round(((angle + Math.PI) / (2 * Math.PI)) * 16);
        if (bucket % 2 === 0) {
          b.set([x, deckY + 2, z], "stone_bricks", undefined, { overwrite: true });
          b.set([x, deckY + 3, z], "stone_brick_slab", { type: "bottom" }, { overwrite: true });
        }
      }
    }
  }

  // Support pillars inside crown for conical roof (strictly resting on solid deckY floor)
  const pr = Math.floor(radius - 1);
  for (const [dx, dz] of [[pr, 0], [-pr, 0], [0, pr], [0, -pr]]) {
    for (let y = deckY + 1; y <= deckY + 3; y++) {
      b.set([cx + dx, y, cz + dz], "stripped_dark_oak_log", { axis: "y" }, { overwrite: true });
    }
  }

  // Steep conical deepslate roof spire (wallThickness=2.2 guarantees 6-connected layers!)
  b.cone([cx, deckY + 3, cz], radius + 0.8, spireHeight, "deepslate_tiles", {
    topRadius: 0.4,
    hollow: true,
    wallThickness: 2.2,
    palette: ROOF_PALETTE,
    seed: seed + 33,
    overwrite: true,
  });

  // Solid cap at top of spire so finial mast is 6-connected
  const tipY = deckY + 3 + spireHeight;
  b.set([cx, tipY - 1, cz], "deepslate_tiles", undefined, { overwrite: true });
  b.set([cx, tipY - 2, cz], "deepslate_tiles", undefined, { overwrite: true });
  b.set([cx, tipY, cz], "deepslate_tile_wall", undefined, { overwrite: true });
  b.set([cx, tipY + 1, cz], "iron_bars", undefined, { overwrite: true });
  b.set([cx, tipY + 2, cz], "iron_bars", undefined, { overwrite: true });
  b.set([cx, tipY + 3, cz], "gold_block", undefined, { overwrite: true });
  b.set([cx + 1, tipY + 1, cz], "red_wool", undefined, { overwrite: true });
  b.set([cx + 1, tipY + 2, cz], "red_wool", undefined, { overwrite: true });
  b.set([cx + 2, tipY + 2, cz], "yellow_wool", undefined, { overwrite: true });

  // Arrow slits on cardinal faces at mid-height (y=10..12 and y=18..20)
  for (const [dx, dz] of [[radius, 0], [-radius, 0], [0, radius], [0, -radius]]) {
    for (const sy of [10, 18]) {
      b.carve([cx + dx, sy, cz + dz]);
      b.carve([cx + dx, sy + 1, cz + dz]);
      b.set([cx + dx, sy, cz + dz], "iron_bars", undefined, { overwrite: true });
      b.set([cx + dx, sy + 1, cz + dz], "iron_bars", undefined, { overwrite: true });
    }
  }

  // Interior central stone column + ladder climbing all levels (clean, 100% walkable, zero headroom bugs)
  for (let y = 7; y <= deckY + 2; y++) {
    b.set([cx, y, cz], "chiseled_stone_bricks", undefined, { overwrite: true });
  }
  for (let y = 7; y <= deckY + 1; y++) {
    b.carve([cx, y, cz + 1]);
    b.set([cx, y, cz + 1], "ladder", { facing: "south" }, { overwrite: true });
  }
  b.carve([cx, deckY + 2, cz + 1]);

  // Lighting inside each tower chamber
  b.set([cx, 12, cz], "wall_torch", { facing: "north" }, { overwrite: false });
  b.set([cx - 1, 10, cz], "wall_torch", { facing: "west" }, { overwrite: true });
  b.set([cx + 1, 10, cz], "wall_torch", { facing: "east" }, { overwrite: true });
  b.set([cx - 1, 18, cz], "wall_torch", { facing: "west" }, { overwrite: true });
  b.set([cx + 1, 18, cz], "wall_torch", { facing: "east" }, { overwrite: true });
  b.set([cx, deckY + 1, cz - 1], "lantern", { hanging: "false" }, { overwrite: true });

  // Furnish lower watch room slightly (barrels & crate)
  b.set([cx - 2, 7, cz - 2], "barrel", { facing: "up" }, { overwrite: true });
  b.set([cx + 2, 7, cz - 2], "barrel", { facing: "up" }, { overwrite: true });

  // Ground-level courtyard entry doorway facing into bailey
  const [ddx, ddz] = dirVec(doorDir);
  const doorX = cx + ddx * Math.round(radius);
  const doorZ = cz + ddz * Math.round(radius);
  // Carve passage through thick curved wall
  for (let step = -2; step <= 2; step++) {
    const px = doorX + ddx * step;
    const pz = doorZ + ddz * step;
    b.carve([px, 7, pz]);
    b.carve([px, 8, pz]);
    b.carve([px, 9, pz]);
    b.set([px, 6, pz], "stone_bricks", undefined, { overwrite: true });
  }
  // Ensure solid outer jambs beside the door
  const [pxPerp, pzPerp] = ddx !== 0 ? [0, 1] : [1, 0];
  for (const s of [-1, 1]) {
    for (let y = 7; y <= 9; y++) {
      b.set([doorX + pxPerp * s, y, doorZ + pzPerp * s], "stone_bricks", undefined, { overwrite: true });
    }
  }
  b.set([doorX, 9, doorZ], "stone_bricks", undefined, { overwrite: true });
  b.door([doorX, 7, doorZ], "spruce_door", doorDir, { hinge: "left" });
}

// ---------------------------------------------------------------------------
// MAIN CASTLE BUILD
// ---------------------------------------------------------------------------
export default part("highstone_citadel", (b) => {
  // =========================================================================
  // 1. TERRAIN, FOUNDATION & MOAT (X: 0..76, Z: 0..78, Y: 0..6)
  // =========================================================================
  b.group("terrain_and_moat", (g) => {
    // Solid bedrock/stone base slab at y=0 across entire footprint (grounds everything)
    g.fill([0, 0, 0], [76, 0, 78], "deepslate", { overwrite: true });

    // Raised earthen castle mound from y=1..5 (leaving moat trench at Z=70..75, X=2..74)
    g.fill([0, 1, 0], [76, 5, 69], "stone", { overwrite: true });
    g.fill([0, 1, 76], [76, 5, 78], "dirt", { overwrite: true });
    g.fill([0, 1, 70], [1, 5, 75], "dirt", { overwrite: true });
    g.fill([75, 1, 70], [76, 5, 75], "dirt", { overwrite: true });

    // Outer grass skirt around the castle exterior (y=6)
    g.scatter([0, 6, 0], [76, 6, 78], GRASS_PALETTE, { seed: 101, overwrite: true });

    // Carve Moat trench along the south approach (X: 2..74, Z: 70..75)
    g.carveBox([2, 2, 70], [74, 6, 75]);
    g.fill([2, 1, 70], [74, 1, 75], "gravel", { overwrite: true });
    g.fill([2, 2, 70], [74, 4, 75], "water", { overwrite: true });
    // Stone retaining walls lining the moat banks
    g.scatter([2, 1, 69], [74, 6, 69], BASE_PALETTE, { seed: 102, overwrite: true });
    g.scatter([2, 1, 76], [74, 6, 76], BASE_PALETTE, { seed: 103, overwrite: true });
    g.scatter([1, 1, 70], [1, 6, 75], BASE_PALETTE, { seed: 104, overwrite: true });
    g.scatter([75, 1, 70], [75, 6, 75], BASE_PALETTE, { seed: 105, overwrite: true });

    // Courtyard interior paving at y=6 (inside curtain walls X: 11..65, Z: 11..62)
    g.scatter([11, 6, 11], [65, 6, 62], COURTYARD_PALETTE, { seed: 106, overwrite: true });

    // Courtyard decorative grassy garden beds framing the central avenue
    g.scatter([25, 6, 42], [32, 6, 55], GRASS_PALETTE, { seed: 107, overwrite: true });
    g.scatter([44, 6, 42], [51, 6, 55], GRASS_PALETTE, { seed: 108, overwrite: true });
    // Stone-brick kerbs edging the lawns
    g.fill([24, 6, 41], [33, 6, 56], "stone_bricks", { mode: "walls", overwrite: true });
    g.fill([43, 6, 41], [52, 6, 56], "stone_bricks", { mode: "walls", overwrite: true });

    // Central royal cobblestone/polished andesite avenue from Gatehouse to Keep
    g.scatter([35, 6, 37], [41, 6, 69], PATH_PALETTE, { seed: 109, overwrite: true });
    // Cross avenue connecting West Barracks/Armory and East Stables
    g.scatter([22, 6, 47], [54, 6, 49], PATH_PALETTE, { seed: 110, overwrite: true });
    // Southern outer approach road leading to the arched moat bridge
    g.scatter([35, 6, 76], [41, 6, 78], PATH_PALETTE, { seed: 111, overwrite: true });

    // Trees & shrubs outside the fortress corners for scale & framing
    placeTree(g, 3, 7, 3, 5, "spruce_leaves");
    placeTree(g, 73, 7, 3, 6, "spruce_leaves");
    placeTree(g, 2, 7, 36, 5, "oak_leaves");
    placeTree(g, 74, 7, 36, 5, "oak_leaves");
    placeTree(g, 4, 7, 77, 4, "oak_leaves");
    placeTree(g, 72, 7, 77, 5, "oak_leaves");
  });

  // =========================================================================
  // 2. CURTAIN WALLS & BATTLEMENTS (X: 8..68, Z: 8..65, Walk at Y=15)
  // =========================================================================
  b.group("curtain_walls", (g) => {
    // Base battered stone plinth (y=6..8) + weathered masonry walls (y=9..14)
    // North wall: X=10..66, Z=8..10
    g.scatter([10, 6, 8], [66, 8, 10], BASE_PALETTE, { seed: 201, overwrite: true });
    g.scatter([10, 9, 8], [66, 14, 10], WALL_PALETTE, { seed: 202, overwrite: true });
    // South wall West segment: X=10..30, Z=63..65
    g.scatter([10, 6, 63], [30, 8, 65], BASE_PALETTE, { seed: 203, overwrite: true });
    g.scatter([10, 9, 63], [30, 14, 65], WALL_PALETTE, { seed: 204, overwrite: true });
    // South wall East segment: X=46..66, Z=63..65
    g.scatter([46, 6, 63], [66, 8, 65], BASE_PALETTE, { seed: 205, overwrite: true });
    g.scatter([46, 9, 63], [66, 14, 65], WALL_PALETTE, { seed: 206, overwrite: true });
    // West wall: X=8..10, Z=10..64
    g.scatter([8, 6, 10], [10, 8, 64], BASE_PALETTE, { seed: 207, overwrite: true });
    g.scatter([8, 9, 10], [10, 14, 64], WALL_PALETTE, { seed: 208, overwrite: true });
    // East wall: X=66..68, Z=10..64
    g.scatter([66, 6, 10], [68, 8, 64], BASE_PALETTE, { seed: 209, overwrite: true });
    g.scatter([66, 9, 10], [68, 14, 64], WALL_PALETTE, { seed: 210, overwrite: true });

    // Smooth wall-walk paving at y=14 along the middle strip of every wall
    g.fill([11, 14, 9], [65, 14, 9], "polished_andesite", { overwrite: true });
    g.fill([11, 14, 64], [30, 14, 64], "polished_andesite", { overwrite: true });
    g.fill([46, 14, 64], [65, 14, 64], "polished_andesite", { overwrite: true });
    g.fill([9, 14, 11], [9, 14, 63], "polished_andesite", { overwrite: true });
    g.fill([67, 14, 11], [67, 14, 63], "polished_andesite", { overwrite: true });

    // Inner parapet safety wall (1 block high + slab) on courtyard side of wall-walk
    g.fill([15, 15, 10], [61, 15, 10], "stone_brick_wall", { overwrite: true });
    g.fill([16, 15, 63], [27, 15, 63], "stone_brick_wall", { overwrite: true });
    g.fill([49, 15, 63], [60, 15, 63], "stone_brick_wall", { overwrite: true });
    g.fill([10, 15, 17], [10, 15, 58], "stone_brick_wall", { overwrite: true });
    g.fill([66, 15, 17], [66, 15, 58], "stone_brick_wall", { overwrite: true });

    // Outer Crenellations & Corbel Machicolations
    placeCrenelLineX(g, 16, 60, 15, 8, "north", 8);
    placeCrenelLineX(g, 16, 27, 15, 65, "south", 6);
    placeCrenelLineX(g, 49, 60, 15, 65, "south", 6);
    placeCrenelLineZ(g, 18, 58, 15, 8, "west", 8);
    placeCrenelLineZ(g, 18, 58, 15, 68, "east", 8);

    // Exterior Buttress Pilasters & Royal Wall Banners along curtain walls
    for (let x = 20; x <= 56; x += 6) {
      g.fill([x, 6, 7], [x, 13, 7], "stone_bricks", { overwrite: true });
      g.set([x, 14, 7], "stone_brick_stairs", { facing: "south", half: "bottom" }, { overwrite: true });
      g.set([x, 12, 6], "red_wall_banner", { facing: "north" }, { overwrite: true });
    }
    for (const x of [20, 25, 51, 56]) {
      g.fill([x, 6, 66], [x, 13, 66], "stone_bricks", { overwrite: true });
      g.set([x, 14, 66], "stone_brick_stairs", { facing: "north", half: "bottom" }, { overwrite: true });
      g.set([x, 12, 67], "red_wall_banner", { facing: "south" }, { overwrite: true });
    }
    for (let z = 22; z <= 54; z += 8) {
      // West outer buttresses
      g.fill([7, 6, z], [7, 13, z], "stone_bricks", { overwrite: true });
      g.set([7, 14, z], "stone_brick_stairs", { facing: "east", half: "bottom" }, { overwrite: true });
      g.set([6, 12, z], "red_wall_banner", { facing: "west" }, { overwrite: true });
      // East outer buttresses
      g.fill([69, 6, z], [69, 13, z], "stone_bricks", { overwrite: true });
      g.set([69, 14, z], "stone_brick_stairs", { facing: "west", half: "bottom" }, { overwrite: true });
      g.set([70, 12, z], "red_wall_banner", { facing: "east" }, { overwrite: true });
    }

    // Exterior courtyard staircases up to the South Wall-Walk (so guards can reach battlements directly from courtyard)
    // West-side stairs along South curtain wall inside: X=21..28, Z=62 (rising east from X=21 Y=7 to X=28 Y=14)
    for (let i = 0; i < 8; i++) {
      const sx = 20 + i;
      const sy = 7 + i;
      g.fill([sx, 6, 62], [sx, sy - 1, 62], "stone_bricks", { overwrite: true });
      g.set([sx, sy, 62], "stone_brick_stairs", { facing: "east", half: "bottom" }, { overwrite: true });
      g.carveBox([sx, sy + 1, 62], [sx, sy + 3, 62]);
    }
    g.fill([28, 6, 62], [29, 14, 62], "stone_bricks", { overwrite: true });
    // Break inner wall-walk parapet at X=28..29, Z=63 so you step cleanly onto South wall-walk
    g.carveBox([28, 15, 63], [29, 17, 63]);
    g.set([28, 14, 63], "polished_andesite", undefined, { overwrite: true });
    g.set([29, 14, 63], "polished_andesite", undefined, { overwrite: true });
  });

  // =========================================================================
  // 3. FOUR ROUND CORNER TOWERS (SW, SE, NW, NE)
  // =========================================================================
  b.group("corner_towers", (g) => {
    // SW Tower: center (10, 64), radius 5.5, door faces east into courtyard
    buildCornerTower(g, 10, 64, 5.5, 15, 22, 11, "east", 301);
    // SE Tower: center (66, 64), radius 5.5, door faces west into courtyard
    buildCornerTower(g, 66, 64, 5.5, 15, 22, 11, "west", 302);
    // NW Tower: center (10, 10), radius 5.5, door faces south into alley
    buildCornerTower(g, 10, 10, 5.5, 15, 22, 11, "south", 303);
    // NE Tower: center (66, 10), radius 5.5, door faces south into alley
    buildCornerTower(g, 66, 10, 5.5, 15, 22, 11, "south", 304);

    // Open wall-walk archways connecting each corner tower directly to the curtain wall-walk at Y=15..17!
    // SW Tower (10, 64): north to West wall (X=9, Z=58..60) & east to South wall (X=14..16, Z=64)
    g.carveBox([9, 15, 57], [9, 17, 62]);
    g.fill([9, 14, 57], [9, 14, 62], "polished_andesite", { overwrite: true });
    g.carveBox([12, 15, 64], [17, 17, 64]);
    g.fill([12, 14, 64], [17, 14, 64], "polished_andesite", { overwrite: true });

    // SE Tower (66, 64): north to East wall & west to South wall
    g.carveBox([67, 15, 57], [67, 17, 62]);
    g.fill([67, 14, 57], [67, 14, 62], "polished_andesite", { overwrite: true });
    g.carveBox([59, 15, 64], [64, 17, 64]);
    g.fill([59, 14, 64], [64, 14, 64], "polished_andesite", { overwrite: true });

    // NW Tower (10, 10): south to West wall & east to North wall
    g.carveBox([9, 15, 12], [9, 17, 17]);
    g.fill([9, 14, 12], [9, 14, 17], "polished_andesite", { overwrite: true });
    g.carveBox([12, 15, 9], [17, 17, 9]);
    g.fill([12, 14, 9], [17, 14, 9], "polished_andesite", { overwrite: true });

    // NE Tower (66, 10): south to East wall & west to North wall
    g.carveBox([67, 15, 12], [67, 17, 17]);
    g.fill([67, 14, 12], [67, 14, 17], "polished_andesite", { overwrite: true });
    g.carveBox([59, 15, 9], [64, 17, 9]);
    g.fill([59, 14, 9], [64, 14, 9], "polished_andesite", { overwrite: true });
  });

  // =========================================================================
  // 4. GRAND TWIN-TURRET GATEHOUSE & ARCHED MOAT BRIDGE (X: 28..48, Z: 60..76)
  // =========================================================================
  b.group("gatehouse_and_bridge", (g) => {
    // Main Gatehouse masonry block: X=32..44, Z=61..68, Y=6..20
    g.scatter([32, 6, 61], [44, 8, 68], BASE_PALETTE, { seed: 401, overwrite: true });
    g.scatter([32, 9, 61], [44, 20, 68], WALL_PALETTE, { seed: 402, overwrite: true });

    // Twin flanking round barbican turrets at (31, 65) and (45, 65), radius 3.6
    for (const [tcx, seed] of [[31, 410], [45, 420]] as const) {
      g.cylinder([tcx, 0, 65], 3.8, 7, "cobblestone", { palette: BASE_PALETTE, seed, overwrite: true });
      g.cylinder([tcx, 7, 65], 3.6, 18, "stone_bricks", {
        hollow: true,
        wallThickness: 1.3,
        palette: WALL_PALETTE,
        seed: seed + 1,
        overwrite: true,
      });
      // Floors inside barbican turrets
      g.cylinder([tcx, 6, 65], 2.5, 1, "spruce_planks", { overwrite: true });
      g.cylinder([tcx, 14, 65], 2.5, 1, "spruce_planks", { overwrite: true });
      g.cylinder([tcx, 21, 65], 2.5, 1, "spruce_planks", { overwrite: true });
      // Overhanging crown
      g.cylinder([tcx, 22, 65], 4.2, 2, "stone_bricks", { hollow: true, wallThickness: 1.3, overwrite: true });
      // Conical deepslate spire (solid so narrow cone is 100% 6-connected)
      g.cone([tcx, 24, 65], 4.3, 9, "deepslate_tiles", {
        topRadius: 0.4,
        hollow: false,
        palette: ROOF_PALETTE,
        seed: seed + 2,
        overwrite: true,
      });
      g.set([tcx, 32, 65], "deepslate_tiles", undefined, { overwrite: true });
      g.set([tcx, 33, 65], "iron_bars", undefined, { overwrite: true });
      g.set([tcx, 34, 65], "gold_block", undefined, { overwrite: true });
      // Arrow slits facing south
      g.set([tcx, 10, 68], "iron_bars", undefined, { overwrite: true });
      g.set([tcx, 11, 68], "iron_bars", undefined, { overwrite: true });
      g.set([tcx, 17, 68], "iron_bars", undefined, { overwrite: true });
      g.set([tcx, 18, 68], "iron_bars", undefined, { overwrite: true });
      // Royal banners on turret front
      g.set([tcx, 15, 69], "red_wall_banner", { facing: "south" }, { overwrite: true });
      g.set([tcx, 14, 69], "yellow_wall_banner", { facing: "south" }, { overwrite: true });
    }

    // Carve vaulted Gate Passage: X=35..41, Y=7..12, Z=61..68
    g.carveBox([35, 7, 61], [41, 11, 68]);
    g.carveBox([36, 12, 61], [40, 12, 68]);
    // Paved roadway through gatehouse
    g.scatter([35, 6, 61], [41, 6, 68], PATH_PALETTE, { seed: 403, overwrite: true });

    // Sculpted outer & inner stone archways framing the gate passage (clean gothic arch, zero floating blocks)
    for (const az of [61, 68]) {
      g.fill([35, 7, az], [35, 12, az], "chiseled_stone_bricks", { overwrite: true });
      g.fill([41, 7, az], [41, 12, az], "chiseled_stone_bricks", { overwrite: true });
      g.set([36, 11, az], "stone_brick_stairs", { facing: "west", half: "top" }, { overwrite: true });
      g.set([40, 11, az], "stone_brick_stairs", { facing: "east", half: "top" }, { overwrite: true });
      g.set([36, 12, az], "chiseled_stone_bricks", undefined, { overwrite: true });
      g.set([40, 12, az], "chiseled_stone_bricks", undefined, { overwrite: true });
      g.set([37, 12, az], "stone_brick_stairs", { facing: "west", half: "top" }, { overwrite: true });
      g.set([39, 12, az], "stone_brick_stairs", { facing: "east", half: "top" }, { overwrite: true });
      g.set([38, 12, az], "stone_brick_slab", { type: "top" }, { overwrite: true });
    }

    // Raised Iron Bar Portcullis at Z=67 (iron bars at Y=10..11, leaving Y=7..9 clear for walk-through!)
    g.fill([36, 10, 67], [40, 11, 67], "iron_bars", { overwrite: true });
    g.set([37, 12, 67], "iron_chain", { axis: "y" }, { overwrite: true });
    g.set([39, 12, 67], "iron_chain", { axis: "y" }, { overwrite: true });

    // Heavy Gatehouse Double Doors at Z=63 with solid stone doorframe pillars (X=35..36 and X=39..41)
    g.fill([35, 7, 63], [36, 11, 63], "stone_bricks", { overwrite: true });
    g.fill([39, 7, 63], [41, 11, 63], "stone_bricks", { overwrite: true });
    g.fill([37, 9, 63], [38, 11, 63], "stone_bricks", { overwrite: true });
    g.doubleDoor([37, 7, 63], "dark_oak_door", "south", { carvePassage: true });
    // Gatehouse passage lanterns
    g.set([35, 10, 65], "wall_torch", { facing: "east" }, { overwrite: true });
    g.set([41, 10, 65], "wall_torch", { facing: "west" }, { overwrite: true });
    g.set([38, 12, 64], "lantern", { hanging: "true" }, { overwrite: true });

    // Gatehouse Portcullis Winch Room (Y=14 floor, Y=15..19 interior, Y=20 roof)
    g.carveBox([34, 15, 62], [42, 19, 67]);
    g.fill([34, 14, 62], [42, 14, 67], "spruce_planks", { overwrite: true });
    g.fill([33, 20, 61], [43, 20, 68], "stone_bricks", { overwrite: true });
    g.markInterior([34, 15, 62], [42, 19, 67]);

    // Connect Winch Room seamlessly to West & East South Wall-Walks at Y=15..17!
    g.carveBox([28, 15, 64], [34, 17, 64]);
    g.fill([28, 14, 64], [34, 14, 64], "polished_andesite", { overwrite: true });
    g.carveBox([42, 15, 64], [48, 17, 64]);
    g.fill([42, 14, 64], [48, 14, 64], "polished_andesite", { overwrite: true });

    // Winch mechanism inside Gatehouse room
    g.fill([36, 16, 66], [40, 16, 66], "stripped_oak_log", { states: { axis: "x" }, overwrite: true });
    g.set([36, 15, 66], "dark_oak_fence", undefined, { overwrite: true });
    g.set([40, 15, 66], "dark_oak_fence", undefined, { overwrite: true });
    g.set([37, 15, 66], "iron_chain", { axis: "y" }, { overwrite: true });
    g.set([39, 15, 66], "iron_chain", { axis: "y" }, { overwrite: true });
    g.set([35, 16, 66], "lever", { face: "wall", facing: "west" }, { overwrite: true });
    g.set([35, 15, 62], "barrel", { facing: "south" }, { overwrite: true });
    g.set([41, 15, 62], "chest", { facing: "south" }, { overwrite: true });
    g.set([38, 19, 64], "lantern", { hanging: "true" }, { overwrite: true });

    // Gatehouse upper facade battlements & royal banner display (Y=21..22)
    placeCrenelLineX(g, 33, 43, 21, 68, "south", 4);
    placeCrenelLineX(g, 33, 43, 21, 61, "north", 0);
    g.set([38, 18, 69], "red_wall_banner", { facing: "south" }, { overwrite: true });
    g.set([36, 18, 69], "yellow_wall_banner", { facing: "south" }, { overwrite: true });
    g.set([40, 18, 69], "yellow_wall_banner", { facing: "south" }, { overwrite: true });

    // Arched Stone Bridge across the Moat (X=35..41, Z=69..76)
    g.fill([35, 5, 69], [41, 5, 76], "stone_bricks", { overwrite: true });
    g.scatter([35, 6, 69], [41, 6, 76], PATH_PALETTE, { seed: 404, overwrite: true });
    // Bridge support piers into moat floor
    g.fill([35, 1, 70], [41, 4, 70], "stone_bricks", { overwrite: true });
    g.fill([35, 1, 75], [41, 4, 75], "stone_bricks", { overwrite: true });
    g.fill([35, 1, 72], [35, 4, 73], "cobblestone", { overwrite: true });
    g.fill([41, 1, 72], [41, 4, 73], "cobblestone", { overwrite: true });
    // Arched underside carving over water
    g.carveBox([36, 4, 71], [40, 4, 74]);
    g.fill([36, 2, 71], [40, 4, 74], "water", { overwrite: true });
    // Bridge parapet walls & lantern pillars
    for (const bx of [35, 41]) {
      g.fill([bx, 7, 69], [bx, 7, 76], "stone_brick_wall", { overwrite: true });
      for (const bz of [70, 73, 76]) {
        g.set([bx, 7, bz], "stone_bricks", undefined, { overwrite: true });
        g.set([bx, 8, bz], "stone_brick_wall", undefined, { overwrite: true });
        g.set([bx, 9, bz], "lantern", { hanging: "false" }, { overwrite: true });
      }
    }
  });

  // =========================================================================
  // 5. SUBTERRANEAN DUNGEON & PRISON CELLS (Beneath Keep: X: 19..45, Z: 14..34, Y: 1..5)
  // =========================================================================
  b.group("dungeon", (g) => {
    // Carve main subterranean volume (floor Y=1, interior Y=2..5, ceiling Y=6)
    g.scatter([18, 1, 13], [46, 5, 35], DUNGEON_PALETTE, { seed: 501, overwrite: true });
    g.carveBox([19, 2, 14], [45, 5, 34]);
    // Ensure solid dungeon floor at y=1
    g.scatter([19, 1, 14], [45, 1, 34], DUNGEON_PALETTE, { seed: 502, overwrite: true });
    // Ensure Keep ground floor slab covers dungeon ceiling at y=6
    g.fill([18, 6, 13], [46, 6, 35], "stone_bricks", { overwrite: true });

    // Main central dungeon corridor runs along Z=19..24, X=19..45
    // South row of 4 prison cells: Z=26..34 (front bar wall at Z=25)
    // Cell X spans: [20..25], [27..32], [34..39], [41..45]
    g.scatter([19, 2, 25], [45, 5, 25], DUNGEON_PALETTE, { seed: 503, overwrite: true });
    for (const divX of [26, 33, 40]) {
      g.scatter([divX, 2, 25], [divX, 5, 34], DUNGEON_PALETTE, { seed: 504 + divX, overwrite: true });
    }

    const southCells = [
      { minX: 19, maxX: 25, doorX: 22 },
      { minX: 27, maxX: 32, doorX: 29 },
      { minX: 34, maxX: 39, doorX: 36 },
      { minX: 41, maxX: 45, doorX: 43 },
    ];
    for (const cell of southCells) {
      // Iron bar viewing window beside door
      for (let x = cell.minX + 1; x <= cell.maxX - 1; x++) {
        if (x === cell.doorX || x === cell.doorX - 1 || x === cell.doorX + 1) continue;
        g.set([x, 3, 25], "iron_bars", undefined, { overwrite: true });
        g.set([x, 4, 25], "iron_bars", undefined, { overwrite: true });
      }
      // Framed iron cell door facing south (into cell) + lever on corridor wall
      g.carve([cell.doorX, 2, 25]);
      g.carve([cell.doorX, 3, 25]);
      g.door([cell.doorX, 2, 25], "iron_door", "south", { hinge: "left" });
      // Clear corridor & cell entrance around door
      g.carveBox([cell.doorX, 2, 24], [cell.doorX, 3, 24]);
      g.carveBox([cell.doorX, 2, 26], [cell.doorX, 3, 26]);
      // Exterior cell lock lever (required by linter + authentic)
      g.set([cell.doorX + 1, 3, 24], "lever", { face: "wall", facing: "north" }, { overwrite: true });

      // Interior cell furnishings (stone bench, hay bedding, water bucket cauldron, chains)
      g.set([cell.minX + 1, 2, 34], "hay_block", undefined, { overwrite: true });
      g.set([cell.minX + 2, 2, 34], "cobblestone_slab", { type: "bottom" }, { overwrite: true });
      g.set([cell.maxX - 1, 2, 34], "cauldron", undefined, { overwrite: true });
      g.set([cell.maxX - 1, 5, 31], "iron_chain", { axis: "y" }, { overwrite: true });
      g.set([cell.maxX - 1, 4, 31], "iron_chain", { axis: "y" }, { overwrite: true });
      g.set([cell.minX + 1, 4, 34], "wall_torch", { facing: "north" }, { overwrite: true });
    }

    // North-East high-security cells: X=30..45, Z=14..17 (front bar wall at Z=18)
    g.scatter([29, 2, 18], [45, 5, 18], DUNGEON_PALETTE, { seed: 520, overwrite: true });
    g.scatter([29, 2, 14], [29, 5, 18], DUNGEON_PALETTE, { seed: 521, overwrite: true });
    g.scatter([37, 2, 14], [37, 5, 18], DUNGEON_PALETTE, { seed: 522, overwrite: true });
    for (const [minX, maxX, doorX] of [[30, 36, 33], [38, 45, 41]] as const) {
      g.set([doorX - 2, 3, 18], "iron_bars", undefined, { overwrite: true });
      g.set([doorX - 2, 4, 18], "iron_bars", undefined, { overwrite: true });
      g.set([doorX + 2, 3, 18], "iron_bars", undefined, { overwrite: true });
      g.set([doorX + 2, 4, 18], "iron_bars", undefined, { overwrite: true });
      g.carve([doorX, 2, 18]);
      g.carve([doorX, 3, 18]);
      g.door([doorX, 2, 18], "iron_door", "north", { hinge: "left" });
      g.set([doorX + 1, 3, 19], "lever", { face: "wall", facing: "south" }, { overwrite: true });
      g.set([minX + 1, 2, 14], "hay_block", undefined, { overwrite: true });
      g.set([maxX - 1, 2, 14], "cauldron", undefined, { overwrite: true });
      g.set([minX + 1, 4, 14], "wall_torch", { facing: "south" }, { overwrite: true });
    }

    // Warden's Guard Desk in Dungeon Hall (X=21..24, Z=21..22)
    g.set([22, 2, 21], "dark_oak_fence", undefined, { overwrite: true });
    g.set([23, 2, 21], "dark_oak_slab", { type: "top" }, { overwrite: true });
    g.set([23, 3, 21], "lantern", { hanging: "false" }, { overwrite: true });
    g.set([21, 2, 21], "spruce_stairs", { facing: "west", half: "bottom" }, { overwrite: true });
    g.set([20, 2, 23], "chest", { facing: "east" }, { overwrite: true });
    g.set([20, 2, 22], "barrel", { facing: "east" }, { overwrite: true });

    // Corridor ceiling arches & eerie soul lanterns
    for (const ax of [26, 33, 40]) {
      g.fill([ax, 5, 19], [ax, 5, 24], "deepslate_bricks", { overwrite: true });
      g.set([ax, 4, 19], "deepslate_brick_stairs", { facing: "north", half: "top" }, { overwrite: true });
      g.set([ax, 4, 24], "deepslate_brick_stairs", { facing: "south", half: "top" }, { overwrite: true });
      g.set([ax, 4, 21], "soul_lantern", { hanging: "true" }, { overwrite: true });
    }
    g.set([22, 5, 21], "soul_lantern", { hanging: "true" }, { overwrite: true });
    g.set([43, 5, 21], "soul_lantern", { hanging: "true" }, { overwrite: true });

    // Walkable Stone Staircase descending from Keep Ground Floor (X=26, Y=7) to Dungeon (X=20, Y=2)
    // Width: Z=15..16 (2 blocks wide). Steps facing east (climbing east = up, walking west = down)
    for (let i = 0; i < 5; i++) {
      const sx = 25 - i;
      const sy = 6 - i;
      for (const sz of [15, 16]) {
        g.fill([sx, 1, sz], [sx, sy - 1, sz], "deepslate_bricks", { overwrite: true });
        g.set([sx, sy, sz], "stone_brick_stairs", { facing: "east", half: "bottom" }, { overwrite: true });
        g.carveBox([sx, sy + 1, sz], [sx, Math.min(8, sy + 3), sz]);
      }
    }
    // Clear landing at bottom of dungeon stairs (X=19..20, Z=15..18, Y=2..5)
    g.carveBox([19, 2, 15], [20, 5, 18]);
    g.markInterior([26, 2, 19], [44, 5, 33]);
  });

  // =========================================================================
  // 6. ROYAL KEEP SHELL, CORNERS, WINDOWS & ROOF (X: 18..58, Z: 13..37, Y: 6..45)
  // =========================================================================
  b.group("keep_structure", (g) => {
    // Ground floor slab at y=6 (careful not to overwrite dungeon stair shaft X=21..25, Z=15..16)
    g.fill([18, 6, 13], [58, 6, 37], "stone_bricks", { overwrite: true });
    // Re-carve dungeon stair opening in y=6 floor
    g.carveBox([21, 6, 15], [24, 6, 16]);
    g.set([25, 6, 15], "stone_brick_stairs", { facing: "east", half: "bottom" }, { overwrite: true });
    g.set([25, 6, 16], "stone_brick_stairs", { facing: "east", half: "bottom" }, { overwrite: true });

    // Outer Keep Masonry Walls (Y=7..24)
    g.scatter([18, 7, 13], [58, 24, 37], WALL_PALETTE, { mode: "walls", seed: 601, overwrite: true });

    // Second Floor Slab at Y=15
    g.fill([19, 15, 14], [57, 15, 36], "spruce_planks", { overwrite: true });
    // Structural dark oak crossbeams under Second Floor at Y=14 (Great Hall & Kitchen)
    for (let z = 17; z <= 33; z += 4) {
      g.fill([27, 14, z], [45, 14, z], "dark_oak_log", { states: { axis: "x" }, overwrite: true });
    }

    // Keep Roof Deck Slab at Y=24 (covers entire Keep interior -> 0 roof leaks!)
    g.fill([18, 24, 13], [58, 24, 37], "stone_bricks", { overwrite: true });
    // Structural ceiling beams on Second Floor at Y=23 (Throne Room AND Library!)
    for (let z = 17; z <= 33; z += 4) {
      g.fill([27, 23, z], [45, 23, z], "dark_oak_log", { states: { axis: "x" }, overwrite: true });
      g.fill([47, 23, z], [57, 23, z], "dark_oak_log", { states: { axis: "x" }, overwrite: true });
    }

    // Exterior Buttress Pilasters & Decorative Stringcourses around Keep
    for (let x = 22; x <= 54; x += 4) {
      if (x >= 34 && x <= 42) continue; // Keep front entrance porch clear
      g.fill([x, 6, 12], [x, 23, 12], "stone_bricks", { overwrite: true });
      g.set([x, 24, 12], "stone_brick_stairs", { facing: "south", half: "bottom" }, { overwrite: true });
      g.fill([x, 6, 38], [x, 23, 38], "stone_bricks", { overwrite: true });
      g.set([x, 24, 38], "stone_brick_stairs", { facing: "north", half: "bottom" }, { overwrite: true });
    }
    for (let z = 17; z <= 33; z += 4) {
      g.fill([17, 6, z], [17, 23, z], "stone_bricks", { overwrite: true });
      g.set([17, 24, z], "stone_brick_stairs", { facing: "east", half: "bottom" }, { overwrite: true });
      g.fill([59, 6, z], [59, 23, z], "stone_bricks", { overwrite: true });
      g.set([59, 24, z], "stone_brick_stairs", { facing: "west", half: "bottom" }, { overwrite: true });
    }

    // Decorative exterior stringcourse belt at Y=15
    for (let x = 19; x <= 57; x++) {
      if (x >= 34 && x <= 42) continue;
      g.set([x, 15, 38], "stone_brick_slab", { type: "top" }, { overwrite: false });
      g.set([x, 15, 12], "stone_brick_slab", { type: "top" }, { overwrite: false });
    }

    // Grand Projecting Entrance Porch on South Keep Facade (X=34..41, Z=37..39) — clean gothic arch centered on doors X=37..38!
    g.fill([34, 6, 38], [35, 13, 39], "stone_bricks", { overwrite: true });
    g.fill([40, 6, 38], [41, 13, 39], "stone_bricks", { overwrite: true });
    g.carveBox([36, 7, 38], [39, 12, 39]);
    // Sculpted chiseled stone porch arch & ceiling at Z=38..39
    g.fill([34, 13, 38], [41, 13, 39], "chiseled_stone_bricks", { overwrite: true });
    g.fill([34, 14, 38], [41, 14, 39], "stone_brick_slab", { states: { type: "bottom" }, overwrite: true });
    for (const pz of [38, 39]) {
      g.set([36, 12, pz], "stone_brick_stairs", { facing: "west", half: "top" }, { overwrite: true });
      g.set([39, 12, pz], "stone_brick_stairs", { facing: "east", half: "top" }, { overwrite: true });
      g.set([36, 11, pz], "stone_brick_stairs", { facing: "west", half: "top" }, { overwrite: true });
      g.set([39, 11, pz], "stone_brick_stairs", { facing: "east", half: "top" }, { overwrite: true });
    }
    // Porch royal banners & corbel-mounted lanterns
    g.set([35, 12, 40], "red_wall_banner", { facing: "south" }, { overwrite: true });
    g.set([40, 12, 40], "red_wall_banner", { facing: "south" }, { overwrite: true });
    g.set([35, 8, 40], "stone_brick_stairs", { facing: "north", half: "top" }, { overwrite: true });
    g.set([35, 9, 40], "lantern", { hanging: "false" }, { overwrite: true });
    g.set([40, 8, 40], "stone_brick_stairs", { facing: "north", half: "top" }, { overwrite: true });
    g.set([40, 9, 40], "lantern", { hanging: "false" }, { overwrite: true });
    g.set([37, 12, 38], "lantern", { hanging: "true" }, { overwrite: true });
    g.set([38, 12, 38], "lantern", { hanging: "true" }, { overwrite: true });

    // Keep Grand Entrance Double Doors at (37..38, 7, 37) facing north into Great Hall
    g.fill([36, 7, 37], [36, 10, 37], "chiseled_stone_bricks", { overwrite: true });
    g.fill([39, 7, 37], [39, 10, 37], "chiseled_stone_bricks", { overwrite: true });
    g.fill([37, 9, 37], [38, 10, 37], "chiseled_stone_bricks", { overwrite: true });
    g.doubleDoor([37, 7, 37], "dark_oak_door", "north", { carvePassage: true });

    // Tall Lancet Stained-Glass Windows on South & North Keep Facades
    // Ground floor (Y=9..12) and Second floor Throne/Library (Y=18..21)
    for (const wx of [30, 32, 44, 50, 54]) {
      // South facade windows
      if (wx !== 36 && wx !== 38) {
        g.fill([wx, 9, 37], [wx, 12, 37], "light_gray_stained_glass_pane", { overwrite: true });
        g.set([wx, 8, 37], "stone_brick_stairs", { facing: "north", half: "top" }, { overwrite: true });
        g.fill([wx, 18, 37], [wx, 21, 37], wx <= 44 ? "red_stained_glass_pane" : "blue_stained_glass_pane", { overwrite: true });
        g.set([wx, 17, 37], "stone_brick_stairs", { facing: "north", half: "top" }, { overwrite: true });
      }
      // North facade windows
      g.fill([wx, 9, 13], [wx, 12, 13], "light_gray_stained_glass_pane", { overwrite: true });
      g.fill([wx, 18, 13], [wx, 21, 13], wx <= 44 ? "yellow_stained_glass_pane" : "blue_stained_glass_pane", { overwrite: true });
    }
    // Grand Rose/Throne Stained Glass Centerpiece on South & North Second Floor (X=36..38, Y=17..22)
    for (const wz of [13, 37]) {
      g.fill([35, 18, wz], [39, 21, wz], "red_stained_glass_pane", { overwrite: true });
      g.fill([36, 19, wz], [38, 20, wz], "yellow_stained_glass_pane", { overwrite: true });
      g.set([37, 19, wz], "orange_stained_glass_pane", undefined, { overwrite: true });
      g.set([37, 22, wz], "yellow_stained_glass_pane", undefined, { overwrite: true });
    }
    // East & West Library/Kitchen windows
    for (const wz of [19, 27, 31]) {
      g.fill([58, 9, wz], [58, 11, wz], "glass_pane", { overwrite: true });
      g.fill([58, 18, wz], [58, 21, wz], "yellow_stained_glass_pane", { overwrite: true });
    }

    // Four Keep Corner Turrets rising to Y=34 with pointed deepslate spires to Y=43!
    for (const [tx, tz, seed] of [
      [18, 13, 620],
      [58, 13, 630],
      [18, 37, 640],
      [58, 37, 650],
    ] as const) {
      g.cylinder([tx, 6, tz], 3.2, 26, "stone_bricks", {
        hollow: false,
        palette: WALL_PALETTE,
        seed,
        overwrite: true,
      });
      // Keep interior corner clean inside rooms by carving inner corner if turret protrudes slightly
      const ix = tx < 38 ? tx + 1 : tx - 1;
      const iz = tz < 25 ? tz + 1 : tz - 1;
      g.carveBox([ix, 7, iz], [ix + (tx < 38 ? 2 : -2), 14, iz + (tz < 25 ? 2 : -2)]);
      g.carveBox([ix, 16, iz], [ix + (tx < 38 ? 2 : -2), 23, iz + (tz < 25 ? 2 : -2)]);
      // Re-seal outer Keep walls cleanly at corner
      g.fill([tx, 7, tz], [tx, 31, tz], "stone_bricks", { overwrite: true });

      // Overhanging turret crown at Y=31..33
      g.cylinder([tx, 31, tz], 3.8, 2, "stone_bricks", { hollow: true, wallThickness: 1.2, overwrite: true });
      g.cylinder([tx, 31, tz], 3.0, 1, "stone_bricks", { overwrite: true });
      // Conical deepslate spire Y=33..41 (solid so narrow spire is 100% 6-connected)
      g.cone([tx, 33, tz], 3.9, 9, "deepslate_tiles", {
        topRadius: 0.3,
        hollow: false,
        palette: ROOF_PALETTE,
        seed: seed + 5,
        overwrite: true,
      });
      g.set([tx, 41, tz], "deepslate_tiles", undefined, { overwrite: true });
      g.set([tx, 42, tz], "iron_bars", undefined, { overwrite: true });
      g.set([tx, 43, tz], "gold_block", undefined, { overwrite: true });
    }

    // Keep Roof Perimeter Crenellations & Machicolations (Y=25..27)
    placeCrenelLineX(g, 22, 54, 25, 13, "north", 8);
    placeCrenelLineX(g, 22, 54, 25, 37, "south", 8);
    placeCrenelLineZ(g, 17, 33, 25, 18, "west", 8);
    placeCrenelLineZ(g, 17, 33, 25, 58, "east", 8);

    // Grand Pitched Deepslate Gabled Roof over Central Keep (X=26..50, Z=17..33, rising Y=25..33)
    const roofMinX = 26;
    const roofMaxX = 50;
    const roofMinZ = 17;
    const roofMaxZ = 33;
    const halfSpan = Math.floor((roofMaxZ - roofMinZ) / 2); // 8
    for (let step = 0; step <= halfSpan; step++) {
      const y = 25 + step;
      const zN = roofMinZ + step;
      const zS = roofMaxZ - step;
      // Stone crow-stepped gable end walls at X=26 and X=50
      g.scatter([roofMinX, y, zN], [roofMinX, y, zS], WALL_PALETTE, { seed: 660 + step, overwrite: true });
      g.scatter([roofMaxX, y, zN], [roofMaxX, y, zS], WALL_PALETTE, { seed: 670 + step, overwrite: true });
      // Sloped deepslate tile roof faces
      if (zN < zS) {
        g.fill([roofMinX + 1, y, zN], [roofMaxX - 1, y, zN], "deepslate_tile_stairs", {
          states: { facing: "south", half: "bottom" },
          overwrite: true,
        });
        g.fill([roofMinX + 1, y, zS], [roofMaxX - 1, y, zS], "deepslate_tile_stairs", {
          states: { facing: "north", half: "bottom" },
          overwrite: true,
        });
        // Solid stone backing under stairs so zero gaps appear
        if (step > 0) {
          g.fill([roofMinX + 1, y - 1, zN], [roofMaxX - 1, y - 1, zN], "deepslate_bricks", { overwrite: true });
          g.fill([roofMinX + 1, y - 1, zS], [roofMaxX - 1, y - 1, zS], "deepslate_bricks", { overwrite: true });
        }
      } else {
        // Ridge crest at zN === zS (Z=25, Y=33)
        g.fill([roofMinX, y, zN], [roofMaxX, y, zN], "deepslate_tile_slab", {
          states: { type: "bottom" },
          overwrite: true,
        });
        g.fill([roofMinX, y - 1, zN], [roofMaxX, y - 1, zN], "deepslate_bricks", { overwrite: true });
      }
    }

    // Solid masonry core under Central Belfry so no roof stairs sit buried under belfry walls
    g.fill([36, 25, 23], [40, 33, 27], "deepslate_bricks", { overwrite: true });

    // Dormer Windows on South & North Keep Roof Slopes (breaks up roof silhouette beautifully!)
    for (const dx of [31, 45]) {
      // South roof dormer (Z=29..32, Y=27..30)
      g.fill([dx - 1, 26, 29], [dx + 1, 29, 31], "stone_bricks", { overwrite: true });
      g.fill([dx, 27, 31], [dx, 28, 31], "yellow_stained_glass_pane", { overwrite: true });
      g.set([dx, 27, 30], "lantern", { hanging: "false" }, { overwrite: true });
      g.set([dx - 1, 30, 31], "deepslate_tile_stairs", { facing: "east", half: "bottom" }, { overwrite: true });
      g.set([dx + 1, 30, 31], "deepslate_tile_stairs", { facing: "west", half: "bottom" }, { overwrite: true });
      g.set([dx, 30, 31], "deepslate_tile_slab", { type: "bottom" }, { overwrite: true });
      // North roof dormer (Z=19..21, Y=27..30)
      g.fill([dx - 1, 26, 19], [dx + 1, 29, 21], "stone_bricks", { overwrite: true });
      g.fill([dx, 27, 19], [dx, 28, 19], "yellow_stained_glass_pane", { overwrite: true });
      g.set([dx, 27, 20], "lantern", { hanging: "false" }, { overwrite: true });
      g.set([dx - 1, 30, 19], "deepslate_tile_stairs", { facing: "east", half: "bottom" }, { overwrite: true });
      g.set([dx + 1, 30, 19], "deepslate_tile_stairs", { facing: "west", half: "bottom" }, { overwrite: true });
      g.set([dx, 30, 19], "deepslate_tile_slab", { type: "bottom" }, { overwrite: true });
    }

    // Central Royal Crown Belfry & Great Banner Spire centered on Keep Ridge (X=38, Z=25, Y=33..45)
    g.fill([36, 32, 23], [40, 38, 27], "stone_bricks", { mode: "walls", overwrite: true });
    g.fill([36, 33, 23], [40, 33, 27], "stone_bricks", { overwrite: true });
    // Open belfry arches
    for (let y = 35; y <= 37; y++) {
      g.carve([38, y, 23]);
      g.carve([38, y, 27]);
      g.carve([36, y, 25]);
      g.carve([40, y, 25]);
    }
    g.set([38, 37, 25], "lantern", { hanging: "true" }, { overwrite: true });
    g.fill([36, 38, 23], [40, 38, 27], "stone_bricks", { overwrite: true });
    g.cone([38, 39, 25], 2.8, 6, "deepslate_tiles", {
      topRadius: 0.3,
      palette: ROOF_PALETTE,
      seed: 690,
      overwrite: true,
    });
    // Royal Standard Flag flying from the highest point
    g.set([38, 45, 25], "iron_bars", undefined, { overwrite: true });
    g.set([38, 46, 25], "gold_block", undefined, { overwrite: true });
    g.set([39, 45, 25], "red_wool", undefined, { overwrite: true });
    g.set([40, 45, 25], "red_wool", undefined, { overwrite: true });
    g.set([41, 45, 25], "yellow_wool", undefined, { overwrite: true });

    // Stone Kitchen Chimney rising through the East Keep Roof (X=55..56, Z=30..31, Y=24..32)
    g.fill([55, 24, 30], [56, 31, 31], "bricks", { overwrite: true });
    g.set([55, 32, 30], "brick_slab", { type: "bottom" }, { overwrite: true });
    g.set([56, 32, 31], "campfire", { lit: "true" }, { overwrite: true });

    // East & West Crenellated Skybridges connecting Keep 2nd Floor (Y=15) to Curtain Wall Battlements (Y=15)
    // West Skybridge: X=10..18, Z=20..22, floor Y=14
    g.fill([10, 14, 20], [18, 14, 22], "stone_bricks", { overwrite: true });
    g.fill([10, 15, 20], [18, 15, 20], "stone_brick_wall", { overwrite: true });
    g.fill([10, 15, 22], [18, 15, 22], "stone_brick_wall", { overwrite: true });
    g.carveBox([10, 15, 21], [18, 17, 21]);
    // Arch supporting West Skybridge
    g.fill([11, 13, 20], [11, 13, 22], "stone_brick_stairs", { states: { facing: "west", half: "top" }, overwrite: true });
    g.fill([17, 13, 20], [17, 13, 22], "stone_brick_stairs", { states: { facing: "east", half: "top" }, overwrite: true });
    // Door from Keep 2nd Floor West Gallery to West Skybridge
    g.set([18, 15, 21], "stone_bricks", undefined, { overwrite: true });
    g.carveBox([18, 16, 21], [18, 17, 21]);
    g.door([18, 16, 21], "spruce_door", "west", { hinge: "left" });
    g.set([17, 15, 21], "stone_brick_stairs", { facing: "east", half: "bottom" }, { overwrite: true });

    // East Skybridge: X=58..66, Z=20..22, floor Y=14
    g.fill([58, 14, 20], [66, 14, 22], "stone_bricks", { overwrite: true });
    g.fill([58, 15, 20], [66, 15, 20], "stone_brick_wall", { overwrite: true });
    g.fill([58, 15, 22], [66, 15, 22], "stone_brick_wall", { overwrite: true });
    g.carveBox([58, 15, 21], [66, 17, 21]);
    g.fill([59, 13, 20], [59, 13, 22], "stone_brick_stairs", { states: { facing: "west", half: "top" }, overwrite: true });
    g.fill([65, 13, 20], [65, 13, 22], "stone_brick_stairs", { states: { facing: "east", half: "top" }, overwrite: true });
    // Door from Keep 2nd Floor Library to East Skybridge
    g.set([58, 15, 21], "stone_bricks", undefined, { overwrite: true });
    g.carveBox([58, 16, 21], [58, 17, 21]);
    g.door([58, 16, 21], "spruce_door", "east", { hinge: "left" });
    g.set([59, 15, 21], "stone_brick_stairs", { facing: "west", half: "bottom" }, { overwrite: true });
  });

  // =========================================================================
  // 7. KEEP GROUND FLOOR INTERIORS: GREAT HALL, STAIR HALL, KITCHEN & PANTRY
  // =========================================================================
  b.group("keep_ground_interiors", (g) => {
    // Interior partition walls on Ground Floor (Y=7..14):
    // West wall of Great Hall at X=26; East wall of Great Hall at X=46; Pantry divider at Z=24 (X=47..57)
    g.scatter([26, 7, 14], [26, 14, 36], WALL_PALETTE, { seed: 701, overwrite: true });
    g.scatter([46, 7, 14], [46, 14, 36], WALL_PALETTE, { seed: 702, overwrite: true });
    g.scatter([47, 7, 24], [57, 14, 24], WALL_PALETTE, { seed: 703, overwrite: true });

    // --- A. GREAT HALL (X: 27..45, Z: 14..36, Y: 7..14) ---
    // Patterned stone & dark oak checkerboard/bordered floor at y=6
    for (let z = 14; z <= 36; z++) {
      for (let x = 27; x <= 45; x++) {
        const isBorder = x === 27 || x === 45 || z === 14 || z === 36;
        const blk = isBorder
          ? "polished_deepslate"
          : (x + z) % 2 === 0
            ? "polished_andesite"
            : "stone_bricks";
        g.set([x, 6, z], blk, undefined, { overwrite: true });
      }
    }
    // Red & Gold Carpet Runner down center of Great Hall (X=35..37, Z=19..35)
    g.fill([36, 7, 19], [36, 7, 35], "red_carpet", { overwrite: true });
    g.fill([35, 7, 19], [35, 7, 35], "yellow_carpet", { overwrite: true });
    g.fill([37, 7, 19], [37, 7, 35], "yellow_carpet", { overwrite: true });

    // Grand Roaring Hearth / Fireplace on North Wall (X=33..39, Z=14..16)
    g.fill([33, 7, 14], [39, 14, 15], "stone_bricks", { overwrite: true });
    g.carveBox([34, 7, 14], [38, 10, 15]);
    g.fill([34, 6, 14], [38, 6, 14], "netherrack", { overwrite: true });
    g.fill([34, 7, 14], [38, 7, 14], "campfire", { states: { lit: "true" }, overwrite: true });
    g.fill([34, 7, 15], [38, 7, 15], "iron_bars", { overwrite: true });
    g.fill([33, 11, 16], [39, 11, 16], "stone_brick_stairs", { states: { facing: "north", half: "top" }, overwrite: true });
    g.set([34, 12, 16], "lantern", { hanging: "false" }, { overwrite: true });
    g.set([38, 12, 16], "lantern", { hanging: "false" }, { overwrite: true });
    g.set([36, 12, 16], "red_wall_banner", { facing: "south" }, { overwrite: true });

    // Two Long Banquet Tables (West table at X=30..31, East table at X=41..42, Z=20..32)
    for (const [tx1, tx2] of [[30, 31], [41, 42]] as const) {
      for (let z = 20; z <= 32; z++) {
        // Table legs & continuous dark oak slab top
        if (z === 20 || z === 26 || z === 32) {
          g.set([tx1, 7, z], "dark_oak_fence", undefined, { overwrite: true });
          g.set([tx2, 7, z], "dark_oak_fence", undefined, { overwrite: true });
          g.set([tx1, 8, z], "white_carpet", undefined, { overwrite: true });
          g.set([tx2, 8, z], "white_carpet", undefined, { overwrite: true });
        } else {
          g.set([tx1, 7, z], "dark_oak_slab", { type: "top" }, { overwrite: true });
          g.set([tx2, 7, z], "dark_oak_slab", { type: "top" }, { overwrite: true });
          if (z === 23 || z === 29) {
            g.set([tx1, 8, z], "lantern", { hanging: "false" }, { overwrite: true });
          } else if (z === 25) {
            g.set([tx2, 8, z], "cake", undefined, { overwrite: true });
          } else if (z === 22 || z === 30) {
            g.set([tx2, 8, z], "flower_pot", undefined, { overwrite: true });
          }
        }
        // Seating benches (spruce stairs: backrest on outer side, open seat facing INTO the banquet table!)
        if (z % 2 === 1) {
          g.set([tx1 - 1, 7, z], "spruce_stairs", { facing: "west", half: "bottom" }, { overwrite: true });
          g.set([tx2 + 1, 7, z], "spruce_stairs", { facing: "east", half: "bottom" }, { overwrite: true });
        }
      }
    }

    // Architectural Stone Pilaster Columns & Corbel Brackets supporting Great Hall ceiling beams
    for (const pz of [17, 21, 25, 33]) {
      g.fill([27, 7, pz], [27, 13, pz], "chiseled_stone_bricks", { overwrite: true });
      g.set([28, 13, pz], "stone_brick_stairs", { facing: "west", half: "top" }, { overwrite: true });
      g.fill([45, 7, pz], [45, 13, pz], "chiseled_stone_bricks", { overwrite: true });
      g.set([44, 13, pz], "stone_brick_stairs", { facing: "east", half: "top" }, { overwrite: true });
    }

    // Grand Chandeliers hanging along Great Hall centerline
    placeChandelier(g, 36, 15, 22, 2);
    placeChandelier(g, 36, 15, 31, 2);

    // Wall Banners & Wall Sconces along Great Hall East & West Walls (between pilasters)
    for (const bz of [19, 23, 27, 31]) {
      g.set([27, 12, bz], "red_wall_banner", { facing: "east" }, { overwrite: true });
      g.set([45, 12, bz], "red_wall_banner", { facing: "west" }, { overwrite: true });
      g.set([27, 10, bz], "wall_torch", { facing: "east" }, { overwrite: true });
      g.set([45, 10, bz], "wall_torch", { facing: "west" }, { overwrite: true });
    }

    // Doorways connecting Great Hall to West Stair Hall & East Kitchen
    // West double doors into Stair Hall at X=26, Z=28..29
    g.doubleDoor([26, 7, 28], "spruce_door", "west", { carvePassage: true });
    // Single door to North Stair Hall / Dungeon approach at X=26, Z=18
    g.carveBox([26, 7, 18], [26, 8, 18]);
    g.door([26, 7, 18], "spruce_door", "west", { hinge: "left" });
    g.carveBox([25, 7, 18], [25, 8, 18]);
    g.carveBox([27, 7, 18], [27, 8, 18]);
    // Door to Kitchen (screens passage) at X=46, Z=30
    g.carveBox([46, 7, 30], [46, 8, 30]);
    g.door([46, 7, 30], "dark_oak_door", "east", { hinge: "left" });
    g.carveBox([45, 7, 30], [45, 8, 30]);
    g.carveBox([47, 7, 30], [47, 8, 30]);

    // --- B. WEST STAIR HALL & GRAND ASCENDING STAIRCASE (X: 19..25, Z: 14..36) ---
    g.fill([19, 6, 17], [25, 6, 36], "polished_andesite", { overwrite: true });
    // Guard rail around Dungeon descent opening (X=21..25, Z=15..16) on South side Z=17
    g.fill([21, 7, 17], [24, 7, 17], "stone_brick_wall", { overwrite: true });

    // West Postern Door out to Courtyard / Barracks & Armory at X=18, Z=21
    g.carveBox([17, 7, 21], [19, 8, 21]);
    g.door([18, 7, 21], "spruce_door", "west", { hinge: "left" });
    g.set([17, 9, 20], "wall_torch", { facing: "west" }, { overwrite: true });

    // Grand Ascending Staircase: Ground Floor (Y=7) up to Second Floor (Y=16 standing on Y=15)
    // Located at X=19..20, climbing NORTH from Z=33 (Y=7) to Z=25 (Y=15) -> 9 steps!
    for (let i = 0; i < 9; i++) {
      const sz = 33 - i;
      const sy = 7 + i;
      for (const sx of [19, 20]) {
        // Solid stone masonry under stairs
        g.fill([sx, 7, sz], [sx, sy - 1, sz], "stone_bricks", { overwrite: true });
        g.set([sx, sy, sz], "spruce_stairs", { facing: "north", half: "bottom" }, { overwrite: true });
        // Carve 4 blocks of clear headroom above EVERY step (cuts through y=15 floor cleanly!)
        g.carveBox([sx, sy + 1, sz], [sx, Math.min(22, sy + 4), sz]);
      }
    }
    // Clear landing at top of stairs on 2nd floor (X=19..21, Z=23..24, Y=16..20)
    g.carveBox([19, 16, 23], [21, 20, 24]);
    // Protective railing beside stairwell on 2nd floor (X=21, Z=25..34, Y=16)
    g.fill([21, 16, 25], [21, 16, 34], "dark_oak_fence", { overwrite: true });
    g.fill([19, 16, 34], [20, 16, 34], "dark_oak_fence", { overwrite: true });

    // Stair hall lighting & guard weapons chest
    placeSmallChandelier(g, 23, 15, 22, 2);
    placeSmallChandelier(g, 23, 15, 31, 2);
    g.set([25, 7, 34], "chest", { facing: "west" }, { overwrite: true });
    g.set([25, 7, 35], "barrel", { facing: "west" }, { overwrite: true });
    g.set([25, 10, 24], "red_wall_banner", { facing: "west" }, { overwrite: true });

    // --- C. KITCHEN (X: 47..57, Z: 25..36, Y: 7..14) ---
    for (let z = 25; z <= 36; z++) {
      for (let x = 47; x <= 57; x++) {
        g.set([x, 6, z], (x + z) % 2 === 0 ? "cobblestone" : "andesite", undefined, { overwrite: true });
      }
    }
    // Massive Brick Hearth & Ovens along East Wall (X=55..57, Z=28..33)
    g.fill([56, 7, 28], [57, 14, 33], "bricks", { overwrite: true });
    g.carveBox([56, 7, 29], [56, 9, 32]);
    // Smokers & Furnaces facing WEST into the kitchen!
    g.set([57, 7, 29], "smoker", { facing: "west", lit: "true" }, { overwrite: true });
    g.set([57, 7, 32], "furnace", { facing: "west", lit: "true" }, { overwrite: true });
    // Central Cooking Hearth Fire + Hanging Cauldron
    g.set([56, 7, 30], "campfire", { lit: "true" }, { overwrite: true });
    g.set([56, 7, 31], "campfire", { lit: "true" }, { overwrite: true });
    g.set([56, 8, 30], "cauldron", undefined, { overwrite: true });
    g.set([56, 9, 30], "iron_chain", { axis: "y" }, { overwrite: true });
    // Chimney hood
    g.fill([55, 10, 28], [55, 10, 33], "brick_stairs", { states: { facing: "east", half: "top" }, overwrite: true });

    // Central Butcher-Block Kitchen Prep Island (X=50..52, Z=29..32)
    g.fill([50, 7, 29], [52, 7, 32], "stripped_oak_log", { states: { axis: "y" }, overwrite: true });
    g.set([51, 7, 30], "crafting_table", undefined, { overwrite: true });
    g.set([50, 8, 29], "cake", undefined, { overwrite: true });
    g.set([52, 8, 31], "flower_pot", undefined, { overwrite: true });
    g.set([51, 8, 32], "lantern", { hanging: "false" }, { overwrite: true });

    // Kitchen Counters & Storage along South wall (Z=35, facing north into room)
    g.set([48, 7, 35], "cauldron", undefined, { overwrite: true });
    g.set([49, 7, 35], "barrel", { facing: "north" }, { overwrite: true });
    g.set([50, 7, 35], "barrel", { facing: "north" }, { overwrite: true });
    g.set([51, 7, 35], "spruce_slab", { type: "top" }, { overwrite: true });
    g.set([52, 7, 35], "chest", { facing: "north" }, { overwrite: true });
    g.set([53, 7, 35], "chest", { facing: "north" }, { overwrite: true });

    placeSmallChandelier(g, 51, 15, 27, 2);
    placeSmallChandelier(g, 51, 15, 33, 2);

    // Door between Kitchen and Pantry at X=51, Z=24 facing north
    g.carveBox([51, 7, 24], [51, 8, 24]);
    g.door([51, 7, 24], "spruce_door", "north", { hinge: "left" });
    g.carveBox([51, 7, 23], [51, 8, 23]);
    g.carveBox([51, 7, 25], [51, 8, 25]);

    // --- D. PANTRY & PROVISIONS STORE (X: 47..57, Z: 14..23, Y: 7..14) ---
    g.fill([47, 6, 14], [57, 6, 23], "spruce_planks", { overwrite: true });
    // Shelving & stacked barrels along East wall (X=56, facing west into room!)
    for (let z = 15; z <= 22; z++) {
      if (z % 2 === 0) {
        g.set([56, 7, z], "barrel", { facing: "west" }, { overwrite: true });
        g.set([56, 8, z], "barrel", { facing: "west" }, { overwrite: true });
        g.set([56, 9, z], "oak_slab", { type: "top" }, { overwrite: true });
      } else {
        g.set([56, 7, z], "chest", { facing: "west" }, { overwrite: true });
        g.set([56, 9, z], "barrel", { facing: "west" }, { overwrite: true });
      }
    }
    // Food provisions along West wall (X=47, facing east into room!)
    g.set([47, 7, 15], "hay_block", undefined, { overwrite: true });
    g.set([47, 8, 15], "hay_block", undefined, { overwrite: true });
    g.set([47, 7, 16], "hay_block", undefined, { overwrite: true });
    g.set([47, 7, 18], "melon", undefined, { overwrite: true });
    g.set([47, 7, 19], "pumpkin", undefined, { overwrite: true });
    g.set([47, 7, 21], "barrel", { facing: "east" }, { overwrite: true });
    g.set([47, 8, 21], "barrel", { facing: "east" }, { overwrite: true });
    g.set([47, 7, 22], "chest", { facing: "east" }, { overwrite: true });
    // North wall rack (Z=14, facing south into room!)
    g.set([50, 7, 14], "barrel", { facing: "south" }, { overwrite: true });
    g.set([51, 7, 14], "barrel", { facing: "south" }, { overwrite: true });
    g.set([52, 7, 14], "barrel", { facing: "south" }, { overwrite: true });
    g.set([53, 7, 14], "crafting_table", undefined, { overwrite: true });
    g.set([53, 8, 14], "lantern", { hanging: "false" }, { overwrite: true });
    placeSmallChandelier(g, 52, 15, 19, 2);

    // Mark Keep Ground Floor interiors for roof-leak verification
    g.markInterior([27, 7, 14], [45, 14, 36]);
    g.markInterior([47, 7, 14], [57, 14, 36]);
  });

  // =========================================================================
  // 8. KEEP SECOND FLOOR INTERIORS: THRONE ROOM, LIBRARY & UPPER STAIR HALL
  // =========================================================================
  b.group("keep_second_floor", (g) => {
    // Partition walls on 2nd floor (Y=16..23)
    g.scatter([26, 16, 14], [26, 23, 36], WALL_PALETTE, { seed: 801, overwrite: true });
    g.scatter([46, 16, 14], [46, 23, 36], WALL_PALETTE, { seed: 802, overwrite: true });

    // --- A. ROYAL THRONE ROOM (X: 27..45, Z: 14..36, Y: 16..23) ---
    // Polished deepslate & quartz ceremonial floor
    for (let z = 14; z <= 36; z++) {
      for (let x = 27; x <= 45; x++) {
        const isTrim = x === 27 || x === 45 || z === 14 || z === 36;
        g.set([x, 15, z], isTrim ? "chiseled_deepslate" : "polished_deepslate", undefined, { overwrite: true });
      }
    }
    // Royal Crimson & Gold Carpet Runner (X=34..38, Z=21..35)
    g.fill([35, 16, 21], [37, 16, 35], "red_carpet", { overwrite: true });
    g.fill([34, 16, 21], [34, 16, 35], "yellow_carpet", { overwrite: true });
    g.fill([38, 16, 21], [38, 16, 35], "yellow_carpet", { overwrite: true });

    // Elevated Royal Dais at North end (X=31..41, Z=14..20, stepping up to Y=17)
    g.fill([31, 16, 14], [41, 16, 19], "polished_deepslate", { overwrite: true });
    g.fill([33, 17, 14], [39, 17, 17], "quartz_block", { overwrite: true });
    // Steps up to Dais (facing north)
    g.fill([32, 16, 20], [40, 16, 20], "polished_deepslate_stairs", {
      states: { facing: "north", half: "bottom" },
      overwrite: true,
    });
    g.fill([34, 17, 18], [38, 17, 18], "quartz_stairs", {
      states: { facing: "north", half: "bottom" },
      overwrite: true,
    });

    // Ornate Gilded Royal Throne (centered at X=36, Z=15..16, Y=18..22)
    g.set([36, 18, 16], "quartz_stairs", { facing: "north", half: "bottom" }, { overwrite: true });
    g.set([35, 18, 16], "gold_block", undefined, { overwrite: true });
    g.set([37, 18, 16], "gold_block", undefined, { overwrite: true });
    g.set([35, 19, 16], "dark_oak_slab", { type: "bottom" }, { overwrite: true });
    g.set([37, 19, 16], "dark_oak_slab", { type: "bottom" }, { overwrite: true });
    // High Throne Backrest & Crimson Canopy
    g.fill([34, 18, 15], [38, 21, 15], "gilded_blackstone", { overwrite: true });
    g.set([36, 19, 15], "gold_block", undefined, { overwrite: true });
    g.set([36, 20, 15], "red_wool", undefined, { overwrite: true });
    g.set([36, 21, 15], "gold_block", undefined, { overwrite: true });
    g.fill([34, 22, 15], [38, 22, 17], "red_wool", { overwrite: true });
    g.fill([34, 22, 17], [38, 22, 17], "gold_block", { overwrite: true });
    // Throne flanking banners & ceremonial pedestals (banners mounted on Z=15 gilded backrest pillars)
    g.set([34, 20, 16], "red_wall_banner", { facing: "south" }, { overwrite: true });
    g.set([38, 20, 16], "red_wall_banner", { facing: "south" }, { overwrite: true });
    g.set([32, 17, 16], "chiseled_quartz_block", undefined, { overwrite: true });
    g.set([32, 18, 16], "lantern", { hanging: "false" }, { overwrite: true });
    g.set([40, 17, 16], "chiseled_quartz_block", undefined, { overwrite: true });
    g.set([40, 18, 16], "lantern", { hanging: "false" }, { overwrite: true });

    // Ceremonial Colonnade Pillars flanking the Throne Hall (X=30 and X=42)
    for (const pz of [22, 26, 30, 34]) {
      for (const px of [30, 42]) {
        g.set([px, 16, pz], "chiseled_stone_bricks", undefined, { overwrite: true });
        g.fill([px, 17, pz], [px, 21, pz], "quartz_pillar", { states: { axis: "y" }, overwrite: true });
        g.set([px, 22, pz], "chiseled_stone_bricks", undefined, { overwrite: true });
        // Banners hanging inward on pillars
        const bFace: Direction = px === 30 ? "east" : "west";
        const bx = px === 30 ? px + 1 : px - 1;
        g.set([bx, 20, pz], "red_wall_banner", { facing: bFace }, { overwrite: true });
        g.set([bx, 18, pz], "wall_torch", { facing: bFace }, { overwrite: true });
      }
    }

    // Grand Chandeliers over Throne Room aisle
    placeChandelier(g, 36, 24, 23, 2);
    placeChandelier(g, 36, 24, 31, 2);

    // Side Alcove Display Tables & Potted Ferns in Throne Room
    g.set([28, 16, 24], "dark_oak_stairs", { facing: "west", half: "bottom" }, { overwrite: true });
    g.set([28, 16, 32], "dark_oak_stairs", { facing: "west", half: "bottom" }, { overwrite: true });
    g.set([44, 16, 24], "dark_oak_stairs", { facing: "east", half: "bottom" }, { overwrite: true });
    g.set([44, 16, 32], "dark_oak_stairs", { facing: "east", half: "bottom" }, { overwrite: true });

    // Doors into Throne Room:
    // From West Landing: grand double doors at X=26, Z=27..28 facing east
    g.doubleDoor([26, 16, 27], "dark_oak_door", "east", { carvePassage: true });
    // From Throne Room East into Royal Library: double doors at X=46, Z=27..28 facing east
    g.doubleDoor([46, 16, 27], "dark_oak_door", "east", { carvePassage: true });

    // --- B. GRAND ROYAL LIBRARY (X: 47..57, Z: 14..36, Y: 16..23) ---
    g.fill([47, 15, 14], [57, 15, 36], "dark_oak_planks", { overwrite: true });
    // Blue & Red woven scholar's rug down Library center
    g.fill([50, 16, 18], [54, 16, 32], "blue_carpet", { overwrite: true });
    g.fill([51, 16, 19], [53, 16, 31], "red_carpet", { overwrite: true });

    // Floor-to-ceiling Bookshelf Alcoves along West wall (X=47), North wall (Z=14), South wall (Z=36), and East piers
    // North Library Wall (Z=14, X=48..56, Y=16..21)
    g.fill([48, 16, 14], [56, 20, 14], "bookshelf", { overwrite: true });
    g.fill([48, 21, 14], [56, 21, 14], "dark_oak_slab", { states: { type: "bottom" }, overwrite: true });
    // South Library Wall (Z=36, X=48..56, Y=16..20, leaving stained glass window X=50,54 clear)
    for (const bx of [48, 49, 51, 52, 53, 55, 56]) {
      g.fill([bx, 16, 36], [bx, 20, 36], "bookshelf", { overwrite: true });
    }
    // Projecting Study Bookcase Bays along West & East walls (avoiding doors at X=46 Z=27..28 and East bridge door X=58 Z=21)
    for (const bz of [17, 23, 33]) {
      g.fill([47, 16, bz], [49, 20, bz], "bookshelf", { overwrite: true });
      g.fill([55, 16, bz], [57, 20, bz], "bookshelf", { overwrite: true });
      // Library ladder mounted on front of bookshelf facing south
      g.set([48, 16, bz + 1], "ladder", { facing: "south" }, { overwrite: true });
      g.set([48, 17, bz + 1], "ladder", { facing: "south" }, { overwrite: true });
      g.set([48, 18, bz + 1], "ladder", { facing: "south" }, { overwrite: true });
      g.set([48, 19, bz + 1], "ladder", { facing: "south" }, { overwrite: true });
    }

    // Enchanting Study Centerpiece (X=52, Z=20) surrounded by book lecterns (clear carpet in front of lecterns)
    g.carve([51, 16, 20]);
    g.carve([53, 16, 20]);
    g.set([52, 16, 20], "enchanting_table", undefined, { overwrite: true });
    g.set([50, 16, 20], "lectern", { facing: "east" }, { overwrite: true });
    g.set([54, 16, 20], "lectern", { facing: "west" }, { overwrite: true });

    // Scholar's Reading Tables & Lecterns (Z=27..30, X=51..53) — chairs face INTO the table!
    g.fill([51, 16, 28], [53, 16, 29], "dark_oak_slab", { states: { type: "top" }, overwrite: true });
    g.set([51, 16, 28], "dark_oak_fence", undefined, { overwrite: true });
    g.set([53, 16, 29], "dark_oak_fence", undefined, { overwrite: true });
    g.set([52, 17, 28], "lantern", { hanging: "false" }, { overwrite: true });
    g.set([52, 17, 29], "flower_pot", undefined, { overwrite: true });
    g.set([52, 16, 27], "spruce_stairs", { facing: "north", half: "bottom" }, { overwrite: true });
    g.set([52, 16, 30], "spruce_stairs", { facing: "south", half: "bottom" }, { overwrite: true });
    // Extra study bookshelves & wall torches along Library East & West walls
    g.fill([47, 16, 30], [47, 20, 32], "bookshelf", { overwrite: true });
    g.fill([57, 16, 30], [57, 20, 32], "bookshelf", { overwrite: true });
    g.set([47, 20, 25], "blue_wall_banner", { facing: "east" }, { overwrite: true });
    g.set([57, 20, 25], "blue_wall_banner", { facing: "west" }, { overwrite: true });
    // Extra lecterns facing into the study bays
    g.set([56, 16, 25], "lectern", { facing: "west" }, { overwrite: true });
    g.set([56, 16, 29], "lectern", { facing: "west" }, { overwrite: true });
    g.set([56, 16, 35], "chest", { facing: "north" }, { overwrite: true });

    placeChandelier(g, 52, 24, 20, 2);
    placeChandelier(g, 52, 24, 29, 2);

    // --- C. UPPER STAIR HALL & ASCENDING STAIRS TO KEEP ROOF (X: 19..25, Z: 14..36) ---
    // Upper Staircase climbs SOUTH at X=23..24 from Z=25 (Y=16) up to Z=33 (Y=24), entering Roof Stairhouse!
    for (let i = 0; i < 9; i++) {
      const sz = 25 + i;
      const sy = 16 + i;
      for (const sx of [23, 24]) {
        g.fill([sx, 16, sz], [sx, sy - 1, sz], "stone_bricks", { overwrite: true });
        g.set([sx, sy, sz], "spruce_stairs", { facing: "south", half: "bottom" }, { overwrite: true });
        // Carve 4 blocks headroom above every step (cuts through Y=24 roof slab cleanly!)
        g.carveBox([sx, sy + 1, sz], [sx, sy + 4, sz]);
      }
    }
    // Sheltered Stone Stairhouse Penthouse on Keep Roof covering the upper stair shaft (X=22..25, Z=27..36, Y=25..29)
    g.scatter([22, 25, 27], [25, 28, 36], WALL_PALETTE, { mode: "walls", seed: 810, overwrite: true });
    g.carveBox([23, 25, 28], [24, 28, 35]);
    g.fill([22, 29, 27], [25, 29, 36], "deepslate_tile_slab", { states: { type: "bottom" }, overwrite: true });
    // Stairhouse door opening out onto Keep Roof Battlements (North-East side at X=25, Z=34 facing east)
    g.set([23, 24, 34], "stone_bricks", undefined, { overwrite: true });
    g.set([24, 24, 34], "stone_bricks", undefined, { overwrite: true });
    g.set([25, 24, 34], "stone_bricks", undefined, { overwrite: true });
    g.carveBox([25, 25, 34], [26, 26, 34]);
    g.door([25, 25, 34], "spruce_door", "east", { hinge: "left" });
    g.set([23, 28, 34], "lantern", { hanging: "true" }, { overwrite: true });

    // Second-floor landing decor
    placeSmallChandelier(g, 22, 24, 20, 2);
    g.set([22, 16, 14], "chest", { facing: "south" }, { overwrite: true });
    g.set([23, 16, 14], "barrel", { facing: "south" }, { overwrite: true });
    g.set([25, 20, 20], "red_wall_banner", { facing: "west" }, { overwrite: true });

    // Mark 2nd Floor interiors for roof-leak verification
    g.markInterior([27, 16, 14], [45, 23, 36]);
    g.markInterior([47, 16, 14], [57, 23, 36]);
  });

  // =========================================================================
  // 9. WEST BAILEY WING: GUARD BARRACKS & ARMORY (X: 11..22, Z: 40..57, Y: 6..15)
  // =========================================================================
  b.group("barracks_and_armory", (g) => {
    // Timber-and-stone walls enclosing X=11..22, Z=40..57 (backs against West Curtain Wall X=10!)
    g.fill([11, 6, 40], [22, 6, 57], "spruce_planks", { overwrite: true });
    // Stone foundation plinth at y=7, oak/white-concrete half-timbered upper walls y=8..11
    g.scatter([11, 7, 40], [22, 7, 57], BASE_PALETTE, { mode: "walls", seed: 901, overwrite: true });
    g.fill([11, 8, 40], [22, 11, 57], "calcite", { mode: "walls", overwrite: true });
    // Keep West back wall (X=10) as stone curtain wall; clear X=11 interior!
    g.carveBox([11, 7, 41], [21, 11, 56]);
    // Interior partition dividing Armory (North: Z=41..47) and Barracks (South: Z=49..56) at Z=48
    g.fill([11, 7, 48], [21, 11, 48], "stone_bricks", { overwrite: true });

    // Exposed Dark Oak Timber Framing on East courtyard facade (X=22)
    for (const tz of [40, 44, 48, 52, 57]) {
      g.fill([22, 7, tz], [22, 11, tz], "dark_oak_log", { states: { axis: "y" }, overwrite: true });
    }
    g.fill([11, 11, 40], [22, 11, 57], "dark_oak_log", { mode: "walls", states: { axis: "z" }, overwrite: true });
    // Solid timber ceiling at Y=12
    g.fill([11, 12, 40], [22, 12, 57], "spruce_planks", { overwrite: true });

    // Lean-to Sloped Deepslate Roof rising from East eaves (X=23, Y=12) up to West Curtain Wall (X=11, Y=15)
    // Stays cleanly at Z=41..57 so it never collides with Keep SW corner turret (Z<=40)!
    for (let x = 23; x >= 11; x--) {
      const step = Math.floor((23 - x) / 3);
      const ry = 12 + step;
      g.fill([x, ry, 41], [x, ry, 57], "deepslate_tile_stairs", {
        states: { facing: "west", half: "bottom" },
        overwrite: true,
      });
      if (ry > 12) {
        g.fill([x, 12, 40], [x, ry, 40], "stone_bricks", { overwrite: true });
        g.fill([x, 12, 57], [x, ry - 1, 57], "stone_bricks", { overwrite: true });
      }
    }
    // Trim overhang eaves at Z=58 on south end only (clear of towers)
    g.fill([12, 12, 58], [23, 12, 58], "deepslate_tile_slab", { states: { type: "top" }, overwrite: true });

    // Courtyard Windows on East Facade (X=22)
    for (const wz of [42, 46, 50, 55]) {
      g.set([22, 9, wz], "glass_pane", undefined, { overwrite: true });
      g.set([22, 10, wz], "glass_pane", undefined, { overwrite: true });
    }

    // Doors:
    // Armory courtyard door at (22, 7, 45) facing east
    g.carveBox([21, 7, 45], [23, 8, 45]);
    g.door([22, 7, 45], "spruce_door", "east", { hinge: "left" });
    // Barracks courtyard door at (22, 7, 53) facing east
    g.carveBox([21, 7, 53], [23, 8, 53]);
    g.door([22, 7, 53], "spruce_door", "east", { hinge: "left" });
    // Connecting doorway between Armory & Barracks at (16, 7, 48) facing north
    g.carveBox([16, 7, 47], [16, 8, 49]);
    g.door([16, 7, 48], "spruce_door", "north", { hinge: "left" });
    // Exterior lanterns beside courtyard doors
    g.set([23, 9, 44], "wall_torch", { facing: "east" }, { overwrite: true });
    g.set([23, 9, 52], "wall_torch", { facing: "east" }, { overwrite: true });

    // --- A. ARMORY & BLACKSMITH FORGE (X: 11..21, Z: 41..47, Y: 7..11) ---
    g.fill([11, 6, 41], [21, 6, 47], "polished_andesite", { overwrite: true });
    // Dark oak vertical timber posts inside Armory North wall for medieval half-timber look
    for (const tx of [14, 18]) {
      g.fill([tx, 7, 40], [tx, 11, 40], "dark_oak_log", { states: { axis: "y" }, overwrite: true });
    }
    // Stone forge chimney hood above blast furnaces
    g.fill([12, 8, 41], [13, 11, 41], "stone_bricks", { overwrite: true });
    g.set([16, 9, 41], "red_wall_banner", { facing: "south" }, { overwrite: true });
    // Forge & Smithy along North Wall (Z=41, facing south into room!)
    g.set([12, 7, 41], "blast_furnace", { facing: "south", lit: "true" }, { overwrite: true });
    g.set([13, 7, 41], "blast_furnace", { facing: "south", lit: "true" }, { overwrite: true });
    g.set([14, 7, 41], "cauldron", undefined, { overwrite: true });
    g.set([15, 7, 41], "smithing_table", undefined, { overwrite: true });
    g.set([17, 7, 41], "anvil", { facing: "south" }, { overwrite: true });
    g.set([18, 7, 41], "grindstone", { face: "floor", facing: "south" }, { overwrite: true });
    g.set([20, 7, 41], "barrel", { facing: "south" }, { overwrite: true });

    // Weapon & Armor Racks along West Curtain Wall (X=11, facing east!)
    for (const az of [43, 45, 47]) {
      g.set([11, 7, az], "polished_deepslate", undefined, { overwrite: true });
      g.set([11, 8, az], "oak_fence", undefined, { overwrite: true });
      g.set([11, 9, az], "iron_bars", undefined, { overwrite: true });
    }
    // Armor & Gear Chests facing east
    g.set([11, 7, 44], "chest", { facing: "east" }, { overwrite: true });
    g.set([11, 7, 46], "chest", { facing: "east" }, { overwrite: true });
    // Central Weapon Inspection Table (X=16..18, Z=44)
    g.set([16, 7, 44], "dark_oak_fence", undefined, { overwrite: true });
    g.set([17, 7, 44], "dark_oak_slab", { type: "top" }, { overwrite: true });
    g.set([18, 7, 44], "dark_oak_fence", undefined, { overwrite: true });
    g.set([17, 8, 44], "lantern", { hanging: "false" }, { overwrite: true });
    // Armory ceiling lanterns
    g.set([14, 11, 44], "lantern", { hanging: "true" }, { overwrite: true });
    g.set([19, 11, 44], "lantern", { hanging: "true" }, { overwrite: true });

    // --- B. GUARD BARRACKS (X: 11..21, Z: 49..56, Y: 7..11) ---
    // Warm crimson barracks rug down central aisle
    g.fill([14, 7, 50], [16, 7, 54], "red_carpet", { overwrite: true });
    // Half-timber dark oak posts along South wall
    for (const tx of [14, 18]) {
      g.fill([tx, 7, 57], [tx, 11, 57], "dark_oak_log", { states: { axis: "y" }, overwrite: true });
    }
    // 4 Guard Beds along West wall (head at X=11, foot at X=12 -> facing west!)
    placeBed(g, [12, 7, 50], "west", "red");
    placeBed(g, [12, 7, 52], "west", "red");
    placeBed(g, [12, 7, 54], "west", "blue");
    placeBed(g, [12, 7, 56], "west", "blue");
    // Bedside nightstands & torches between guard beds
    g.set([11, 7, 51], "barrel", { facing: "east" }, { overwrite: true });
    g.set([11, 7, 53], "barrel", { facing: "east" }, { overwrite: true });
    g.set([11, 8, 53], "lantern", { hanging: "false" }, { overwrite: true });
    g.set([11, 7, 55], "barrel", { facing: "east" }, { overwrite: true });
    // Footlocker chests along South wall (facing north into room!)
    g.set([15, 7, 56], "chest", { facing: "north" }, { overwrite: true });
    g.set([17, 7, 56], "chest", { facing: "north" }, { overwrite: true });
    g.set([19, 7, 56], "barrel", { facing: "north" }, { overwrite: true });
    g.set([20, 7, 56], "barrel", { facing: "north" }, { overwrite: true });
    // Guard Mess Table & Stools in Barracks center (chairs face INTO the table!)
    g.set([17, 7, 52], "oak_fence", undefined, { overwrite: true });
    g.set([18, 7, 52], "oak_slab", { type: "top" }, { overwrite: true });
    g.set([17, 8, 52], "lantern", { hanging: "false" }, { overwrite: true });
    g.set([17, 7, 51], "spruce_stairs", { facing: "north", half: "bottom" }, { overwrite: true });
    g.set([18, 7, 53], "spruce_stairs", { facing: "south", half: "bottom" }, { overwrite: true });
    // Wall banners & ceiling lanterns
    g.set([14, 11, 52], "lantern", { hanging: "true" }, { overwrite: true });
    g.set([19, 11, 51], "lantern", { hanging: "true" }, { overwrite: true });
    g.set([19, 9, 49], "red_wall_banner", { facing: "south" }, { overwrite: true });
    g.set([16, 9, 56], "blue_wall_banner", { facing: "north" }, { overwrite: true });

    // Mark Armory & Barracks as enclosed interiors
    g.markInterior([11, 7, 41], [21, 11, 47]);
    g.markInterior([11, 7, 49], [21, 11, 56]);
  });

  // =========================================================================
  // 10. INNER BAILEY COURTYARD FEATURES (Well, Stables, Archery Range, Lamps)
  // =========================================================================
  b.group("courtyard_details", (g) => {
    // --- A. CENTRAL ROOFED COURTYARD WELL / FOUNTAIN (centered at X=38, Z=48) ---
    g.fill([36, 7, 46], [40, 7, 50], "stone_bricks", { mode: "walls", overwrite: true });
    g.fill([37, 6, 47], [39, 6, 49], "cobblestone", { overwrite: true });
    g.fill([37, 7, 47], [39, 7, 49], "water", { overwrite: true });
    g.set([38, 7, 48], "chiseled_stone_bricks", undefined, { overwrite: true });
    // 4 Corner Fence Posts + Pitched Timber/Deepslate Well Canopy
    for (const [wx, wz] of [[36, 46], [40, 46], [36, 50], [40, 50]] as const) {
      g.set([wx, 8, wz], "spruce_fence", undefined, { overwrite: true });
      g.set([wx, 9, wz], "spruce_fence", undefined, { overwrite: true });
    }
    g.fill([36, 10, 46], [40, 10, 50], "deepslate_tile_slab", { states: { type: "bottom" }, overwrite: true });
    g.fill([37, 11, 47], [39, 11, 49], "deepslate_tiles", { overwrite: true });
    g.set([38, 12, 48], "deepslate_tile_slab", { type: "bottom" }, { overwrite: true });
    g.set([38, 10, 48], "iron_chain", { axis: "y" }, { overwrite: true });
    g.set([38, 9, 48], "lantern", { hanging: "true" }, { overwrite: true });

    // --- B. EAST COURTYARD ROYAL STABLES (X: 55..65, Z: 42..55) ---
    g.fill([55, 6, 42], [65, 6, 55], "coarse_dirt", { overwrite: true });
    // Timber stall posts & partitions
    for (const sz of [42, 46, 50, 54]) {
      g.fill([56, 7, sz], [56, 10, sz], "spruce_log", { states: { axis: "y" }, overwrite: true });
      g.fill([64, 7, sz], [64, 11, sz], "spruce_log", { states: { axis: "y" }, overwrite: true });
      if (sz > 42 && sz < 54) {
        g.fill([57, 7, sz], [63, 8, sz], "spruce_fence", { overwrite: true });
      }
    }
    // End walls & sloped timber roof (Y=11..13 so hanging stall lanterns at Y=10 attach cleanly underneath!)
    g.fill([57, 7, 42], [64, 11, 42], "spruce_planks", { overwrite: true });
    g.fill([57, 7, 54], [64, 11, 54], "spruce_planks", { overwrite: true });
    for (let x = 55; x <= 65; x++) {
      const ry = 11 + Math.floor((x - 55) / 4);
      g.fill([x, ry, 41], [x, ry, 55], "spruce_stairs", { states: { facing: "east", half: "bottom" }, overwrite: true });
    }
    // Stall gates, hay bales, water troughs & lanterns
    for (const sz of [44, 48, 52]) {
      g.set([56, 7, sz], "spruce_fence_gate", { facing: "west" }, { overwrite: true });
      g.set([63, 7, sz], "hay_block", undefined, { overwrite: true });
      g.set([63, 8, sz - 1], "hay_block", undefined, { overwrite: true });
      g.set([63, 7, sz - 1], "hay_block", undefined, { overwrite: true });
      g.set([61, 7, sz + 1], "cauldron", undefined, { overwrite: true });
      g.set([58, 10, sz], "lantern", { hanging: "true" }, { overwrite: true });
    }

    // --- C. COURTYARD ARCHERY RANGE (East-North yard X: 58..64, Z: 27..35) ---
    g.set([64, 7, 30], "hay_block", undefined, { overwrite: true });
    g.set([64, 8, 30], "target", undefined, { overwrite: true });
    g.set([64, 7, 33], "hay_block", undefined, { overwrite: true });
    g.set([64, 8, 33], "target", undefined, { overwrite: true });
    g.fill([59, 7, 29], [59, 7, 34], "oak_fence", { overwrite: true });
    g.set([59, 8, 29], "lantern", { hanging: "false" }, { overwrite: true });
    g.set([59, 8, 34], "lantern", { hanging: "false" }, { overwrite: true });

    // --- D. COURTYARD GARDENS, TREES & LAMP POSTS ---
    placeTree(g, 28, 7, 45, 4, "oak_leaves");
    placeTree(g, 48, 7, 45, 4, "oak_leaves");
    // Decorative hedges & flowers in courtyard lawns
    for (const [hx, hz] of [[28, 52], [29, 52], [47, 52], [48, 52]] as const) {
      g.set([hx, 7, hz], "oak_leaves", { persistent: "true" }, { overwrite: true });
    }
    // Courtyard lamp posts lining the central royal avenue
    for (const lz of [40, 46, 52, 58]) {
      placeLampPost(g, 34, 7, lz, 4);
      placeLampPost(g, 42, 7, lz, 4);
    }
    // Royal guard banners flanking Keep approach
    placeLampPost(g, 24, 7, 40, 3);
    placeLampPost(g, 52, 7, 40, 3);
  });
});
