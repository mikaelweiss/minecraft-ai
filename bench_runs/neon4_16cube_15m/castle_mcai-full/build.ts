import { part, type Builder } from "/Volumes/The Vault/mcai-bench/repo/src/index.ts";

// Ironcrest Citadel: 62x39x62 medieval castle (X: 0..61, Y: 0..38, Z: 0..61)
// Exact symmetry plane between X=30 and X=31. South (+Z) is the front gatehouse.

const WALL_PALETTE = {
  stone_bricks: 12,
  cracked_stone_bricks: 2,
  mossy_stone_bricks: 1,
  stone: 2,
  andesite: 2,
};

const FOUNDATION_PALETTE = {
  cobblestone: 6,
  mossy_cobblestone: 3,
  stone_bricks: 4,
  mossy_stone_bricks: 2,
  andesite: 3,
  cracked_stone_bricks: 2,
};

const COURTYARD_PALETTE = {
  cobblestone: 6,
  andesite: 5,
  gravel: 3,
  stone_bricks: 3,
  mossy_cobblestone: 1,
};

const DUNGEON_FLOOR_PALETTE = {
  cobbled_deepslate: 6,
  deepslate_bricks: 4,
  cracked_deepslate_bricks: 3,
  deepslate_tiles: 3,
};

const ROOF_PALETTE = {
  deepslate_tiles: 8,
  cracked_deepslate_tiles: 2,
  deepslate_bricks: 3,
};

function placeBed(
  b: Builder,
  foot: [number, number, number],
  facing: "north" | "south" | "east" | "west",
  color = "red"
) {
  const [x, y, z] = foot;
  const dx = facing === "east" ? 1 : facing === "west" ? -1 : 0;
  const dz = facing === "south" ? 1 : facing === "north" ? -1 : 0;
  b.set([x, y, z], `${color}_bed`, { facing, part: "foot" }, { overwrite: true });
  b.set([x + dx, y, z + dz], `${color}_bed`, { facing, part: "head" }, { overwrite: true });
}

function hangLantern(
  b: Builder,
  x: number,
  ceilingY: number,
  z: number,
  chainLength: number,
  soul = false
) {
  for (let i = 1; i <= chainLength; i++) {
    b.set([x, ceilingY - i, z], "iron_chain", { axis: "y" }, { overwrite: true });
  }
  b.set(
    [x, ceilingY - chainLength - 1, z],
    soul ? "soul_lantern" : "lantern",
    { hanging: "true" },
    { overwrite: true }
  );
}

function placeSymmetricChandelier(b: Builder, xLeft: number, ceilingY: number, cz: number, drop = 2) {
  // Symmetric 2-wide chandelier centered on xLeft .. xLeft+1 (exact castle centerline 30..31!)
  const xRight = xLeft + 1;
  for (let i = 1; i <= drop; i++) {
    b.set([xLeft, ceilingY - i, cz], "iron_chain", { axis: "y" }, { overwrite: true });
    b.set([xRight, ceilingY - i, cz], "iron_chain", { axis: "y" }, { overwrite: true });
  }
  const ringY = ceilingY - drop - 1;
  b.fill([xLeft - 1, ringY, cz], [xRight + 1, ringY, cz], "dark_oak_fence", { overwrite: true });
  b.set([xLeft, ringY, cz - 1], "dark_oak_fence", undefined, { overwrite: true });
  b.set([xRight, ringY, cz - 1], "dark_oak_fence", undefined, { overwrite: true });
  b.set([xLeft, ringY, cz + 1], "dark_oak_fence", undefined, { overwrite: true });
  b.set([xRight, ringY, cz + 1], "dark_oak_fence", undefined, { overwrite: true });
  // Standing lanterns on the outer arms + hanging lanterns beneath center
  for (const [lx, lz] of [
    [xLeft - 1, cz],
    [xRight + 1, cz],
    [xLeft, cz - 1],
    [xRight, cz - 1],
    [xLeft, cz + 1],
    [xRight, cz + 1],
  ]) {
    b.set([lx, ringY + 1, lz], "lantern", { hanging: "false" }, { overwrite: true });
  }
  b.set([xLeft, ringY - 1, cz], "lantern", { hanging: "true" }, { overwrite: true });
  b.set([xRight, ringY - 1, cz], "lantern", { hanging: "true" }, { overwrite: true });
}

function placeWallTorch(
  b: Builder,
  x: number,
  y: number,
  z: number,
  facing: "north" | "south" | "east" | "west"
) {
  b.set([x, y, z], "wall_torch", { facing }, { overwrite: true });
}

function placeWallBanner(
  b: Builder,
  x: number,
  y: number,
  z: number,
  facing: "north" | "south" | "east" | "west",
  color: "red" | "yellow" | "blue" = "red"
) {
  b.set([x, y, z], `${color}_wall_banner`, { facing }, { overwrite: true });
}

function placeWindow(
  b: Builder,
  x: number,
  y: number,
  z: number,
  height: number,
  axis: "x" | "z",
  thickness: number,
  paneBlock = "glass_pane"
) {
  for (let dy = 0; dy < height; dy++) {
    for (let t = 0; t < thickness; t++) {
      const wx = axis === "x" ? x + t : x;
      const wz = axis === "z" ? z + t : z;
      if (t === Math.floor(thickness / 2)) {
        b.set([wx, y + dy, wz], paneBlock, undefined, { overwrite: true });
      } else {
        b.carve([wx, y + dy, wz]);
      }
    }
  }
}

function placeFramedSingleDoor(
  b: Builder,
  x: number,
  floorY: number,
  z: number,
  wallAxis: "x" | "z",
  facing: "north" | "south" | "east" | "west",
  doorBlock = "dark_oak_door",
  wallThickness = 1
) {
  // Carve passage through thick wall and place door on the first block
  for (let t = 0; t < wallThickness; t++) {
    const px = wallAxis === "x" ? x + t : x;
    const pz = wallAxis === "z" ? z + t : z;
    b.carve([px, floorY + 1, pz]);
    b.carve([px, floorY + 2, pz]);
    b.set([px, floorY + 3, pz], "chiseled_stone_bricks", undefined, { overwrite: true });
    b.set([px, floorY, pz], "stone_bricks", undefined, { overwrite: true });
  }
  b.door([x, floorY + 1, z], doorBlock, facing);
}

function placeCrenellationsLine(
  b: Builder,
  x1: number,
  z1: number,
  x2: number,
  z2: number,
  baseY: number,
  corbelSide?: "north" | "south" | "east" | "west"
) {
  const dx = Math.sign(x2 - x1);
  const dz = Math.sign(z2 - z1);
  const steps = Math.max(Math.abs(x2 - x1), Math.abs(z2 - z1));
  for (let i = 0; i <= steps; i++) {
    const x = x1 + dx * i;
    const z = z1 + dz * i;
    b.set([x, baseY, z], "stone_bricks", undefined, { overwrite: true });
    if (i % 2 === 0) {
      b.set([x, baseY + 1, z], "stone_bricks", undefined, { overwrite: true });
      b.set([x, baseY + 2, z], "stone_brick_slab", { type: "bottom" }, { overwrite: true });
    } else {
      b.carve([x, baseY + 1, z]);
      b.carve([x, baseY + 2, z]);
    }
    if (corbelSide) {
      const cx = corbelSide === "east" ? x + 1 : corbelSide === "west" ? x - 1 : x;
      const cz = corbelSide === "south" ? z + 1 : corbelSide === "north" ? z - 1 : z;
      const stairFacing =
        corbelSide === "south"
          ? "north"
          : corbelSide === "north"
            ? "south"
            : corbelSide === "east"
              ? "west"
              : "east";
      if (i % 2 === 0) {
        b.set([cx, baseY - 1, cz], "stone_brick_stairs", { facing: stairFacing, half: "top" }, { overwrite: true });
      }
    }
  }
}

function buildCornerTower(
  b: Builder,
  id: string,
  cx: number,
  cz: number,
  wallOpenings: Array<"north" | "south" | "east" | "west">,
  groundDoorSide?: "north" | "south" | "east" | "west"
) {
  b.group(id, (t) => {
    // Solid submerged / ground base plinth Y=1..6
    t.cylinder([cx, 1, cz], 4.6, 6, "stone_bricks", {
      palette: FOUNDATION_PALETTE,
      seed: cx * 31 + cz,
      overwrite: true,
    });
    // Tapered stone collar at Y=6
    t.cylinder([cx, 6, cz], 4.8, 1, "polished_deepslate", { overwrite: true });
    // Main hollow round tower body Y=7..21
    t.cylinder([cx, 7, cz], 4.4, 15, "stone_bricks", {
      hollow: true,
      wallThickness: 1.5,
      palette: WALL_PALETTE,
      seed: cx * 17 + cz * 7,
      overwrite: true,
    });
    // Corbelled stone ring below battlements Y=21 (placed BEFORE watchdeck floor so floor stays solid!)
    t.cylinder([cx, 21, cz], 4.8, 1, "deepslate_bricks", {
      hollow: true,
      wallThickness: 1.4,
      overwrite: true,
    });
    // Interior floors: ground floor Y=6, wall-walk level Y=15, upper watchdeck Y=21
    t.cylinder([cx, 6, cz], 3.4, 1, "stone_bricks", { overwrite: true });
    t.cylinder([cx, 15, cz], 3.4, 1, "spruce_planks", { overwrite: true });
    t.cylinder([cx, 21, cz], 3.7, 1, "stone_bricks", { overwrite: true });
    // Battlement parapet Y=22..23 with crenellated notches
    t.cylinder([cx, 22, cz], 4.8, 1, "stone_bricks", {
      hollow: true,
      wallThickness: 1.3,
      overwrite: true,
    });
    for (let x = cx - 5; x <= cx + 5; x++) {
      for (let z = cz - 5; z <= cz + 5; z++) {
        const d = Math.hypot(x - cx, z - cz);
        if (d >= 3.7 && d <= 4.9) {
          const angleIdx = Math.round(((Math.atan2(z - cz, x - cx) + Math.PI) / (2 * Math.PI)) * 16);
          if (angleIdx % 2 === 0) {
            t.set([x, 23, z], "stone_bricks", undefined, { overwrite: true });
            t.set([x, 24, z], "stone_brick_slab", { type: "bottom" }, { overwrite: true });
          } else {
            t.carve([x, 23, z]);
          }
        }
      }
    }

    // Timber/stone roof support pillars around watchdeck Y=22..25
    const posts: [number, number][] = [
      [cx - 3, cz - 2],
      [cx + 3, cz - 2],
      [cx - 3, cz + 2],
      [cx + 3, cz + 2],
      [cx - 2, cz - 3],
      [cx + 2, cz - 3],
      [cx - 2, cz + 3],
      [cx + 2, cz + 3],
    ];
    for (const [px, pz] of posts) {
      t.fill([px, 22, pz], [px, 25, pz], "spruce_log", { overwrite: true });
    }

    // Steep conical dark slate spire Y=25..32
    t.cone([cx, 25, cz], 5.0, 8, "deepslate_tiles", {
      topRadius: 0.4,
      hollow: false,
      palette: ROOF_PALETTE,
      seed: cx + cz * 13,
      overwrite: true,
    });
    // Spire finial & pennant flag
    t.fill([cx, 33, cz], [cx, 35, cz], "iron_bars", { overwrite: true });
    t.set([cx + 1, 35, cz], "red_wool", undefined, { overwrite: true });
    t.set([cx + 2, 35, cz], "yellow_wool", undefined, { overwrite: true });
    t.set([cx + 1, 34, cz], "red_wool", undefined, { overwrite: true });

    // Arrow slits on outer faces at Y=10..12 and Y=17..19
    const cardinals: Array<{ dir: "north" | "south" | "east" | "west"; dx: number; dz: number }> = [
      { dir: "north", dx: 0, dz: -4 },
      { dir: "south", dx: 0, dz: 4 },
      { dir: "east", dx: 4, dz: 0 },
      { dir: "west", dx: -4, dz: 0 },
    ];
    for (const c of cardinals) {
      if (!wallOpenings.includes(c.dir)) {
        for (const baseY of [10, 17]) {
          t.set([cx + c.dx, baseY, cz + c.dz], "stone_brick_wall", undefined, { overwrite: true });
          t.set([cx + c.dx, baseY + 1, cz + c.dz], "stone_brick_wall", undefined, { overwrite: true });
          const ix = cx + Math.sign(c.dx) * 3;
          const iz = cz + Math.sign(c.dz) * 3;
          t.carve([ix, baseY, iz]);
          t.carve([ix, baseY + 1, iz]);
        }
      }
    }

    // Wall-walk arched openings at Y=16..18
    for (const dir of wallOpenings) {
      const dx = dir === "east" ? 1 : dir === "west" ? -1 : 0;
      const dz = dir === "south" ? 1 : dir === "north" ? -1 : 0;
      for (let r = 2; r <= 5; r++) {
        const ox = cx + dx * r;
        const oz = cz + dz * r;
        t.carveBox([ox - Math.abs(dz), 16, oz - Math.abs(dx)], [ox + Math.abs(dz), 18, oz + Math.abs(dx)]);
        t.set([ox, 15, oz], "stone_bricks", undefined, { overwrite: true });
        if (Math.abs(dz) > 0) {
          t.set([ox - 1, 15, oz], "stone_bricks", undefined, { overwrite: true });
          t.set([ox + 1, 15, oz], "stone_bricks", undefined, { overwrite: true });
        } else {
          t.set([ox, 15, oz - 1], "stone_bricks", undefined, { overwrite: true });
          t.set([ox, 15, oz + 1], "stone_bricks", undefined, { overwrite: true });
        }
      }
    }

    // Ground floor door into courtyard/bailey, offset cleanly clear of curtain walls!
    if (groundDoorSide) {
      const dx = groundDoorSide === "east" ? 1 : groundDoorSide === "west" ? -1 : 0;
      const doorZ = cz > 30 ? cz - 2 : cz + 2; // Z=49 for south towers, Z=8 for north towers (inside courtyard/alleys!)
      const doorX = cx + dx * 4;
      // Solid stone jambs flanking both sides of the door so hinge is always solidly framed
      t.fill([doorX, 7, doorZ - 1], [doorX, 9, doorZ - 1], "deepslate_bricks", { overwrite: true });
      t.fill([doorX, 7, doorZ + 1], [doorX, 9, doorZ + 1], "deepslate_bricks", { overwrite: true });
      for (let r = 2; r <= 5; r++) {
        const px = cx + dx * r;
        t.carve([px, 7, doorZ]);
        t.carve([px, 8, doorZ]);
        t.set([px, 6, doorZ], "stone_bricks", undefined, { overwrite: true });
        t.set([px, 9, doorZ], "chiseled_stone_bricks", undefined, { overwrite: true });
      }
      const hinge =
        (groundDoorSide === "east" && cz > 30) || (groundDoorSide === "west" && cz < 30) ? "right" : "left";
      t.door([doorX, 7, doorZ], "spruce_door", groundDoorSide, { hinge });
    }

    // Interior tower ladder on outer quadrant (away from wall-walk openings and ground door!)
    const ldx = cx < 30 ? -2 : 2;
    const ldz = cz > 30 ? 2 : -2;
    const lx = cx + ldx;
    const lz = cz + ldz;
    const ladderFacing = cx < 30 ? "east" : "west";
    const backX = cx < 30 ? lx - 1 : lx + 1;
    t.fill([backX, 7, lz], [backX, 21, lz], "stone_bricks", { overwrite: true });
    for (let y = 7; y <= 21; y++) {
      t.set([lx, y, lz], "ladder", { facing: ladderFacing }, { overwrite: true });
      t.carve([lx + (cx < 30 ? 1 : -1), y, lz]);
    }
    // Furnish ground floor guard post & watchdeck
    const barrelX = cx + (cx < 30 ? 1 : -1);
    const barrelZ = cz + (cz > 30 ? -1 : 1);
    t.set([barrelX, 7, barrelZ], "barrel", { facing: "up" }, { overwrite: true });
    t.set([cx, 7, cz], "spruce_planks", undefined, { overwrite: true });
    t.set([cx, 8, cz], "lantern", { hanging: "false" }, { overwrite: true });
    t.set([cx, 16, cz], "lantern", { hanging: "false" }, { overwrite: true });
    t.set([cx, 22, cz], "lantern", { hanging: "false" }, { overwrite: true });
  });
}

export default part("ironcrest_citadel", (b) => {
  // =========================================================================
  // 1. TERRAIN, PLINTH, MOAT & ARCHED BRIDGE
  // =========================================================================
  b.group("terrain_moat", (g) => {
    // Solid bedrock/stone base Y=0..1 across entire 62x62 plot
    g.fill([0, 0, 0], [61, 0, 61], "deepslate_bricks");
    g.fill([0, 1, 0], [61, 1, 61], "stone");

    // Elevated rocky plinth under the castle (X=2..59, Z=2..53, Y=2..5)
    g.scatter([2, 2, 2], [59, 5, 53], FOUNDATION_PALETTE, { seed: 101, overwrite: true });

    // Outer grassy embankment on West, East, North edges (only grass_block where sky is open; dirt under tower overhang!)
    g.fill([0, 2, 0], [2, 4, 61], "dirt", { overwrite: true });
    g.fill([0, 5, 0], [2, 5, 61], "grass_block", { overwrite: true });
    g.fill([59, 2, 0], [61, 4, 61], "dirt", { overwrite: true });
    g.fill([59, 5, 0], [61, 5, 61], "grass_block", { overwrite: true });
    g.fill([0, 2, 0], [61, 4, 2], "dirt", { overwrite: true });
    g.fill([0, 5, 0], [61, 5, 2], "grass_block", { overwrite: true });
    // Replace shaded grass under round corner tower collars with cobblestone/dirt so grass never decays
    for (const [cx, cz] of [
      [6, 51],
      [55, 51],
      [6, 6],
      [55, 6],
    ]) {
      for (let x = cx - 5; x <= cx + 5; x++) {
        for (let z = cz - 5; z <= cz + 5; z++) {
          if (x >= 0 && x <= 61 && z >= 0 && z <= 61 && Math.hypot(x - cx, z - cz) <= 5.2) {
            g.set([x, 5, z], "cobblestone", undefined, { overwrite: true });
          }
        }
      }
    }

    // South approach bank (Z=59..61)
    g.fill([0, 2, 59], [61, 4, 61], "dirt", { overwrite: true });
    g.fill([0, 5, 59], [61, 5, 61], "grass_block", { overwrite: true });

    // South Moat (X=3..58, Z=54..58) — water contained tightly by stone walls
    g.scatter([3, 1, 54], [58, 1, 58], { gravel: 4, cobblestone: 3, mossy_cobblestone: 3 }, { seed: 102, overwrite: true });
    g.fill([3, 2, 54], [58, 4, 58], "water", { overwrite: true });
    g.carveBox([3, 5, 54], [58, 7, 58]);
    // Stone retaining walls lining moat banks
    g.scatter([2, 1, 53], [59, 5, 53], FOUNDATION_PALETTE, { seed: 103, overwrite: true });
    g.scatter([2, 1, 59], [59, 5, 59], FOUNDATION_PALETTE, { seed: 104, overwrite: true });
    g.scatter([2, 1, 54], [2, 5, 58], FOUNDATION_PALETTE, { seed: 105, overwrite: true });
    g.scatter([59, 1, 54], [59, 5, 58], FOUNDATION_PALETTE, { seed: 106, overwrite: true });

    // Castle interior ground surface at Y=6
    g.scatter([4, 6, 4], [57, 6, 52], COURTYARD_PALETTE, { seed: 107, overwrite: true });

    // South Approach Road (Z=59..61, X=28..33)
    g.scatter([28, 5, 60], [33, 5, 61], COURTYARD_PALETTE, { seed: 108, overwrite: true });
    // Smooth stone stairs rising from Y=5 (Z=60) to bridge deck Y=6 (Z=59)
    for (let x = 29; x <= 32; x++) {
      g.set([x, 6, 59], "stone_brick_stairs", { facing: "north", half: "bottom" }, { overwrite: true });
    }
    // Arched Stone Gatehouse Bridge over moat (X=28..33, Z=53..58)
    g.fill([28, 6, 53], [33, 6, 58], "stone_bricks", { overwrite: true });
    g.fill([29, 6, 53], [32, 6, 58], "polished_andesite", { overwrite: true });
    // Bridge piers in moat water + stone arches underneath
    for (const bz of [54, 58]) {
      g.fill([28, 1, bz], [28, 5, bz], "mossy_stone_bricks", { overwrite: true });
      g.fill([33, 1, bz], [33, 5, bz], "mossy_stone_bricks", { overwrite: true });
    }
    for (const bx of [28, 33]) {
      g.set([bx, 5, 55], "stone_brick_stairs", { facing: "north", half: "top" }, { overwrite: true });
      g.set([bx, 5, 57], "stone_brick_stairs", { facing: "south", half: "top" }, { overwrite: true });
      // Bridge parapets & lantern pillars
      g.fill([bx, 7, 54], [bx, 7, 58], "stone_brick_wall", { overwrite: true });
      for (const lz of [54, 58]) {
        g.set([bx, 7, lz], "chiseled_stone_bricks", undefined, { overwrite: true });
        g.set([bx, 8, lz], "lantern", { hanging: "false" }, { overwrite: true });
      }
      g.set([bx, 6, 59], "stone_bricks", undefined, { overwrite: true });
      g.set([bx, 7, 59], "stone_brick_slab", { type: "bottom" }, { overwrite: true });
    }

    // Subtle landscape details on south bank (flowers, bushes, lantern posts)
    for (const fx of [10, 14, 19, 42, 47, 51]) {
      g.set([fx, 6, 60], fx % 2 === 0 ? "poppy" : "oxeye_daisy", undefined, { overwrite: true });
    }
    for (const bx of [16, 22, 39, 45]) {
      g.set([bx, 6, 60], "oak_leaves", { persistent: "true" }, { overwrite: true });
    }
  });

  // =========================================================================
  // 2. CURTAIN WALLS & CONTINUOUS WALL-WALK (Y=6..17)
  // =========================================================================
  b.group("curtain_walls", (g) => {
    // South Curtain Wall: Z=50..52, X=8..53
    g.scatter([8, 6, 50], [53, 15, 52], WALL_PALETTE, { seed: 201, overwrite: true });
    // North Curtain Wall: Z=5..7, X=8..53
    g.scatter([8, 6, 5], [53, 15, 7], WALL_PALETTE, { seed: 202, overwrite: true });
    // West Curtain Wall: X=5..7, Z=8..49
    g.scatter([5, 6, 8], [7, 15, 49], WALL_PALETTE, { seed: 203, overwrite: true });
    // East Curtain Wall: X=54..56, Z=8..49
    g.scatter([54, 6, 8], [56, 15, 49], WALL_PALETTE, { seed: 204, overwrite: true });

    // Exterior vertical stone buttresses along curtain walls for rich silhouette
    for (const bx of [14, 20, 41, 47]) {
      g.fill([bx, 6, 53], [bx, 13, 53], "deepslate_bricks", { overwrite: true });
      g.set([bx, 14, 53], "deepslate_brick_stairs", { facing: "north", half: "bottom" }, { overwrite: true });
      g.fill([bx, 6, 4], [bx, 13, 4], "deepslate_bricks", { overwrite: true });
      g.set([bx, 14, 4], "deepslate_brick_stairs", { facing: "south", half: "bottom" }, { overwrite: true });
    }
    for (const bx of [26, 35]) {
      g.fill([bx, 6, 4], [bx, 13, 4], "deepslate_bricks", { overwrite: true });
      g.set([bx, 14, 4], "deepslate_brick_stairs", { facing: "south", half: "bottom" }, { overwrite: true });
    }
    for (const bz of [14, 22, 30, 38, 45]) {
      g.fill([4, 6, bz], [4, 13, bz], "deepslate_bricks", { overwrite: true });
      g.set([4, 14, bz], "deepslate_brick_stairs", { facing: "east", half: "bottom" }, { overwrite: true });
      g.fill([57, 6, bz], [57, 13, bz], "deepslate_bricks", { overwrite: true });
      g.set([57, 14, bz], "deepslate_brick_stairs", { facing: "west", half: "bottom" }, { overwrite: true });
    }

    // Wall-walk paving (Y=15) & inner low safety curb (Y=16)
    g.fill([9, 15, 51], [52, 15, 51], "polished_andesite", { overwrite: true });
    g.fill([9, 15, 6], [52, 15, 6], "polished_andesite", { overwrite: true });
    g.fill([6, 15, 9], [6, 15, 48], "polished_andesite", { overwrite: true });
    g.fill([55, 15, 9], [55, 15, 48], "polished_andesite", { overwrite: true });

    g.fill([10, 16, 50], [23, 16, 50], "stone_brick_wall", { overwrite: true });
    g.fill([38, 16, 50], [51, 16, 50], "stone_brick_wall", { overwrite: true });
    g.fill([10, 16, 7], [51, 16, 7], "stone_brick_wall", { overwrite: true });
    g.fill([7, 16, 10], [7, 16, 48], "stone_brick_wall", { overwrite: true });
    g.fill([54, 16, 10], [54, 16, 48], "stone_brick_wall", { overwrite: true });

    // Outer crenellated battlements with machicolation corbels
    placeCrenellationsLine(g, 10, 52, 23, 52, 16, "south");
    placeCrenellationsLine(g, 38, 52, 51, 52, 16, "south");
    placeCrenellationsLine(g, 10, 5, 51, 5, 16, "north");
    placeCrenellationsLine(g, 5, 10, 5, 47, 16, "west");
    placeCrenellationsLine(g, 56, 10, 56, 47, 16, "east");

    // Wall-walk lanterns on merlon piers
    for (const lx of [14, 20, 41, 47]) {
      g.set([lx, 17, 50], "lantern", { hanging: "false" }, { overwrite: true });
      g.set([lx, 17, 7], "lantern", { hanging: "false" }, { overwrite: true });
    }
    for (const lz of [16, 28, 40]) {
      g.set([7, 17, lz], "lantern", { hanging: "false" }, { overwrite: true });
      g.set([54, 17, lz], "lantern", { hanging: "false" }, { overwrite: true });
    }

    // Courtyard-to-Battlement Stone Staircases (hugging inner South Curtain Wall Z=48..49)
    // Balustrade on Z=48 (solid stone_bricks + wall cap), wide clear stair on Z=49!
    // West staircase: X=14 (Y=7) climbing East to X=22 (Y=15), landing at X=23 (Y=15)
    for (let i = 0; i < 9; i++) {
      const sx = 14 + i;
      const sy = 7 + i;
      g.fill([sx, 7, 48], [sx, sy, 48], "stone_bricks", { overwrite: true });
      g.set([sx, sy + 1, 48], "stone_brick_wall", undefined, { overwrite: true });
      if (sy > 7) {
        g.fill([sx, 7, 49], [sx, sy - 1, 49], "stone_bricks", { overwrite: true });
      }
      g.set([sx, sy, 49], "stone_brick_stairs", { facing: "east", half: "bottom" }, { overwrite: true });
    }
    // Landing at X=23, Z=48..51, Y=15 connecting to South wall-walk
    g.fill([23, 7, 48], [23, 15, 49], "stone_bricks", { overwrite: true });
    g.set([23, 15, 48], "stone_bricks", undefined, { overwrite: true });
    g.set([23, 16, 48], "stone_brick_wall", undefined, { overwrite: true });
    g.set([23, 15, 49], "polished_andesite", undefined, { overwrite: true });
    g.carveBox([22, 16, 49], [23, 18, 50]); // open entry onto wall-walk
    // Carve neat arch under West staircase for visual lightness
    g.carveBox([19, 7, 48], [21, 9, 49]);
    g.set([19, 10, 48], "stone_brick_stairs", { facing: "west", half: "top" }, { overwrite: true });
    g.set([21, 10, 48], "stone_brick_stairs", { facing: "east", half: "top" }, { overwrite: true });

    // East staircase (exact mirror): X=47 (Y=7) climbing West to X=39 (Y=15), landing at X=38 (Y=15)
    for (let i = 0; i < 9; i++) {
      const sx = 47 - i;
      const sy = 7 + i;
      g.fill([sx, 7, 48], [sx, sy, 48], "stone_bricks", { overwrite: true });
      g.set([sx, sy + 1, 48], "stone_brick_wall", undefined, { overwrite: true });
      if (sy > 7) {
        g.fill([sx, 7, 49], [sx, sy - 1, 49], "stone_bricks", { overwrite: true });
      }
      g.set([sx, sy, 49], "stone_brick_stairs", { facing: "west", half: "bottom" }, { overwrite: true });
    }
    g.fill([38, 7, 48], [38, 15, 49], "stone_bricks", { overwrite: true });
    g.set([38, 15, 48], "stone_bricks", undefined, { overwrite: true });
    g.set([38, 16, 48], "stone_brick_wall", undefined, { overwrite: true });
    g.set([38, 15, 49], "polished_andesite", undefined, { overwrite: true });
    g.carveBox([38, 16, 49], [39, 18, 50]);
    g.carveBox([40, 7, 48], [42, 9, 49]);
    g.set([42, 10, 48], "stone_brick_stairs", { facing: "east", half: "top" }, { overwrite: true });
    g.set([40, 10, 48], "stone_brick_stairs", { facing: "west", half: "top" }, { overwrite: true });
  });

  // =========================================================================
  // 3. FOUR ROUND CORNER TOWERS (SW, SE, NW, NE)
  // =========================================================================
  b.group("corner_towers", (g) => {
    buildCornerTower(g, "tower_sw", 6, 51, ["north", "east"], "east");
    buildCornerTower(g, "tower_se", 55, 51, ["north", "west"], "west");
    buildCornerTower(g, "tower_nw", 6, 6, ["south", "east"], "east");
    buildCornerTower(g, "tower_ne", 55, 6, ["south", "west"], "west");
  });

  // =========================================================================
  // 4. GRAND SOUTH GATEHOUSE (X=24..37, Z=48..53, Y=1..26)
  // =========================================================================
  b.group("gatehouse", (g) => {
    // Deep submerged foundations for twin flanking gatehouse towers (rising out of moat!)
    g.scatter([24, 1, 48], [28, 6, 53], FOUNDATION_PALETTE, { seed: 301, overwrite: true });
    g.scatter([33, 1, 48], [37, 6, 53], FOUNDATION_PALETTE, { seed: 302, overwrite: true });

    // Flanking twin gatehouse towers (West: X=24..28, East: X=33..37, Z=48..53, Y=7..23)
    for (const [x1, x2, seed] of [
      [24, 28, 303],
      [33, 37, 304],
    ] as [number, number, number][]) {
      g.scatter([x1, 7, 48], [x2, 22, 53], WALL_PALETTE, { mode: "hollow", seed, overwrite: true });
      // Corner deepslate quoins
      for (const qx of [x1, x2]) {
        for (const qz of [48, 53]) {
          g.fill([qx, 7, qz], [qx, 22, qz], "deepslate_bricks", { overwrite: true });
        }
      }
      // Interior floors (Y=6, Y=15, Y=21)
      g.fill([x1 + 1, 6, 49], [x2 - 1, 6, 52], "stone_bricks", { overwrite: true });
      g.fill([x1 + 1, 15, 49], [x2 - 1, 15, 52], "spruce_planks", { overwrite: true });
      g.fill([x1 + 1, 21, 49], [x2 - 1, 21, 52], "stone_bricks", { overwrite: true });
      // Battlements at Y=23..24
      placeCrenellationsLine(g, x1, 53, x2, 53, 23, "south");
      placeCrenellationsLine(g, x1, 48, x2, 48, 23, "north");
      placeCrenellationsLine(g, x1, 48, x1, 53, 23, "west");
      placeCrenellationsLine(g, x2, 48, x2, 53, 23, "east");
      // Watchtower banners on South facade (Z=54, attached to solid Z=53 wall)
      const midX = Math.floor((x1 + x2) / 2);
      placeWallBanner(g, midX, 19, 54, "south", "red");
      placeWallBanner(g, midX, 13, 54, "south", "yellow");
      // Arrow slits on South facade
      g.set([midX, 15, 53], "stone_brick_wall", undefined, { overwrite: true });
      g.set([midX, 16, 53], "stone_brick_wall", undefined, { overwrite: true });
      // Flagpole on top of each gatehouse tower
      g.fill([midX, 22, 50], [midX, 26, 50], "oak_fence", { overwrite: true });
      g.set([midX + 1, 26, 50], "red_wool", undefined, { overwrite: true });
      g.set([midX + 2, 26, 50], "yellow_wool", undefined, { overwrite: true });
      g.set([midX + 1, 25, 50], "red_wool", undefined, { overwrite: true });
    }

    // Central gatehouse bridge block connecting the twin towers (X=28..33, Z=48..53, Y=7..20)
    g.scatter([28, 7, 48], [33, 20, 53], WALL_PALETTE, { seed: 305, overwrite: true });
    // Battlements across central gatehouse (Y=21..22)
    placeCrenellationsLine(g, 29, 53, 32, 53, 21, "south");
    placeCrenellationsLine(g, 29, 48, 32, 48, 21, "north");

    // Carve vaulted Gatehouse Passageway (X=29..32, Z=48..53, Y=7..11)
    g.carveBox([29, 7, 48], [32, 10, 53]);
    g.carveBox([30, 11, 48], [31, 11, 53]);
    // Arch ceiling corners along the tunnel
    for (let z = 48; z <= 53; z++) {
      g.set([29, 11, z], "stone_brick_stairs", { facing: "west", half: "top" }, { overwrite: true });
      g.set([32, 11, z], "stone_brick_stairs", { facing: "east", half: "top" }, { overwrite: true });
      g.fill([29, 6, z], [32, 6, z], "polished_andesite", { overwrite: true });
    }
    // Outer decorative stone arch relief at Z=53
    g.set([29, 10, 53], "deepslate_brick_stairs", { facing: "west", half: "top" }, { overwrite: true });
    g.set([32, 10, 53], "deepslate_brick_stairs", { facing: "east", half: "top" }, { overwrite: true });
    g.set([30, 12, 53], "chiseled_stone_bricks", undefined, { overwrite: true });
    g.set([31, 12, 53], "chiseled_stone_bricks", undefined, { overwrite: true });

    // Raised Iron Portcullis at Z=52 (Y=10..11, leaving 3 full blocks Y=7..9 clear headroom!)
    g.fill([29, 10, 52], [32, 10, 52], "iron_bars", { overwrite: true });
    g.fill([30, 11, 52], [31, 11, 52], "iron_bars", { overwrite: true });

    // Heavy Framed Double Doors at Z=50 (X=30..31, Y=7..8) with stone piers at X=29 & X=32
    g.fill([29, 7, 50], [29, 10, 50], "deepslate_bricks", { overwrite: true });
    g.fill([32, 7, 50], [32, 10, 50], "deepslate_bricks", { overwrite: true });
    g.fill([30, 9, 50], [31, 10, 50], "chiseled_stone_bricks", { overwrite: true });
    g.doubleDoor([30, 7, 50], "dark_oak_door", "south", { carvePassage: true });

    // Tunnel wall lanterns (hanging from arch ceiling corners)
    g.set([29, 10, 49], "lantern", { hanging: "true" }, { overwrite: true });
    g.set([32, 10, 49], "lantern", { hanging: "true" }, { overwrite: true });

    // Gatehouse Upper Portcullis Winch Chamber (X=25..36, Z=49..52, floor Y=15, ceiling Y=20)
    g.carveBox([25, 16, 49], [36, 19, 52]);
    g.fill([25, 15, 49], [36, 15, 52], "spruce_planks", { overwrite: true });
    // Connect West & East curtain wall-walks straight into Gatehouse Chamber (Y=16..18)
    g.carveBox([24, 16, 50], [24, 18, 51]);
    g.carveBox([37, 16, 50], [37, 18, 51]);
    g.fill([24, 15, 50], [24, 15, 51], "stone_bricks", { overwrite: true });
    g.fill([37, 15, 50], [37, 15, 51], "stone_bricks", { overwrite: true });
    // Portcullis winch mechanism inside chamber
    g.fill([29, 17, 51], [32, 17, 51], "oak_fence", { overwrite: true });
    g.set([29, 16, 51], "iron_chain", { axis: "y" }, { overwrite: true });
    g.set([32, 16, 51], "iron_chain", { axis: "y" }, { overwrite: true });
    g.set([28, 16, 51], "grindstone", { face: "floor", facing: "east" }, { overwrite: true });
    g.set([33, 16, 51], "grindstone", { face: "floor", facing: "west" }, { overwrite: true });
    g.set([26, 16, 49], "barrel", { facing: "south" }, { overwrite: true });
    g.set([35, 16, 49], "chest", { facing: "south" }, { overwrite: true });
    hangLantern(g, 30, 20, 50, 1);
    hangLantern(g, 31, 20, 50, 1);
    // Windows overlooking courtyard (Z=48) and moat (Z=53)
    placeWindow(g, 30, 17, 48, 2, "z", 1, "iron_bars");
    placeWindow(g, 31, 17, 48, 2, "z", 1, "iron_bars");
    placeWindow(g, 30, 17, 53, 2, "z", 1, "iron_bars");
    placeWindow(g, 31, 17, 53, 2, "z", 1, "iron_bars");

    // Ladder inside West Gatehouse Tower up to Roof Deck Y=21
    g.fill([25, 16, 49], [25, 21, 49], "ladder", { facing: "south" }, { overwrite: true });
    g.carve([25, 21, 50]);
    g.markInterior([25, 16, 49], [36, 19, 52]);
  });

  // =========================================================================
  // 5. COURTYARD (X=16..45, Z=34..47, Y=6)
  // =========================================================================
  b.group("courtyard", (g) => {
    // Grand Central Processional Avenue from Gatehouse (Z=47) to Keep Entry (Z=34)
    g.fill([28, 6, 34], [33, 6, 47], "stone_bricks", { overwrite: true });
    g.fill([29, 6, 34], [32, 6, 47], "polished_andesite", { overwrite: true });
    // Cross-paths leading West to Armory (Z=39..40) and East to Barracks (Z=39..40)
    g.fill([16, 6, 39], [28, 6, 40], "stone_bricks", { overwrite: true });
    g.fill([33, 6, 39], [45, 6, 40], "stone_bricks", { overwrite: true });

    // Lantern posts lining the central avenue
    for (const lz of [37, 43]) {
      for (const lx of [27, 34]) {
        g.set([lx, 7, lz], "stone_brick_wall", undefined, { overwrite: true });
        g.fill([lx, 8, lz], [lx, 9, lz], "spruce_fence", { overwrite: true });
        g.set([lx, 10, lz], "lantern", { hanging: "false" }, { overwrite: true });
      }
    }

    // West Courtyard: Authentic Medieval Stone Well (centered at X=21, Z=44)
    g.group("courtyard_well", (w) => {
      w.fill([20, 5, 43], [22, 6, 45], "cobblestone", { overwrite: true });
      w.set([21, 5, 44], "water", undefined, { overwrite: true });
      w.set([21, 6, 44], "water", undefined, { overwrite: true });
      // Circular/square stone rim
      for (let x = 20; x <= 22; x++) {
        for (let z = 43; z <= 45; z++) {
          if (x === 21 && z === 44) continue;
          w.set([x, 7, z], "cobblestone_wall", undefined, { overwrite: true });
        }
      }
      // Corner timber posts & pitched dark oak shingle roof
      w.fill([20, 8, 43], [20, 9, 43], "spruce_fence", { overwrite: true });
      w.fill([22, 8, 43], [22, 9, 43], "spruce_fence", { overwrite: true });
      w.fill([20, 8, 45], [20, 9, 45], "spruce_fence", { overwrite: true });
      w.fill([22, 8, 45], [22, 9, 45], "spruce_fence", { overwrite: true });
      w.fill([20, 10, 43], [22, 10, 45], "dark_oak_slab", { states: { type: "bottom" }, overwrite: true });
      w.fill([20, 10, 44], [22, 10, 44], "dark_oak_planks", { overwrite: true });
      w.fill([20, 11, 44], [22, 11, 44], "dark_oak_slab", { states: { type: "bottom" }, overwrite: true });
      w.set([21, 9, 44], "iron_chain", { axis: "y" }, { overwrite: true });
      w.set([21, 8, 44], "lantern", { hanging: "true" }, { overwrite: true });
    });

    // West Courtyard North: Archery & Training Yard (X=19..24, Z=35..37)
    g.set([20, 7, 35], "hay_block", undefined, { overwrite: true });
    g.set([20, 8, 35], "target", undefined, { overwrite: true });
    g.set([23, 7, 35], "hay_block", undefined, { overwrite: true });
    g.set([23, 8, 35], "target", undefined, { overwrite: true });
    g.set([18, 7, 36], "oak_fence", undefined, { overwrite: true });
    g.set([18, 8, 36], "hay_block", undefined, { overwrite: true });
    g.set([18, 9, 36], "carved_pumpkin", { facing: "east" }, { overwrite: true });

    // East Courtyard: Royal Rose & Herb Garden (X=37..43, Z=42..46)
    g.fill([37, 7, 42], [43, 7, 46], "stone_brick_slab", { mode: "outline", states: { type: "bottom" }, overwrite: true });
    g.fill([38, 6, 43], [42, 6, 45], "grass_block", { overwrite: true });
    g.set([38, 7, 43], "rose_bush", { half: "lower" }, { overwrite: true });
    g.set([38, 8, 43], "rose_bush", { half: "upper" }, { overwrite: true });
    g.set([42, 7, 45], "rose_bush", { half: "lower" }, { overwrite: true });
    g.set([42, 8, 45], "rose_bush", { half: "upper" }, { overwrite: true });
    g.set([40, 7, 44], "oak_fence", undefined, { overwrite: true });
    g.set([40, 8, 44], "oak_leaves", { persistent: "true" }, { overwrite: true });
    g.set([39, 7, 44], "poppy", undefined, { overwrite: true });
    g.set([41, 7, 44], "dandelion", undefined, { overwrite: true });
    // Garden bench facing West toward avenue
    g.set([36, 7, 43], "spruce_stairs", { facing: "east", half: "bottom" }, { overwrite: true });
    g.set([36, 7, 44], "spruce_stairs", { facing: "east", half: "bottom" }, { overwrite: true });
    g.set([36, 7, 45], "spruce_stairs", { facing: "east", half: "bottom" }, { overwrite: true });

    // East Courtyard North: Supply Wagon & Crates (X=37..43, Z=35..37)
    g.set([39, 7, 35], "barrel", { facing: "south" }, { overwrite: true });
    g.set([40, 7, 35], "barrel", { facing: "south" }, { overwrite: true });
    g.set([39, 8, 35], "barrel", { facing: "south" }, { overwrite: true });
    g.set([42, 7, 35], "hay_block", undefined, { overwrite: true });
    g.set([43, 7, 35], "hay_block", undefined, { overwrite: true });
    g.set([42, 8, 35], "hay_block", undefined, { overwrite: true });
    g.set([41, 7, 36], "cauldron", { level: "3" }, { overwrite: true });
  });

  // =========================================================================
  // 6. ARMORY — WEST BAILEY WING (X=8..15, Z=33..45, floor Y=6, ceiling Y=11)
  // =========================================================================
  b.group("armory", (g) => {
    // Walls & floor & ceiling
    g.scatter([8, 6, 33], [15, 11, 45], WALL_PALETTE, { mode: "hollow", seed: 401, overwrite: true });
    g.fill([8, 6, 34], [14, 6, 44], "stone_bricks", { overwrite: true });
    g.fill([10, 6, 35], [13, 6, 43], "spruce_planks", { overwrite: true });
    // Ceiling timber joists at Y=11
    g.fill([8, 11, 34], [14, 11, 44], "spruce_planks", { overwrite: true });
    for (const bz of [36, 39, 42]) {
      g.fill([8, 11, bz], [14, 11, bz], "stripped_spruce_log", { states: { axis: "x" }, overwrite: true });
    }
    // Lean-to pitched slate roof sloping down from West Curtain Wall (X=8, Y=14) to Courtyard (X=15, Y=12)
    for (let z = 33; z <= 45; z++) {
      g.fill([8, 12, z], [9, 13, z], "deepslate_bricks", { overwrite: true });
      g.set([8, 14, z], "deepslate_tile_stairs", { facing: "west", half: "bottom" }, { overwrite: true });
      g.set([9, 14, z], "deepslate_tile_stairs", { facing: "west", half: "bottom" }, { overwrite: true });
      g.fill([10, 12, z], [11, 12, z], "deepslate_bricks", { overwrite: true });
      g.set([10, 13, z], "deepslate_tile_stairs", { facing: "west", half: "bottom" }, { overwrite: true });
      g.set([11, 13, z], "deepslate_tile_stairs", { facing: "west", half: "bottom" }, { overwrite: true });
      g.set([12, 12, z], "deepslate_tile_stairs", { facing: "west", half: "bottom" }, { overwrite: true });
      g.set([13, 12, z], "deepslate_tile_stairs", { facing: "west", half: "bottom" }, { overwrite: true });
      g.set([14, 12, z], "deepslate_tile_slab", { type: "top" }, { overwrite: true });
      g.set([15, 12, z], "deepslate_tile_slab", { type: "bottom" }, { overwrite: true });
    }

    // Framed Double Doors facing East into Courtyard (X=15, Z=39..40)
    g.fill([15, 7, 38], [15, 9, 38], "deepslate_bricks", { overwrite: true });
    g.fill([15, 7, 41], [15, 9, 41], "deepslate_bricks", { overwrite: true });
    g.fill([15, 9, 39], [15, 9, 40], "chiseled_stone_bricks", { overwrite: true });
    g.doubleDoor([15, 7, 39], "dark_oak_door", "east", { carvePassage: true });

    // North side door to West Keep alley / Kitchen (Z=33, X=11)
    placeFramedSingleDoor(g, 11, 6, 33, "z", "north", "spruce_door", 1);

    // Windows facing Courtyard (X=15)
    placeWindow(g, 15, 8, 36, 2, "x", 1, "iron_bars");
    placeWindow(g, 15, 8, 43, 2, "x", 1, "iron_bars");

    // Armory Interior Furnishings (all facing INWARD!)
    // Forge & Smithing corner at South end (Z=43..44)
    g.set([9, 7, 44], "blast_furnace", { facing: "north" }, { overwrite: true });
    g.set([10, 7, 44], "blast_furnace", { facing: "north" }, { overwrite: true });
    g.set([9, 8, 44], "cobblestone_wall", undefined, { overwrite: true });
    g.set([10, 8, 44], "cobblestone_wall", undefined, { overwrite: true });
    g.set([12, 7, 44], "cauldron", { level: "3" }, { overwrite: true });
    g.set([13, 7, 44], "anvil", { facing: "west" }, { overwrite: true });
    g.set([11, 7, 42], "smithing_table", undefined, { overwrite: true });
    g.set([12, 7, 42], "grindstone", { face: "floor", facing: "north" }, { overwrite: true });

    // Weapon & Armor Racks along West wall (X=9, Z=35..41) — authentic pedestals, armor stands & weapon racks!
    for (const wz of [35, 37, 39, 41]) {
      g.set([9, 7, wz], "chiseled_stone_bricks", undefined, { overwrite: true });
      g.entity("armor_stand", [9.5, 8.0, wz + 0.5], { Rotation: [-90, 0], ShowArms: 1 });
      g.set([9, 10, wz], "spruce_trapdoor", { facing: "east", half: "top", open: "false" }, { overwrite: true });
    }
    for (const cz of [36, 38, 40]) {
      g.set([9, 7, cz], "chest", { facing: "east" }, { overwrite: true });
      g.set([9, 9, cz], "wall_torch", { facing: "east" }, { overwrite: true });
    }
    // Heraldic banners & weapon shield display on North/South armory walls
    placeWallBanner(g, 10, 9, 34, "south", "red");
    placeWallBanner(g, 12, 9, 34, "south", "yellow");
    // North provision barrels & shield display (all facing into clear air!)
    g.set([9, 7, 34], "barrel", { facing: "east" }, { overwrite: true });
    g.set([13, 7, 34], "barrel", { facing: "south" }, { overwrite: true });
    g.set([14, 7, 34], "barrel", { facing: "south" }, { overwrite: true });
    g.set([14, 7, 36], "stonecutter", { facing: "west" }, { overwrite: true });

    // Hanging lanterns from timber ceiling joists
    hangLantern(g, 12, 11, 36, 1);
    hangLantern(g, 12, 11, 41, 1);
    // Exterior lanterns flanking armory door
    g.set([16, 9, 38], "wall_torch", { facing: "east" }, { overwrite: true });
    g.set([16, 9, 41], "wall_torch", { facing: "east" }, { overwrite: true });
    g.markInterior([9, 7, 34], [14, 10, 44]);
  });

  // =========================================================================
  // 7. GUARD BARRACKS — EAST BAILEY WING (X=46..53, Z=33..45, floor Y=6, ceiling Y=11)
  // =========================================================================
  b.group("barracks", (g) => {
    g.scatter([46, 6, 33], [53, 11, 45], WALL_PALETTE, { mode: "hollow", seed: 402, overwrite: true });
    g.fill([47, 6, 34], [53, 6, 44], "spruce_planks", { overwrite: true });
    g.fill([47, 11, 34], [53, 11, 44], "spruce_planks", { overwrite: true });
    for (const bz of [36, 39, 42]) {
      g.fill([47, 11, bz], [53, 11, bz], "stripped_spruce_log", { states: { axis: "x" }, overwrite: true });
    }
    // Lean-to pitched slate roof (mirror of Armory)
    for (let z = 33; z <= 45; z++) {
      g.fill([52, 12, z], [53, 13, z], "deepslate_bricks", { overwrite: true });
      g.set([53, 14, z], "deepslate_tile_stairs", { facing: "east", half: "bottom" }, { overwrite: true });
      g.set([52, 14, z], "deepslate_tile_stairs", { facing: "east", half: "bottom" }, { overwrite: true });
      g.fill([50, 12, z], [51, 12, z], "deepslate_bricks", { overwrite: true });
      g.set([51, 13, z], "deepslate_tile_stairs", { facing: "east", half: "bottom" }, { overwrite: true });
      g.set([50, 13, z], "deepslate_tile_stairs", { facing: "east", half: "bottom" }, { overwrite: true });
      g.set([49, 12, z], "deepslate_tile_stairs", { facing: "east", half: "bottom" }, { overwrite: true });
      g.set([48, 12, z], "deepslate_tile_stairs", { facing: "east", half: "bottom" }, { overwrite: true });
      g.set([47, 12, z], "deepslate_tile_slab", { type: "top" }, { overwrite: true });
      g.set([46, 12, z], "deepslate_tile_slab", { type: "bottom" }, { overwrite: true });
    }

    // Framed Double Doors facing West into Courtyard (X=46, Z=39..40)
    g.fill([46, 7, 38], [46, 9, 38], "deepslate_bricks", { overwrite: true });
    g.fill([46, 7, 41], [46, 9, 41], "deepslate_bricks", { overwrite: true });
    g.fill([46, 9, 39], [46, 9, 40], "chiseled_stone_bricks", { overwrite: true });
    g.doubleDoor([46, 7, 39], "dark_oak_door", "west", { carvePassage: true });

    // North side door to East Keep alley / Keep East Hall (Z=33, X=50)
    placeFramedSingleDoor(g, 50, 6, 33, "z", "north", "spruce_door", 1);

    // Windows facing Courtyard (X=46)
    placeWindow(g, 46, 8, 36, 2, "x", 1, "glass_pane");
    placeWindow(g, 46, 8, 43, 2, "x", 1, "glass_pane");

    // 5 Guard Bunks along East wall (head against X=52, foot at X=51, facing="east") + personal footlockers
    for (const [bz, col] of [
      [35, "red"],
      [37, "blue"],
      [39, "red"],
      [41, "blue"],
      [43, "red"],
    ] as [number, string][]) {
      placeBed(g, [51, 7, bz], "east", col);
      g.set([52, 7, bz + 1], "barrel", { facing: "west" }, { overwrite: true });
    }

    // Guard Duty Table & Seating (West/North area)
    g.set([48, 7, 36], "spruce_slab", { type: "top" }, { overwrite: true });
    g.set([48, 8, 36], "flower_pot", undefined, { overwrite: true });
    g.set([48, 7, 37], "spruce_slab", { type: "top" }, { overwrite: true });
    g.set([48, 8, 37], "lantern", { hanging: "false" }, { overwrite: true });
    g.set([48, 7, 35], "spruce_stairs", { facing: "north", half: "bottom" }, { overwrite: true }); // sits facing south at table
    g.set([49, 7, 37], "spruce_stairs", { facing: "east", half: "bottom" }, { overwrite: true }); // sits facing west at table

    // South guard hearth (safe lit campfire) & chest
    g.fill([48, 7, 44], [50, 9, 44], "cobblestone", { overwrite: true });
    g.set([49, 7, 44], "campfire", { lit: "true" }, { overwrite: true });
    g.carve([49, 8, 44]);
    g.set([49, 9, 44], "iron_bars", undefined, { overwrite: true });
    g.set([47, 7, 43], "chest", { facing: "east" }, { overwrite: true });

    // Banners, wall shelves & hanging lanterns
    for (const sz of [36, 38, 40, 42]) {
      g.set([52, 9, sz], "spruce_trapdoor", { facing: "west", half: "top", open: "false" }, { overwrite: true });
    }
    placeWallBanner(g, 52, 10, 34, "south", "red");
    placeWallBanner(g, 49, 10, 34, "south", "blue");
    hangLantern(g, 49, 11, 36, 1);
    hangLantern(g, 49, 11, 41, 1);
    g.set([45, 9, 38], "wall_torch", { facing: "west" }, { overwrite: true });
    g.set([45, 9, 41], "wall_torch", { facing: "west" }, { overwrite: true });
    g.markInterior([47, 7, 34], [52, 10, 44]);
  });

  // =========================================================================
  // 8. SUBTERRANEAN DUNGEON & CELLS (X=16..45, Z=12..31, floor Y=1, ceiling Y=6)
  // =========================================================================
  b.group("dungeon", (g) => {
    // Carve dungeon chamber out of castle plinth (Y=2..5, floor Y=1)
    g.scatter([15, 1, 11], [46, 1, 32], DUNGEON_FLOOR_PALETTE, { seed: 501, overwrite: true });
    g.carveBox([16, 2, 12], [45, 5, 31]);
    // Solid stone perimeter walls Y=2..5
    g.scatter([15, 2, 11], [46, 5, 32], FOUNDATION_PALETTE, { mode: "walls", seed: 502, overwrite: true });

    // Ceiling vaulted ribs along central corridor (Z=20..23)
    for (let x = 16; x <= 44; x += 4) {
      g.set([x, 5, 20], "deepslate_brick_stairs", { facing: "north", half: "top" }, { overwrite: true });
      g.set([x, 5, 23], "deepslate_brick_stairs", { facing: "south", half: "top" }, { overwrite: true });
    }

    // 3 North Prison Cells (Z=12..18, iron-bar front wall along Z=19)
    const cellRanges: [number, number][] = [
      [16, 22],
      [24, 30],
      [32, 38],
    ];
    for (const [cx1, cx2] of cellRanges) {
      // Dividing wall to right
      g.scatter([cx2 + 1, 2, 12], [cx2 + 1, 5, 19], FOUNDATION_PALETTE, { seed: cx1 + 510, overwrite: true });
      // Front wall at Z=19
      g.scatter([cx1, 2, 19], [cx2, 5, 19], FOUNDATION_PALETTE, { seed: cx1 + 520, overwrite: true });
      // Iron bars viewing window
      g.fill([cx1 + 1, 3, 19], [cx1 + 3, 4, 19], "iron_bars", { overwrite: true });
      // Cell Iron Door at cx2-1, Z=19 with stone button on corridor side (Z=20)
      const doorX = cx2 - 1;
      g.carve([doorX, 2, 19]);
      g.carve([doorX, 3, 19]);
      g.door([doorX, 2, 19], "iron_door", "south");
      g.set([doorX - 1, 3, 20], "stone_button", { face: "wall", facing: "south" }, { overwrite: true });

      // Cell furnishings: wooden sleeping pallet, cauldron bucket, chains, cobweb
      g.set([cx1 + 1, 2, 13], "hay_block", undefined, { overwrite: true });
      g.set([cx1 + 2, 2, 13], "spruce_slab", { type: "bottom" }, { overwrite: true });
      g.set([cx2 - 1, 2, 13], "cauldron", undefined, { overwrite: true });
      g.set([cx1 + 1, 5, 12], "cobweb", undefined, { overwrite: true });
      g.set([cx1 + 3, 5, 15], "iron_chain", { axis: "y" }, { overwrite: true });
      g.set([cx1 + 3, 4, 15], "iron_chain", { axis: "y" }, { overwrite: true });
    }

    // 3 South Prison Cells (Z=25..31, iron-bar front wall along Z=24)
    for (const [cx1, cx2] of cellRanges) {
      g.scatter([cx2 + 1, 2, 24], [cx2 + 1, 5, 31], FOUNDATION_PALETTE, { seed: cx1 + 530, overwrite: true });
      g.scatter([cx1, 2, 24], [cx2, 5, 24], FOUNDATION_PALETTE, { seed: cx1 + 540, overwrite: true });
      g.fill([cx1 + 1, 3, 24], [cx1 + 3, 4, 24], "iron_bars", { overwrite: true });
      const doorX = cx2 - 1;
      g.carve([doorX, 2, 24]);
      g.carve([doorX, 3, 24]);
      g.door([doorX, 2, 24], "iron_door", "north");
      g.set([doorX - 1, 3, 23], "stone_button", { face: "wall", facing: "north" }, { overwrite: true });

      // Furnishings
      g.set([cx1 + 1, 2, 30], "spruce_slab", { type: "bottom" }, { overwrite: true });
      g.set([cx1 + 2, 2, 30], "spruce_slab", { type: "bottom" }, { overwrite: true });
      g.set([cx2 - 1, 2, 30], "cauldron", undefined, { overwrite: true });
      g.set([cx2, 5, 31], "cobweb", undefined, { overwrite: true });
      g.set([cx1 + 2, 5, 28], "iron_chain", { axis: "y" }, { overwrite: true });
    }

    // Dungeon Corridor Hanging Soul Lanterns (supported by ceiling at Y=6)
    for (const lx of [19, 27, 35, 42]) {
      hangLantern(g, lx, 6, 21, 0, true);
    }

    // East Jailer's Guard Post (X=40..45, Z=25..31)
    g.set([43, 2, 28], "dark_oak_slab", { type: "top" }, { overwrite: true });
    g.set([44, 2, 28], "dark_oak_slab", { type: "top" }, { overwrite: true });
    g.set([43, 3, 28], "lantern", { hanging: "false" }, { overwrite: true });
    g.set([44, 2, 29], "dark_oak_stairs", { facing: "south", half: "bottom" }, { overwrite: true }); // sits facing north at desk
    g.set([41, 2, 30], "chest", { facing: "north" }, { overwrite: true });
    g.set([42, 2, 30], "barrel", { facing: "north" }, { overwrite: true });
    g.set([44, 2, 26], "anvil", { facing: "west" }, { overwrite: true });
    g.set([40, 2, 26], "grindstone", { face: "floor", facing: "east" }, { overwrite: true });

    // Dungeon Staircase ascending North from Y=1 (Z=20) up to Keep Floor 1 Y=6 (Z=14)
    // X=41..42, Z=19 (Y=2) -> Z=15 (Y=6), with full vertical headroom carved!
    for (let i = 0; i < 5; i++) {
      const sz = 19 - i;
      const sy = 2 + i;
      g.fill([41, 2, sz], [42, sy - 1, sz], "deepslate_bricks", { overwrite: true });
      g.set([41, sy, sz], "deepslate_brick_stairs", { facing: "north", half: "bottom" }, { overwrite: true });
      g.set([42, sy, sz], "deepslate_brick_stairs", { facing: "north", half: "bottom" }, { overwrite: true });
      g.carveBox([41, sy + 1, sz], [42, sy + 4, sz]);
    }
    g.markInterior([16, 2, 12], [45, 5, 31]);
  });

  // =========================================================================
  // 9. MAIN KEEP SHELL (X=14..47, Z=10..33, Y=6..22)
  // =========================================================================
  b.group("keep_shell", (g) => {
    // Outer Keep walls (2 blocks thick: X=14..15, X=46..47, Z=10..11, Z=32..33, Y=6..22)
    g.scatter([14, 6, 10], [47, 22, 11], WALL_PALETTE, { seed: 601, overwrite: true });
    g.scatter([14, 6, 32], [47, 22, 33], WALL_PALETTE, { seed: 602, overwrite: true });
    g.scatter([14, 6, 10], [15, 22, 33], WALL_PALETTE, { seed: 603, overwrite: true });
    g.scatter([46, 6, 10], [47, 22, 33], WALL_PALETTE, { seed: 604, overwrite: true });

    // Exterior buttresses & stone stringcourses at Y=14 and Y=22
    for (const bx of [18, 24, 37, 43]) {
      g.fill([bx, 6, 34], [bx, 20, 34], "deepslate_bricks", { overwrite: true });
      g.set([bx, 21, 34], "deepslate_brick_stairs", { facing: "north", half: "bottom" }, { overwrite: true });
      g.fill([bx, 6, 9], [bx, 20, 9], "deepslate_bricks", { overwrite: true });
      g.set([bx, 21, 9], "deepslate_brick_stairs", { facing: "south", half: "bottom" }, { overwrite: true });
    }
    for (const bz of [14, 20, 26, 30]) {
      g.fill([13, 6, bz], [13, 20, bz], "deepslate_bricks", { overwrite: true });
      g.set([13, 21, bz], "deepslate_brick_stairs", { facing: "east", half: "bottom" }, { overwrite: true });
      g.fill([48, 6, bz], [48, 20, bz], "deepslate_bricks", { overwrite: true });
      g.set([48, 21, bz], "deepslate_brick_stairs", { facing: "west", half: "bottom" }, { overwrite: true });
    }

    // Horizontal decorative trim band at Y=14
    g.fill([14, 14, 10], [47, 14, 33], "polished_deepslate", { mode: "walls", overwrite: true });

    // Floor 1 slab (Y=6), Floor 2 slab (Y=14), Roof Deck slab (Y=22)
    g.fill([16, 6, 12], [45, 6, 31], "stone_bricks", { overwrite: true });
    g.fill([16, 14, 12], [45, 14, 31], "stone_bricks", { overwrite: true });
    g.fill([15, 22, 11], [46, 22, 32], "stone_bricks", { overwrite: true });

    // Re-open the Dungeon Stairwell cutout in Floor 1 (X=41..42, Z=15..19, Y=6)
    g.carveBox([41, 6, 15], [42, 10, 19]);
    // Re-place top step of dungeon stairs at Z=15, Y=6
    g.set([41, 6, 15], "deepslate_brick_stairs", { facing: "north", half: "bottom" }, { overwrite: true });
    g.set([42, 6, 15], "deepslate_brick_stairs", { facing: "north", half: "bottom" }, { overwrite: true });

    // Internal Load-Bearing Wing Walls separating Center (24..37) from West (16..22) and East (39..45)
    g.scatter([23, 7, 12], [23, 21, 31], WALL_PALETTE, { seed: 605, overwrite: true });
    g.scatter([38, 7, 12], [38, 21, 31], WALL_PALETTE, { seed: 606, overwrite: true });

    // Grand South Entrance Portal into Keep (X=29..32, Z=32..33, Y=7..11)
    g.fill([28, 7, 34], [28, 11, 34], "deepslate_bricks", { overwrite: true });
    g.fill([33, 7, 34], [33, 11, 34], "deepslate_bricks", { overwrite: true });
    g.fill([28, 12, 34], [33, 12, 34], "chiseled_stone_bricks", { overwrite: true });
    g.carveBox([29, 7, 32], [32, 10, 33]);
    g.set([29, 10, 33], "stone_brick_stairs", { facing: "west", half: "top" }, { overwrite: true });
    g.set([32, 10, 33], "stone_brick_stairs", { facing: "east", half: "top" }, { overwrite: true });
    // Solid jambs flanking double door at Z=32 + stained-glass transom window at Y=10 (seals interior!)
    g.fill([29, 7, 32], [29, 10, 32], "deepslate_bricks", { overwrite: true });
    g.fill([32, 7, 32], [32, 10, 32], "deepslate_bricks", { overwrite: true });
    g.fill([30, 9, 32], [31, 9, 32], "chiseled_stone_bricks", { overwrite: true });
    g.fill([30, 10, 32], [31, 10, 32], "yellow_stained_glass_pane", { overwrite: true });
    g.doubleDoor([30, 7, 32], "dark_oak_door", "south", { carvePassage: true });
    // Banners & lanterns flanking Keep Entrance
    placeWallBanner(g, 27, 11, 34, "south", "red");
    placeWallBanner(g, 34, 11, 34, "south", "red");
    g.set([28, 10, 35], "wall_torch", { facing: "south" }, { overwrite: true });
    g.set([33, 10, 35], "wall_torch", { facing: "south" }, { overwrite: true });

    // Keep Ground Floor Exterior Windows (arched stained glass)
    for (const wx of [26, 35]) {
      placeWindow(g, wx, 8, 32, 4, "z", 2, "yellow_stained_glass_pane");
    }
    for (const wx of [19, 26, 35, 42]) {
      placeWindow(g, wx, 8, 10, 3, "z", 2, "glass_pane");
    }
    for (const wz of [15, 22, 29]) {
      placeWindow(g, 14, 8, wz, 3, "x", 2, "glass_pane");
      placeWindow(g, 46, 8, wz, 3, "x", 2, "glass_pane");
    }

    // Keep Floor 2 Stained Glass Windows (Throne Room & Library)
    for (const wx of [26, 35]) {
      placeWindow(g, wx, 16, 32, 4, "z", 2, "red_stained_glass_pane");
    }
    for (const wx of [26, 30, 31, 35]) {
      placeWindow(g, wx, 17, 10, 3, "z", 2, wx === 30 || wx === 31 ? "yellow_stained_glass_pane" : "red_stained_glass_pane");
    }
    for (const wz of [15, 21, 27]) {
      placeWindow(g, 14, 16, wz, 4, "x", 2, "blue_stained_glass_pane");
      placeWindow(g, 46, 16, wz, 3, "x", 2, "glass_pane");
    }

    // Twin Elevated Battlement Skybridges connecting Keep Floor 2 (Y=15) to West & East Curtain Wall-Walks!
    // West Skybridge: X=8..13, Z=28..30, floor Y=15
    g.fill([8, 15, 28], [13, 15, 30], "stone_bricks", { overwrite: true });
    g.fill([8, 15, 29], [13, 15, 29], "polished_andesite", { overwrite: true });
    g.fill([8, 16, 28], [13, 16, 28], "stone_brick_wall", { overwrite: true });
    g.fill([8, 16, 30], [13, 16, 30], "stone_brick_wall", { overwrite: true });
    g.set([8, 14, 28], "stone_brick_stairs", { facing: "west", half: "top" }, { overwrite: true });
    g.set([13, 14, 28], "stone_brick_stairs", { facing: "east", half: "top" }, { overwrite: true });
    g.set([8, 14, 30], "stone_brick_stairs", { facing: "west", half: "top" }, { overwrite: true });
    g.set([13, 14, 30], "stone_brick_stairs", { facing: "east", half: "top" }, { overwrite: true });
    g.carveBox([7, 16, 29], [7, 18, 29]); // open West wall-walk curb
    // Step down from Y=15 skybridge to Y=14 Library floor
    placeFramedSingleDoor(g, 14, 15, 29, "x", "west", "spruce_door", 2);
    g.set([16, 15, 29], "stone_brick_stairs", { facing: "west", half: "bottom" }, { overwrite: true });

    // East Skybridge (exact mirror): X=48..53, Z=28..30, floor Y=15
    g.fill([48, 15, 28], [53, 15, 30], "stone_bricks", { overwrite: true });
    g.fill([48, 15, 29], [53, 15, 29], "polished_andesite", { overwrite: true });
    g.fill([48, 16, 28], [53, 16, 28], "stone_brick_wall", { overwrite: true });
    g.fill([48, 16, 30], [53, 16, 30], "stone_brick_wall", { overwrite: true });
    g.set([48, 14, 28], "stone_brick_stairs", { facing: "west", half: "top" }, { overwrite: true });
    g.set([53, 14, 28], "stone_brick_stairs", { facing: "east", half: "top" }, { overwrite: true });
    g.set([48, 14, 30], "stone_brick_stairs", { facing: "west", half: "top" }, { overwrite: true });
    g.set([53, 14, 30], "stone_brick_stairs", { facing: "east", half: "top" }, { overwrite: true });
    g.carveBox([54, 16, 29], [54, 18, 29]);
    placeFramedSingleDoor(g, 46, 15, 29, "x", "east", "spruce_door", 2);
    g.set([45, 15, 29], "stone_brick_stairs", { facing: "east", half: "bottom" }, { overwrite: true });
  });

  // =========================================================================
  // 10. GREAT HALL (Keep Floor 1 Center: X=24..37, Z=12..31, floor Y=6, ceiling Y=14)
  // =========================================================================
  b.group("great_hall", (g) => {
    // Checkered stone & polished andesite floor
    for (let x = 24; x <= 37; x++) {
      for (let z = 12; z <= 31; z++) {
        g.set([x, 6, z], (x + z) % 2 === 0 ? "stone_bricks" : "polished_andesite", undefined, { overwrite: true });
      }
    }
    // Royal red & gold carpet runner down the center aisle (X=29..32, Z=15..31)
    for (let z = 15; z <= 31; z++) {
      g.set([29, 7, z], "yellow_carpet", undefined, { overwrite: true });
      g.set([30, 7, z], "red_carpet", undefined, { overwrite: true });
      g.set([31, 7, z], "red_carpet", undefined, { overwrite: true });
      g.set([32, 7, z], "yellow_carpet", undefined, { overwrite: true });
    }

    // Timber ceiling beams & stone wall pilasters at Z=16, 21, 26
    for (const bz of [16, 21, 26]) {
      g.fill([24, 13, bz], [37, 13, bz], "dark_oak_log", { states: { axis: "x" }, overwrite: true });
      g.fill([24, 7, bz], [24, 12, bz], "deepslate_bricks", { overwrite: true });
      g.fill([37, 7, bz], [37, 12, bz], "deepslate_bricks", { overwrite: true });
      g.set([25, 12, bz], "dark_oak_stairs", { facing: "west", half: "top" }, { overwrite: true });
      g.set([36, 12, bz], "dark_oak_stairs", { facing: "east", half: "top" }, { overwrite: true });
    }

    // Grand Roaring Stone Hearth / Fireplace centered on North Wall (X=28..33, Z=12..13)
    g.fill([28, 7, 12], [33, 13, 13], "deepslate_bricks", { overwrite: true });
    g.carveBox([29, 7, 12], [32, 9, 13]);
    g.set([29, 9, 13], "deepslate_brick_stairs", { facing: "west", half: "top" }, { overwrite: true });
    g.set([32, 9, 13], "deepslate_brick_stairs", { facing: "east", half: "top" }, { overwrite: true });
    // Safe lit campfires inside fireplace + iron grate
    g.set([30, 7, 12], "campfire", { lit: "true" }, { overwrite: true });
    g.set([31, 7, 12], "campfire", { lit: "true" }, { overwrite: true });
    g.set([29, 7, 13], "iron_bars", undefined, { overwrite: true });
    g.set([32, 7, 13], "iron_bars", undefined, { overwrite: true });
    // Mantelpiece ornaments
    g.fill([28, 10, 14], [33, 10, 14], "deepslate_brick_slab", { states: { type: "top" }, overwrite: true });
    g.set([29, 11, 14], "lantern", { hanging: "false" }, { overwrite: true });
    g.set([32, 11, 14], "lantern", { hanging: "false" }, { overwrite: true });
    placeWallBanner(g, 30, 12, 14, "south", "red");
    placeWallBanner(g, 31, 12, 14, "south", "yellow");

    // Two Long Banquet Tables flanking the central aisle (West: X=26, East: X=35, Z=18..28)
    for (const [tx, benchX, benchFacing] of [
      [26, 25, "west"], // bench at X=25, sits facing east toward table at X=26 -> stair facing="west"
      [35, 36, "east"], // bench at X=36, sits facing west toward table at X=35 -> stair facing="east"
    ] as [number, number, "west" | "east"][]) {
      for (let z = 18; z <= 28; z++) {
        // Table legs at ends & middle, dark oak slabs across top
        if (z === 18 || z === 23 || z === 28) {
          g.set([tx, 7, z], "dark_oak_fence", undefined, { overwrite: true });
        } else {
          g.set([tx, 7, z], "dark_oak_slab", { type: "top" }, { overwrite: true });
        }
        // Tableware on top of slabs
        if (z === 20 || z === 26) {
          g.set([tx, 8, z], "flower_pot", undefined, { overwrite: true });
        } else if (z === 22) {
          g.set([tx, 8, z], "cake", undefined, { overwrite: true });
        } else if (z === 24) {
          g.set([tx, 8, z], "candle", { candles: "3", lit: "true" }, { overwrite: true });
        }
        // Seating benches on outer side facing table (skip pilaster Z=21, 26!)
        if (z !== 21 && z !== 26) {
          g.set([benchX, 7, z], "spruce_stairs", { facing: benchFacing, half: "bottom" }, { overwrite: true });
        }
      }
      // Inner side medieval low wooden benches (keeps feast tables clearly visible!)
      const innerBenchX = tx === 26 ? 27 : 34;
      for (const bz of [19, 20, 22, 23, 25, 26, 27]) {
        g.set([innerBenchX, 7, bz], "spruce_slab", { type: "bottom" }, { overwrite: true });
      }
    }

    // Hanging Grand Symmetric Chandeliers centered cleanly on X=30..31!
    placeSymmetricChandelier(g, 30, 14, 19, 2);
    placeSymmetricChandelier(g, 30, 14, 27, 2);

    // Royal Banners on West & East walls
    for (const bz of [18, 24, 29]) {
      placeWallBanner(g, 24, 11, bz, "east", bz === 24 ? "yellow" : "red");
      placeWallBanner(g, 37, 11, bz, "west", bz === 24 ? "yellow" : "red");
    }

    // Framed Interior Doors to West (Kitchen) and East (Stairwell Hall) at Z=23
    placeFramedSingleDoor(g, 23, 6, 23, "x", "west", "dark_oak_door", 1);
    placeFramedSingleDoor(g, 38, 6, 23, "x", "east", "dark_oak_door", 1);
    g.markInterior([24, 7, 12], [37, 13, 31]);
  });

  // =========================================================================
  // 11. KITCHEN & PANTRY (Keep Floor 1 West: X=16..22, Z=12..31, floor Y=6)
  // =========================================================================
  b.group("kitchen_pantry", (g) => {
    // Checkered warm terracotta / stone kitchen floor
    for (let x = 16; x <= 22; x++) {
      for (let z = 12; z <= 31; z++) {
        g.set([x, 6, z], (x + z) % 2 === 0 ? "polished_andesite" : "granite", undefined, { overwrite: true });
      }
    }
    // Dividing wall between Kitchen (Z=18..31) and Pantry (Z=12..16) at Z=17
    g.scatter([16, 7, 17], [22, 13, 17], WALL_PALETTE, { seed: 610, overwrite: true });
    placeFramedSingleDoor(g, 19, 6, 17, "z", "north", "spruce_door", 1);

    // West Exterior Service Door to Armory Alley at Z=27 (X=14..15)
    placeFramedSingleDoor(g, 14, 6, 27, "x", "west", "spruce_door", 2);

    // --- KITCHEN (Z=18..31) ---
    // Brick & Stone Cooking Hearth against West wall (X=16..17, Z=20..24)
    g.fill([16, 7, 20], [16, 13, 24], "bricks", { overwrite: true });
    g.set([16, 7, 21], "smoker", { facing: "east" }, { overwrite: true });
    g.set([16, 7, 22], "campfire", { lit: "true" }, { overwrite: true });
    g.set([16, 8, 22], "iron_bars", undefined, { overwrite: true });
    g.set([16, 7, 23], "furnace", { facing: "east" }, { overwrite: true });
    // Overhead brick smoke hood
    g.fill([17, 10, 20], [17, 10, 24], "brick_stairs", { states: { facing: "west", half: "top" }, overwrite: true });
    g.fill([17, 11, 21], [17, 13, 23], "bricks", { overwrite: true });

    // Central Butcher & Prep Island (X=19..20, Z=22..26)
    g.fill([19, 7, 22], [20, 7, 26], "oak_planks", { overwrite: true });
    g.set([19, 7, 23], "crafting_table", undefined, { overwrite: true });
    g.set([20, 7, 25], "barrel", { facing: "east" }, { overwrite: true });
    g.set([19, 8, 22], "cake", undefined, { overwrite: true });
    g.set([20, 8, 24], "flower_pot", undefined, { overwrite: true });
    g.set([19, 8, 26], "heavy_weighted_pressure_plate", undefined, { overwrite: true });

    // South Counter & Wash Basin (Z=30..31, X=16..21)
    g.fill([16, 7, 31], [21, 7, 31], "polished_andesite", { overwrite: true });
    g.set([18, 7, 31], "cauldron", { level: "3" }, { overwrite: true });
    g.set([18, 8, 31], "tripwire_hook", { facing: "north" }, { overwrite: true }); // faucet on Z=32 wall? Wait: wall is Z=32! So facing="north" attaches to Z=32!
    g.set([20, 7, 31], "chest", { facing: "north" }, { overwrite: true });
    g.set([21, 7, 31], "barrel", { facing: "north" }, { overwrite: true });
    // Overhead timber ceiling beams, wall spice shelves & hanging lanterns
    for (const bz of [20, 24, 28]) {
      g.fill([16, 13, bz], [22, 13, bz], "stripped_spruce_log", { states: { axis: "x" }, overwrite: true });
    }
    // East wall wooden shelves & herb pots (clear of Great Hall door at Z=23!)
    for (const sz of [19, 20, 25, 26]) {
      g.set([22, 9, sz], "spruce_slab", { type: "top" }, { overwrite: true });
    }
    g.set([22, 10, 19], "flower_pot", undefined, { overwrite: true });
    g.set([22, 10, 26], "lantern", { hanging: "false" }, { overwrite: true });
    g.set([22, 7, 19], "barrel", { facing: "west" }, { overwrite: true });
    g.set([22, 7, 20], "barrel", { facing: "west" }, { overwrite: true });
    hangLantern(g, 19, 14, 21, 2);
    hangLantern(g, 19, 14, 28, 2);

    // --- PANTRY / LARDER (Z=12..16, X=16..22) ---
    // Stacked wine barrels, grain sacks, pumpkins, melons, shelves
    for (const bx of [16, 17, 18]) {
      g.set([bx, 7, 12], "barrel", { facing: "south" }, { overwrite: true });
      g.set([bx, 8, 12], "barrel", { facing: "south" }, { overwrite: true });
    }
    g.set([21, 7, 12], "hay_block", undefined, { overwrite: true });
    g.set([22, 7, 12], "hay_block", undefined, { overwrite: true });
    g.set([22, 8, 12], "hay_block", undefined, { overwrite: true });
    g.set([22, 7, 13], "pumpkin", undefined, { overwrite: true });
    g.set([22, 7, 14], "melon", undefined, { overwrite: true });
    g.set([16, 7, 14], "chest", { facing: "east" }, { overwrite: true });
    g.set([16, 7, 15], "chest", { facing: "east" }, { overwrite: true });
    g.set([22, 7, 16], "barrel", { facing: "west" }, { overwrite: true });
    g.set([22, 8, 16], "lantern", { hanging: "false" }, { overwrite: true });
    hangLantern(g, 19, 14, 14, 2);

    g.markInterior([16, 7, 18], [22, 13, 31]);
    g.markInterior([16, 7, 12], [22, 13, 16]);
  });

  // =========================================================================
  // 12. KEEP EAST STAIRWELL HALL & GRAND STAIRCASES (X=39..45, Z=12..31)
  // =========================================================================
  b.group("keep_stairs", (g) => {
    // East Alley Service Door to Guard Barracks at Z=30 (X=46..47, Y=7..8, tucked cleanly under Floor 2 landing!)
    placeFramedSingleDoor(g, 46, 6, 30, "x", "east", "spruce_door", 2);

    // Protective stone balustrade around Dungeon Stairwell cutout (X=41..42, Z=15..19)
    g.fill([40, 7, 15], [40, 7, 20], "stone_brick_wall", { overwrite: true });
    g.fill([43, 7, 15], [43, 7, 20], "stone_brick_wall", { overwrite: true });
    g.fill([41, 7, 20], [42, 7, 20], "stone_brick_wall", { overwrite: true });
    g.set([40, 8, 15], "lantern", { hanging: "false" }, { overwrite: true });

    // Grand Staircase Floor 1 (Y=6) -> Floor 2 (Y=14): X=43..45, Z=20..27 climbing South (+Z)
    // Carve generous Floor 2 stairwell opening above X=43..45, Z=20..27 so every step has 6+ blocks headroom!
    g.carveBox([43, 14, 19], [45, 21, 27]);
    for (let i = 0; i < 8; i++) {
      const sz = 20 + i;
      const sy = 7 + i;
      // Solid masonry support under stairs (leaving Z=28..31 open underneath for East door foyer!)
      if (sy > 7) {
        g.fill([43, 7, sz], [45, sy - 1, sz], "stone_bricks", { overwrite: true });
      }
      g.set([43, sy, sz], "stone_brick_stairs", { facing: "south", half: "bottom" }, { overwrite: true });
      g.set([44, sy, sz], "oak_stairs", { facing: "south", half: "bottom" }, { overwrite: true });
      g.set([45, sy, sz], "stone_brick_stairs", { facing: "south", half: "bottom" }, { overwrite: true });
    }
    // Floor 2 protective railing alongside stairwell opening (X=42, Z=19..27)
    g.fill([42, 15, 19], [42, 15, 27], "stone_brick_wall", { overwrite: true });
    g.fill([43, 15, 19], [45, 15, 19], "stone_brick_wall", { overwrite: true });
    g.set([42, 16, 27], "lantern", { hanging: "false" }, { overwrite: true });
    g.set([42, 16, 19], "lantern", { hanging: "false" }, { overwrite: true });

    // Carve an arched stone undercroft alcove underneath the tall South half of the Grand Staircase!
    g.carveBox([43, 7, 25], [45, 9, 27]);
    g.set([43, 10, 27], "stone_brick_stairs", { facing: "north", half: "top" }, { overwrite: true });
    g.set([43, 9, 25], "stone_brick_stairs", { facing: "south", half: "top" }, { overwrite: true });
    g.set([45, 7, 26], "barrel", { facing: "west" }, { overwrite: true });
    g.set([45, 7, 27], "chest", { facing: "west" }, { overwrite: true });
    g.set([45, 8, 26], "lantern", { hanging: "false" }, { overwrite: true });
    // Pilasters along West wall (X=39) for architectural rhythm
    for (const pz of [16, 20, 27]) {
      g.fill([39, 7, pz], [39, 13, pz], "deepslate_bricks", { overwrite: true });
    }
    // Ground Floor East Foyer furnishings under Floor 2 landing (X=39..45, Z=29..31)
    g.set([40, 7, 31], "barrel", { facing: "north" }, { overwrite: true });
    g.set([41, 7, 31], "chest", { facing: "north" }, { overwrite: true });
    placeWallBanner(g, 39, 10, 25, "east", "red");
    hangLantern(g, 41, 14, 24, 2);
    hangLantern(g, 42, 14, 30, 2);

    // Upper Staircase Floor 2 (Y=14) -> Keep Roof Battlements (Y=22):
    // X=44..45, Z=18 climbing North (-Z) to Z=11? Keep North interior ends at Z=12!
    // Use Z=18..12 (7 steps: Y=15..21) + top step at Z=11? No, Z=11 is outer wall!
    // Use Z=19 -> Z=12? Better: start at Z=19? No, Z=19 has railing for lower stairwell.
    // Run it along X=43..44? Even cleaner: turn 90 degrees at North wall!
    // Climb North on X=44..45 from Z=18 (Y=15) -> Z=13 (Y=20), corner landing at X=44..45, Z=12 (Y=20),
    // then 2 steps West at Z=12: X=43 (Y=21), X=42 (Y=22) onto Roof Deck!
    // Let's verify headroom: roof deck Y=22 carved above stairwell (enclosed by Rooftop Stairhouse!)
    g.carveBox([42, 22, 12], [45, 26, 18]);
    for (let i = 0; i < 6; i++) {
      const sz = 18 - i;
      const sy = 15 + i;
      g.fill([44, 15, sz], [45, sy - 1, sz], "stone_bricks", { overwrite: true });
      g.set([44, sy, sz], "stone_brick_stairs", { facing: "north", half: "bottom" }, { overwrite: true });
      g.set([45, sy, sz], "stone_brick_stairs", { facing: "north", half: "bottom" }, { overwrite: true });
    }
    // Corner landing at X=44..45, Z=12, Y=20
    g.fill([44, 15, 12], [45, 20, 12], "stone_bricks", { overwrite: true });
    // 2 steps West to roof deck Y=22
    g.fill([43, 15, 12], [43, 20, 12], "stone_bricks", { overwrite: true });
    g.set([43, 21, 12], "stone_brick_stairs", { facing: "west", half: "bottom" }, { overwrite: true });
    g.set([42, 22, 12], "stone_brick_stairs", { facing: "west", half: "bottom" }, { overwrite: true });

    // Floor 2 War Room / Steward's Study (X=39..43, Z=13..18, floor Y=14)
    g.fill([39, 14, 12], [45, 14, 31], "spruce_planks", { overwrite: true });
    // Re-carve lower stairwell cutout in spruce floor
    g.carveBox([43, 14, 20], [45, 14, 27]);
    // Re-apply top step of Grand Staircase at Z=27, Y=14
    g.set([43, 14, 27], "stone_brick_stairs", { facing: "south", half: "bottom" }, { overwrite: true });
    g.set([44, 14, 27], "oak_stairs", { facing: "south", half: "bottom" }, { overwrite: true });
    g.set([45, 14, 27], "stone_brick_stairs", { facing: "south", half: "bottom" }, { overwrite: true });

    // War Room Tactical Map Table (X=40..41, Z=15..16)
    g.set([40, 15, 15], "cartography_table", undefined, { overwrite: true });
    g.set([41, 15, 15], "spruce_planks", undefined, { overwrite: true });
    g.set([40, 15, 16], "spruce_planks", undefined, { overwrite: true });
    g.set([41, 15, 16], "spruce_planks", undefined, { overwrite: true });
    g.set([41, 16, 15], "green_carpet", undefined, { overwrite: true });
    g.set([40, 16, 16], "blue_carpet", undefined, { overwrite: true });
    g.set([41, 16, 16], "lantern", { hanging: "false" }, { overwrite: true });
    g.set([40, 15, 14], "dark_oak_stairs", { facing: "north", half: "bottom" }, { overwrite: true });
    g.set([41, 15, 17], "dark_oak_stairs", { facing: "south", half: "bottom" }, { overwrite: true });
    g.set([39, 15, 12], "chest", { facing: "south" }, { overwrite: true });
    g.set([40, 15, 12], "bookshelf", undefined, { overwrite: true });
    g.set([41, 15, 12], "bookshelf", undefined, { overwrite: true });
    hangLantern(g, 41, 22, 16, 2);
    hangLantern(g, 41, 22, 29, 2);
  });

  // =========================================================================
  // 13. ROYAL THRONE ROOM (Keep Floor 2 Center: X=24..37, Z=12..31, Y=14..22)
  // =========================================================================
  b.group("throne_room", (g) => {
    // Grand polished marble/stone floor with deepslate border
    g.fill([24, 14, 12], [37, 14, 31], "polished_andesite", { overwrite: true });
    g.fill([24, 14, 12], [37, 14, 31], "deepslate_tiles", { mode: "outline", overwrite: true });

    // Framed Grand Double Doors entering from East Stairwell Landing (X=38, Z=28..29)
    g.fill([38, 15, 27], [38, 17, 27], "deepslate_bricks", { overwrite: true });
    g.fill([38, 15, 30], [38, 17, 30], "deepslate_bricks", { overwrite: true });
    g.fill([38, 17, 28], [38, 17, 29], "chiseled_stone_bricks", { overwrite: true });
    g.doubleDoor([38, 15, 28], "dark_oak_door", "west", { carvePassage: true });

    // Framed Door West into Royal Library (X=23, Z=28)
    placeFramedSingleDoor(g, 23, 14, 28, "x", "west", "dark_oak_door", 1);

    // Royal Balcony overlooking Courtyard (South wall Z=32..33, X=30..31 -> balcony Z=34..35, X=28..33)
    g.fill([28, 14, 34], [33, 14, 35], "polished_andesite", { overwrite: true });
    g.fill([28, 15, 35], [33, 15, 35], "stone_brick_wall", { overwrite: true });
    g.set([28, 15, 34], "stone_brick_wall", undefined, { overwrite: true });
    g.set([33, 15, 34], "stone_brick_wall", undefined, { overwrite: true });
    g.set([28, 16, 35], "lantern", { hanging: "false" }, { overwrite: true });
    g.set([33, 16, 35], "lantern", { hanging: "false" }, { overwrite: true });
    // Balcony corbels underneath
    for (const bx of [28, 30, 31, 33]) {
      g.set([bx, 13, 34], "stone_brick_stairs", { facing: "north", half: "top" }, { overwrite: true });
    }
    // Framed Balcony Double Door at Z=32..33, X=30..31
    g.carveBox([30, 15, 32], [31, 17, 33]);
    g.fill([30, 17, 32], [31, 17, 33], "chiseled_stone_bricks", { overwrite: true });
    g.doubleDoor([30, 15, 32], "dark_oak_door", "south", { carvePassage: true });

    // Royal Crimson & Gold Carpet Runner leading straight North to the Throne Dais
    for (let z = 18; z <= 31; z++) {
      g.set([29, 15, z], "yellow_carpet", undefined, { overwrite: true });
      g.set([30, 15, z], "red_carpet", undefined, { overwrite: true });
      g.set([31, 15, z], "red_carpet", undefined, { overwrite: true });
      g.set([32, 15, z], "yellow_carpet", undefined, { overwrite: true });
    }
    // Cross carpet from East entry door
    for (let x = 33; x <= 37; x++) {
      g.set([x, 15, 28], "red_carpet", undefined, { overwrite: true });
      g.set([x, 15, 29], "red_carpet", undefined, { overwrite: true });
    }

    // Colonnade Pillars & Vaulted Timber/Stone Arches along X=25 & X=36
    for (const pz of [19, 23, 27]) {
      for (const px of [25, 36]) {
        g.set([px, 15, pz], "chiseled_stone_bricks", undefined, { overwrite: true });
        g.fill([px, 16, pz], [px, 19, pz], "quartz_pillar", { overwrite: true });
        g.set([px, 20, pz], "chiseled_stone_bricks", undefined, { overwrite: true });
      }
      g.fill([24, 21, pz], [37, 21, pz], "dark_oak_log", { states: { axis: "x" }, overwrite: true });
      g.set([26, 20, pz], "dark_oak_stairs", { facing: "west", half: "top" }, { overwrite: true });
      g.set([35, 20, pz], "dark_oak_stairs", { facing: "east", half: "top" }, { overwrite: true });
    }

    // Elevated Royal Throne Dais (X=27..34, Z=12..17, stepped up to Y=15)
    g.fill([27, 15, 12], [34, 15, 16], "polished_deepslate", { overwrite: true });
    g.fill([28, 15, 13], [33, 15, 15], "red_wool", { overwrite: true });
    for (let x = 28; x <= 33; x++) {
      g.set([x, 15, 17], "polished_deepslate_stairs", { facing: "north", half: "bottom" }, { overwrite: true });
    }
    // Flanking Golden Braziers on Dais corners
    for (const bx of [27, 34]) {
      g.set([bx, 16, 16], "gold_block", undefined, { overwrite: true });
      g.set([bx, 17, 16], "lantern", { hanging: "false" }, { overwrite: true });
    }

    // Royal Canopy & Grand Twin-Wide Throne (X=29..32, Z=13..14, facing SOUTH into the room!)
    // High carved gold/deepslate throne backrest at Z=13
    g.fill([29, 16, 13], [32, 19, 13], "polished_deepslate", { overwrite: true });
    g.fill([30, 17, 13], [31, 18, 13], "gold_block", { overwrite: true });
    g.set([29, 19, 13], "gold_block", undefined, { overwrite: true });
    g.set([32, 19, 13], "gold_block", undefined, { overwrite: true });
    // Throne Seat at Z=14 (stairs facing="north" so player sits facing SOUTH!)
    g.set([30, 16, 14], "dark_oak_stairs", { facing: "north", half: "bottom" }, { overwrite: true });
    g.set([31, 16, 14], "dark_oak_stairs", { facing: "north", half: "bottom" }, { overwrite: true });
    // Armrests
    g.set([29, 16, 14], "polished_deepslate_slab", { type: "bottom" }, { overwrite: true });
    g.set([32, 16, 14], "polished_deepslate_slab", { type: "bottom" }, { overwrite: true });
    // Crimson Royal Canopy overhead (Y=20)
    g.fill([29, 20, 13], [32, 20, 15], "red_wool", { overwrite: true });
    g.set([29, 20, 15], "gold_block", undefined, { overwrite: true });
    g.set([32, 20, 15], "gold_block", undefined, { overwrite: true });
    // Flanking stone pillars at X=28 & X=33 (Z=12) to support royal throne banners!
    g.fill([28, 16, 12], [28, 20, 12], "polished_deepslate", { overwrite: true });
    g.fill([33, 16, 12], [33, 20, 12], "polished_deepslate", { overwrite: true });
    placeWallBanner(g, 28, 19, 13, "south", "red");
    placeWallBanner(g, 33, 19, 13, "south", "red");

    // Wall Banners & Twin Grand Symmetric Chandeliers centered cleanly on X=30..31!
    for (const bz of [21, 25]) {
      placeWallBanner(g, 24, 19, bz, "east", "red");
      placeWallBanner(g, 37, 19, bz, "west", "red");
    }
    placeSymmetricChandelier(g, 30, 22, 21, 2);
    placeSymmetricChandelier(g, 30, 22, 26, 2);
    g.markInterior([24, 15, 12], [37, 21, 31]);
  });

  // =========================================================================
  // 14. ROYAL LIBRARY (Keep Floor 2 West: X=16..22, Z=12..31, floor Y=14, ceiling Y=22)
  // =========================================================================
  b.group("library", (g) => {
    g.fill([16, 14, 12], [22, 14, 31], "dark_oak_planks", { overwrite: true });
    // Royal blue & cyan rugs
    g.fill([18, 15, 14], [21, 15, 18], "blue_carpet", { overwrite: true });
    g.fill([19, 15, 15], [20, 15, 17], "cyan_carpet", { overwrite: true });
    g.fill([18, 15, 22], [21, 15, 26], "blue_carpet", { overwrite: true });

    // Ceiling dark oak beams at Y=21
    for (const bz of [16, 21, 26]) {
      g.fill([16, 21, bz], [22, 21, bz], "dark_oak_log", { states: { axis: "x" }, overwrite: true });
    }

    // Floor-to-ceiling Bookshelves along North wall (Z=12) and West/East wall bays (avoiding windows at Z=15,21,27!)
    g.fill([16, 15, 12], [22, 19, 12], "bookshelf", { overwrite: true });
    // West wall bookshelf bays
    for (const [z1, z2] of [
      [13, 14],
      [17, 19],
      [23, 25],
    ] as [number, number][]) {
      g.fill([16, 15, z1], [16, 19, z2], "bookshelf", { overwrite: true });
    }
    // East wall bookshelf bays (leaving Z=28 door clear!)
    for (const [z1, z2] of [
      [13, 18],
      [20, 25],
    ] as [number, number][]) {
      g.fill([22, 15, z1], [22, 19, z2], "bookshelf", { overwrite: true });
    }
    // Projecting library alcove divider bookshelves at Z=19
    g.fill([17, 15, 19], [18, 18, 19], "bookshelf", { overwrite: true });
    g.fill([21, 15, 19], [22, 18, 19], "bookshelf", { overwrite: true });

    // North Arcane Study / Enchanting Alcove (X=19, Z=15)
    g.set([19, 15, 15], "enchanting_table", undefined, { overwrite: true });
    g.set([19, 15, 18], "lectern", { facing: "south" }, { overwrite: true });
    g.carve([19, 15, 19]);

    // Scholar Reading Desk & Chairs (X=19..20, Z=23..24)
    g.set([19, 15, 23], "dark_oak_slab", { type: "top" }, { overwrite: true });
    g.set([20, 15, 23], "dark_oak_slab", { type: "top" }, { overwrite: true });
    g.set([19, 16, 23], "candle", { candles: "2", lit: "true" }, { overwrite: true });
    g.set([20, 16, 23], "flower_pot", undefined, { overwrite: true });
    // Chairs facing the desk (north chair faces south -> stair facing="north"; south chair faces north -> stair facing="south")
    g.set([19, 15, 22], "spruce_stairs", { facing: "north", half: "bottom" }, { overwrite: true });
    g.set([20, 15, 24], "spruce_stairs", { facing: "south", half: "bottom" }, { overwrite: true });

    // South Study Nook (Z=31)
    g.set([18, 15, 31], "bookshelf", undefined, { overwrite: true });
    g.set([19, 15, 31], "cartography_table", undefined, { overwrite: true });
    g.set([20, 15, 31], "lectern", { facing: "north" }, { overwrite: true });
    g.set([21, 15, 31], "bookshelf", undefined, { overwrite: true });

    // Hanging lanterns anchored cleanly to solid Y=22 ceiling slab
    hangLantern(g, 19, 22, 16, 2);
    hangLantern(g, 19, 22, 23, 2);
    hangLantern(g, 19, 22, 29, 2);
    g.markInterior([16, 15, 12], [22, 21, 31]);
  });

  // =========================================================================
  // 15. KEEP ROOFTOP BATTLEMENTS, STAIRHOUSE, CHIMNEY, BELFRY & FOUR TURRETS
  // =========================================================================
  b.group("keep_roof_spires", (g) => {
    // Roof deck paving (Y=22)
    g.fill([16, 22, 12], [45, 22, 31], "polished_andesite", { overwrite: true });
    // Re-open ONLY the roof stairwell opening (X=44..45, Z=12..18 + X=42..43, Z=12), leaving solid floor landing at X=42..43, Z=13..18!
    g.carveBox([44, 22, 12], [45, 25, 18]);
    g.carveBox([42, 22, 12], [43, 25, 12]);
    // Re-place top steps of upper staircase
    g.set([43, 21, 12], "stone_brick_stairs", { facing: "west", half: "bottom" }, { overwrite: true });
    g.set([42, 22, 12], "stone_brick_stairs", { facing: "west", half: "bottom" }, { overwrite: true });

    // Keep Perimeter Crenellated Battlements (Y=23..25)
    placeCrenellationsLine(g, 14, 33, 47, 33, 23, "south");
    placeCrenellationsLine(g, 14, 10, 47, 10, 23, "north");
    placeCrenellationsLine(g, 14, 10, 14, 33, 23, "west");
    placeCrenellationsLine(g, 47, 10, 47, 33, 23, "east");

    // Rooftop Stairhouse enclosing the upper staircase (X=41..46, Z=11..19, Y=23..26) — walls only so Y=23 interior stays open!
    g.scatter([41, 23, 11], [46, 26, 19], WALL_PALETTE, { mode: "walls", seed: 701, overwrite: true });
    g.fill([41, 26, 11], [46, 26, 19], "stone_bricks", { overwrite: true });
    g.fill([41, 27, 11], [46, 27, 19], "deepslate_tile_slab", { states: { type: "bottom" }, overwrite: true });
    // Safety curb around stair opening inside stairhouse
    g.fill([43, 23, 13], [43, 23, 18], "stone_brick_wall", { overwrite: true });
    // Framed door exiting stairhouse onto Keep Roof Deck (X=41, Z=14 — clear of stair landing!)
    placeFramedSingleDoor(g, 41, 22, 14, "x", "west", "spruce_door", 1);
    g.set([42, 25, 14], "lantern", { hanging: "true" }, { overwrite: true });

    // Grand Central Pitched Slate Roof Pavilion & Belfry Spire (X=24..37, Z=14..29, Y=23..35)
    // Creates a dramatic monumental medieval keep silhouette above the Throne Room!
    g.scatter([24, 23, 14], [37, 26, 29], WALL_PALETTE, { mode: "hollow", seed: 702, overwrite: true });
    // Clerestory attic windows
    for (const wz of [17, 21, 25]) {
      placeWindow(g, 24, 24, wz, 2, "x", 1, "yellow_stained_glass_pane");
      placeWindow(g, 37, 24, wz, 2, "x", 1, "yellow_stained_glass_pane");
    }
    // Steep gabled roof over the Central Pavilion (Y=27..33, ridge along X=30..31)
    for (let step = 0; step < 7; step++) {
      const y = 27 + step;
      const xL = 23 + step;
      const xR = 38 - step;
      for (let z = 14; z <= 29; z++) {
        g.set([xL, y, z], "deepslate_tile_stairs", { facing: "east", half: "bottom" }, { overwrite: true });
        g.set([xR, y, z], "deepslate_tile_stairs", { facing: "west", half: "bottom" }, { overwrite: true });
        if (z === 14 || z === 29) {
          // Stone gable ends
          if (xL + 1 <= xR - 1) {
            g.fill([xL + 1, y, z], [xR - 1, y, z], "stone_bricks", { overwrite: true });
          }
        }
      }
    }
    // Ridge crest blocks & finials
    g.fill([30, 33, 14], [31, 33, 29], "deepslate_brick_slab", { states: { type: "bottom" }, overwrite: true });
    // Grand Royal Banner Mast on Keep Ridge (X=30, Z=21, rising to Y=38!)
    g.fill([30, 33, 21], [30, 38, 21], "oak_fence", { overwrite: true });
    g.fill([31, 37, 21], [33, 38, 21], "red_wool", { overwrite: true });
    g.set([32, 37, 21], "yellow_wool", undefined, { overwrite: true });
    g.set([34, 38, 21], "yellow_wool", undefined, { overwrite: true });

    // Tall Stone Fireplace Chimney rising from Great Hall Hearth (X=29..32, Z=11..13, Y=23..33)
    g.scatter([29, 23, 11], [32, 31, 13], FOUNDATION_PALETTE, { seed: 703, overwrite: true });
    g.fill([29, 32, 11], [32, 32, 13], "deepslate_bricks", { overwrite: true });
    g.set([30, 32, 12], "campfire", { lit: "true" }, { overwrite: true }); // gentle smoke plume!
    g.set([31, 32, 12], "campfire", { lit: "true" }, { overwrite: true });

    // Four Keep Corner Turrets with Steep Pyramidal Deepslate Spires!
    const keepTurrets: [number, number, string][] = [
      [15, 11, "keep_turret_nw"],
      [46, 11, "keep_turret_ne"],
      [15, 32, "keep_turret_sw"],
      [46, 32, "keep_turret_se"],
    ];
    for (const [tx, tz, tid] of keepTurrets) {
      g.group(tid, (t) => {
        t.scatter([tx - 2, 23, tz - 2], [tx + 2, 29, tz + 2], WALL_PALETTE, {
          mode: "hollow",
          seed: tx * 19 + tz,
          overwrite: true,
        });
        // Corner trim
        for (const cx of [tx - 2, tx + 2]) {
          for (const cz of [tz - 2, tz + 2]) {
            t.fill([cx, 23, cz], [cx, 29, cz], "deepslate_bricks", { overwrite: true });
          }
        }
        // Lookout windows
        t.set([tx, 26, tz - 2], "stone_brick_wall", undefined, { overwrite: true });
        t.set([tx, 26, tz + 2], "stone_brick_wall", undefined, { overwrite: true });
        t.set([tx - 2, 26, tz], "stone_brick_wall", undefined, { overwrite: true });
        t.set([tx + 2, 26, tz], "stone_brick_wall", undefined, { overwrite: true });
        // Steep conical spire Y=30..35
        t.cone([tx, 30, tz], 3.2, 6, "deepslate_tiles", {
          topRadius: 0.3,
          palette: ROOF_PALETTE,
          seed: tx + tz * 23,
          overwrite: true,
        });
        // Finial + pennant
        t.fill([tx, 36, tz], [tx, 37, tz], "iron_bars", { overwrite: true });
        t.set([tx + 1, 37, tz], "yellow_wool", undefined, { overwrite: true });
      });
    }

    // Gothic stained-glass rose/lancet windows in South (Z=29) and North (Z=14) gable ends of Keep Pavilion!
    for (const gz of [14, 29]) {
      g.fill([29, 25, gz], [32, 28, gz], "deepslate_bricks", { overwrite: true });
      g.set([30, 25, gz], "yellow_stained_glass_pane", undefined, { overwrite: true });
      g.set([31, 25, gz], "yellow_stained_glass_pane", undefined, { overwrite: true });
      g.set([30, 26, gz], "red_stained_glass_pane", undefined, { overwrite: true });
      g.set([31, 26, gz], "red_stained_glass_pane", undefined, { overwrite: true });
      g.set([30, 27, gz], "yellow_stained_glass_pane", undefined, { overwrite: true });
      g.set([31, 27, gz], "yellow_stained_glass_pane", undefined, { overwrite: true });
      g.set([30, 29, gz], "chiseled_stone_bricks", undefined, { overwrite: true });
      g.set([31, 29, gz], "chiseled_stone_bricks", undefined, { overwrite: true });
    }

    // Roof Battlement Lanterns resting solidly on Y=23 stone embrasures at Z=33 (odd X indices)
    for (const lx of [19, 25, 35, 41]) {
      g.set([lx, 24, 33], "lantern", { hanging: "false" }, { overwrite: true });
    }
  });
});
