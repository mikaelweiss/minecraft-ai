import { part } from "/Volumes/The Vault/mcai-bench/repo/src/index.ts";

type Builder = Parameters<Parameters<typeof part>[1]>[0];
type Facing = "north" | "south" | "east" | "west";

// Deterministic hash for natural weathered masonry variation
function hash(x: number, y: number, z: number): number {
  let n = (x * 374761393 + y * 668265263 + z * 2147483647) | 0;
  n = (n ^ (n >> 13)) * 1274126177;
  return ((n ^ (n >> 16)) >>> 0) % 100;
}

function stoneWallBlock(x: number, y: number, z: number): string {
  const h = hash(x, y, z);
  if (y <= 6) {
    if (h < 55) return "deepslate_bricks";
    if (h < 72) return "cracked_deepslate_bricks";
    if (h < 86) return "mossy_stone_bricks";
    return "cobblestone";
  }
  if (h < 68) return "stone_bricks";
  if (h < 80) return "cracked_stone_bricks";
  if (h < 88 && y <= 11) return "mossy_stone_bricks";
  if (h < 94) return "andesite";
  return "cobblestone";
}

function courtyardBlock(x: number, z: number): string {
  // Main north-south royal avenue (X: 21..24)
  if (x >= 21 && x <= 24 && z >= 21 && z <= 35) {
    return (x + z) % 2 === 0 ? "polished_andesite" : "stone_bricks";
  }
  if ((x === 20 || x === 25) && z >= 21 && z <= 35) {
    return "deepslate_bricks";
  }
  // Cross avenue (Z: 27..28)
  if ((z === 27 || z === 28) && x >= 15 && x <= 30) {
    return (x + z) % 2 === 0 ? "polished_andesite" : "stone_bricks";
  }
  const h = hash(x, 5, z);
  if (h < 45) return "cobblestone";
  if (h < 72) return "stone_bricks";
  if (h < 88) return "andesite";
  return "mossy_cobblestone";
}

function placeTexturedBox(
  b: Builder,
  x1: number,
  y1: number,
  z1: number,
  x2: number,
  y2: number,
  z2: number,
  wallOnly = true
) {
  for (let x = x1; x <= x2; x++) {
    for (let y = y1; y <= y2; y++) {
      for (let z = z1; z <= z2; z++) {
        if (wallOnly && x > x1 && x < x2 && z > z1 && z < z2) continue;
        // Quoining on corners
        const isCorner = (x === x1 || x === x2) && (z === z1 || z === z2);
        const block = isCorner
          ? y % 2 === 0
            ? "polished_deepslate"
            : "deepslate_bricks"
          : stoneWallBlock(x, y, z);
        b.set([x, y, z], block);
      }
    }
  }
}

// Places a valid paired bed (foot at [x,y,z], head in `facing` direction)
function placeBed(
  b: Builder,
  x: number,
  y: number,
  z: number,
  facing: Facing,
  color = "red_bed"
) {
  const dx = facing === "east" ? 1 : facing === "west" ? -1 : 0;
  const dz = facing === "south" ? 1 : facing === "north" ? -1 : 0;
  b.set([x, y, z], `${color}[facing=${facing},part=foot]`);
  b.set([x + dx, y, z + dz], `${color}[facing=${facing},part=head]`);
}

// Places an arched doorway opening in a wall along X or Z
function carveArch(
  b: Builder,
  x1: number,
  yFloor: number,
  z1: number,
  x2: number,
  z2: number,
  height = 3
) {
  b.carveBox([x1, yFloor + 1, z1], [x2, yFloor + height, z2]);
}

// Places a chandelier hanging cleanly from ceilingY down to hangY
function placeChandelier(
  b: Builder,
  x: number,
  ceilingY: number,
  z: number,
  drop = 2
) {
  for (let dy = 1; dy < drop; dy++) {
    b.set([x, ceilingY - dy, z], "iron_chain[axis=y]");
  }
  const hubY = ceilingY - drop;
  b.set([x, hubY, z], "dark_oak_fence");
  b.set([x, hubY - 1, z], "lantern[hanging=true]");
  const arms: [number, number][] = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];
  for (const [dx, dz] of arms) {
    b.set([x + dx, hubY, z + dz], "dark_oak_fence");
    b.set([x + dx, hubY + 1, z + dz], "lantern[hanging=false]");
  }
}

// Places crenellated merlons along a horizontal span
function placeCrenellationsX(
  b: Builder,
  x1: number,
  x2: number,
  y: number,
  z: number,
  parity = 0
) {
  for (let x = x1; x <= x2; x++) {
    b.set([x, y, z], stoneWallBlock(x, y, z));
    if ((x + parity) % 2 === 0 || x === x1 || x === x2) {
      b.set([x, y + 1, z], stoneWallBlock(x, y + 1, z));
      b.set([x, y + 2, z], "stone_brick_slab[type=bottom]");
    }
  }
}

function placeCrenellationsZ(
  b: Builder,
  z1: number,
  z2: number,
  y: number,
  x: number,
  parity = 0
) {
  for (let z = z1; z <= z2; z++) {
    b.set([x, y, z], stoneWallBlock(x, y, z));
    if ((z + parity) % 2 === 0 || z === z1 || z === z2) {
      b.set([x, y + 1, z], stoneWallBlock(x, y + 1, z));
      b.set([x, y + 2, z], "stone_brick_slab[type=bottom]");
    }
  }
}

// Corner tower builder (9x9 footprint, Y=5..30 with internal stairs & spire)
function buildCornerTower(
  b: Builder,
  ox: number,
  oz: number,
  doorSide: Facing,
  wallWalkExits: Facing[],
  doorOffset = 4
) {
  const x1 = ox;
  const x2 = ox + 8;
  const z1 = oz;
  const z2 = oz + 8;

  // Main tower shaft (Y = 5..18)
  placeTexturedBox(b, x1, 5, z1, x2, 18, z2, true);

  // Decorative stringcourses at Y=12 and Y=18
  for (let x = x1; x <= x2; x++) {
    b.set([x, 12, z1], "chiseled_stone_bricks");
    b.set([x, 12, z2], "chiseled_stone_bricks");
  }
  for (let z = z1; z <= z2; z++) {
    b.set([x1, 12, z], "chiseled_stone_bricks");
    b.set([x2, 12, z], "chiseled_stone_bricks");
  }

  // Floors inside tower (Y=5, Y=12, Y=18)
  b.fill([x1 + 1, 5, z1 + 1], [x2 - 1, 5, z2 - 1], "stone_bricks");
  b.fill([x1 + 1, 12, z1 + 1], [x2 - 1, 12, z2 - 1], "spruce_planks");
  b.fill([x1 + 1, 18, z1 + 1], [x2 - 1, 18, z2 - 1], "stone_bricks");

  // Clear tower interior levels
  b.carveBox([x1 + 1, 6, z1 + 1], [x2 - 1, 11, z2 - 1]);
  b.carveBox([x1 + 1, 13, z1 + 1], [x2 - 1, 17, z2 - 1]);

  // Central stone pillar inside tower for spiral staircase support
  b.fill([ox + 4, 6, oz + 4], [ox + 4, 18, oz + 4], "polished_deepslate");

  // Internal perimeter stairs: Ground (Y=6) -> Wall-walk (Y=12)
  // Path runs clockwise around inner perimeter leaving doorway clear
  // South run (Z = z1+6, X from x1+2 to x1+6 climbing east -> wait, let's build a clean 6-step flight along inner north & east walls!)
  // Steps 1..6 along X = x1+2..x1+6 at Z = z1+2? Let's trace exact walkable 7 steps from Y=6 to Y=12:
  // Standing on floor Y=5 (feet Y=6) at (ox+2, 6, oz+2):
  // Step 1: (ox+3, 6, oz+2) stair facing=east
  // Step 2: (ox+4, 7, oz+2) stair facing=east
  // Step 3: (ox+5, 8, oz+2) stair facing=east
  // Step 4: (ox+6, 9, oz+2) stair facing=east -> corner landing (ox+6, 9, oz+3) solid? No, keep turning:
  // Actually 7 steps: Y=6,7,8,9,10,11,12!
  const lowerSteps: [number, number, number, Facing][] = [
    [ox + 2, 6, oz + 2, "east"],
    [ox + 3, 7, oz + 2, "east"],
    [ox + 4, 8, oz + 2, "east"],
    [ox + 5, 9, oz + 2, "east"],
    [ox + 6, 9, oz + 2, "east"], // landing at Y=9
    [ox + 6, 10, oz + 3, "south"],
    [ox + 6, 11, oz + 4, "south"],
    [ox + 6, 12, oz + 5, "south"],
  ];
  // Put solid support under each step and carve Y=12 headroom above steps
  for (let i = 0; i < lowerSteps.length; i++) {
    const [sx, sy, sz, sf] = lowerSteps[i];
    if (i === 4) {
      b.set([sx, sy, sz], "stone_bricks");
    } else {
      b.set([sx, sy, sz], `stone_brick_stairs[facing=${sf}]`);
    }
    if (sy > 6) {
      b.set([sx, sy - 1, sz], "stone_bricks");
    }
    if (sy >= 8 && sy < 12) {
      b.carve([sx, 12, sz]);
    }
  }
  // Extra headroom carve at Y=12 above the landing/turn
  b.carve([ox + 5, 12, oz + 2]);
  b.carve([ox + 6, 12, oz + 2]);
  b.carve([ox + 6, 12, oz + 3]);
  b.carve([ox + 6, 12, oz + 4]);
  // Safety parapet on Y=13 beside stairwell opening
  b.set([ox + 5, 13, oz + 3], "stone_brick_wall");
  b.set([ox + 5, 13, oz + 4], "stone_brick_wall");

  // Second flight: Wall-walk (Y=13) -> Battlement top (Y=19)
  const upperSteps: [number, number, number, Facing][] = [
    [ox + 5, 13, oz + 6, "west"],
    [ox + 4, 14, oz + 6, "west"],
    [ox + 3, 15, oz + 6, "west"],
    [ox + 2, 15, oz + 6, "west"], // landing at Y=15
    [ox + 2, 16, oz + 5, "north"],
    [ox + 2, 17, oz + 4, "north"],
    [ox + 2, 18, oz + 3, "north"],
  ];
  for (let i = 0; i < upperSteps.length; i++) {
    const [sx, sy, sz, sf] = upperSteps[i];
    if (i === 3) {
      b.set([sx, sy, sz], "stone_bricks");
    } else {
      b.set([sx, sy, sz], `stone_brick_stairs[facing=${sf}]`);
    }
    if (sy > 13) {
      b.set([sx, sy - 1, sz], "stone_bricks");
    }
    if (sy >= 15 && sy < 18) {
      b.carve([sx, 18, sz]);
    }
  }
  b.carve([ox + 2, 18, oz + 5]);
  b.carve([ox + 2, 18, oz + 4]);
  b.set([ox + 3, 19, oz + 5], "stone_brick_wall");
  b.set([ox + 3, 19, oz + 4], "stone_brick_wall");

  // Tower interior furnishing & lighting
  b.set([ox + 4, 10, oz + 3], "wall_torch[facing=north]");
  b.set([ox + 4, 10, oz + 5], "wall_torch[facing=south]");
  b.set([ox + 4, 16, oz + 3], "wall_torch[facing=north]");
  b.set([ox + 4, 16, oz + 5], "wall_torch[facing=south]");
  b.set([ox + 4, 6, oz + 6], "barrel[facing=up]");
  b.set([ox + 5, 6, oz + 6], "chest[facing=north]");
  b.set([ox + 6, 13, oz + 6], "barrel[facing=up]");

  // Arrow slits on outer faces at Y=8..9 and Y=14..15
  const slitY = [8, 9, 14, 15];
  for (const sy of slitY) {
    b.carve([ox + 4, sy, z1]);
    b.carve([ox + 4, sy, z2]);
    b.carve([x1, sy, oz + 4]);
    b.carve([x2, sy, oz + 4]);
    b.set([ox + 4, sy, z1], "iron_bars");
    b.set([ox + 4, sy, z2], "iron_bars");
    b.set([x1, sy, oz + 4], "iron_bars");
    b.set([x2, sy, oz + 4], "iron_bars");
  }

  // Ground-level doorway
  if (doorSide === "east") {
    b.carveBox([x2, 6, oz + doorOffset], [x2, 7, oz + doorOffset]);
    b.door([x2, 6, oz + doorOffset], "spruce_door", "east");
  } else if (doorSide === "west") {
    b.carveBox([x1, 6, oz + doorOffset], [x1, 7, oz + doorOffset]);
    b.door([x1, 6, oz + doorOffset], "spruce_door", "west");
  } else if (doorSide === "south") {
    b.carveBox([ox + doorOffset, 6, z2], [ox + doorOffset, 7, z2]);
    b.door([ox + doorOffset, 6, z2], "spruce_door", "south");
  } else {
    b.carveBox([ox + doorOffset, 6, z1], [ox + doorOffset, 7, z1]);
    b.door([ox + doorOffset, 6, z1], "spruce_door", "north");
  }

  // Wall-walk archway exits at Y=13..15
  for (const exit of wallWalkExits) {
    if (exit === "east") {
      b.carveBox([x2, 13, oz + 3], [x2, 15, oz + 5]);
    } else if (exit === "west") {
      b.carveBox([x1, 13, oz + 3], [x1, 15, oz + 5]);
    } else if (exit === "south") {
      b.carveBox([ox + 3, 13, z2], [ox + 5, 15, z2]);
    } else if (exit === "north") {
      b.carveBox([ox + 3, 13, z1], [ox + 5, 15, z1]);
    }
  }

  // Corbelled machicolation overhang at Y=18 (projects 1 block outside tower, clamped >= 0)
  for (let x = x1 - 1; x <= x2 + 1; x++) {
    if (x >= 0 && x <= 45) {
      if (z1 - 1 >= 0) {
        b.set([x, 18, z1 - 1], "stone_brick_stairs[facing=south,half=top]");
      }
      if (z2 + 1 <= 44) {
        b.set([x, 18, z2 + 1], "stone_brick_stairs[facing=north,half=top]");
      }
    }
  }
  for (let z = z1; z <= z2; z++) {
    if (x1 - 1 >= 0) {
      b.set([x1 - 1, 18, z], "stone_brick_stairs[facing=east,half=top]");
    }
    if (x2 + 1 <= 45) {
      b.set([x2 + 1, 18, z], "stone_brick_stairs[facing=west,half=top]");
    }
  }

  // Battlement parapet ring at Y=19..21 (directly above tower walls x1..x2, z1..z2)
  placeCrenellationsX(b, x1, x2, 19, z1, 0);
  placeCrenellationsX(b, x1, x2, 19, z2, 0);
  placeCrenellationsZ(b, z1, z2, 19, x1, 0);
  placeCrenellationsZ(b, z1, z2, 19, x2, 0);

  // Corner lanterns on tower battlements
  b.set([x1, 21, z1], "lantern[hanging=false]");
  b.set([x2, 21, z1], "lantern[hanging=false]");
  b.set([x1, 21, z2], "lantern[hanging=false]");
  b.set([x2, 21, z2], "lantern[hanging=false]");

  // Steep recessed Deepslate Tile Spire Roof (supported on 4 corner pillars at Y=19..21)
  const px1 = ox + 2;
  const px2 = ox + 6;
  const pz1 = oz + 2;
  const pz2 = oz + 6;
  // 4 stone pillars supporting spire canopy so battlement walk stays open underneath!
  for (const px of [px1, px2]) {
    for (const pz of [pz1, pz2]) {
      b.fill([px, 19, pz], [px, 21, pz], "deepslate_bricks");
    }
  }
  // Solid roof ceiling deck at Y=22 (5x5 resting cleanly on all 4 pillars)
  b.fill([px1, 22, pz1], [px2, 22, pz2], "deepslate_tiles");
  // Roof eaves & stepped pyramidal spire (Y=22..25), fully connected orthogonally
  for (let layer = 0; layer <= 2; layer++) {
    const ry = 22 + layer;
    const rx1 = ox + 1 + layer;
    const rx2 = ox + 7 - layer;
    const rz1 = oz + 1 + layer;
    const rz2 = oz + 7 - layer;
    // Solid inner core for layers 1..2 so each ring rests directly on the layer below
    if (layer >= 1) {
      b.fill([rx1 + 1, ry, rz1 + 1], [rx2 - 1, ry, rz2 - 1], "deepslate_tiles");
    }
    for (let x = rx1; x <= rx2; x++) {
      for (let z = rz1; z <= rz2; z++) {
        const onEdge = x === rx1 || x === rx2 || z === rz1 || z === rz2;
        if (!onEdge) continue;
        if (x === rx1 && z > rz1 && z < rz2) {
          b.set([x, ry, z], "deepslate_tile_stairs[facing=east]");
        } else if (x === rx2 && z > rz1 && z < rz2) {
          b.set([x, ry, z], "deepslate_tile_stairs[facing=west]");
        } else if (z === rz1 && x > rx1 && x < rx2) {
          b.set([x, ry, z], "deepslate_tile_stairs[facing=south]");
        } else if (z === rz2 && x > rx1 && x < rx2) {
          b.set([x, ry, z], "deepslate_tile_stairs[facing=north]");
        } else {
          b.set([x, ry, z], "deepslate_tiles");
        }
      }
    }
  }
  // Upper spire cap & sleek finial flagpole
  b.set([ox + 4, 25, oz + 4], "deepslate_tiles");
  b.set([ox + 4, 26, oz + 4], "deepslate_tiles");
  b.set([ox + 4, 27, oz + 4], "deepslate_tile_wall");
  b.set([ox + 4, 28, oz + 4], "deepslate_tile_wall");
  b.set([ox + 4, 29, oz + 4], "lightning_rod[facing=up]");
  b.set([ox + 5, 26, oz + 4], "red_wall_banner[facing=east]");
}

export default part("ironcrest_citadel", (b) => {
  // =========================================================================
  // 1. FORTIFIED STONE PLINTH, MOAT & GRAND ENTRY CAUSEWAY (Y = 0..5)
  // =========================================================================
  b.group("plinth_and_moat", (g) => {
    // Solid foundation floor under the entire 46x45 footprint
    g.fill([0, 0, 0], [45, 0, 44], "deepslate_bricks");

    // Raised fortified plinth for the castle body (X: 1..44, Z: 1..40, Y: 1..5)
    g.fill([1, 1, 1], [44, 4, 40], "stone");
    // Textured outer plinth facade
    placeTexturedBox(g, 1, 1, 1, 44, 5, 40, true);

    // Outer sloped stone batter skirt at Y=1..2 along W, E, N edges
    for (let z = 1; z <= 40; z++) {
      g.set([0, 1, z], "deepslate_bricks");
      g.set([0, 2, z], "deepslate_brick_stairs[facing=east]");
      g.set([45, 1, z], "deepslate_bricks");
      g.set([45, 2, z], "deepslate_brick_stairs[facing=west]");
    }
    for (let x = 1; x <= 44; x++) {
      g.set([x, 1, 0], "deepslate_bricks");
      g.set([x, 2, 0], "deepslate_brick_stairs[facing=south]");
    }

    // Courtyard paving at Y=5
    for (let x = 2; x <= 43; x++) {
      for (let z = 2; z <= 39; z++) {
        g.set([x, 5, z], courtyardBlock(x, z));
      }
    }

    // South Defensive Moat (enclosed water basins flanking the causeway)
    // West moat wall rim
    g.fill([0, 1, 40], [18, 2, 44], "deepslate_bricks", { mode: "walls" });
    g.fill([0, 2, 44], [18, 2, 44], "stone_brick_slab[type=bottom]");
    // East moat wall rim
    g.fill([27, 1, 40], [45, 2, 44], "deepslate_bricks", { mode: "walls" });
    g.fill([27, 2, 44], [45, 2, 44], "stone_brick_slab[type=bottom]");
    // Fill enclosed water basins cleanly at Y=1
    g.fill([1, 1, 41], [17, 1, 43], "water");
    g.fill([28, 1, 41], [44, 1, 43], "water");
    // Corner moat piers with lanterns
    for (const mx of [0, 18, 27, 45]) {
      g.fill([mx, 1, 44], [mx, 3, 44], "polished_deepslate");
      g.set([mx, 4, 44], "lantern[hanging=false]");
    }

    // Grand Approach Bridge / Staircase (X: 19..26, Z: 40..44)
    // Steps climb from ground Y=1 (Z=44) up to courtyard level Y=5 (Z=40)
    for (let i = 0; i < 5; i++) {
      const sz = 44 - i;
      const sy = 1 + i;
      g.fill([19, 1, sz], [26, sy - 1, sz], "deepslate_bricks");
      for (let x = 20; x <= 25; x++) {
        g.set([x, sy, sz], "stone_brick_stairs[facing=north]");
      }
      // Flanking stepped stone parapets at X=19 and X=26
      g.set([19, sy, sz], "polished_deepslate");
      g.set([19, sy + 1, sz], "stone_brick_wall");
      g.set([26, sy, sz], "polished_deepslate");
      g.set([26, sy + 1, sz], "stone_brick_wall");
    }
    // Bridge entrance lanterns
    g.set([19, 2, 44], "polished_deepslate");
    g.set([19, 3, 44], "lantern[hanging=false]");
    g.set([26, 2, 44], "polished_deepslate");
    g.set([26, 3, 44], "lantern[hanging=false]");
    g.set([19, 6, 40], "lantern[hanging=false]");
    g.set([26, 6, 40], "lantern[hanging=false]");
  });

  // =========================================================================
  // 2. FOUR CORNER TOWERS
  // =========================================================================
  b.group("corner_towers", (g) => {
    g.group("sw_tower", (t) => buildCornerTower(t, 1, 32, "east", ["north", "east"], 3));
    g.group("se_tower", (t) => buildCornerTower(t, 36, 32, "west", ["north", "west"], 3));
    g.group("nw_tower", (t) => buildCornerTower(t, 1, 1, "south", ["south", "east"], 6));
    g.group("ne_tower", (t) => buildCornerTower(t, 36, 1, "south", ["south", "west"], 2));
  });

  // =========================================================================
  // 3. CURTAIN WALLS & CRENELLATED BATTLEMENTS (Y = 5..15)
  // =========================================================================
  b.group("curtain_walls", (g) => {
    // --- South Curtain Wall (West: X=10..15, East: X=30..35, Z=36..39) ---
    for (const [sx1, sx2] of [
      [10, 15],
      [30, 35],
    ]) {
      // Outer wall Z=39, Y=5..12
      for (let x = sx1; x <= sx2; x++) {
        for (let y = 5; y <= 12; y++) {
          g.set([x, y, 39], stoneWallBlock(x, y, 39));
        }
        // Wall-walk floor at Y=12 (Z=37..38) and solid backing underneath
        g.fill([x, 6, 37], [x, 12, 38], "stone_bricks");
        // Inner wall at Z=36 with recessed arched bays
        for (let y = 5; y <= 12; y++) {
          g.set([x, y, 36], stoneWallBlock(x, y, 36));
        }
        g.set([x, 13, 36], "stone_brick_wall");
      }
      // Carve courtyard-facing vaulted arcades at Z=36..37
      for (let x = sx1 + 1; x <= sx2 - 1; x += 2) {
        g.carveBox([x, 6, 36], [x, 9, 36]);
        g.set([x, 10, 36], "stone_brick_stairs[facing=south,half=top]");
        g.set([x, 9, 37], "wall_torch[facing=north]");
      }
      // Outer crenellations at Z=39, Y=13..15
      placeCrenellationsX(g, sx1, sx2, 13, 39, 0);
      // Hanging royal banners on outer south wall
      const midX = Math.floor((sx1 + sx2) / 2);
      g.set([midX, 11, 40], "red_wall_banner[facing=south]");
      g.set([midX, 10, 40], "red_wall_banner[facing=south]");
      // Wall-walk lanterns
      g.set([midX, 14, 36], "lantern[hanging=false]");
    }

    // --- West Curtain Wall (X=2..5, Z=10..31) ---
    for (let z = 10; z <= 31; z++) {
      for (let y = 5; y <= 12; y++) {
        g.set([2, y, z], stoneWallBlock(2, y, z));
        g.set([5, y, z], stoneWallBlock(5, y, z));
      }
      g.fill([3, 6, z], [4, 12, z], "stone_bricks");
      g.set([5, 13, z], "stone_brick_wall");
    }
    placeCrenellationsZ(g, 10, 31, 13, 2, 0);
    // Exterior stone buttresses & banners along West wall
    for (let z = 12; z <= 29; z += 5) {
      g.fill([1, 5, z], [1, 11, z], "deepslate_bricks");
      g.set([1, 12, z], "stone_brick_stairs[facing=east]");
      g.set([1, 10, z + 2], "red_wall_banner[facing=west]");
      g.set([5, 14, z], "lantern[hanging=false]");
    }

    // --- East Curtain Wall (X=40..43, Z=10..31) ---
    for (let z = 10; z <= 31; z++) {
      for (let y = 5; y <= 12; y++) {
        g.set([43, y, z], stoneWallBlock(43, y, z));
        g.set([40, y, z], stoneWallBlock(40, y, z));
      }
      g.fill([41, 6, z], [42, 12, z], "stone_bricks");
      g.set([40, 13, z], "stone_brick_wall");
    }
    placeCrenellationsZ(g, 10, 31, 13, 43, 0);
    // Exterior buttresses & banners along East wall
    for (let z = 12; z <= 29; z += 5) {
      g.fill([44, 5, z], [44, 11, z], "deepslate_bricks");
      g.set([44, 12, z], "stone_brick_stairs[facing=west]");
      g.set([44, 10, z + 2], "red_wall_banner[facing=east]");
      g.set([40, 14, z], "lantern[hanging=false]");
    }

    // --- North Connecting Curtain Walls (NW Tower X=9 <-> Keep X=11, Keep X=34 <-> NE Tower X=36) ---
    for (const bx of [10, 35]) {
      // North wall Z=4..8, solid base Y=5..12, wall-walk Y=12 at Z=5..7
      for (let z = 4; z <= 8; z++) {
        for (let y = 5; y <= 12; y++) {
          g.set([bx, y, z], stoneWallBlock(bx, y, z));
        }
      }
      // Ground-level postern archway at Z=6..7? Keep solid north defensive wall at Z=4..5, archway at Z=6..8!
      g.carveBox([bx, 6, 6], [bx, 10, 8]);
      g.set([bx, 13, 4], "stone_bricks");
      g.set([bx, 14, 4], "stone_bricks");
      g.set([bx, 15, 4], "stone_brick_slab[type=bottom]");
      g.set([bx, 13, 8], "stone_brick_wall");
    }
  });

  // =========================================================================
  // 4. GRAND SOUTH GATEHOUSE (X: 16..29, Z: 34..40, Y: 5..24)
  // =========================================================================
  b.group("gatehouse", (g) => {
    // West Gate Tower (X: 16..20, Z: 34..40) & East Gate Tower (X: 25..29, Z: 34..40)
    for (const [gx1, gx2] of [
      [16, 20],
      [25, 29],
    ]) {
      placeTexturedBox(g, gx1, 5, 34, gx2, 21, 40, true);
      g.fill([gx1 + 1, 5, 35], [gx2 - 1, 5, 39], "stone_bricks");
      g.fill([gx1 + 1, 12, 35], [gx2 - 1, 12, 39], "spruce_planks");
      g.fill([gx1 + 1, 18, 35], [gx2 - 1, 18, 39], "stone_bricks");
      g.carveBox([gx1 + 1, 6, 35], [gx2 - 1, 11, 39]);
      g.carveBox([gx1 + 1, 13, 35], [gx2 - 1, 17, 39]);

      // Arrow slits facing south
      const midX = gx1 + 2;
      for (const sy of [8, 9, 14, 15]) {
        g.set([midX, sy, 40], "iron_bars");
      }
      // Banners flanking the main gate archway
      g.set([midX, 17, 41], "red_wall_banner[facing=south]");
      g.set([midX, 11, 41], "yellow_wall_banner[facing=south]");

      // Machicolations & Battlements on gate towers (Y=20..23)
      for (let x = gx1; x <= gx2; x++) {
        g.set([x, 20, 41], "stone_brick_stairs[facing=north,half=top]");
      }
      placeCrenellationsX(g, gx1, gx2, 21, 34, 0);
      placeCrenellationsX(g, gx1, gx2, 21, 40, 0);
      placeCrenellationsZ(g, 34, 40, 21, gx1, 0);
      placeCrenellationsZ(g, 34, 40, 21, gx2, 0);
      // Lanterns on outer front corners & central heraldic pennant poles
      g.set([gx1, 23, 40], "lantern[hanging=false]");
      g.set([gx2, 23, 40], "lantern[hanging=false]");
      g.fill([midX, 19, 37], [midX, 23, 37], "deepslate_bricks");
      g.set([midX, 24, 37], "deepslate_tile_wall");
      g.set([midX, 25, 37], "lightning_rod[facing=up]");
      g.set([midX, 23, 38], "red_wall_banner[facing=south]");

      // Interior guard alcoves: lanterns & chests
      g.set([midX, 6, 36], "chest[facing=south]");
      g.set([midX, 10, 39], "wall_torch[facing=north]");
      g.set([midX, 16, 39], "wall_torch[facing=north]");
    }

    // Connect outer curtain wall-walks (X=15 and X=30) into gate towers at Y=13..15
    g.carveBox([16, 13, 37], [16, 15, 38]);
    g.carveBox([29, 13, 37], [29, 15, 38]);

    // Central Gatehouse Bridge & Guardroom above the archway (X: 21..24, Z: 34..40)
    // Archway floor (Y=5) & vaulted ceiling (Y=11..12)
    g.fill([21, 5, 34], [24, 5, 40], "stone_bricks");
    g.carveBox([21, 6, 34], [24, 10, 40]);
    g.fill([21, 11, 34], [24, 12, 40], "stone_bricks");

    // Outer & Inner gothic stone arch spandrels at Z=40 and Z=34
    for (const az of [34, 40]) {
      g.set([21, 10, az], "stone_brick_stairs[facing=west,half=top]");
      g.set([24, 10, az], "stone_brick_stairs[facing=east,half=top]");
    }
    // Portcullis at Z=39 (iron bars lowered at Y=9..10, leaving Y=6..8 3-high walkable!)
    for (let x = 21; x <= 24; x++) {
      g.set([x, 9, 39], "iron_bars");
      g.set([x, 10, 39], "iron_bars");
    }
    // Inner heavy dark oak double doors at Z=35 (perfectly centered at X=22..23!)
    g.fill([21, 6, 35], [21, 9, 35], "dark_oak_log[axis=y]");
    g.fill([24, 6, 35], [24, 9, 35], "dark_oak_log[axis=y]");
    g.fill([21, 10, 35], [24, 10, 35], "dark_oak_planks");
    g.fill([22, 8, 35], [23, 9, 35], "dark_oak_planks");
    g.door([22, 6, 35], "dark_oak_door", "north", { hinge: "left" });
    g.door([23, 6, 35], "dark_oak_door", "north", { hinge: "right" });

    // Side guard doors from gate passage into West/East Gate Towers
    g.carveBox([20, 6, 37], [20, 7, 37]);
    g.door([20, 6, 37], "spruce_door", "west");
    g.carveBox([25, 6, 37], [25, 7, 37]);
    g.door([25, 6, 37], "spruce_door", "east");

    // Passage ceiling lanterns & murder hole grate
    g.set([22, 11, 37], "iron_bars");
    g.set([23, 11, 37], "iron_bars");
    g.set([22, 12, 37], "iron_bars");
    g.set([23, 12, 37], "iron_bars");
    g.set([21, 9, 37], "wall_torch[facing=east]");
    g.set([24, 9, 37], "wall_torch[facing=west]");

    // Overhead Gatehouse Guardroom (X: 21..24, Z: 34..40, Y: 13..18)
    g.fill([21, 13, 34], [24, 18, 34], "stone_bricks");
    g.fill([21, 13, 40], [24, 18, 40], "stone_bricks");
    g.fill([21, 18, 34], [24, 18, 40], "stone_bricks");
    // Open passages connecting guardroom to both gate towers (Y=13..15)
    g.carveBox([20, 13, 36], [20, 15, 38]);
    g.carveBox([25, 13, 36], [25, 15, 38]);
    // Windows in guardroom
    g.set([22, 15, 40], "iron_bars");
    g.set([23, 15, 40], "iron_bars");
    g.set([22, 15, 34], "iron_bars");
    g.set([23, 15, 34], "iron_bars");
    // Portcullis winch mechanism inside guardroom
    g.set([21, 14, 39], "dark_oak_log[axis=x]");
    g.set([22, 14, 39], "dark_oak_log[axis=x]");
    g.set([23, 14, 39], "dark_oak_log[axis=x]");
    g.set([24, 14, 39], "dark_oak_log[axis=x]");
    g.set([22, 13, 39], "iron_chain[axis=y]");
    g.set([23, 13, 39], "iron_chain[axis=y]");
    g.set([22, 17, 36], "lantern[hanging=true]");
    g.set([23, 17, 36], "lantern[hanging=true]");

    // Central Gatehouse Battlement Bridge at Y=19..21 + crest shield
    placeCrenellationsX(g, 21, 24, 19, 40, 1);
    placeCrenellationsX(g, 21, 24, 19, 34, 1);
    // Royal crest above gate arch (Z=41, Y=13..14)
    g.set([22, 13, 40], "chiseled_stone_bricks");
    g.set([23, 13, 40], "chiseled_stone_bricks");
    g.set([22, 14, 41], "red_wall_banner[facing=south]");
    g.set([23, 14, 41], "red_wall_banner[facing=south]");
  });

  // =========================================================================
  // 5. WEST BAILEY WING: GUARD BARRACKS (N) & ARMORY (S) (X: 6..14, Z: 22..31)
  // =========================================================================
  b.group("west_bailey_barracks_armory", (g) => {
    // Exterior walls (backed against West Curtain Wall at X=5)
    // North Z=22, South Z=31, East (courtyard facade) X=14, partition Z=27
    for (let x = 6; x <= 14; x++) {
      for (let y = 6; y <= 10; y++) {
        g.set([x, y, 22], y === 6 ? "deepslate_bricks" : "stone_bricks");
        g.set([x, y, 31], y === 6 ? "deepslate_bricks" : "stone_bricks");
        g.set([x, y, 27], "stone_bricks");
      }
    }
    for (let z = 22; z <= 31; z++) {
      for (let y = 6; y <= 10; y++) {
        const isPost = z === 22 || z === 27 || z === 31;
        g.set(
          [14, y, z],
          isPost ? "dark_oak_log[axis=y]" : y === 6 ? "deepslate_bricks" : "stone_bricks"
        );
      }
    }
    // Ceiling & Pitched Lean-to Roof (sloping down from curtain wall X=6 toward courtyard X=14)
    g.fill([6, 11, 22], [14, 11, 31], "spruce_planks");
    for (let z = 22; z <= 31; z++) {
      g.set([15, 11, z], "deepslate_tile_stairs[facing=west]");
      g.set([14, 11, z], "deepslate_tiles");
      g.set([13, 12, z], "deepslate_tile_stairs[facing=west]");
      g.set([12, 12, z], "deepslate_tiles");
      g.set([11, 12, z], "deepslate_tiles");
      g.set([10, 13, z], "deepslate_tile_stairs[facing=west]");
      g.set([9, 13, z], "deepslate_tiles");
      g.set([8, 13, z], "deepslate_tiles");
      g.set([7, 14, z], "deepslate_tile_stairs[facing=west]");
      g.set([6, 14, z], "deepslate_tiles");
    }
    // Fill gable end triangles at Z=22 and Z=31 under pitched roof
    for (const gz of [22, 31]) {
      g.fill([6, 11, gz], [13, 11, gz], "spruce_planks");
      g.fill([6, 12, gz], [11, 12, gz], "spruce_planks");
      g.fill([6, 13, gz], [8, 13, gz], "spruce_planks");
    }

    // --- Guard Barracks (X: 6..13, Z: 23..26) ---
    g.fill([6, 5, 23], [13, 5, 26], "spruce_planks");
    g.carveBox([6, 6, 23], [13, 10, 26]);
    // Courtyard door at X=14, Z=24
    g.carveBox([14, 6, 24], [14, 7, 24]);
    g.door([14, 6, 24], "spruce_door", "east");
    // Windows facing courtyard
    g.set([14, 7, 25], "white_stained_glass_pane");
    g.set([14, 8, 25], "white_stained_glass_pane");
    // 4 Guard Beds along west & north walls (paired properly)
    placeBed(g, 7, 6, 23, "west", "red_bed");
    placeBed(g, 7, 6, 25, "west", "red_bed");
    placeBed(g, 10, 6, 23, "east", "red_bed");
    placeBed(g, 12, 6, 26, "east", "red_bed");
    // Footlockers & Mess Table
    g.set([6, 6, 24], "chest[facing=east]");
    g.set([8, 6, 23], "barrel[facing=up]");
    g.set([10, 6, 25], "spruce_planks");
    g.set([11, 6, 25], "spruce_planks");
    g.set([10, 7, 25], "lantern[hanging=false]");
    g.set([11, 7, 25], "flower_pot");
    g.set([9, 6, 25], "spruce_stairs[facing=east]");
    g.set([12, 6, 25], "spruce_stairs[facing=west]");
    // Barracks hanging lanterns & banners
    g.set([9, 10, 24], "lantern[hanging=true]");
    g.set([12, 10, 24], "lantern[hanging=true]");
    g.set([6, 8, 24], "red_wall_banner[facing=east]");

    // Interior connecting door Barracks <-> Armory at X=10, Z=27
    g.carveBox([10, 6, 27], [10, 7, 27]);
    g.door([10, 6, 27], "spruce_door", "south");

    // --- Armory & Smithy (X: 6..13, Z: 28..30) ---
    g.fill([6, 5, 28], [13, 5, 30], "polished_andesite");
    g.carveBox([6, 6, 28], [13, 10, 30]);
    // Courtyard door at X=14, Z=29
    g.carveBox([14, 6, 29], [14, 7, 29]);
    g.door([14, 6, 29], "spruce_door", "east");
    // Armory barred windows
    g.set([14, 7, 28], "iron_bars");
    g.set([14, 7, 30], "iron_bars");
    // Forge hearth in SW corner (X: 6, Z: 29..30)
    g.set([6, 6, 30], "blast_furnace[facing=east,lit=true]");
    g.set([6, 6, 29], "blast_furnace[facing=east,lit=true]");
    g.set([6, 7, 30], "deepslate_bricks");
    g.set([6, 7, 29], "deepslate_bricks");
    g.fill([6, 8, 30], [6, 15, 30], "deepslate_bricks"); // forge chimney rising above roof!
    g.set([6, 16, 30], "campfire[lit=true]");
    // Anvil, grindstone, smithing table, water quenching cauldron
    g.set([8, 6, 30], "anvil[facing=north]");
    g.set([9, 6, 30], "water_cauldron[level=3]");
    g.set([10, 6, 30], "smithing_table");
    g.set([11, 6, 30], "grindstone[face=floor,facing=north]");
    g.set([12, 6, 30], "fletching_table");
    // Weapon racks, armor chests, iron bar storage
    g.set([6, 6, 28], "chest[facing=east]");
    g.set([7, 6, 28], "barrel[facing=up]");
    g.set([12, 6, 28], "iron_block");
    g.set([13, 6, 28], "barrel[facing=up]");
    g.set([10, 10, 29], "lantern[hanging=true]");
    g.set([8, 10, 29], "lantern[hanging=true]");
    // Exterior courtyard lanterns by doors
    g.set([15, 9, 23], "dark_oak_fence");
    g.set([15, 8, 23], "lantern[hanging=true]");
    g.set([15, 9, 30], "dark_oak_fence");
    g.set([15, 8, 30], "lantern[hanging=true]");
  });

  // =========================================================================
  // 6. EAST BAILEY WING: KITCHEN (N) & PANTRY (S) (X: 31..39, Z: 22..31)
  // =========================================================================
  b.group("east_bailey_kitchen_pantry", (g) => {
    // Exterior walls (backed against East Curtain Wall at X=40)
    for (let x = 31; x <= 39; x++) {
      for (let y = 6; y <= 10; y++) {
        g.set([x, y, 22], y === 6 ? "deepslate_bricks" : "stone_bricks");
        g.set([x, y, 31], y === 6 ? "deepslate_bricks" : "stone_bricks");
        g.set([x, y, 27], "stone_bricks");
      }
    }
    for (let z = 22; z <= 31; z++) {
      for (let y = 6; y <= 10; y++) {
        const isPost = z === 22 || z === 27 || z === 31;
        g.set(
          [31, y, z],
          isPost ? "dark_oak_log[axis=y]" : y === 6 ? "deepslate_bricks" : "stone_bricks"
        );
      }
    }
    // Ceiling & Pitched Lean-to Roof (sloping down from curtain wall X=39 toward courtyard X=31)
    g.fill([31, 11, 22], [39, 11, 31], "spruce_planks");
    for (let z = 22; z <= 31; z++) {
      g.set([30, 11, z], "deepslate_tile_stairs[facing=east]");
      g.set([31, 11, z], "deepslate_tiles");
      g.set([32, 12, z], "deepslate_tile_stairs[facing=east]");
      g.set([33, 12, z], "deepslate_tiles");
      g.set([34, 12, z], "deepslate_tiles");
      g.set([35, 13, z], "deepslate_tile_stairs[facing=east]");
      g.set([36, 13, z], "deepslate_tiles");
      g.set([37, 13, z], "deepslate_tiles");
      g.set([38, 14, z], "deepslate_tile_stairs[facing=east]");
      g.set([39, 14, z], "deepslate_tiles");
    }
    for (const gz of [22, 31]) {
      g.fill([32, 11, gz], [39, 11, gz], "spruce_planks");
      g.fill([34, 12, gz], [39, 12, gz], "spruce_planks");
      g.fill([37, 13, gz], [39, 13, gz], "spruce_planks");
    }

    // --- Castle Kitchen (X: 32..39, Z: 23..26) ---
    for (let x = 32; x <= 39; x++) {
      for (let z = 23; z <= 26; z++) {
        g.set([x, 5, z], (x + z) % 2 === 0 ? "stone_bricks" : "polished_andesite");
      }
    }
    g.carveBox([32, 6, 23], [39, 10, 26]);
    // Courtyard door at X=31, Z=24 & North Service Door (toward Great Hall) at X=35, Z=22
    g.carveBox([31, 6, 24], [31, 7, 24]);
    g.door([31, 6, 24], "spruce_door", "west");
    g.carveBox([35, 6, 22], [35, 7, 22]);
    g.door([35, 6, 22], "spruce_door", "north");
    // Windows facing courtyard
    g.set([31, 7, 23], "white_stained_glass_pane");
    g.set([31, 7, 25], "white_stained_glass_pane");
    // Grand Kitchen Hearth & Chimney along east wall (X: 38..39, Z: 23..25)
    g.set([39, 6, 23], "smoker[facing=west,lit=true]");
    g.set([39, 6, 24], "campfire[lit=true]");
    g.set([39, 6, 25], "furnace[facing=west,lit=true]");
    g.set([38, 6, 24], "iron_bars");
    g.fill([38, 7, 23], [39, 7, 25], "bricks");
    g.set([38, 7, 24], "brick_stairs[facing=east,half=top]");
    g.fill([39, 8, 24], [39, 16, 24], "bricks"); // kitchen chimney flue
    // Prep counter, butcher's block, sink cauldron, cake
    g.set([34, 6, 25], "oak_planks");
    g.set([35, 6, 25], "crafting_table");
    g.set([36, 6, 25], "oak_planks");
    g.set([34, 7, 25], "cake");
    g.set([36, 7, 25], "flower_pot");
    g.set([32, 6, 23], "water_cauldron[level=3]");
    g.set([33, 6, 23], "oak_planks");
    g.set([37, 6, 26], "barrel[facing=west]");
    g.set([38, 6, 26], "barrel[facing=west]");
    g.set([35, 10, 24], "lantern[hanging=true]");
    g.set([33, 10, 24], "lantern[hanging=true]");

    // Interior door Kitchen <-> Pantry at X=35, Z=27
    g.carveBox([35, 6, 27], [35, 7, 27]);
    g.door([35, 6, 27], "spruce_door", "south");

    // --- Pantry / Larder (X: 32..39, Z: 28..30) ---
    g.fill([32, 5, 28], [39, 5, 30], "cobblestone");
    g.carveBox([32, 6, 28], [39, 10, 30]);
    // Stacked barrels, chests, hay bales, melons, pumpkins, wine casks
    for (let z = 28; z <= 30; z++) {
      g.set([39, 6, z], "barrel[facing=west]");
      g.set([39, 7, z], "barrel[facing=west]");
    }
    g.set([38, 6, 30], "hay_block[axis=y]");
    g.set([37, 6, 30], "hay_block[axis=y]");
    g.set([37, 7, 30], "hay_block[axis=y]");
    g.set([36, 6, 30], "melon");
    g.set([35, 6, 30], "pumpkin");
    g.set([32, 6, 29], "chest[facing=east]");
    g.set([32, 6, 30], "chest[facing=east]");
    g.set([33, 6, 30], "barrel[facing=up]");
    g.set([35, 10, 29], "lantern[hanging=true]");
    // Exterior courtyard lanterns
    g.set([30, 9, 23], "dark_oak_fence");
    g.set([30, 8, 23], "lantern[hanging=true]");
    g.set([30, 9, 30], "dark_oak_fence");
    g.set([30, 8, 30], "lantern[hanging=true]");
  });

  // =========================================================================
  // 7. COURTYARD DETAILS: CENTRAL WELL, GARDENS, LAMPPOSTS, TRAINING DUMMY
  // =========================================================================
  b.group("courtyard_details", (g) => {
    // Central Roofed Stone Well (X: 21..24, Z: 26..29, centered cleanly on 22.5!)
    g.fill([21, 5, 26], [24, 5, 29], "stone_bricks");
    g.fill([22, 5, 27], [23, 5, 28], "water"); // enclosed 2x2 well basin
    // Well curb walls
    for (let x = 21; x <= 24; x++) {
      g.set([x, 6, 26], "stone_brick_stairs[facing=south]");
      g.set([x, 6, 29], "stone_brick_stairs[facing=north]");
    }
    g.set([21, 6, 27], "stone_brick_stairs[facing=east]");
    g.set([21, 6, 28], "stone_brick_stairs[facing=east]");
    g.set([24, 6, 27], "stone_brick_stairs[facing=west]");
    g.set([24, 6, 28], "stone_brick_stairs[facing=west]");
    // 4 Corner timber posts & pyramidal canopy roof
    for (const wx of [21, 24]) {
      for (const wz of [26, 29]) {
        g.set([wx, 6, wz], "stone_bricks");
        g.set([wx, 7, wz], "dark_oak_fence");
        g.set([wx, 8, wz], "dark_oak_fence");
        g.set([wx, 9, wz], "dark_oak_slab[type=bottom]");
      }
    }
    g.set([22, 9, 26], "spruce_stairs[facing=south]");
    g.set([23, 9, 26], "spruce_stairs[facing=south]");
    g.set([22, 9, 29], "spruce_stairs[facing=north]");
    g.set([23, 9, 29], "spruce_stairs[facing=north]");
    g.set([21, 9, 27], "spruce_stairs[facing=east]");
    g.set([21, 9, 28], "spruce_stairs[facing=east]");
    g.set([24, 9, 27], "spruce_stairs[facing=west]");
    g.set([24, 9, 28], "spruce_stairs[facing=west]");
    g.fill([22, 10, 27], [23, 10, 28], "deepslate_tile_slab[type=bottom]");
    // Hanging well bucket chain + lantern
    g.set([22, 9, 27], "dark_oak_planks");
    g.set([23, 9, 27], "dark_oak_planks");
    g.set([22, 9, 28], "dark_oak_planks");
    g.set([23, 9, 28], "dark_oak_planks");
    g.set([22, 8, 27], "iron_chain[axis=y]");
    g.set([22, 7, 27], "iron_chain[axis=y]");
    g.set([23, 8, 28], "lantern[hanging=true]");

    // Wrought-iron Courtyard Lampposts flanking main avenue
    for (const [lx, lz] of [
      [19, 23],
      [26, 23],
      [19, 32],
      [26, 32],
    ]) {
      g.set([lx, 6, lz], "stone_brick_wall");
      g.set([lx, 7, lz], "dark_oak_fence");
      g.set([lx, 8, lz], "dark_oak_fence");
      g.set([lx, 9, lz], "lantern[hanging=false]");
    }

    // Manicured Courtyard Garden Planters
    for (const [gx, gz] of [
      [16, 23],
      [29, 23],
      [16, 32],
      [29, 32],
    ]) {
      g.set([gx, 6, gz], "chiseled_stone_bricks");
      g.set([gx, 7, gz], "oak_leaves[persistent=true]");
    }
    // Combat Training Dummy & Archery Target near Barracks/Armory
    g.set([16, 6, 28], "oak_fence");
    g.set([16, 7, 28], "hay_block[axis=y]");
    g.set([16, 8, 28], "carved_pumpkin[facing=east]");
    g.set([16, 7, 27], "oak_fence");
    g.set([16, 7, 29], "oak_fence");
    g.set([16, 6, 25], "spruce_fence");
    g.set([16, 7, 25], "target");
    // Wooden Supply Cart / Barrels near Kitchen
    g.set([29, 6, 28], "barrel[facing=up]");
    g.set([29, 6, 29], "hay_block[axis=y]");
    g.set([28, 6, 29], "barrel[facing=west]");

    // West Alley Royal Stables Stall (X: 6..8, Z: 13..18, leaving X: 9..10 clear path to NW Tower!)
    for (const sz of [13, 18]) {
      g.fill([6, 6, sz], [6, 8, sz], "dark_oak_fence");
      g.fill([8, 6, sz], [8, 8, sz], "dark_oak_fence");
    }
    g.set([7, 6, 13], "dark_oak_fence");
    g.set([7, 6, 18], "dark_oak_fence");
    g.set([8, 6, 15], "dark_oak_fence");
    g.set([8, 6, 16], "dark_oak_fence_gate[facing=east,open=false]");
    g.set([6, 6, 14], "hay_block[axis=y]");
    g.set([6, 6, 15], "hay_block[axis=y]");
    g.set([6, 7, 14], "hay_block[axis=y]");
    g.set([6, 6, 17], "water_cauldron[level=3]");
    g.fill([6, 9, 13], [8, 9, 18], "spruce_slab[type=bottom]");
    g.set([7, 8, 15], "lantern[hanging=true]");

    // East Alley Kitchen Herb Garden & Firewood Shed (X: 37..39, Z: 13..18, leaving X: 35..36 clear!)
    g.set([39, 6, 13], "oak_log[axis=z]");
    g.set([39, 6, 14], "oak_log[axis=z]");
    g.set([38, 6, 13], "oak_log[axis=z]");
    g.set([38, 6, 14], "oak_log[axis=z]");
    g.set([39, 7, 13], "oak_log[axis=z]");
    g.set([39, 7, 14], "oak_log[axis=z]");
    g.set([39, 6, 16], "moss_block");
    g.set([39, 7, 16], "potted_fern");
    g.set([39, 6, 17], "moss_block");
    g.set([39, 7, 17], "potted_allium");
    g.set([39, 6, 18], "moss_block");
    g.set([39, 7, 18], "potted_poppy");
    g.set([38, 6, 17], "water_cauldron[level=3]");
    g.set([38, 6, 18], "barrel[facing=up]");
    g.set([38, 7, 18], "lantern[hanging=false]");
  });

  // =========================================================================
  // 8. THE GRAND KEEP (X: 11..34, Z: 4..20, Y: 0..34)
  // =========================================================================
  b.group("grand_keep", (g) => {
    // -----------------------------------------------------------------------
    // 8A. KEEP EXTERIOR SHELL, FLOORS, ROOF, TURRETS & BELFRY SPIRE
    // -----------------------------------------------------------------------
    g.group("keep_shell", (s) => {
      // Main Keep walls from Y=5 to Y=25
      placeTexturedBox(s, 11, 5, 4, 34, 25, 20, true);

      // Horizontal stringcourse moldings at floor lines (Y=12, Y=19, Y=25)
      for (const my of [12, 19, 25]) {
        for (let x = 11; x <= 34; x++) {
          s.set([x, my, 4], "chiseled_stone_bricks");
          s.set([x, my, 20], "chiseled_stone_bricks");
        }
        for (let z = 4; z <= 20; z++) {
          s.set([11, my, z], "chiseled_stone_bricks");
          s.set([34, my, z], "chiseled_stone_bricks");
        }
      }

      // Exterior vertical buttresses on South, North, West, East Keep facades
      for (const bx of [15, 19, 26, 30]) {
        s.fill([bx, 5, 21], [bx, 18, 21], "deepslate_bricks");
        s.set([bx, 19, 21], "stone_brick_stairs[facing=north]");
        s.fill([bx, 5, 3], [bx, 18, 3], "deepslate_bricks");
        s.set([bx, 19, 3], "stone_brick_stairs[facing=south]");
      }
      for (const bz of [11, 16]) {
        s.fill([10, 5, bz], [10, 18, bz], "deepslate_bricks");
        s.set([10, 19, bz], "stone_brick_stairs[facing=east]");
        s.fill([35, 5, bz], [35, 18, bz], "deepslate_bricks");
        s.set([35, 19, bz], "stone_brick_stairs[facing=west]");
      }

      // Floors for Levels 1, 2, 3, and Roof (Y=5, 12, 19, 25)
      s.fill([12, 5, 5], [33, 5, 19], "stone_bricks");
      s.fill([12, 12, 5], [33, 12, 19], "polished_andesite");
      s.fill([12, 19, 5], [33, 19, 19], "spruce_planks");
      s.fill([12, 25, 5], [33, 25, 19], "stone_bricks");

      // Clear all 3 above-ground interior stories cleanly
      s.carveBox([12, 6, 5], [33, 11, 19]);
      s.carveBox([12, 13, 5], [33, 18, 19]);
      s.carveBox([12, 20, 5], [33, 24, 19]);

      // Grand Front Keep Portal (X: 21..24, Z=20, Y=6..10)
      s.carveBox([22, 6, 20], [23, 8, 20]);
      s.fill([21, 6, 21], [21, 9, 21], "polished_deepslate");
      s.fill([24, 6, 21], [24, 9, 21], "polished_deepslate");
      s.fill([21, 10, 21], [24, 10, 21], "polished_deepslate");
      s.set([22, 9, 21], "stone_brick_stairs[facing=west,half=top]");
      s.set([23, 9, 21], "stone_brick_stairs[facing=east,half=top]");
      s.set([22, 8, 20], "stone_brick_stairs[facing=west,half=top]");
      s.set([23, 8, 20], "stone_brick_stairs[facing=east,half=top]");
      s.door([22, 6, 20], "dark_oak_door", "north", { hinge: "left" });
      s.door([23, 6, 20], "dark_oak_door", "north", { hinge: "right" });
      // Royal banners & braziers flanking Keep entrance
      s.set([21, 8, 22], "red_wall_banner[facing=south]");
      s.set([24, 8, 22], "red_wall_banner[facing=south]");
      s.set([20, 6, 21], "deepslate_bricks");
      s.set([20, 7, 21], "lantern[hanging=false]");
      s.set([25, 6, 21], "deepslate_bricks");
      s.set([25, 7, 21], "lantern[hanging=false]");

      // Tall Stained Glass Gothic Windows on South Facade (Z=20)
      for (const wx of [17, 28]) {
        // Level 1 Great Hall lancet windows
        s.set([wx, 7, 20], "yellow_stained_glass_pane");
        s.set([wx, 8, 20], "red_stained_glass_pane");
        s.set([wx, 9, 20], "yellow_stained_glass_pane");
        // Level 2 Throne Room lancet windows
        s.set([wx, 14, 20], "red_stained_glass_pane");
        s.set([wx, 15, 20], "yellow_stained_glass_pane");
        s.set([wx, 16, 20], "red_stained_glass_pane");
        // Level 3 Royal Chambers windows
        s.set([wx, 21, 20], "blue_stained_glass_pane");
        s.set([wx, 22, 20], "yellow_stained_glass_pane");
      }
      // Grand Center Throne Room Stained Glass Rose Window (X: 21..24, Z=20, Y=14..17)
      s.set([21, 15, 20], "red_stained_glass_pane");
      s.set([22, 14, 20], "red_stained_glass_pane");
      s.set([23, 14, 20], "red_stained_glass_pane");
      s.set([22, 15, 20], "yellow_stained_glass_pane");
      s.set([23, 15, 20], "yellow_stained_glass_pane");
      s.set([22, 16, 20], "red_stained_glass_pane");
      s.set([23, 16, 20], "red_stained_glass_pane");
      s.set([24, 15, 20], "red_stained_glass_pane");

      // Side & North Stained Glass Windows
      for (const wz of [7, 12, 17]) {
        s.set([11, 8, wz], "yellow_stained_glass_pane");
        s.set([11, 9, wz], "yellow_stained_glass_pane");
        s.set([34, 8, wz], "yellow_stained_glass_pane");
        s.set([34, 9, wz], "yellow_stained_glass_pane");
        s.set([11, 15, wz], "blue_stained_glass_pane");
        s.set([34, 15, wz], "blue_stained_glass_pane");
        s.set([11, 21, wz], "white_stained_glass_pane");
        s.set([34, 21, wz], "white_stained_glass_pane");
      }
      for (const wx of [21, 24, 28]) {
        s.set([wx, 15, 4], "blue_stained_glass_pane");
        s.set([wx, 16, 4], "yellow_stained_glass_pane");
        s.set([wx, 21, 4], "white_stained_glass_pane");
        s.set([wx, 22, 4], "white_stained_glass_pane");
      }

      // Level 3 Royal Balcony overlooking Courtyard (X: 21..24, Z=21..22, Y=19..21)
      s.fill([21, 19, 21], [24, 19, 22], "stone_bricks");
      s.set([21, 18, 22], "stone_brick_stairs[facing=north,half=top]");
      s.set([22, 18, 22], "stone_brick_stairs[facing=north,half=top]");
      s.set([23, 18, 22], "stone_brick_stairs[facing=north,half=top]");
      s.set([24, 18, 22], "stone_brick_stairs[facing=north,half=top]");
      for (let x = 21; x <= 24; x++) {
        s.set([x, 20, 22], "stone_brick_wall");
      }
      s.set([21, 20, 21], "stone_brick_wall");
      s.set([24, 20, 21], "stone_brick_wall");
      s.set([21, 21, 22], "lantern[hanging=false]");
      s.set([24, 21, 22], "lantern[hanging=false]");
      s.carveBox([22, 20, 20], [23, 21, 20]);
      s.door([22, 20, 20], "dark_oak_door", "south", { hinge: "right" });
      s.door([23, 20, 20], "dark_oak_door", "south", { hinge: "left" });

      // Keep Roof Machicolations (Y=25 overhang) & Battlements (Y=26..28)
      for (let x = 15; x <= 30; x++) {
        s.set([x, 25, 21], "stone_brick_stairs[facing=north,half=top]");
        s.set([x, 25, 3], "stone_brick_stairs[facing=south,half=top]");
      }
      placeCrenellationsX(s, 11, 34, 26, 4, 0);
      placeCrenellationsX(s, 11, 34, 26, 20, 0);
      placeCrenellationsZ(s, 4, 20, 26, 11, 0);
      placeCrenellationsZ(s, 4, 20, 26, 34, 0);

      // 4 Keep Corner Turrets (4x4 each) with pointed deepslate spires
      const turrets: [number, number][] = [
        [11, 4],
        [31, 4],
        [11, 17],
        [31, 17],
      ];
      for (const [tx, tz] of turrets) {
        placeTexturedBox(s, tx, 25, tz, tx + 3, 28, tz + 3, true);
        s.fill([tx, 29, tz], [tx + 3, 29, tz + 3], "deepslate_tiles");
        s.fill([tx + 1, 30, tz + 1], [tx + 2, 30, tz + 2], "deepslate_tiles");
        s.set([tx + 1, 31, tz + 1], "deepslate_tile_wall");
        s.set([tx + 2, 31, tz + 2], "deepslate_tile_wall");
        s.set([tx + 1, 32, tz + 1], "lightning_rod[facing=up]");
      }

      // Central Pitched Keep Roof (X: 16..29, Z: 7..17, Y: 26..29)
      for (let step = 0; step < 4; step++) {
        const ry = 26 + step;
        const rz1 = 7 + step;
        const rz2 = 17 - step;
        for (let x = 16; x <= 29; x++) {
          s.set([x, ry, rz1], "deepslate_tile_stairs[facing=south]");
          s.set([x, ry, rz2], "deepslate_tile_stairs[facing=north]");
          if (step < 3) {
            // Solid support beneath eaves
            s.set([x, ry, rz1 + 1], "deepslate_tiles");
            s.set([x, ry, rz2 - 1], "deepslate_tiles");
          }
        }
        // Gable ends at X=16 and X=29
        s.fill([16, ry, rz1 + 1], [16, ry, rz2 - 1], "stone_bricks");
        s.fill([29, ry, rz1 + 1], [29, ry, rz2 - 1], "stone_bricks");
      }
      // Roof ridge crest at Z=11..13, Y=29
      s.fill([16, 29, 11], [29, 29, 13], "deepslate_tiles");
      s.fill([16, 30, 12], [29, 30, 12], "stone_brick_slab[type=bottom]");

      // Crowning Central Belfry / Watch Spire (X: 21..24, Z: 10..14, Y: 29..36)
      for (const bx of [21, 24]) {
        for (const bz of [10, 14]) {
          s.fill([bx, 29, bz], [bx, 32, bz], "polished_deepslate");
        }
      }
      // Open belfry arches with hanging Bell & Beacon Lantern
      s.fill([21, 33, 10], [24, 33, 14], "deepslate_tiles");
      s.set([22, 32, 12], "bell[attachment=ceiling,facing=south]");
      s.set([23, 32, 12], "lantern[hanging=true]");
      s.fill([22, 34, 11], [23, 34, 13], "deepslate_tiles");
      s.set([22, 35, 12], "deepslate_tiles");
      s.set([23, 35, 12], "deepslate_tiles");
      s.set([22, 36, 12], "deepslate_tile_wall");
      s.set([22, 37, 12], "lightning_rod[facing=up]");
      s.set([24, 35, 12], "red_wall_banner[facing=east]");
      // Royal crimson banners hanging from Keep south & north parapets
      s.set([17, 24, 21], "red_wall_banner[facing=south]");
      s.set([28, 24, 21], "red_wall_banner[facing=south]");
      s.set([17, 24, 3], "red_wall_banner[facing=north]");
      s.set([28, 24, 3], "red_wall_banner[facing=north]");
      s.set([22, 24, 3], "yellow_wall_banner[facing=north]");
      s.set([23, 24, 3], "yellow_wall_banner[facing=north]");

      // Roof Stairhead Cover at NW stairwell exit (X: 14..17, Z: 5..9, Y: 26..28)
      s.fill([14, 26, 5], [17, 28, 9], "stone_bricks", { mode: "walls" });
      s.fill([14, 29, 5], [17, 29, 9], "deepslate_tile_slab[type=bottom]");
      s.carveBox([17, 26, 6], [17, 27, 7]);
      s.door([17, 26, 6], "spruce_door", "east");
      s.set([16, 28, 6], "lantern[hanging=true]");

      // Wall-walk doorway connections on Level 2 (Y=13..15) to NW & NE North curtain bridges
      s.carveBox([11, 13, 5], [11, 15, 6]);
      s.carveBox([34, 13, 6], [34, 15, 7]);
      // Ground-floor Service Door on East Keep wall (X=34, Z=18) toward Kitchen
      s.carveBox([34, 6, 18], [34, 7, 18]);
      s.door([34, 6, 18], "spruce_door", "east");
    });

    // -----------------------------------------------------------------------
    // 8B. KEEP VERTICAL STAIRWELL (ALL 5 LEVELS: Y=1 <-> 6 <-> 13 <-> 20 <-> 26)
    // -----------------------------------------------------------------------
    g.group("keep_stairwell", (st) => {
      // Partition wall separating stairwell bay (X: 12..16, Z: 5..12) from rooms at X=17
      for (const [y1, y2] of [
        [6, 11],
        [13, 18],
        [20, 24],
      ]) {
        st.fill([17, y1, 5], [17, y2, 12], "stone_bricks");
      }

      // Flight 0: Level 1 (Y=6) DOWN to Dungeon (Y=1) at X: 12..13, Z: 6..10
      st.carveBox([12, 5, 6], [13, 5, 9]);
      for (let i = 0; i < 5; i++) {
        const sy = 5 - i;
        const sz = 10 - i;
        st.set([12, sy, sz], "stone_brick_stairs[facing=south]");
        st.set([13, sy, sz], "stone_brick_stairs[facing=south]");
        if (sy > 1) {
          st.fill([12, 1, sz], [13, sy - 1, sz], "deepslate_bricks");
        }
      }
      // Safety wall railing on Level 1 beside dungeon stairs
      st.fill([14, 6, 6], [14, 6, 10], "stone_brick_wall");

      // Flight 1: Level 1 (Y=6) UP to Level 2 (Y=13) at X: 15..16, Z: 6..12
      st.carveBox([15, 12, 7], [16, 12, 12]);
      for (let i = 0; i < 7; i++) {
        const sy = 6 + i;
        const sz = 12 - i;
        st.set([15, sy, sz], "stone_brick_stairs[facing=north]");
        st.set([16, sy, sz], "stone_brick_stairs[facing=north]");
        if (sy > 6) {
          st.set([15, sy - 1, sz], "stone_bricks");
          st.set([16, sy - 1, sz], "stone_bricks");
        }
      }
      // Safety wall railing on Level 2 beside Flight 1
      st.fill([14, 13, 7], [14, 13, 12], "stone_brick_wall");
      // Doorway at Level 1 connecting Great Hall to Stairwell (X=17, Z=10..11)
      st.carveBox([17, 6, 10], [17, 8, 11]);

      // Flight 2: Level 2 (Y=13) UP to Level 3 (Y=20) at X: 12..13, Z: 6..12
      st.carveBox([12, 19, 6], [13, 19, 11]);
      for (let i = 0; i < 7; i++) {
        const sy = 13 + i;
        const sz = 6 + i;
        st.set([12, sy, sz], "stone_brick_stairs[facing=south]");
        st.set([13, sy, sz], "stone_brick_stairs[facing=south]");
        if (sy > 13) {
          st.set([12, sy - 1, sz], "stone_bricks");
          st.set([13, sy - 1, sz], "stone_bricks");
        }
      }
      st.fill([14, 20, 6], [14, 20, 11], "stone_brick_wall");

      // Flight 3: Level 3 (Y=20) UP to Keep Roof (Y=26) at X: 15..16, Z: 7..12
      st.carveBox([15, 25, 7], [16, 25, 12]);
      for (let i = 0; i < 6; i++) {
        const sy = 20 + i;
        const sz = 12 - i;
        st.set([15, sy, sz], "stone_brick_stairs[facing=north]");
        st.set([16, sy, sz], "stone_brick_stairs[facing=north]");
        if (sy > 20) {
          st.set([15, sy - 1, sz], "stone_bricks");
          st.set([16, sy - 1, sz], "stone_bricks");
        }
      }

      // Stairwell wall lanterns
      st.set([12, 9, 12], "wall_torch[facing=east]");
      st.set([16, 15, 5], "wall_torch[facing=south]");
      st.set([12, 22, 12], "wall_torch[facing=east]");
    });

    // -----------------------------------------------------------------------
    // 8C. LEVEL 0: DUNGEON, PRISON CELLS & TREASURY VAULT (Y = 0..4)
    // -----------------------------------------------------------------------
    g.group("dungeon", (d) => {
      // Excavate dungeon cavity inside plinth under Keep (X: 12..33, Z: 5..19, Y: 1..4)
      // Preserve dungeon staircase foundation at X: 12..13, Z: 6..10!
      d.carveBox([14, 1, 5], [33, 4, 19]);
      d.carveBox([12, 1, 5], [13, 4, 5]);
      d.carveBox([12, 1, 11], [13, 4, 19]);

      // Damp dungeon stone floor at Y=0
      for (let x = 12; x <= 33; x++) {
        for (let z = 5; z <= 19; z++) {
          const h = hash(x, 0, z);
          d.set(
            [x, 0, z],
            h < 50 ? "deepslate_bricks" : h < 80 ? "cobbled_deepslate" : "mossy_cobblestone"
          );
        }
      }
      // Dungeon outer walls at Y=1..4
      for (let x = 11; x <= 34; x++) {
        for (let y = 1; y <= 4; y++) {
          d.set([x, y, 4], "deepslate_bricks");
          d.set([x, y, 20], "deepslate_bricks");
        }
      }
      for (let z = 4; z <= 20; z++) {
        for (let y = 1; y <= 4; y++) {
          d.set([11, y, z], "deepslate_bricks");
          d.set([34, y, z], "deepslate_bricks");
        }
      }
      // Iron-barred dungeon ventilation windows on north plinth wall (Z=4, Y=3)
      for (const vx of [19, 24, 30]) {
        d.set([vx, 3, 4], "iron_bars");
      }

      // Central corridor runs X: 14..33, Z: 11..13 (plus north access X: 14..16, Z: 5..10)
      // Cell Block Walls (North cells: Z: 5..10, South cells: Z: 14..19)
      for (const wx of [17, 22, 27]) {
        d.fill([wx, 1, 5], [wx, 4, 10], "deepslate_bricks");
      }
      for (const wx of [17, 23, 29]) {
        d.fill([wx, 1, 14], [wx, 4, 19], "deepslate_bricks");
      }

      // Iron bar cell fronts + iron doors + cell furnishings
      const northCells: [number, number, boolean][] = [
        [18, 21, false], // Cell 1
        [23, 26, false], // Cell 2
        [28, 33, true], // Royal Vault / Treasury!
      ];
      for (const [cx1, cx2, isVault] of northCells) {
        const doorX = cx1 + 1;
        for (let x = cx1; x <= cx2; x++) {
          d.set([x, 1, 10], "deepslate_bricks");
          d.set([x, 2, 10], "iron_bars");
          d.set([x, 3, 10], "iron_bars");
          d.set([x, 4, 10], "deepslate_bricks");
        }
        d.carveBox([doorX, 1, 10], [doorX, 2, 10]);
        d.door([doorX, 1, 10], "iron_door", "south");
        d.set([doorX - 1, 2, 11], "lever[face=wall,facing=south]");

        if (isVault) {
          // Treasury Vault gold, emeralds, iron & treasure chests!
          d.set([29, 1, 6], "gold_block");
          d.set([30, 1, 6], "gold_block");
          d.set([30, 2, 6], "gold_block");
          d.set([31, 1, 6], "emerald_block");
          d.set([32, 1, 6], "iron_block");
          d.set([32, 1, 7], "chest[facing=west]");
          d.set([32, 1, 8], "chest[facing=west]");
          d.set([30, 4, 7], "soul_lantern[hanging=true]");
        } else {
          // Prison cell straw bed, bucket cauldron, hanging chains
          d.set([cx1, 1, 6], "hay_block[axis=z]");
          d.set([cx1, 1, 7], "hay_block[axis=z]");
          d.set([cx2, 1, 6], "cauldron");
          d.set([cx2, 4, 8], "iron_chain[axis=y]");
          d.set([cx2, 3, 8], "iron_chain[axis=y]");
        }
      }

      // South Cells (Cell 3: X=18..22, Cell 4: X=24..28)
      for (const [cx1, cx2] of [
        [18, 22],
        [24, 28],
      ]) {
        const doorX = cx1 + 1;
        for (let x = cx1; x <= cx2; x++) {
          d.set([x, 1, 14], "deepslate_bricks");
          d.set([x, 2, 14], "iron_bars");
          d.set([x, 3, 14], "iron_bars");
          d.set([x, 4, 14], "deepslate_bricks");
        }
        d.carveBox([doorX, 1, 14], [doorX, 2, 14]);
        d.door([doorX, 1, 14], "iron_door", "north");
        d.set([doorX - 1, 2, 13], "lever[face=wall,facing=north]");
        d.set([cx1, 1, 18], "hay_block[axis=z]");
        d.set([cx1, 1, 17], "hay_block[axis=z]");
        d.set([cx2, 1, 18], "cauldron");
        d.set([cx2, 4, 17], "iron_chain[axis=y]");
      }

      // Jailer's Post (X: 12..16, Z: 14..19)
      d.set([13, 1, 17], "spruce_planks");
      d.set([14, 1, 17], "spruce_planks");
      d.set([13, 2, 17], "soul_lantern[hanging=false]");
      d.set([14, 1, 16], "spruce_stairs[facing=south]");
      d.set([12, 1, 18], "chest[facing=east]");
      d.set([12, 1, 15], "barrel[facing=up]");
      // Storage / Chains Alcove (X: 30..33, Z: 14..19)
      d.set([31, 1, 18], "anvil[facing=west]");
      d.set([32, 1, 18], "barrel[facing=up]");
      d.set([32, 1, 17], "cauldron");
      d.set([31, 4, 16], "iron_chain[axis=y]");
      d.set([31, 3, 16], "iron_chain[axis=y]");

      // Corridor eerie soul lanterns
      for (const lx of [15, 20, 26, 31]) {
        d.set([lx, 4, 12], "soul_lantern[hanging=true]");
      }
      d.set([15, 4, 7], "soul_lantern[hanging=true]");
    });

    // -----------------------------------------------------------------------
    // 8D. LEVEL 1: GREAT HALL & ENTRY VESTIBULE (Y = 5..11)
    // -----------------------------------------------------------------------
    g.group("great_hall", (h) => {
      // Checkerboard polished floor at Y=5
      for (let x = 18; x <= 33; x++) {
        for (let z = 5; z <= 19; z++) {
          h.set([x, 5, z], (x + z) % 2 === 0 ? "polished_andesite" : "stone_bricks");
        }
      }
      // Red & gold woven carpet runner from front doors (Z=19) to High Dais (Z=9)
      for (let z = 9; z <= 19; z++) {
        h.set([22, 6, z], "red_carpet");
        h.set([23, 6, z], "red_carpet");
      }

      // High Dais Platform at North end (X: 20..28, Z: 5..8, raised Y=6)
      h.fill([20, 6, 5], [28, 6, 8], "polished_deepslate");
      for (let x = 20; x <= 28; x++) {
        h.set([x, 6, 8], "stone_brick_stairs[facing=north]");
      }
      // Flanking Dais Lantern Pillars
      h.fill([20, 7, 7], [20, 9, 7], "chiseled_stone_bricks");
      h.set([20, 10, 7], "lantern[hanging=false]");
      h.fill([28, 7, 7], [28, 9, 7], "chiseled_stone_bricks");
      h.set([28, 10, 7], "lantern[hanging=false]");
      // Entrance Wall Heraldic Banners inside Great Hall
      h.set([20, 9, 19], "red_wall_banner[facing=north]");
      h.set([25, 9, 19], "red_wall_banner[facing=north]");
      // High Banquet Table on Dais (Z=7) + Lord's High-Back Chairs (Z=6)
      for (let x = 21; x <= 27; x++) {
        h.set([x, 7, 7], "dark_oak_planks");
      }
      h.set([22, 8, 7], "cake");
      h.set([24, 8, 7], "lantern[hanging=false]");
      h.set([26, 8, 7], "flower_pot");
      for (const cx of [22, 24, 26]) {
        h.set([cx, 7, 6], "dark_oak_stairs[facing=south]");
      }
      // Royal tapestry banners behind the High Dais (North wall Z=5)
      for (const bx of [21, 23, 24, 25, 27]) {
        h.set([bx, 9, 5], bx === 24 ? "yellow_wall_banner[facing=south]" : "red_wall_banner[facing=south]");
        h.set([bx, 10, 5], bx === 24 ? "yellow_wall_banner[facing=south]" : "red_wall_banner[facing=south]");
      }

      // Two Long Banquet Tables (West: X=19, East: X=26, Z=10..16)
      for (const tx of [19, 26]) {
        for (let z = 10; z <= 16; z++) {
          h.set([tx, 6, z], "spruce_planks");
          if (z === 11 || z === 15) h.set([tx, 7, z], "lantern[hanging=false]");
          if (z === 13) h.set([tx, 7, z], "cake");
          if (z === 10 || z === 16) h.set([tx, 7, z], "flower_pot");
        }
        // Benches facing each table
        for (let z = 10; z <= 16; z += 2) {
          if (tx === 19) {
            h.set([20, 6, z], "spruce_stairs[facing=west]");
          } else {
            h.set([25, 6, z], "spruce_stairs[facing=east]");
            h.set([27, 6, z], "spruce_stairs[facing=west]");
          }
        }
      }

      // Grand Fireplace built into East Wall (X: 32..33, Z: 10..14)
      h.fill([32, 6, 10], [33, 11, 10], "deepslate_bricks");
      h.fill([32, 6, 14], [33, 11, 14], "deepslate_bricks");
      h.fill([32, 9, 10], [33, 11, 14], "deepslate_bricks");
      h.set([33, 6, 11], "campfire[lit=true]");
      h.set([33, 6, 12], "campfire[lit=true]");
      h.set([33, 6, 13], "campfire[lit=true]");
      h.set([32, 6, 11], "iron_bars");
      h.set([32, 6, 12], "iron_bars");
      h.set([32, 6, 13], "iron_bars");
      h.set([32, 8, 11], "stone_brick_stairs[facing=east,half=top]");
      h.set([32, 8, 12], "stone_brick_stairs[facing=east,half=top]");
      h.set([32, 8, 13], "stone_brick_stairs[facing=east,half=top]");
      h.set([31, 9, 12], "red_wall_banner[facing=west]");
      // Chimney flue extending neatly up East Wall (X=33, Z=12) through upper floors to roof!
      h.fill([33, 12, 12], [33, 28, 12], "deepslate_bricks");
      h.set([33, 29, 12], "campfire[lit=true]");

      // Exposed Heavy Dark Oak Ceiling Beams at Y=11
      for (const bz of [9, 13, 17]) {
        h.fill([18, 11, bz], [32, 11, bz], "dark_oak_log[axis=x]");
      }
      // Two Grand Hanging Chandeliers (hanging cleanly from Level 2 floor slab at Y=12)
      placeChandelier(h, 23, 12, 11, 3);
      placeChandelier(h, 23, 12, 15, 3);

      // Entry Vestibule / Guard Hall (X: 12..17, Z: 13..19)
      h.set([12, 6, 18], "chest[facing=east]");
      h.set([12, 6, 17], "barrel[facing=up]");
      h.set([13, 6, 19], "potted_fern");
      h.set([15, 11, 16], "lantern[hanging=true]");
      h.set([12, 8, 15], "red_wall_banner[facing=east]");
    });

    // -----------------------------------------------------------------------
    // 8E. LEVEL 2: GRAND LIBRARY (N) & ROYAL THRONE ROOM (S) (Y = 12..18)
    // -----------------------------------------------------------------------
    g.group("library_and_throne_room", (l2) => {
      // Partition wall between Library (Z: 5..10) and Throne Room (Z: 12..19) at Z=11
      l2.fill([17, 13, 11], [32, 18, 11], "stone_bricks");
      // Connecting arched double doorway Library <-> Throne Room at X=23..24, Z=11
      l2.carveBox([23, 13, 11], [24, 15, 11]);
      l2.door([23, 13, 11], "dark_oak_door", "north", { hinge: "left" });
      l2.door([24, 13, 11], "dark_oak_door", "north", { hinge: "right" });

      // Corridor Doorways at X=17:
      // North door into Library at Z=7..8
      l2.carveBox([17, 13, 7], [17, 15, 8]);
      l2.door([17, 13, 7], "spruce_door", "east");
      l2.set([17, 13, 8], "stone_bricks");
      l2.set([17, 14, 8], "stone_bricks");
      l2.set([17, 15, 8], "stone_bricks");
      // Grand Double Door into Throne Room at X=17, Z=15..16
      l2.fill([17, 13, 12], [17, 18, 19], "stone_bricks");
      l2.carveBox([17, 13, 15], [17, 15, 16]);
      l2.door([17, 13, 15], "dark_oak_door", "east", { hinge: "left" });
      l2.door([17, 13, 16], "dark_oak_door", "east", { hinge: "right" });

      // --- Castle Library & Study (X: 18..33, Z: 5..10) ---
      l2.fill([18, 12, 5], [33, 12, 10], "spruce_planks");
      // Blue woven study rug
      l2.fill([21, 13, 7], [27, 13, 9], "blue_carpet");
      // Floor-to-ceiling Bookshelves along North wall (Z=5) & East wall (X=33)
      for (let x = 19; x <= 32; x++) {
        if (x === 21 || x === 24 || x === 28) continue; // preserve windows!
        l2.fill([x, 13, 5], [x, 16, 5], "bookshelf");
        l2.set([x, 17, 5], "oak_stairs[facing=south,half=top]");
      }
      // Bookshelf stacks along partition wall Z=10
      for (const bx of [19, 20, 21, 27, 28, 29, 30]) {
        l2.fill([bx, 13, 10], [bx, 16, 10], "bookshelf");
      }
      // Central Enchanting Table & Scholar's Lecterns
      l2.set([24, 13, 8], "enchanting_table");
      l2.set([22, 13, 8], "lectern[facing=east]");
      l2.set([26, 13, 8], "lectern[facing=west]");
      // Reading Desk & Cartography Station (East side X: 30..32)
      l2.set([31, 13, 7], "cartography_table");
      l2.set([31, 13, 8], "spruce_planks");
      l2.set([31, 14, 8], "lantern[hanging=false]");
      l2.set([30, 13, 7], "spruce_stairs[facing=east]");
      l2.set([30, 13, 8], "spruce_stairs[facing=east]");
      l2.set([19, 13, 8], "potted_oak_sapling");
      // Library hanging lanterns
      l2.set([21, 18, 7], "lantern[hanging=true]");
      l2.set([27, 18, 7], "lantern[hanging=true]");
      l2.set([31, 18, 8], "lantern[hanging=true]");

      // --- Royal Throne Room (X: 18..33, Z: 12..19) ---
      for (let x = 18; x <= 33; x++) {
        for (let z = 12; z <= 19; z++) {
          const isBorder = x === 18 || z === 12 || z === 19;
          l2.set([x, 12, z], isBorder ? "polished_deepslate" : "polished_andesite");
        }
      }
      // Royal crimson & gold aisle carpet (X: 19..27, Z: 15..16)
      for (let x = 19; x <= 27; x++) {
        l2.set([x, 13, 15], "red_carpet");
        l2.set([x, 13, 16], "red_carpet");
        l2.set([x, 13, 14], "yellow_carpet");
        l2.set([x, 13, 17], "yellow_carpet");
      }
      // Colonnade pillars lining the Throne Room
      for (const px of [20, 24]) {
        for (const pz of [13, 18]) {
          l2.fill([px, 13, pz], [px, 18, pz], "chiseled_stone_bricks");
          l2.set([px, 16, pz === 13 ? 14 : 17], "red_wall_banner[facing=" + (pz === 13 ? "south" : "north") + "]");
        }
      }
      // Raised Royal Dais at East End (X: 28..32, Z: 13..18, Y=13)
      l2.fill([28, 13, 13], [32, 13, 18], "polished_deepslate");
      for (let z = 13; z <= 18; z++) {
        l2.set([28, 13, z], "stone_brick_stairs[facing=east]");
      }
      l2.fill([29, 14, 15], [30, 14, 16], "red_carpet");
      // Ornate Royal Throne at X=31..32, Z=15..16 facing West
      l2.fill([32, 14, 14], [32, 17, 17], "gold_block");
      l2.fill([32, 14, 15], [32, 16, 16], "red_wool");
      l2.set([31, 14, 15], "dark_oak_stairs[facing=east]");
      l2.set([31, 14, 16], "dark_oak_stairs[facing=east]");
      l2.set([31, 14, 14], "gold_block");
      l2.set([31, 14, 17], "gold_block");
      l2.set([31, 15, 14], "lantern[hanging=false]");
      l2.set([31, 15, 17], "lantern[hanging=false]");
      // Royal Gold & Crimson Canopy over Throne
      l2.fill([30, 17, 14], [32, 17, 17], "dark_oak_planks");
      l2.set([30, 17, 15], "gold_block");
      l2.set([30, 17, 16], "gold_block");
      // Flanking throne backdrop pillars & gold banners
      l2.fill([32, 14, 13], [32, 17, 13], "chiseled_stone_bricks");
      l2.fill([32, 14, 18], [32, 17, 18], "chiseled_stone_bricks");
      l2.set([31, 16, 13], "yellow_wall_banner[facing=west]");
      l2.set([31, 16, 18], "yellow_wall_banner[facing=west]");
      // Throne Room Chandelier (hanging cleanly from Level 3 floor at Y=19)
      placeChandelier(l2, 23, 19, 15, 3);

      // West Gallery Corridor lighting & royal decor (X: 12..16, Z: 13..19)
      l2.fill([14, 13, 14], [15, 13, 17], "red_carpet");
      l2.set([12, 13, 19], "bookshelf");
      l2.set([12, 14, 19], "bookshelf");
      l2.set([13, 13, 19], "lectern[facing=north]");
      l2.set([15, 13, 19], "potted_poppy");
      l2.set([12, 16, 14], "red_wall_banner[facing=east]");
      l2.set([12, 16, 16], "yellow_wall_banner[facing=east]");
      l2.set([12, 16, 18], "red_wall_banner[facing=east]");
      l2.set([15, 18, 16], "lantern[hanging=true]");
      l2.set([14, 18, 13], "lantern[hanging=true]");
    });

    // -----------------------------------------------------------------------
    // 8F. LEVEL 3: ROYAL BEDCHAMBER & COUNCIL WAR ROOM (Y = 19..24)
    // -----------------------------------------------------------------------
    g.group("royal_quarters_and_war_room", (l3) => {
      // Corridor partition wall at X=17 (Z=12..19) & Room divider at X=26 (Z=5..19)
      l3.fill([17, 20, 12], [17, 24, 19], "stone_bricks");
      l3.fill([26, 20, 5], [26, 24, 19], "stone_bricks");
      // Door from Stairwell Corridor into Royal Bedchamber (X=17, Z=15)
      l3.carveBox([17, 20, 15], [17, 21, 15]);
      l3.door([17, 20, 15], "dark_oak_door", "east");
      // Door from Royal Bedchamber into Council War Room (X=26, Z=15)
      l3.carveBox([26, 20, 15], [26, 21, 15]);
      l3.door([26, 20, 15], "dark_oak_door", "east");

      // --- Royal Bedchamber (X: 18..25, Z: 5..19) ---
      l3.fill([19, 20, 11], [24, 20, 17], "yellow_carpet");
      l3.fill([20, 20, 12], [23, 20, 16], "red_carpet");
      // Grand Four-Poster Canopy Bed at X: 20..23, Z: 6..9
      placeBed(l3, 21, 20, 8, "north", "red_bed");
      placeBed(l3, 22, 20, 8, "north", "red_bed");
      for (const bx of [20, 23]) {
        for (const bz of [6, 9]) {
          l3.fill([bx, 20, bz], [bx, 22, bz], "dark_oak_fence");
        }
      }
      l3.fill([20, 23, 6], [23, 23, 9], "red_wool");
      l3.set([20, 20, 7], "spruce_planks");
      l3.set([20, 21, 7], "lantern[hanging=false]");
      l3.set([23, 20, 7], "spruce_planks");
      l3.set([23, 21, 7], "potted_poppy");
      // Royal Wardrobe, Bookshelf, Reading Niche & Writing Desk
      l3.set([18, 20, 6], "bookshelf");
      l3.set([18, 21, 6], "bookshelf");
      l3.set([18, 20, 7], "chest[facing=east]");
      l3.set([18, 20, 8], "barrel[facing=east]");
      l3.set([18, 20, 12], "bookshelf");
      l3.set([18, 21, 12], "bookshelf");
      l3.set([18, 20, 13], "lectern[facing=east]");
      l3.set([25, 20, 9], "spruce_planks");
      l3.set([25, 20, 10], "spruce_planks");
      l3.set([25, 21, 9], "lantern[hanging=false]");
      l3.set([24, 20, 10], "spruce_stairs[facing=east]");
      l3.set([25, 22, 13], "red_wall_banner[facing=west]");
      l3.set([22, 24, 14], "lantern[hanging=true]");

      // --- Council / War Room (X: 27..33, Z: 5..19) ---
      l3.fill([27, 19, 5], [33, 19, 19], "dark_oak_planks");
      // Large Central Strategy / Map Table (X: 29..31, Z: 9..13)
      l3.fill([29, 20, 9], [31, 20, 13], "spruce_planks");
      l3.set([30, 20, 11], "cartography_table");
      // Tactical map terrain (colored carpets on solid table blocks)
      l3.set([29, 21, 9], "green_carpet");
      l3.set([30, 21, 9], "green_carpet");
      l3.set([31, 21, 9], "blue_carpet");
      l3.set([29, 21, 10], "green_carpet");
      l3.set([31, 21, 10], "blue_carpet");
      l3.set([29, 21, 12], "brown_carpet");
      l3.set([30, 21, 12], "green_carpet");
      l3.set([31, 21, 12], "yellow_carpet");
      l3.set([30, 21, 13], "lantern[hanging=false]");
      // Council chairs around strategy table
      l3.set([28, 20, 10], "dark_oak_stairs[facing=east]");
      l3.set([28, 20, 12], "dark_oak_stairs[facing=east]");
      l3.set([32, 20, 10], "dark_oak_stairs[facing=west]");
      l3.set([32, 20, 12], "dark_oak_stairs[facing=west]");
      l3.set([30, 20, 8], "dark_oak_stairs[facing=south]");
      l3.set([30, 20, 14], "dark_oak_stairs[facing=north]");
      // Bookshelves, war lectern, chests & banners
      l3.fill([28, 20, 5], [32, 22, 5], "bookshelf");
      l3.set([28, 20, 17], "lectern[facing=north]");
      l3.set([33, 20, 17], "chest[facing=west]");
      l3.set([33, 20, 18], "barrel[facing=up]");
      l3.set([27, 22, 11], "red_wall_banner[facing=east]");
      l3.set([30, 22, 19], "yellow_wall_banner[facing=north]");
      l3.set([30, 24, 11], "lantern[hanging=true]");
      l3.set([30, 24, 16], "lantern[hanging=true]");

      // West Corridor carpet, guard bench & banners (X: 12..16, Z: 13..19)
      l3.fill([14, 20, 14], [15, 20, 17], "red_carpet");
      l3.set([12, 20, 17], "chest[facing=east]");
      l3.set([12, 20, 18], "spruce_stairs[facing=east]");
      l3.set([12, 22, 15], "red_wall_banner[facing=east]");
      l3.set([14, 24, 15], "lantern[hanging=true]");
    });
  });
});
