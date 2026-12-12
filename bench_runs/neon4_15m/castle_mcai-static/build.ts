import { part } from "/Volumes/The Vault/mcai-bench/repo/src/index.ts";
import type { Builder } from "/Volumes/The Vault/mcai-bench/repo/src/builder.ts";

type Dir = "north" | "south" | "east" | "west";

const OPP: Record<Dir, Dir> = {
  north: "south",
  south: "north",
  east: "west",
  west: "east",
};

const DIR_DELTA: Record<Dir, [number, number]> = {
  north: [0, -1],
  south: [0, 1],
  east: [1, 0],
  west: [-1, 0],
};

function hash3(x: number, y: number, z: number): number {
  let h = (x * 374761393 + y * 668265263 + z * 2147483647) | 0;
  h = ((h ^ (h >> 13)) * 1274126177) | 0;
  return (h ^ (h >> 16)) >>> 0;
}

function wallStone(x: number, y: number, z: number): string {
  const r = hash3(x, y, z) % 100;
  if (y <= 6) {
    if (r < 25) return "mossy_stone_bricks";
    if (r < 55) return "deepslate_bricks";
    if (r < 70) return "cracked_deepslate_bricks";
    return "stone_bricks";
  }
  if (r < 62) return "stone_bricks";
  if (r < 78) return "cracked_stone_bricks";
  if (r < 88) return "andesite";
  if (y <= 9 && r < 95) return "mossy_stone_bricks";
  return "stone_bricks";
}

function deepStone(x: number, y: number, z: number): string {
  const r = hash3(x, y, z) % 100;
  if (r < 60) return "deepslate_bricks";
  if (r < 80) return "cracked_deepslate_bricks";
  return "cobbled_deepslate";
}

function courtyardTile(x: number, z: number): string {
  const r = hash3(x, 5, z) % 100;
  if (r < 42) return "cobblestone";
  if (r < 66) return "andesite";
  if (r < 82) return "gravel";
  if (r < 92) return "stone_bricks";
  return "mossy_cobblestone";
}

function fillWeathered(
  b: Builder,
  x1: number,
  y1: number,
  z1: number,
  x2: number,
  y2: number,
  z2: number,
  picker: (x: number, y: number, z: number) => string = wallStone,
) {
  const lx = Math.min(x1, x2), hx = Math.max(x1, x2);
  const ly = Math.min(y1, y2), hy = Math.max(y1, y2);
  const lz = Math.min(z1, z2), hz = Math.max(z1, z2);
  for (let x = lx; x <= hx; x++) {
    for (let y = ly; y <= hy; y++) {
      for (let z = lz; z <= hz; z++) {
        b.set([x, y, z], picker(x, y, z));
      }
    }
  }
}

function placeBed(
  b: Builder,
  footX: number,
  y: number,
  footZ: number,
  facing: Dir,
  color = "red",
) {
  const [dx, dz] = DIR_DELTA[facing];
  b.set([footX, y, footZ], `${color}_bed`, { facing, part: "foot" });
  b.set([footX + dx, y, footZ + dz], `${color}_bed`, { facing, part: "head" });
}

function placeChair(b: Builder, x: number, y: number, z: number, faces: Dir, stair = "spruce_stairs") {
  b.set([x, y, z], stair, { facing: OPP[faces], half: "bottom" });
}

function placeChandelier(b: Builder, cx: number, ceilingY: number, cz: number, drop = 2, radius = 1) {
  for (let y = ceilingY; y > ceilingY - drop; y--) {
    b.set([cx, y, cz], "iron_chain", { axis: "y" });
  }
  const hubY = ceilingY - drop;
  b.set([cx, hubY, cz], "iron_bars");
  const arms: [number, number][] = [
    [radius, 0],
    [-radius, 0],
    [0, radius],
    [0, -radius],
  ];
  for (const [dx, dz] of arms) {
    if (radius > 1) {
      b.set([cx + Math.sign(dx), hubY, cz + Math.sign(dz)], "iron_bars");
    }
    b.set([cx + dx, hubY, cz + dz], "iron_bars");
    b.set([cx + dx, hubY - 1, cz + dz], "lantern", { hanging: "true" });
  }
}

function placeWallBanner(b: Builder, x: number, y: number, z: number, facing: Dir, color = "red") {
  b.set([x, y, z], `${color}_wall_banner`, { facing });
}

function isInOctagon(dx: number, dz: number, half: number): boolean {
  const ax = Math.abs(dx), az = Math.abs(dz);
  if (ax > half || az > half) return false;
  return ax + az <= half * 2 - 1;
}

function isOctagonRim(dx: number, dz: number, half: number): boolean {
  if (!isInOctagon(dx, dz, half)) return false;
  const ax = Math.abs(dx), az = Math.abs(dz);
  return ax === half || az === half || ax + az === half * 2 - 1;
}

/**
 * Builds a chamfered octagonal corner tower centered at (cx, cz), half-width=4 (9x9 footprint).
 * Connects ground floor (y=6), wall-walk (y=15), and battlements (y=21) via a fully supported
 * internal spiral staircase with zero floating blocks.
 */
function buildCornerTower(
  b: Builder,
  cx: number,
  cz: number,
  opts: {
    spire: boolean;
    wallWalkDirs: Dir[];
    groundDoorDir: Dir;
    bannerDirs: Dir[];
  },
) {
  const half = 4;
  // Solid plinth y=0..5
  for (let dx = -half; dx <= half; dx++) {
    for (let dz = -half; dz <= half; dz++) {
      if (!isInOctagon(dx, dz, half)) continue;
      for (let y = 0; y <= 5; y++) {
        b.set([cx + dx, y, cz + dz], deepStone(cx + dx, y, cz + dz));
      }
    }
  }

  // Hollow tower shaft y=6..21
  for (let y = 6; y <= 21; y++) {
    for (let dx = -half; dx <= half; dx++) {
      for (let dz = -half; dz <= half; dz++) {
        if (!isInOctagon(dx, dz, half)) continue;
        if (isOctagonRim(dx, dz, half)) {
          const isTrim = y === 6 || y === 14 || y === 21;
          b.set(
            [cx + dx, y, cz + dz],
            isTrim ? "polished_deepslate" : wallStone(cx + dx, y, cz + dz),
          );
        } else {
          if (y === 15 || y === 21) {
            b.set([cx + dx, y, cz + dz], y === 21 ? "stone_bricks" : "spruce_planks");
          } else {
            b.carve([cx + dx, y, cz + dz]);
          }
        }
      }
    }
  }

  // Arrow slits on outer faces at y=9..10 and y=17..18
  const allDirs: Dir[] = ["north", "south", "east", "west"];
  for (const dir of allDirs) {
    if (opts.wallWalkDirs.includes(dir)) continue;
    const [dx, dz] = DIR_DELTA[dir];
    for (const slitY of [9, 10, 17, 18]) {
      b.set([cx + dx * half, slitY, cz + dz * half], "stone_brick_wall");
    }
  }

  // Ground-level doorway into courtyard/bailey (completely clear on both sides)
  {
    const [dx, dz] = DIR_DELTA[opts.groundDoorDir];
    const px = cx + dx * half;
    const pz = cz + dz * half;
    b.carve([px, 6, pz]);
    b.carve([px, 7, pz]);
    b.carve([px, 8, pz]);
    b.door([px, 6, pz], "spruce_door", opts.groundDoorDir, { hinge: "left", open: false });
    b.set([px, 8, pz], "stone_brick_stairs", { facing: OPP[opts.groundDoorDir], half: "top" });
  }

  // Wall-walk doorways at y=16..18
  for (const dir of opts.wallWalkDirs) {
    const [dx, dz] = DIR_DELTA[dir];
    const px = cx + dx * half;
    const pz = cz + dz * half;
    b.carve([px, 16, pz]);
    b.carve([px, 17, pz]);
    b.carve([px, 18, pz]);
    b.set([px, 15, pz], "stone_bricks");
  }

  // Central spiral stair column inside tower: center post + face-connected steps y=6..21
  // Every step touches either the center post OR a horizontal corner landing block attached to the center post!
  for (let y = 6; y <= 21; y++) {
    b.set([cx, y, cz], "polished_andesite");
  }
  // 8-step ring around center pillar: cardinal steps touch pillar directly;
  // diagonal corner landings sit at the SAME y as the preceding cardinal step so they face-touch it!
  // Let's make a smooth 4-quarter spiral: 2 steps per quarter + corner landing = 12 steps per revolution!
  // Even cleaner: 8-step ring where EVERY diagonal step has a solid stone_bricks corbel at [rx, y-1, rz]
  // Wait: at step s, previous step is at (rx_prev, y-1, rz_prev) which IS face-adjacent to (rx, y-1, rz)!
  // Let's verify: [0,-1] -> [1,-1] -> [1,0] -> [1,1] -> [0,1] -> [-1,1] -> [-1,0] -> [-1,-1]!
  // Consecutive entries differ by ONLY 1 coordinate! So placing a support block at [rx, y-1, rz]
  // face-touches BOTH the step above [rx, y, rz] AND the previous step [rx_prev, y-1, rz_prev]!
  const ring: [number, number, Dir][] = [
    [0, -1, "east"],
    [1, -1, "east"],
    [1, 0, "south"],
    [1, 1, "south"],
    [0, 1, "west"],
    [-1, 1, "west"],
    [-1, 0, "north"],
    [-1, -1, "north"],
  ];
  for (let step = 0; step < 16; step++) {
    const y = 6 + step;
    const [rx, rz, dir] = ring[step % ring.length];
    if (y > 6) {
      b.set([cx + rx, y - 1, cz + rz], "stone_bricks");
    }
    b.set([cx + rx, y, cz + rz], "stone_brick_stairs", { facing: dir, half: "bottom" });
    b.carve([cx + rx, y + 1, cz + rz]);
    b.carve([cx + rx, y + 2, cz + rz]);
    if (y + 3 <= 21) {
      b.carve([cx + rx, y + 3, cz + rz]);
    }
  }
  // Ground floor and wall-walk interior lanterns (grounded on solid floor y=5 and y=15!)
  b.set([cx + 2, 6, cz + 2], "barrel");
  b.set([cx + 2, 7, cz + 2], "lantern", { hanging: "false" });
  b.set([cx - 2, 16, cz - 2], "barrel");
  b.set([cx - 2, 17, cz - 2], "lantern", { hanging: "false" });

  // Battlements y=22..24 around rim
  for (let dx = -half; dx <= half; dx++) {
    for (let dz = -half; dz <= half; dz++) {
      if (!isOctagonRim(dx, dz, half)) continue;
      const parity = (Math.abs(dx) + Math.abs(dz) + (dx < 0 ? 1 : 0)) % 2;
      b.set([cx + dx, 22, cz + dz], "stone_bricks");
      if (parity === 0) {
        b.set([cx + dx, 23, cz + dz], "stone_bricks");
        b.set([cx + dx, 24, cz + dz], "stone_brick_slab", { type: "bottom" });
      }
    }
  }

  // Banners on outer tower faces
  for (const dir of opts.bannerDirs) {
    const [dx, dz] = DIR_DELTA[dir];
    placeWallBanner(b, cx + dx * (half + 1), 19, cz + dz * (half + 1), dir, "red");
    placeWallBanner(b, cx + dx * (half + 1), 13, cz + dz * (half + 1), dir, "red");
  }

  if (opts.spire) {
    // Tall conical deepslate tile spire supported cleanly on rim piers with face-connected steps!
    // Support ring on y=22..24 around full octagon r=4
    for (let dx = -4; dx <= 4; dx++) {
      for (let dz = -4; dz <= 4; dz++) {
        if (!isOctagonRim(dx, dz, 4)) continue;
        // Alternate open arched lookout windows with solid corner piers at y=23
        const isPier = Math.abs(dx) >= 2 && Math.abs(dz) >= 2;
        if (isPier) {
          b.set([cx + dx, 22, cz + dz], "stone_bricks");
          b.set([cx + dx, 23, cz + dz], "stone_bricks");
          b.set([cx + dx, 24, cz + dz], "polished_deepslate");
        }
      }
    }
    // Conical roof layers y=24..30: fill solid ring at base of each radius step so every block
    // has a direct 6-neighbor face connection to the layer below!
    const layers: { y: number; r: number }[] = [
      { y: 24, r: 4 },
      { y: 25, r: 4 },
      { y: 26, r: 3 },
      { y: 27, r: 3 },
      { y: 28, r: 2 },
      { y: 29, r: 2 },
      { y: 30, r: 1 },
    ];
    for (let li = 0; li < layers.length; li++) {
      const { y, r } = layers[li];
      const nextR = li + 1 < layers.length ? layers[li + 1].r : 0;
      for (let dx = -r; dx <= r; dx++) {
        for (let dz = -r; dz <= r; dz++) {
          if (r >= 2 && !isInOctagon(dx, dz, r)) continue;
          const onOuterRim = r === 1 ? true : isOctagonRim(dx, dz, r);
          const supportsNext = nextR > 0 && (nextR === 1 ? (Math.abs(dx) <= 1 && Math.abs(dz) <= 1) : isOctagonRim(dx, dz, nextR));
          if (onOuterRim || supportsNext) {
            b.set([cx + dx, y, cz + dz], "deepslate_tiles");
          }
        }
      }
    }
    // Spire finial
    b.set([cx, 31, cz], "deepslate_tile_wall");
    b.set([cx, 32, cz], "iron_bars");
    b.set([cx, 33, cz], "gold_block");
  } else {
    // Open watch platform with central signal brazier, banner pole & grounded battlement lanterns
    b.set([cx, 22, cz], "deepslate_bricks");
    b.set([cx, 23, cz], "campfire", { lit: "true" });
    b.set([cx + 2, 22, cz], "spruce_fence");
    b.set([cx + 2, 23, cz], "spruce_fence");
    b.set([cx + 2, 24, cz], "spruce_fence");
    b.set([cx + 2, 25, cz], "spruce_fence");
    b.set([cx + 2, 26, cz], "gold_block");
    placeWallBanner(b, cx + 2, 25, cz + 1, "south", "red");
    // Grounded lanterns on solid y=22 rim blocks
    b.set([cx - 4, 23, cz], "lantern", { hanging: "false" });
    b.set([cx + 4, 23, cz], "lantern", { hanging: "false" });
    b.set([cx, 23, cz + 4], "lantern", { hanging: "false" });
  }
}

export default part("ironcrest_castle", (b) => {
  // =========================================================================
  // 1. TERRAIN, MOAT, FOUNDATION & SOUTH BRIDGE (x: 0..52, z: 0..52, y: 0..5)
  // =========================================================================
  b.group("moat_and_ground", (g) => {
    g.fill([0, 0, 0], [52, 0, 52], "deepslate_bricks");

    for (let x = 0; x <= 52; x++) {
      for (let z = 0; z <= 52; z++) {
        const isOuterBank = x <= 1 || x >= 51 || z <= 1 || z >= 51;
        const isMoat = !isOuterBank && (x <= 4 || x >= 48 || z <= 4 || z >= 48);
        if (isOuterBank) {
          for (let y = 1; y <= 4; y++) g.set([x, y, z], y <= 2 ? "stone" : "dirt");
          g.set([x, 5, z], "grass_block");
        } else if (isMoat) {
          for (let y = 1; y <= 3; y++) g.set([x, y, z], "water");
        } else {
          const isRetainingWall = x === 5 || x === 47 || z === 5 || z === 47;
          for (let y = 1; y <= 5; y++) {
            g.set([x, y, z], isRetainingWall ? deepStone(x, y, z) : "stone");
          }
        }
      }
    }

    // Moat retaining lip & weathered mossy blocks at waterline
    for (let i = 5; i <= 47; i++) {
      for (const [x, z] of [[i, 5], [i, 47], [5, i], [47, i]] as [number, number][]) {
        if ((i + x + z) % 3 === 0) g.set([x, 3, z], "mossy_stone_bricks");
        g.set([x, 5, z], "polished_deepslate");
      }
    }

    // Outer corner stone bollards on the grass bank
    for (const [bx, bz] of [[1, 1], [51, 1], [1, 51], [51, 51]] as [number, number][]) {
      g.set([bx, 6, bz], "stone_brick_wall");
      g.set([bx, 7, bz], "lantern", { hanging: "false" });
    }

    // South Stone Arched Bridge across Moat (x=23..29, z=47..52)
    for (let x = 23; x <= 29; x++) {
      if (x === 23 || x === 29) {
        for (let y = 1; y <= 5; y++) {
          g.set([x, y, 48], "deepslate_bricks");
          g.set([x, y, 50], "deepslate_bricks");
        }
        g.set([x, 4, 49], "stone_brick_slab", { type: "top" });
      } else {
        g.set([x, 4, 48], "stone_brick_stairs", { facing: "north", half: "top" });
        g.set([x, 4, 50], "stone_brick_stairs", { facing: "south", half: "top" });
      }
      for (let z = 47; z <= 52; z++) {
        if (x === 23 || x === 29) {
          g.set([x, 5, z], "stone_bricks");
          if (z >= 48 && z <= 51) {
            g.set([x, 6, z], "stone_brick_wall");
          }
        } else {
          g.set([x, 5, z], (x + z) % 2 === 0 ? "stone_bricks" : "cobblestone");
        }
      }
    }
    // Bridge entrance lantern pillars at z=51 and z=48
    for (const x of [23, 29]) {
      g.set([x, 6, 51], "polished_deepslate");
      g.set([x, 7, 51], "stone_brick_wall");
      g.set([x, 8, 51], "lantern", { hanging: "false" });
      g.set([x, 6, 48], "polished_deepslate");
      g.set([x, 7, 48], "lantern", { hanging: "false" });
    }
  });

  // =========================================================================
  // 2. CURTAIN WALLS & WALL-WALK (x=6..46, z=6..46, thickness 3, y=6..18)
  // =========================================================================
  b.group("curtain_walls", (g) => {
    fillWeathered(g, 6, 6, 6, 46, 15, 8);
    fillWeathered(g, 6, 6, 44, 46, 15, 46);
    fillWeathered(g, 6, 6, 6, 8, 15, 46);
    fillWeathered(g, 44, 6, 6, 46, 15, 46);

    for (let x = 13; x <= 39; x++) {
      // North wall-walk (z=7)
      g.set([x, 15, 7], "polished_andesite");
      g.set([x, 16, 6], "stone_bricks");
      if (x % 2 === 0) {
        g.set([x, 17, 6], "stone_bricks");
        g.set([x, 18, 6], "stone_brick_slab", { type: "bottom" });
      }
      g.set([x, 16, 8], "stone_brick_wall");
      if (x % 3 === 0) {
        g.set([x, 14, 5], "stone_brick_stairs", { facing: "south", half: "top" });
        g.set([x, 15, 5], "stone_bricks");
      }
      if (x % 6 === 2) {
        fillWeathered(g, x, 6, 5, x, 11, 5, deepStone);
        g.set([x, 12, 5], "stone_brick_stairs", { facing: "south", half: "bottom" });
      }

      // South wall-walk (z=45), excluding gatehouse x=20..32
      if (x < 20 || x > 32) {
        g.set([x, 15, 45], "polished_andesite");
        g.set([x, 16, 46], "stone_bricks");
        if (x % 2 === 0) {
          g.set([x, 17, 46], "stone_bricks");
          g.set([x, 18, 46], "stone_brick_slab", { type: "bottom" });
        }
        g.set([x, 16, 44], "stone_brick_wall");
        if (x % 3 === 0) {
          g.set([x, 14, 47], "stone_brick_stairs", { facing: "north", half: "top" });
          g.set([x, 15, 47], "stone_bricks");
        }
        if (x === 16 || x === 36) {
          placeWallBanner(g, x, 12, 47, "south", "red");
        }
      }
    }

    for (let z = 13; z <= 39; z++) {
      // West wall-walk (x=7)
      g.set([7, 15, z], "polished_andesite");
      g.set([6, 16, z], "stone_bricks");
      if (z % 2 === 0) {
        g.set([6, 17, z], "stone_bricks");
        g.set([6, 18, z], "stone_brick_slab", { type: "bottom" });
      }
      g.set([8, 16, z], "stone_brick_wall");
      if (z % 3 === 0) {
        g.set([5, 14, z], "stone_brick_stairs", { facing: "east", half: "top" });
        g.set([5, 15, z], "stone_bricks");
      }
      if (z % 6 === 2) {
        fillWeathered(g, 5, 6, z, 5, 11, z, deepStone);
        g.set([5, 12, z], "stone_brick_stairs", { facing: "east", half: "bottom" });
      }
      if (z === 20 || z === 32) {
        placeWallBanner(g, 5, 12, z, "west", "red");
      }

      // East wall-walk (x=45)
      g.set([45, 15, z], "polished_andesite");
      g.set([46, 16, z], "stone_bricks");
      if (z % 2 === 0) {
        g.set([46, 17, z], "stone_bricks");
        g.set([46, 18, z], "stone_brick_slab", { type: "bottom" });
      }
      g.set([44, 16, z], "stone_brick_wall");
      if (z % 3 === 0) {
        g.set([47, 14, z], "stone_brick_stairs", { facing: "west", half: "top" });
        g.set([47, 15, z], "stone_bricks");
      }
      if (z % 6 === 2) {
        fillWeathered(g, 47, 6, z, 47, 11, z, deepStone);
        g.set([47, 12, z], "stone_brick_stairs", { facing: "west", half: "bottom" });
      }
      if (z === 20 || z === 32) {
        placeWallBanner(g, 47, 12, z, "east", "red");
      }
    }

    for (const [lx, lz] of [
      [16, 8], [26, 8], [36, 8],
      [8, 18], [8, 26], [8, 34],
      [44, 18], [44, 26], [44, 34],
      [16, 44], [36, 44],
    ] as [number, number][]) {
      g.set([lx, 17, lz], "lantern", { hanging: "false" });
    }
  });

  // =========================================================================
  // 3. FOUR CORNER TOWERS
  // =========================================================================
  b.group("corner_towers", (g) => {
    buildCornerTower(g, 9, 43, {
      spire: false,
      wallWalkDirs: ["north", "east"],
      groundDoorDir: "east",
      bannerDirs: ["south", "west"],
    });
    buildCornerTower(g, 43, 43, {
      spire: false,
      wallWalkDirs: ["north", "west"],
      groundDoorDir: "west",
      bannerDirs: ["south", "east"],
    });
    buildCornerTower(g, 9, 9, {
      spire: true,
      wallWalkDirs: ["south", "east"],
      groundDoorDir: "south",
      bannerDirs: ["north", "west"],
    });
    buildCornerTower(g, 43, 9, {
      spire: true,
      wallWalkDirs: ["south", "west"],
      groundDoorDir: "south",
      bannerDirs: ["north", "east"],
    });
  });

  // =========================================================================
  // 4. TWIN-TOWER BARBICAN GATEHOUSE (x=20..32, z=42..47, y=6..24)
  // =========================================================================
  b.group("gatehouse", (g) => {
    fillWeathered(g, 20, 0, 42, 32, 5, 47, deepStone);

    for (const [tx1, tx2] of [[20, 23], [29, 32]] as [number, number][]) {
      fillWeathered(g, tx1, 6, 42, tx2, 21, 47);
      g.carveBox([tx1 + 1, 6, 43], [tx2 - 1, 10, 46]);
      g.carveBox([tx1 + 1, 12, 43], [tx2 - 1, 19, 46]);
      g.fill([tx1 + 1, 11, 43], [tx2 - 1, 11, 46], "spruce_planks");
      g.fill([tx1 + 1, 20, 43], [tx2 - 1, 20, 46], "stone_bricks");
      g.carveBox([tx1 + 1, 21, 43], [tx2 - 1, 23, 46]);
      for (let x = tx1; x <= tx2; x++) {
        for (let z = 42; z <= 47; z++) {
          const edge = x === tx1 || x === tx2 || z === 42 || z === 47;
          if (!edge) continue;
          g.set([x, 22, z], "stone_bricks");
          if ((x + z) % 2 === 0) {
            g.set([x, 23, z], "stone_bricks");
            g.set([x, 24, z], "stone_brick_slab", { type: "bottom" });
          }
        }
      }
      const midX = tx1 === 20 ? 21 : 31;
      for (const y of [8, 9, 14, 15, 18]) {
        g.set([midX, y, 47], "stone_brick_wall");
      }
      const sideX = tx1 === 20 ? 20 : 32;
      g.carveBox([sideX, 16, 45], [sideX, 18, 45]);
      g.set([sideX, 15, 45], "polished_andesite");
      const doorX = tx1 === 20 ? 21 : 31;
      g.carveBox([doorX, 6, 42], [doorX, 7, 42]);
      g.door([doorX, 6, 42], "spruce_door", "north", { hinge: "left", open: false });
      g.set([tx1 + 1, 6, 45], "barrel");
      g.set([tx1 + 1, 7, 45], "lantern", { hanging: "false" });
      placeWallBanner(g, tx1 === 20 ? 22 : 30, 19, 48, "south", "red");
      placeWallBanner(g, tx1 === 20 ? 22 : 30, 12, 48, "south", "red");
      g.set([tx1 === 20 ? 23 : 29, 10, 48], "stone_brick_wall");
      g.set([tx1 === 20 ? 23 : 29, 9, 48], "lantern", { hanging: "true" });
    }

    // Central Gatehouse Bridge & Winch Chamber (x=24..28, z=42..47)
    fillWeathered(g, 24, 12, 42, 28, 19, 47);
    // Tall vaulted passage y=6..11
    g.carveBox([24, 6, 42], [28, 11, 47]);
    for (let x = 24; x <= 28; x++) {
      for (let z = 42; z <= 47; z++) {
        g.set([x, 5, z], (x + z) % 2 === 0 ? "stone_bricks" : "cobblestone");
      }
    }
    // Grand stone arch ribs at z=47, 45, 42 (y=10..11)
    for (const az of [47, 45, 42]) {
      g.set([24, 10, az], "stone_brick_stairs", { facing: "west", half: "top" });
      g.set([28, 10, az], "stone_brick_stairs", { facing: "east", half: "top" });
      g.set([24, 11, az], "stone_bricks");
      g.set([28, 11, az], "stone_bricks");
      g.set([25, 11, az], "stone_brick_stairs", { facing: "west", half: "top" });
      g.set([27, 11, az], "stone_brick_stairs", { facing: "east", half: "top" });
      g.set([26, 11, az], "chiseled_stone_bricks");
    }

    // Raised Iron Portcullis at z=46 (walkable clearance y=6..8 underneath!)
    for (let x = 24; x <= 28; x++) {
      g.set([x, 11, 46], "iron_bars");
      g.set([x, 10, 46], "iron_bars");
      if (x === 24 || x === 26 || x === 28) {
        g.set([x, 9, 46], "iron_bars");
      }
    }

    // Heavy Double Dark Oak Doors at z=43 (framed cleanly at x=25..26, open inward)
    for (let y = 6; y <= 10; y++) {
      g.set([24, y, 43], "polished_deepslate");
      g.set([28, y, 43], "polished_deepslate");
    }
    g.set([27, 6, 43], "polished_deepslate");
    g.set([27, 7, 43], "polished_deepslate");
    g.set([25, 8, 43], "dark_oak_planks");
    g.set([26, 8, 43], "dark_oak_planks");
    g.set([27, 8, 43], "dark_oak_planks");
    g.door([25, 6, 43], "dark_oak_door", "south", { hinge: "left", open: true });
    g.door([26, 6, 43], "dark_oak_door", "south", { hinge: "right", open: true });

    // Gate passage hanging lantern
    g.set([26, 11, 44], "lantern", { hanging: "true" });

    // Gatehouse Winch Room interior (x=24..28, y=13..18, z=43..46)
    g.carveBox([23, 13, 43], [29, 17, 46]);
    g.fill([24, 12, 43], [28, 12, 46], "spruce_planks");
    // Murder holes in winch room floor
    g.set([25, 12, 45], "iron_bars");
    g.set([27, 12, 45], "iron_bars");
    // Portcullis winch axle + iron chains
    for (let x = 24; x <= 28; x++) {
      g.set([x, 14, 46], "spruce_log", { axis: "x" });
    }
    g.set([25, 13, 46], "iron_chain", { axis: "y" });
    g.set([27, 13, 46], "iron_chain", { axis: "y" });
    // Grounded lantern stand on winch room floor (y=12)
    g.set([26, 13, 44], "spruce_fence");
    g.set([26, 14, 44], "lantern", { hanging: "false" });

    // Gatehouse South Facade Crest & Battlements (y=19..21)
    g.set([26, 15, 47], "gold_block");
    g.set([25, 15, 47], "red_wool");
    g.set([27, 15, 47], "red_wool");
    g.set([26, 16, 47], "red_wool");
    g.set([26, 14, 47], "red_wool");
    g.fill([24, 18, 43], [28, 18, 46], "stone_bricks");
    for (let x = 24; x <= 28; x++) {
      g.set([x, 19, 47], "stone_bricks");
      g.set([x, 19, 42], "stone_brick_wall");
      if (x % 2 === 0) {
        g.set([x, 20, 47], "stone_bricks");
        g.set([x, 21, 47], "stone_brick_slab", { type: "bottom" });
      }
      g.set([x, 17, 48], "stone_brick_stairs", { facing: "north", half: "top" });
      g.set([x, 18, 48], "stone_bricks");
    }
    g.carveBox([23, 16, 45], [23, 18, 45]);
    g.carveBox([29, 16, 45], [29, 18, 45]);
  });

  // =========================================================================
  // 5. COURTYARD, SIDE ALLEYS, WELL, TRAINING YARD & GATEHOUSE STAIRS
  // =========================================================================
  b.group("courtyard", (g) => {
    // Main Courtyard paving (x=9..43, z=27..43, y=5)
    for (let x = 9; x <= 43; x++) {
      for (let z = 27; z <= 43; z++) {
        const isMainRoad = x >= 24 && x <= 28;
        const isCrossRoad = z >= 31 && z <= 33 && x >= 15 && x <= 37;
        if (isMainRoad || isCrossRoad) {
          g.set([x, 5, z], (x + z) % 2 === 0 ? "stone_bricks" : "polished_andesite");
        } else {
          g.set([x, 5, z], courtyardTile(x, z));
        }
      }
    }
    // Rear West & East Bailey Passages connecting Barracks/Armory to NW & NE Towers
    for (let z = 14; z <= 26; z++) {
      for (let x = 9; x <= 12; x++) g.set([x, 5, z], courtyardTile(x, z));
      for (let x = 40; x <= 43; x++) g.set([x, 5, z], courtyardTile(x, z));
    }

    // Courtyard Lantern Posts along the royal processional road
    for (const [lx, lz] of [
      [23, 39], [29, 39],
      [23, 34], [29, 34],
      [23, 29], [29, 29],
    ] as [number, number][]) {
      g.set([lx, 6, lz], "stone_brick_wall");
      g.set([lx, 7, lz], "spruce_fence");
      g.set([lx, 8, lz], "spruce_fence");
      g.set([lx, 9, lz], "lantern", { hanging: "false" });
    }

    // Courtyard flower planters near Keep entrance
    for (const px of [21, 31]) {
      g.set([px, 6, 28], "grass_block");
      g.set([px, 7, 28], "rose_bush", { half: "lower" });
      g.set([px, 8, 28], "rose_bush", { half: "upper" });
      g.set([px, 6, 29], "spruce_trapdoor", { facing: "south", half: "bottom", open: "true" });
      g.set([px, 6, 27], "spruce_trapdoor", { facing: "north", half: "bottom", open: "true" });
    }

    // Courtyard Stone Well (West bailey: x=17..19, z=35..37)
    g.fill([17, 4, 35], [19, 4, 37], "deepslate_bricks");
    g.set([18, 5, 36], "water");
    for (let x = 17; x <= 19; x++) {
      for (let z = 35; z <= 37; z++) {
        if (x === 18 && z === 36) continue;
        g.set([x, 6, z], "stone_bricks");
      }
    }
    for (const [wx, wz] of [[17, 35], [19, 35], [17, 37], [19, 37]] as [number, number][]) {
      g.set([wx, 7, wz], "spruce_fence");
      g.set([wx, 8, wz], "spruce_fence");
    }
    g.fill([17, 9, 35], [19, 9, 37], "spruce_slab", { states: { type: "bottom" } });
    g.set([18, 9, 36], "spruce_planks");
    g.set([18, 10, 36], "spruce_slab", { type: "bottom" });
    g.set([18, 8, 36], "iron_chain", { axis: "y" });
    g.set([18, 7, 36], "lantern", { hanging: "true" });

    // Courtyard Archery & Training Yard (East bailey: x=32..35, z=35..39)
    g.set([35, 6, 36], "spruce_fence");
    g.set([35, 7, 36], "target");
    g.set([35, 6, 38], "spruce_fence");
    g.set([35, 7, 38], "target");
    g.set([34, 6, 39], "hay_block", { axis: "y" });
    g.set([35, 6, 39], "hay_block", { axis: "y" });
    g.set([35, 7, 39], "hay_block", { axis: "y" });
    g.set([32, 6, 39], "barrel");
    g.set([32, 6, 38], "grindstone", { face: "floor", facing: "west" });

    // Courtyard Stone Staircases up to Gatehouse Upper Floor (x=15..19 and x=33..37, z=43)
    // Leaves x=14 and x=38 completely clear in front of the SW & SE Corner Tower doors!
    for (let i = 0; i < 5; i++) {
      const wx = 15 + i;
      const wy = 6 + i;
      for (let y = 6; y < wy; y++) g.set([wx, y, 43], "stone_bricks");
      g.set([wx, wy, 43], "stone_brick_stairs", { facing: "east", half: "bottom" });
      g.set([wx, wy, 42], "stone_brick_wall");

      const ex = 37 - i;
      for (let y = 6; y < wy; y++) g.set([ex, y, 43], "stone_bricks");
      g.set([ex, wy, 43], "stone_brick_stairs", { facing: "west", half: "bottom" });
      g.set([ex, wy, 42], "stone_brick_wall");
    }
    for (let y = 6; y <= 11; y++) {
      g.set([20, y, 43], "stone_bricks");
      g.set([32, y, 43], "stone_bricks");
    }
    g.set([20, 11, 43], "stone_brick_stairs", { facing: "east", half: "bottom" });
    g.set([32, 11, 43], "stone_brick_stairs", { facing: "west", half: "bottom" });
    g.carveBox([20, 12, 43], [20, 14, 43]);
    g.carveBox([32, 12, 43], [32, 14, 43]);
  });

  // =========================================================================
  // 6. GUARD BARRACKS (West Bailey Wing: x=9..15, z=27..38, y=6..14)
  // =========================================================================
  b.group("barracks", (g) => {
    g.fill([9, 5, 27], [15, 5, 38], "spruce_planks");
    for (let y = 6; y <= 10; y++) {
      for (let z = 27; z <= 38; z++) {
        const isTimberFrame = y === 6 || y === 10 || z === 27 || z === 30 || z === 34 || z === 38;
        g.set([15, y, z], isTimberFrame ? "spruce_log" : "stone_bricks");
      }
      for (let x = 9; x <= 15; x++) {
        g.set([x, y, 27], "stone_bricks");
        g.set([x, y, 38], "stone_bricks");
      }
    }
    g.carveBox([9, 6, 28], [14, 10, 37]);

    for (const wz of [29, 35, 36]) {
      g.set([15, 7, wz], "glass_pane");
      g.set([15, 8, wz], "glass_pane");
    }
    // Courtyard Entrance Door (x=15, z=32) & Rear Passage Door to NW Tower (x=12, z=27)
    g.carveBox([15, 6, 32], [15, 8, 32]);
    g.door([15, 6, 32], "spruce_door", "east", { hinge: "left", open: false });
    g.set([15, 8, 32], "spruce_stairs", { facing: "west", half: "top" });
    g.carveBox([12, 6, 27], [12, 7, 27]);
    g.door([12, 6, 27], "spruce_door", "north", { hinge: "left", open: false });

    g.set([16, 8, 31], "lantern", { hanging: "false" });
    g.set([16, 7, 31], "spruce_fence");
    g.set([16, 6, 31], "stone_brick_wall");

    // Ceiling & Pitched Slate Roof (y=11..14)
    g.fill([9, 11, 27], [15, 11, 38], "spruce_planks");
    for (let z = 27; z <= 38; z++) {
      g.set([15, 11, z], "deepslate_tile_stairs", { facing: "west", half: "bottom" });
      g.set([14, 12, z], "deepslate_tile_stairs", { facing: "west", half: "bottom" });
      g.set([13, 12, z], "deepslate_tiles");
      g.set([12, 13, z], "deepslate_tile_stairs", { facing: "west", half: "bottom" });
      g.set([11, 13, z], "deepslate_tiles");
      g.set([10, 14, z], "deepslate_tile_stairs", { facing: "west", half: "bottom" });
      g.set([9, 14, z], "deepslate_tiles");
      if (z === 27 || z === 38) {
        g.fill([9, 12, z], [13, 12, z], "stone_bricks");
        g.fill([9, 13, z], [11, 13, z], "stone_bricks");
        g.set([9, 14, z], "stone_bricks");
      }
    }

    // 4 Bunk Beds along West wall (x=9..10)
    for (const bz of [28, 30, 35, 37]) {
      placeBed(g, 10, 6, bz, "west", "red");
      g.set([11, 6, bz], "spruce_fence");
      g.set([11, 7, bz], "spruce_fence");
      g.set([11, 8, bz], "spruce_fence");
      g.set([11, 9, bz], "spruce_fence");
      g.set([9, 8, bz], "spruce_planks");
      g.set([10, 8, bz], "spruce_planks");
      placeBed(g, 10, 9, bz, "west", "blue");
    }
    g.set([9, 6, 29], "chest", { facing: "east" });
    g.set([9, 6, 36], "chest", { facing: "east" });
    // Guard hearth on West wall (z=32..33)
    g.set([9, 6, 32], "campfire", { lit: "true" });
    g.set([9, 6, 33], "stone_bricks");
    g.set([9, 7, 32], "iron_bars");
    g.set([9, 8, 32], "stone_brick_stairs", { facing: "west", half: "top" });
    g.fill([9, 9, 32], [9, 15, 32], "stone_bricks");
    // Mess table with spruce_slab top (no pressure plate redstone error!) & benches
    g.set([13, 6, 29], "spruce_fence");
    g.set([13, 7, 29], "spruce_slab", { type: "bottom" });
    g.set([13, 6, 30], "spruce_fence");
    g.set([13, 7, 30], "spruce_slab", { type: "bottom" });
    placeChair(g, 12, 6, 29, "east");
    placeChair(g, 12, 6, 30, "east");
    g.set([14, 6, 28], "barrel");
    g.set([14, 7, 28], "lantern", { hanging: "false" });
    g.set([14, 6, 37], "smithing_table");
    g.set([13, 6, 37], "chest", { facing: "north" });
    g.set([12, 10, 32], "lantern", { hanging: "true" });
    g.set([12, 10, 35], "lantern", { hanging: "true" });
  });

  // =========================================================================
  // 7. ARMORY & FORGE (East Bailey Wing: x=37..43, z=27..38, y=6..14)
  // =========================================================================
  b.group("armory", (g) => {
    g.fill([37, 5, 27], [43, 5, 38], "polished_deepslate");
    for (let y = 6; y <= 10; y++) {
      for (let z = 27; z <= 38; z++) {
        const isTimber = y === 6 || y === 10 || z === 27 || z === 30 || z === 34 || z === 38;
        g.set([37, y, z], isTimber ? "dark_oak_log" : "stone_bricks");
      }
      for (let x = 37; x <= 43; x++) {
        g.set([x, y, 27], "stone_bricks");
        g.set([x, y, 38], "stone_bricks");
      }
    }
    g.carveBox([38, 6, 28], [43, 10, 37]);

    for (const wz of [29, 35, 36]) {
      g.set([37, 7, wz], "iron_bars");
      g.set([37, 8, wz], "iron_bars");
    }
    // Courtyard Entrance Door (x=37, z=32) & Rear Passage Door to NE Tower (x=40, z=27)
    g.carveBox([37, 6, 32], [37, 8, 32]);
    g.door([37, 6, 32], "dark_oak_door", "west", { hinge: "right", open: false });
    g.set([37, 8, 32], "spruce_stairs", { facing: "east", half: "top" });
    g.carveBox([40, 6, 27], [40, 7, 27]);
    g.door([40, 6, 27], "dark_oak_door", "north", { hinge: "left", open: false });

    g.set([36, 8, 31], "lantern", { hanging: "false" });
    g.set([36, 7, 31], "spruce_fence");
    g.set([36, 6, 31], "stone_brick_wall");

    // Ceiling & Pitched Slate Roof
    g.fill([37, 11, 27], [43, 11, 38], "spruce_planks");
    for (let z = 27; z <= 38; z++) {
      g.set([37, 11, z], "deepslate_tile_stairs", { facing: "east", half: "bottom" });
      g.set([38, 12, z], "deepslate_tile_stairs", { facing: "east", half: "bottom" });
      g.set([39, 12, z], "deepslate_tiles");
      g.set([40, 13, z], "deepslate_tile_stairs", { facing: "east", half: "bottom" });
      g.set([41, 13, z], "deepslate_tiles");
      g.set([42, 14, z], "deepslate_tile_stairs", { facing: "east", half: "bottom" });
      g.set([43, 14, z], "deepslate_tiles");
      if (z === 27 || z === 38) {
        g.fill([39, 12, z], [43, 12, z], "stone_bricks");
        g.fill([41, 13, z], [43, 13, z], "stone_bricks");
        g.set([43, 14, z], "stone_bricks");
      }
    }

    // Blacksmith Forge along East-North corner (x=41..43, z=28) so door at x=40, z=27 is wide open!
    g.set([43, 6, 28], "blast_furnace", { facing: "south", lit: "true" });
    g.set([42, 6, 28], "blast_furnace", { facing: "south", lit: "true" });
    g.set([41, 6, 28], "water_cauldron", { level: "3" });
    g.set([42, 7, 28], "stone_brick_stairs", { facing: "north", half: "top" });
    g.set([43, 7, 28], "stone_brick_stairs", { facing: "north", half: "top" });
    g.fill([42, 8, 28], [43, 15, 28], "deepslate_bricks");
    g.set([41, 6, 30], "anvil", { facing: "east" });
    g.set([38, 6, 28], "smithing_table");
    g.set([38, 6, 29], "grindstone", { face: "floor", facing: "east" });
    // Weapon Racks along East Curtain Wall (x=43, z=30..36), banners mounted flush against x=44!
    for (let z = 30; z <= 36; z++) {
      g.set([43, 6, z], z % 2 === 0 ? "barrel" : "chest", z % 2 === 0 ? {} : { facing: "west" });
      g.set([43, 8, z], "iron_bars");
      if (z % 2 === 1) {
        placeWallBanner(g, 43, 9, z, "west", "red");
      }
    }
    // Armor Display Pedestals & Coal Pile along South wall (z=37)
    g.set([39, 6, 37], "polished_deepslate");
    g.set([39, 7, 37], "iron_bars");
    g.set([39, 8, 37], "iron_block");
    g.set([41, 6, 37], "polished_deepslate");
    g.set([41, 7, 37], "iron_bars");
    g.set([41, 8, 37], "iron_block");
    g.set([43, 6, 37], "coal_block");
    g.set([42, 6, 37], "coal_block");
    g.set([43, 7, 37], "coal_block");
    // Inspection table & hanging lanterns
    g.set([40, 6, 33], "dark_oak_fence");
    g.set([40, 7, 33], "dark_oak_slab", { type: "bottom" });
    g.set([40, 6, 34], "dark_oak_fence");
    g.set([40, 7, 34], "dark_oak_slab", { type: "bottom" });
    g.set([40, 10, 31], "lantern", { hanging: "true" });
    g.set([40, 10, 35], "lantern", { hanging: "true" });
  });

  // =========================================================================
  // 8. GRAND KEEP SHELL (x=13..39, z=9..26, y=0..21)
  // =========================================================================
  b.group("keep_shell", (g) => {
    fillWeathered(g, 13, 0, 9, 39, 21, 10);
    fillWeathered(g, 13, 0, 25, 39, 21, 26);
    fillWeathered(g, 13, 0, 9, 14, 21, 26);
    fillWeathered(g, 38, 0, 9, 39, 21, 26);

    for (const bx of [13, 19, 23, 29, 33, 39]) {
      for (let y = 6; y <= 21; y++) {
        g.set([bx, y, 26], y % 4 === 0 ? "chiseled_stone_bricks" : "polished_andesite");
        g.set([bx, y, 9], y % 4 === 0 ? "chiseled_stone_bricks" : "polished_andesite");
      }
    }
    for (const bz of [9, 14, 21, 26]) {
      for (let y = 6; y <= 21; y++) {
        g.set([13, y, bz], y % 4 === 0 ? "chiseled_stone_bricks" : "polished_andesite");
        g.set([39, y, bz], y % 4 === 0 ? "chiseled_stone_bricks" : "polished_andesite");
      }
    }
    for (let x = 13; x <= 39; x++) {
      g.set([x, 13, 26], "polished_deepslate");
      g.set([x, 21, 26], "polished_deepslate");
      g.set([x, 13, 9], "polished_deepslate");
      g.set([x, 21, 9], "polished_deepslate");
    }

    // Carve Keep interior floors cleanly
    g.carveBox([15, 1, 11], [37, 4, 24]);
    g.fill([15, 0, 11], [37, 0, 24], "cobbled_deepslate");
    g.fill([15, 5, 11], [37, 5, 24], "polished_andesite");
    g.carveBox([15, 6, 11], [37, 12, 24]);
    g.fill([15, 13, 11], [37, 13, 24], "spruce_planks");
    g.carveBox([15, 14, 11], [37, 20, 24]);
    g.fill([15, 21, 11], [37, 21, 24], "stone_bricks");

    // Grand Keep South Entrance Portal (x=24..28, z=25..26, y=6..10)
    g.carveBox([25, 6, 25], [27, 9, 26]);
    g.set([24, 6, 26], "polished_deepslate");
    g.set([24, 7, 26], "polished_deepslate");
    g.set([24, 8, 26], "polished_deepslate");
    g.set([28, 6, 26], "polished_deepslate");
    g.set([28, 7, 26], "polished_deepslate");
    g.set([28, 8, 26], "polished_deepslate");
    g.set([25, 9, 26], "stone_brick_stairs", { facing: "west", half: "top" });
    g.set([27, 9, 26], "stone_brick_stairs", { facing: "east", half: "top" });
    g.set([26, 9, 26], "chiseled_stone_bricks");
    g.set([25, 8, 25], "stone_bricks");
    g.set([26, 8, 25], "stone_bricks");
    g.set([27, 8, 25], "stone_bricks");
    g.set([27, 6, 25], "polished_deepslate");
    g.set([27, 7, 25], "polished_deepslate");
    g.door([25, 6, 25], "dark_oak_door", "south", { hinge: "left", open: false });
    g.door([26, 6, 25], "dark_oak_door", "south", { hinge: "right", open: false });
    placeWallBanner(g, 24, 11, 27, "south", "red");
    placeWallBanner(g, 28, 11, 27, "south", "red");
    g.set([24, 9, 27], "stone_brick_wall");
    g.set([24, 8, 27], "lantern", { hanging: "true" });
    g.set([28, 9, 27], "stone_brick_wall");
    g.set([28, 8, 27], "lantern", { hanging: "true" });

    // Tall Lancet Stained-Glass Windows on all 4 Keep facades
    const southWinX = [17, 21, 31, 35];
    for (const wx of southWinX) {
      for (const [wy1, wy2, pane] of [
        [8, 10, "yellow_stained_glass_pane"],
        [16, 19, wx >= 25 ? "red_stained_glass_pane" : "blue_stained_glass_pane"],
      ] as [number, number, string][]) {
        g.carveBox([wx, wy1, 25], [wx, wy2, 26]);
        for (let y = wy1; y <= wy2; y++) g.set([wx, y, 25], pane);
        g.set([wx, wy1 - 1, 26], "stone_brick_stairs", { facing: "north", half: "bottom" });
        g.set([wx, wy2 + 1, 26], "stone_brick_stairs", { facing: "north", half: "top" });
      }
    }
    const northWinX = [17, 21, 26, 31, 35];
    for (const wx of northWinX) {
      for (const [wy1, wy2, pane] of [
        [8, 10, "yellow_stained_glass_pane"],
        [16, 19, wx >= 25 ? "red_stained_glass_pane" : "blue_stained_glass_pane"],
      ] as [number, number, string][]) {
        g.carveBox([wx, wy1, 9], [wx, wy2, 10]);
        for (let y = wy1; y <= wy2; y++) g.set([wx, y, 10], pane);
        g.set([wx, wy1 - 1, 9], "stone_brick_stairs", { facing: "south", half: "bottom" });
        g.set([wx, wy2 + 1, 9], "stone_brick_stairs", { facing: "south", half: "top" });
      }
    }
    for (const wz of [12, 17, 22]) {
      for (const [wy1, wy2, pane] of [
        [8, 10, "yellow_stained_glass_pane"],
        [16, 19, "red_stained_glass_pane"],
      ] as [number, number, string][]) {
        if (wz === 17 && wy1 === 8) continue;
        g.carveBox([38, wy1, wz], [39, wy2, wz]);
        for (let y = wy1; y <= wy2; y++) g.set([38, y, wz], pane);
        g.set([39, wy1 - 1, wz], "stone_brick_stairs", { facing: "west", half: "bottom" });
        g.set([39, wy2 + 1, wz], "stone_brick_stairs", { facing: "west", half: "top" });
      }
    }
    for (const wz of [12, 17, 22]) {
      for (const [wy1, wy2, pane] of [
        [8, 10, "yellow_stained_glass_pane"],
        [16, 19, "blue_stained_glass_pane"],
      ] as [number, number, string][]) {
        if (wz === 17 && wy1 === 8) continue;
        g.carveBox([13, wy1, wz], [14, wy2, wz]);
        for (let y = wy1; y <= wy2; y++) g.set([14, y, wz], pane);
        g.set([13, wy1 - 1, wz], "stone_brick_stairs", { facing: "east", half: "bottom" });
        g.set([13, wy2 + 1, wz], "stone_brick_stairs", { facing: "east", half: "top" });
      }
    }

    // Second-floor Royal Balcony overlooking Courtyard (x=24..28, z=27..28, y=13..15)
    for (let x = 24; x <= 28; x++) {
      g.set([x, 12, 27], "stone_brick_stairs", { facing: "north", half: "top" });
      g.set([x, 13, 27], "polished_andesite");
      g.set([x, 13, 28], "stone_bricks");
      g.set([x, 14, 28], "stone_brick_wall");
      if (x === 24 || x === 28) {
        g.set([x, 14, 27], "stone_brick_wall");
      }
    }
    g.set([24, 15, 28], "lantern", { hanging: "false" });
    g.set([28, 15, 28], "lantern", { hanging: "false" });
    // Balcony door from Throne Room South wall (x=26, z=25..26, y=14..15)
    g.carveBox([26, 14, 25], [26, 16, 26]);
    g.door([26, 14, 25], "dark_oak_door", "south", { hinge: "left", open: false });
  });

  // =========================================================================
  // 9. KEEP SUBTERRANEAN DUNGEON & CELLS (x=15..37, z=11..24, y=1..4)
  // =========================================================================
  b.group("keep_dungeon", (g) => {
    for (let x = 15; x <= 37; x++) {
      for (let z = 11; z <= 24; z++) {
        const r = hash3(x, 0, z) % 10;
        g.set([x, 0, z], r < 2 ? "mossy_cobblestone" : r < 5 ? "cracked_deepslate_bricks" : "cobbled_deepslate");
      }
    }

    for (const wallZ of [15, 20]) {
      for (let x = 19; x <= 33; x++) {
        for (let y = 1; y <= 4; y++) {
          const isDividerPost = x === 19 || x === 24 || x === 29 || x === 33;
          const isDoorCol = x === 21 || x === 26 || x === 31;
          if (isDividerPost) {
            g.set([x, y, wallZ], "deepslate_bricks");
          } else if (isDoorCol && y <= 2) {
            g.carve([x, y, wallZ]);
          } else {
            g.set([x, y, wallZ], y === 4 ? "deepslate_bricks" : "iron_bars");
          }
        }
      }
    }
    for (const px of [19, 24, 29, 33]) {
      fillWeathered(g, px, 1, 11, px, 4, 14, deepStone);
      fillWeathered(g, px, 1, 21, px, 4, 24, deepStone);
    }

    const cellXs = [20, 25, 30];
    for (const cx of cellXs) {
      g.door([cx + 1, 1, 15], "iron_door", "south", { hinge: "left", open: false });
      g.set([cx + 2, 2, 16], "lever", { face: "wall", facing: "south", powered: "false" });
      g.set([cx, 1, 11], "hay_block", { axis: "x" });
      g.set([cx + 1, 1, 11], "hay_block", { axis: "x" });
      g.set([cx + 2, 1, 11], "cauldron");
      g.set([cx, 4, 13], "iron_chain", { axis: "y" });
      g.set([cx, 3, 13], "iron_chain", { axis: "y" });
      g.set([cx + 2, 4, 12], "cobweb");

      g.door([cx + 1, 1, 20], "iron_door", "north", { hinge: "left", open: false });
      g.set([cx + 2, 2, 19], "lever", { face: "wall", facing: "north", powered: "false" });
      g.set([cx, 1, 24], "hay_block", { axis: "x" });
      g.set([cx + 1, 1, 24], "hay_block", { axis: "x" });
      g.set([cx + 2, 1, 24], "cauldron");
      g.set([cx, 4, 22], "iron_chain", { axis: "y" });
      g.set([cx, 3, 22], "iron_chain", { axis: "y" });
      g.set([cx + 2, 4, 23], "cobweb");
    }

    for (const ax of [20, 25, 30, 34]) {
      g.set([ax, 4, 16], "deepslate_brick_stairs", { facing: "north", half: "top" });
      g.set([ax, 4, 19], "deepslate_brick_stairs", { facing: "south", half: "top" });
      g.set([ax, 4, 17], "soul_lantern", { hanging: "true" });
    }

    // Jailer's Guard Desk & Storage at East end
    g.set([36, 1, 17], "dark_oak_fence");
    g.set([36, 2, 17], "dark_oak_slab", { type: "bottom" });
    g.set([36, 1, 18], "dark_oak_fence");
    g.set([36, 2, 18], "dark_oak_slab", { type: "bottom" });
    placeChair(g, 37, 1, 17, "west", "dark_oak_stairs");
    g.set([36, 3, 18], "lantern", { hanging: "false" });
    g.set([37, 1, 14], "barrel");
    g.set([37, 2, 14], "barrel");
    g.set([37, 1, 15], "chest", { facing: "west" });
    g.set([37, 1, 21], "iron_bars");
    g.set([37, 2, 21], "iron_bars");
    g.set([35, 1, 22], "anvil", { facing: "north" });
    g.set([35, 4, 22], "iron_chain", { axis: "y" });
    g.set([35, 3, 22], "iron_chain", { axis: "y" });

    // Wide 2-Block Dungeon Staircase (x=15..16, z=18..22 -> y=1..5)
    g.carveBox([15, 5, 18], [16, 5, 22]);
    for (let s = 0; s < 5; s++) {
      const sy = 1 + s;
      const sz = 18 + s;
      for (const sx of [15, 16]) {
        for (let y = 1; y < sy; y++) g.set([sx, y, sz], "deepslate_bricks");
        g.set([sx, sy, sz], "deepslate_brick_stairs", { facing: "south", half: "bottom" });
        for (let hy = sy + 1; hy <= sy + 3; hy++) {
          g.carve([sx, hy, sz]);
        }
      }
    }
    for (let z = 18; z <= 22; z++) {
      g.set([17, 6, z], "stone_brick_wall");
    }
    g.set([15, 6, 17], "stone_brick_wall");
    g.set([16, 6, 17], "stone_brick_wall");
    g.set([17, 6, 17], "stone_brick_wall");
    g.set([17, 7, 17], "lantern", { hanging: "false" });
  });

  // =========================================================================
  // 10. KEEP GROUND FLOOR: GREAT HALL (x=22..37, z=11..24, y=6..12)
  // =========================================================================
  b.group("keep_ground_great_hall", (g) => {
    for (let x = 22; x <= 37; x++) {
      for (let z = 11; z <= 24; z++) {
        g.set([x, 5, z], (x + z) % 2 === 0 ? "polished_andesite" : "stone_bricks");
      }
    }
    for (let z = 15; z <= 24; z++) {
      g.set([26, 6, z], "red_carpet");
      g.set([25, 6, z], "yellow_carpet");
      g.set([27, 6, z], "yellow_carpet");
    }

    // Partition wall between West Service Wing and Great Hall at x=21
    fillWeathered(g, 21, 6, 11, 21, 12, 24);
    for (const [dz1, dz2] of [[22, 23], [16, 17]] as [number, number][]) {
      g.carveBox([21, 6, dz1], [21, 8, dz2]);
      g.set([21, 9, dz1], "stone_brick_stairs", { facing: "north", half: "top" });
      g.set([21, 9, dz2], "stone_brick_stairs", { facing: "south", half: "top" });
    }
    g.door([21, 6, 16], "spruce_door", "east", { hinge: "left", open: false });
    g.door([21, 6, 17], "spruce_door", "east", { hinge: "right", open: false });

    // Raised High Table Dais on North wall (x=23..36, z=11..13)
    g.fill([23, 6, 11], [36, 6, 13], "polished_deepslate");
    for (let x = 23; x <= 36; x++) {
      g.set([x, 6, 14], "stone_brick_stairs", { facing: "north", half: "bottom" });
      g.set([x, 7, 13], "red_carpet");
    }
    for (let x = 26; x <= 33; x++) {
      g.set([x, 7, 12], "dark_oak_stairs", { facing: "north", half: "top" });
    }
    g.set([27, 8, 12], "cake");
    g.set([30, 8, 12], "lantern", { hanging: "false" });
    g.set([32, 8, 12], "flower_pot");
    for (const cx of [27, 29, 30, 32]) {
      placeChair(g, cx, 7, 11, "south", "dark_oak_stairs");
    }
    for (const bx of [24, 28, 31, 35]) {
      placeWallBanner(g, bx, 10, 11, "south", "red");
    }

    // Two Long Banquet Tables
    for (let z = 17; z <= 21; z++) {
      g.set([23, 6, z], "spruce_stairs", { facing: "west", half: "top" });
      placeChair(g, 24, 6, z, "west", "spruce_stairs");
    }
    g.set([23, 7, 18], "candle", { candles: "3", lit: "true" });
    g.set([23, 7, 20], "cake");

    for (let z = 16; z <= 22; z++) {
      g.set([31, 6, z], "spruce_stairs", { facing: "east", half: "top" });
      g.set([32, 6, z], "spruce_stairs", { facing: "west", half: "top" });
      if (z % 2 === 0) {
        placeChair(g, 30, 6, z, "east", "spruce_stairs");
        placeChair(g, 33, 6, z, "west", "spruce_stairs");
      }
    }
    g.set([31, 7, 17], "candle", { candles: "3", lit: "true" });
    g.set([32, 7, 19], "cake");
    g.set([31, 7, 21], "flower_pot");

    // Massive Stone Fireplace on East Wall (x=36..37, z=16..20)
    g.fill([37, 6, 16], [37, 12, 20], "stone_bricks");
    g.fill([36, 6, 16], [36, 8, 16], "polished_deepslate");
    g.fill([36, 6, 20], [36, 8, 20], "polished_deepslate");
    g.carveBox([37, 6, 17], [37, 8, 19]);
    g.set([37, 6, 17], "campfire", { lit: "true" });
    g.set([37, 6, 18], "campfire", { lit: "true" });
    g.set([37, 6, 19], "campfire", { lit: "true" });
    g.set([36, 6, 17], "iron_bars");
    g.set([36, 6, 18], "iron_bars");
    g.set([36, 6, 19], "iron_bars");
    for (let z = 16; z <= 20; z++) {
      g.set([36, 9, z], "stone_brick_stairs", { facing: "east", half: "top" });
      g.set([36, 10, z], "stone_bricks");
    }
    g.set([36, 11, 17], "stone_bricks");
    g.set([36, 11, 18], "stone_bricks");
    g.set([36, 11, 19], "stone_bricks");
    g.set([36, 12, 18], "stone_bricks");
    g.set([36, 10, 18], "chiseled_stone_bricks");
    placeWallBanner(g, 35, 11, 18, "west", "red");

    for (const bz of [14, 18, 22]) {
      for (let x = 22; x <= 37; x++) {
        g.set([x, 12, bz], "dark_oak_log", { axis: "x" });
      }
    }
    placeChandelier(g, 27, 12, 16, 2, 1);
    placeChandelier(g, 27, 12, 21, 2, 1);
  });

  // =========================================================================
  // 11. KEEP GROUND FLOOR: KITCHEN, PANTRY & MAIN STAIRCASE (x=15..20, z=11..24)
  // =========================================================================
  b.group("keep_ground_kitchen_pantry", (g) => {
    g.fill([15, 5, 11], [20, 5, 24], "cobblestone");
    g.carveBox([15, 5, 18], [16, 5, 22]);

    // Partition between Pantry (z=11..13) and Kitchen (z=15..19) at z=14
    fillWeathered(g, 15, 6, 14, 20, 12, 14);
    g.carveBox([18, 6, 14], [18, 8, 14]);
    g.door([18, 6, 14], "oak_door", "south", { hinge: "left", open: false });

    // Partition between Kitchen (z=15..19) and Stairwell Corridor (z=21..24) at z=20
    fillWeathered(g, 18, 6, 20, 20, 12, 20);
    g.carveBox([19, 6, 20], [19, 8, 20]);
    g.door([19, 6, 20], "spruce_door", "north", { hinge: "left", open: false });

    // PANTRY / LARDER (x=15..20, z=11..13)
    for (let x = 15; x <= 20; x++) {
      g.set([x, 6, 11], x % 2 === 0 ? "barrel" : "chest", x % 2 === 0 ? {} : { facing: "south" });
      g.set([x, 8, 11], "oak_slab", { type: "top" });
      g.set([x, 9, 11], x % 2 === 0 ? "melon" : "pumpkin");
    }
    g.set([15, 6, 12], "hay_block", { axis: "y" });
    g.set([15, 7, 12], "hay_block", { axis: "y" });
    g.set([15, 6, 13], "barrel");
    g.set([20, 6, 12], "barrel");
    g.set([20, 7, 12], "barrel");
    g.set([20, 6, 13], "crafting_table");
    g.set([18, 12, 12], "lantern", { hanging: "true" });

    // MEDIEVAL KITCHEN (x=15..20, z=15..19)
    g.set([15, 6, 15], "smoker", { facing: "east", lit: "true" });
    g.set([15, 6, 16], "campfire", { lit: "true" });
    g.set([15, 6, 17], "furnace", { facing: "east", lit: "true" });
    g.set([15, 7, 16], "iron_bars");
    g.set([15, 8, 15], "stone_brick_stairs", { facing: "west", half: "top" });
    g.set([15, 8, 16], "stone_brick_stairs", { facing: "west", half: "top" });
    g.set([15, 8, 17], "stone_brick_stairs", { facing: "west", half: "top" });
    g.fill([15, 9, 15], [15, 12, 17], "stone_bricks");
    g.set([16, 6, 15], "water_cauldron", { level: "3" });
    g.set([16, 7, 15], "tripwire_hook", { facing: "south" });
    g.set([18, 6, 16], "stripped_oak_log", { axis: "y" });
    g.set([18, 6, 17], "crafting_table");
    g.set([18, 6, 18], "stripped_oak_log", { axis: "y" });
    g.set([18, 7, 16], "cake");
    g.set([18, 7, 18], "flower_pot");
    g.set([20, 6, 18], "barrel");
    g.set([20, 6, 19], "chest", { facing: "west" });
    g.set([18, 12, 17], "lantern", { hanging: "true" });

    // GRAND STAIRCASE FROM GROUND FLOOR (y=6) TO SECOND FLOOR (y=14)
    for (let s = 0; s < 5; s++) {
      const sx = 20 - s;
      const sy = 6 + s;
      for (let y = 6; y < sy; y++) g.set([sx, y, 24], "stone_bricks");
      g.set([sx, sy, 24], "stone_brick_stairs", { facing: "west", half: "bottom" });
    }
    // Cozy under-stair storage barrel tucked beneath high end
    g.set([17, 6, 24], "barrel");
    g.set([18, 6, 24], "chest", { facing: "north" });
    for (let y = 6; y <= 10; y++) g.set([15, y, 24], "stone_bricks");
    g.set([15, 11, 23], "stone_brick_stairs", { facing: "north", half: "bottom" });
    g.set([15, 10, 23], "stone_bricks");
    g.set([15, 12, 22], "stone_brick_stairs", { facing: "north", half: "bottom" });
    g.set([15, 11, 22], "stone_bricks");
    g.set([15, 13, 21], "stone_brick_stairs", { facing: "north", half: "bottom" });
    g.set([15, 12, 21], "stone_bricks");
    g.carveBox([15, 13, 22], [18, 13, 24]);
    g.set([15, 13, 21], "stone_brick_stairs", { facing: "north", half: "bottom" });
    g.carveBox([15, 11, 24], [18, 12, 24]);
    g.carveBox([15, 12, 23], [15, 15, 23]);
    g.carveBox([15, 13, 22], [15, 15, 22]);
    g.carveBox([15, 14, 21], [15, 16, 21]);
    for (let x = 16; x <= 19; x++) g.set([x, 14, 23], "spruce_fence");
    g.set([16, 14, 22], "spruce_fence");
    g.set([16, 14, 21], "spruce_fence");
    g.set([19, 14, 24], "spruce_fence");
    g.set([19, 15, 23], "lantern", { hanging: "false" });
  });

  // =========================================================================
  // 12. KEEP SECOND FLOOR: THRONE ROOM (x=25..37, z=11..24, y=14..20)
  // =========================================================================
  b.group("keep_upper_throne_room", (g) => {
    for (let x = 25; x <= 37; x++) {
      for (let z = 11; z <= 24; z++) {
        g.set([x, 13, z], (x + z) % 2 === 0 ? "polished_deepslate" : "polished_andesite");
      }
    }

    // Partition Wall at x=24 with Double Royal Entrance Doors at z=17..18
    fillWeathered(g, 24, 14, 11, 24, 20, 24);
    g.carveBox([24, 14, 17], [24, 17, 18]);
    g.set([24, 17, 17], "stone_brick_stairs", { facing: "north", half: "top" });
    g.set([24, 17, 18], "stone_brick_stairs", { facing: "south", half: "top" });
    g.door([24, 14, 17], "dark_oak_door", "east", { hinge: "left", open: true });
    g.door([24, 14, 18], "dark_oak_door", "east", { hinge: "right", open: true });

    // Royal Crimson & Gold Carpet Aisle + Branch South to Royal Balcony
    for (let x = 25; x <= 32; x++) {
      g.set([x, 14, 17], "red_carpet");
      g.set([x, 14, 18], "red_carpet");
      g.set([x, 14, 16], "yellow_carpet");
      g.set([x, 14, 19], "yellow_carpet");
    }
    for (let z = 20; z <= 24; z++) {
      g.set([26, 14, z], "red_carpet");
    }

    // Flanking Colonnade Pillars
    for (const px of [27, 30]) {
      for (const pz of [14, 21]) {
        for (let y = 14; y <= 20; y++) {
          g.set([px, y, pz], y === 14 || y === 20 ? "chiseled_stone_bricks" : "polished_andesite");
        }
        g.set([px, 17, pz === 14 ? 15 : 20], "lantern", { hanging: "false" });
        g.set([px, 16, pz === 14 ? 15 : 20], "stone_brick_wall");
        placeWallBanner(g, px, 19, pz === 14 ? 15 : 20, pz === 14 ? "south" : "north", "red");
      }
    }

    // Raised 2-Tier Royal Dais on East side (x=33..37, z=14..21)
    g.fill([33, 14, 14], [37, 14, 21], "polished_deepslate");
    for (let z = 14; z <= 21; z++) {
      g.set([33, 14, z], "deepslate_brick_stairs", { facing: "east", half: "bottom" });
    }
    g.fill([35, 15, 15], [37, 15, 20], "polished_deepslate");
    for (let z = 15; z <= 20; z++) {
      g.set([35, 15, z], "deepslate_brick_stairs", { facing: "east", half: "bottom" });
    }
    g.set([34, 15, 17], "red_carpet");
    g.set([34, 15, 18], "red_carpet");

    // Ornate Royal Throne (x=36..37, z=17..18, facing West)
    g.set([36, 16, 17], "red_nether_brick_stairs", { facing: "east", half: "bottom" });
    g.set([36, 16, 18], "red_nether_brick_stairs", { facing: "east", half: "bottom" });
    g.set([36, 16, 16], "gold_block");
    g.set([36, 16, 19], "gold_block");
    g.set([36, 17, 16], "lantern", { hanging: "false" });
    g.set([36, 17, 19], "lantern", { hanging: "false" });
    for (let y = 16; y <= 19; y++) {
      g.set([37, y, 17], "red_wool");
      g.set([37, y, 18], "red_wool");
      g.set([37, y, 16], "gold_block");
      g.set([37, y, 19], "gold_block");
    }
    for (let x = 35; x <= 37; x++) {
      for (let z = 16; z <= 19; z++) {
        g.set([x, 20, z], (x === 35 || z === 16 || z === 19) ? "gold_block" : "red_wool");
      }
    }
    placeWallBanner(g, 36, 19, 17, "west", "red");
    placeWallBanner(g, 36, 19, 18, "west", "red");

    for (const bx of [26, 29, 32, 35]) {
      placeWallBanner(g, bx, 18, 11, "south", "red");
      placeWallBanner(g, bx, 18, 24, "north", "red");
    }
    g.set([28, 14, 11], "lectern", { facing: "south" });
    g.set([28, 14, 24], "chest", { facing: "north" });

    placeChandelier(g, 29, 20, 17, 2, 1);
  });

  // =========================================================================
  // 13. KEEP SECOND FLOOR: ROYAL LIBRARY & GALLERY (x=15..23, z=11..24, y=14..20)
  // =========================================================================
  b.group("keep_upper_library", (g) => {
    // Partition between Library (x=15..20, z=11..18) and Gallery Corridor (z=20..24 & x=22..23)
    fillWeathered(g, 15, 14, 19, 21, 20, 19);
    g.carveBox([18, 14, 19], [19, 16, 19]);
    g.door([18, 14, 19], "spruce_door", "south", { hinge: "left", open: false });
    g.door([19, 14, 19], "spruce_door", "south", { hinge: "right", open: false });

    // Library East wall at x=21 (z=11..18) with bookshelves + double doorway into Royal Gallery
    for (let z = 11; z <= 18; z++) {
      for (let y = 14; y <= 20; y++) {
        if (z <= 15 && y <= 18) {
          g.set([21, y, z], y === 15 ? "chiseled_bookshelf" : "bookshelf", y === 15 ? { facing: "west" } : undefined);
        } else {
          g.set([21, y, z], "stone_bricks");
        }
      }
    }
    g.carveBox([21, 14, 16], [21, 16, 17]);
    g.set([21, 17, 16], "stone_brick_stairs", { facing: "north", half: "top" });
    g.set([21, 17, 17], "stone_brick_stairs", { facing: "south", half: "top" });
    g.door([21, 14, 16], "spruce_door", "east", { hinge: "left", open: false });
    g.door([21, 14, 17], "spruce_door", "east", { hinge: "right", open: false });

    // ROYAL LIBRARY (x=15..20, z=11..18)
    for (let x = 15; x <= 20; x++) {
      if (x === 17) continue;
      for (let y = 14; y <= 18; y++) {
        g.set([x, y, 11], y === 16 ? "chiseled_bookshelf" : "bookshelf", y === 16 ? { facing: "south" } : undefined);
      }
      g.set([x, 19, 11], "spruce_stairs", { facing: "north", half: "top" });
    }
    for (let z = 13; z <= 18; z++) {
      if (z === 17) continue;
      for (let y = 14; y <= 18; y++) {
        g.set([15, y, z], y === 15 ? "chiseled_bookshelf" : "bookshelf", y === 15 ? { facing: "east" } : undefined);
      }
      g.set([15, 19, z], "spruce_stairs", { facing: "west", half: "top" });
    }

    // Blue woven rug & Enchanting Centerpiece (x=17..19, z=13..15)
    for (let x = 17; x <= 19; x++) {
      for (let z = 13; z <= 15; z++) {
        g.set([x, 14, z], "blue_carpet");
      }
    }
    g.set([18, 14, 14], "enchanting_table");

    // Scholar's Reading Desk, Lecterns & Alchemist Corner
    g.set([16, 14, 16], "lectern", { facing: "east" });
    g.set([20, 14, 14], "lectern", { facing: "west" });
    g.set([16, 14, 17], "spruce_fence");
    g.set([16, 15, 17], "spruce_slab", { type: "bottom" });
    g.set([17, 14, 17], "spruce_fence");
    g.set([17, 15, 17], "spruce_slab", { type: "bottom" });
    g.set([17, 16, 17], "candle", { candles: "2", lit: "true" });
    placeChair(g, 16, 14, 18, "north", "spruce_stairs");
    placeChair(g, 17, 14, 18, "north", "spruce_stairs");
    g.set([20, 14, 18], "spruce_planks");
    g.set([20, 15, 18], "brewing_stand");
    g.set([20, 14, 12], "barrel");
    g.set([20, 15, 12], "lantern", { hanging: "false" });
    placeChandelier(g, 18, 20, 15, 2, 1);

    // ROYAL GALLERY CORRIDOR (x=15..23, z=20..24 & x=22..23, z=16..24)
    for (let x = 17; x <= 23; x++) g.set([x, 14, 20], "red_carpet");
    for (let z = 16; z <= 23; z++) {
      g.set([22, 14, z], "red_carpet");
      g.set([23, 14, z], "red_carpet");
    }
    g.set([22, 20, 18], "lantern", { hanging: "true" });
    g.set([22, 20, 22], "lantern", { hanging: "true" });

    // Switchback Roof Staircase (x=22..23, z=11..15, y=14..21)
    for (let s = 0; s < 4; s++) {
      const sz = 15 - s;
      const sy = 14 + s;
      for (let y = 14; y < sy; y++) g.set([23, y, sz], "stone_bricks");
      g.set([23, sy, sz], "stone_brick_stairs", { facing: "north", half: "bottom" });
    }
    for (let y = 14; y <= 17; y++) {
      g.set([23, y, 11], "stone_bricks");
      g.set([22, y, 11], "stone_bricks");
    }
    for (let s = 0; s < 4; s++) {
      const sz = 12 + s;
      const sy = 18 + s;
      for (let y = 14; y < sy; y++) g.set([22, y, sz], "stone_bricks");
      g.set([22, sy, sz], "stone_brick_stairs", { facing: "south", half: "bottom" });
    }
    g.carveBox([22, 21, 11], [23, 21, 14]);
    g.carve([23, 21, 15]);
  });

  // =========================================================================
  // 14. KEEP ROOF, BATTLEMENTS, BARTIZAN TURRETS, SYMMETRIC GABLE & ROYAL FLAG
  // =========================================================================
  b.group("keep_roof_and_turrets", (g) => {
    // Keep Perimeter Machicolations (y=20) & Crenellated Battlements (y=22..24)
    for (let x = 13; x <= 39; x++) {
      for (const [z, face] of [[9, "south"], [26, "north"]] as [number, Dir][]) {
        g.set([x, 22, z], "stone_bricks");
        if (x % 2 === 1) {
          g.set([x, 23, z], "stone_bricks");
          g.set([x, 24, z], "stone_brick_slab", { type: "bottom" });
        }
        if (x % 2 === 0) {
          const outZ = z === 9 ? 8 : 27;
          g.set([x, 20, outZ], "stone_brick_stairs", { facing: face, half: "top" });
          g.set([x, 21, outZ], "stone_bricks");
        }
      }
    }
    for (let z = 9; z <= 26; z++) {
      for (const [x, face] of [[13, "east"], [39, "west"]] as [number, Dir][]) {
        g.set([x, 22, z], "stone_bricks");
        if (z % 2 === 1) {
          g.set([x, 23, z], "stone_bricks");
          g.set([x, 24, z], "stone_brick_slab", { type: "bottom" });
        }
        if (z % 2 === 0) {
          const outX = x === 13 ? 12 : 40;
          g.set([outX, 20, z], "stone_brick_stairs", { facing: face, half: "top" });
          g.set([outX, 21, z], "stone_bricks");
        }
      }
    }

    // Four Corner Keep Bartizan Turrets (y=21..32)
    const turrets: [number, number][] = [
      [14, 10],
      [38, 10],
      [14, 25],
      [38, 25],
    ];
    for (const [tcx, tcz] of turrets) {
      for (let y = 21; y <= 26; y++) {
        for (let dx = -2; dx <= 2; dx++) {
          for (let dz = -2; dz <= 2; dz++) {
            if (Math.abs(dx) === 2 && Math.abs(dz) === 2) continue;
            const rim = Math.abs(dx) === 2 || Math.abs(dz) === 2;
            if (y === 21 || rim) {
              g.set([tcx + dx, y, tcz + dz], y === 26 ? "polished_deepslate" : wallStone(tcx + dx, y, tcz + dz));
            } else {
              g.carve([tcx + dx, y, tcz + dz]);
            }
          }
        }
      }
      g.set([tcx + 2, 24, tcz], "stone_brick_wall");
      g.set([tcx - 2, 24, tcz], "stone_brick_wall");
      g.set([tcx, 24, tcz + 2], "stone_brick_wall");
      g.set([tcx, 24, tcz - 2], "stone_brick_wall");
      for (let dx = -2; dx <= 2; dx++) {
        for (let dz = -2; dz <= 2; dz++) {
          if (Math.abs(dx) === 2 && Math.abs(dz) === 2) continue;
          g.set([tcx + dx, 27, tcz + dz], "deepslate_tiles");
        }
      }
      for (let dx = -1; dx <= 1; dx++) {
        for (let dz = -1; dz <= 1; dz++) {
          g.set([tcx + dx, 28, tcz + dz], "deepslate_tiles");
          g.set([tcx + dx, 29, tcz + dz], "deepslate_tiles");
        }
      }
      g.set([tcx, 30, tcz], "deepslate_tiles");
      g.set([tcx, 31, tcz], "deepslate_tile_wall");
      g.set([tcx, 32, tcz], "gold_block");
    }

    // Grand Symmetric Central Keep Pitched Gable Roof (x=18..34, z=12..23, y=22..28)
    // Encloses the roof stairhead cleanly and frames the Keep battlements symmetrically!
    for (let x = 18; x <= 34; x++) {
      for (let layer = 0; layer <= 5; layer++) {
        const y = 22 + layer;
        const zMin = 12 + layer;
        const zMax = 23 - layer;
        if (x === 18 || x === 34) {
          for (let z = zMin + 1; z <= zMax - 1; z++) {
            g.set([x, y, z], wallStone(x, y, z));
          }
        }
        g.set([x, y, zMin], "deepslate_tile_stairs", { facing: "south", half: "bottom" });
        g.set([x, y, zMax], "deepslate_tile_stairs", { facing: "north", half: "bottom" });
        if (layer > 0 && x > 18 && x < 34) {
          g.set([x, y - 1, zMin], "deepslate_tiles");
          g.set([x, y - 1, zMax], "deepslate_tiles");
        }
      }
      g.set([x, 28, 17], "deepslate_tile_slab", { type: "bottom" });
      g.set([x, 28, 18], "deepslate_tile_slab", { type: "bottom" });
    }
    // Gable windows & attic roof access doorway on South eaves (x=22, z=23 -> opens onto South roof walk!)
    g.set([18, 24, 17], "yellow_stained_glass_pane");
    g.set([18, 24, 18], "yellow_stained_glass_pane");
    g.set([34, 24, 17], "yellow_stained_glass_pane");
    g.set([34, 24, 18], "yellow_stained_glass_pane");
    // Dormer exit doorway on South slope at x=22, z=22..23 so stairs from 2nd floor walk right out onto Keep battlements!
    g.carveBox([22, 22, 22], [22, 24, 23]);
    g.set([21, 22, 23], "stone_bricks");
    g.set([21, 23, 23], "stone_bricks");
    g.set([23, 22, 23], "stone_bricks");
    g.set([23, 23, 23], "stone_bricks");
    g.set([21, 24, 23], "deepslate_tile_stairs", { facing: "east", half: "bottom" });
    g.set([23, 24, 23], "deepslate_tile_stairs", { facing: "west", half: "bottom" });
    g.set([22, 24, 23], "deepslate_tile_slab", { type: "bottom" });
    g.door([22, 22, 23], "spruce_door", "south", { hinge: "left", open: false });
    // Keep attic interior lit with lantern
    g.set([22, 22, 18], "spruce_fence");
    g.set([22, 23, 18], "lantern", { hanging: "false" });
    // Safety fence around stair hatch inside attic (x=21..24, z=11..15)
    g.set([21, 22, 14], "spruce_fence");
    g.set([21, 22, 15], "spruce_fence");
    g.set([24, 22, 14], "spruce_fence");
    g.set([24, 22, 15], "spruce_fence");

    // Two Tall Stone Chimneys rising inside the thick East & West Keep outer walls (zero room overlap!)
    // Great Hall Chimney at x=38, z=18 (y=22..27)
    for (let y = 22; y <= 26; y++) g.set([38, y, 18], "stone_bricks");
    g.set([38, 27, 18], "campfire", { lit: "true" });
    g.set([38, 28, 18], "stone_brick_slab", { type: "bottom" });
    // Kitchen Chimney at x=14, z=16 (y=22..27)
    for (let y = 22; y <= 26; y++) g.set([14, y, 16], "stone_bricks");
    g.set([14, 27, 16], "campfire", { lit: "true" });
    g.set([14, 28, 16], "stone_brick_slab", { type: "bottom" });

    // Centered Royal Standard Flagpole at x=26, z=17 (y=28..35) with face-connected billowing flag!
    for (let y = 28; y <= 34; y++) {
      g.set([26, y, 17], y === 28 ? "polished_deepslate" : "spruce_fence");
    }
    g.set([26, 35, 17], "gold_block");
    g.set([27, 34, 17], "red_wool");
    g.set([28, 34, 17], "gold_block");
    g.set([29, 34, 17], "red_wool");
    g.set([29, 34, 18], "red_wool");
    g.set([30, 34, 18], "red_wool");
    g.set([27, 33, 17], "red_wool");
    g.set([28, 33, 17], "red_wool");
    g.set([29, 33, 17], "gold_block");
    g.set([29, 33, 18], "red_wool");
    g.set([30, 33, 18], "red_wool");
    g.set([31, 33, 18], "red_wool");

    // Keep Roof Battlement Lanterns
    for (const [lx, lz] of [[16, 14], [16, 21], [36, 14], [36, 21], [26, 24]] as [number, number][]) {
      g.set([lx, 22, lz], "stone_brick_wall");
      g.set([lx, 23, lz], "lantern", { hanging: "false" });
    }
  });
});
