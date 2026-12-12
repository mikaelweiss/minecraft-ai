import { part } from "/Volumes/The Vault/mcai-bench/repo/src/index.ts";

// Swept footprint of the 14-wide 1-block-tall 2-way flying machine (travels z=1..4 to z=11..14)
// Columns x=7 and x=8 are kept clear of sugar cane so growing cane never double-triggers the observers.
function isPlantable(x: number, z: number): boolean {
  if (x < 1 || x > 14 || z < 1 || z > 14) return false;
  if (x === 7 || x === 8) return false; // observer lanes
  if (x === 2 || x === 6) return z >= 1 && z <= 12; // redstone_block(2,1) & stopper glass(6,1) + Half A wing(z=2)
  if (x >= 1 && x <= 5) return z >= 2 && z <= 12; // Half A wing(z=2)
  if (x === 9 || x === 13) return z >= 3 && z <= 14; // Half B wing(z=3) + stopper glass(9,4) & redstone_block(13,4)
  if (x >= 10 && x <= 14) return z >= 3 && z <= 13; // Half B wing(z=3)
  return false;
}

// Compute minimal interior waterlogged slabs so every mud cell has an orthogonal water neighbor
function computeLayout(): { water: Set<string>; cane: Set<string> } {
  const key = (x: number, z: number) => `${x},${z}`;
  const baseWater = new Set<string>();

  // Perimeter walls x=0 and x=15 (waterlogged oak_leaves) and non-plantable interior cells
  // Never put waterlogged slabs in z=1 or z=14 (adjacent to z=0/z=15 return stations); use mud (non-waterloggable) there!
  const isEdgeZ = (z: number) => z === 1 || z === 14;

  for (let x = 0; x <= 15; x++) {
    for (let z = 0; z <= 15; z++) {
      const isCorner = (x === 0 || x === 15) && (z === 0 || z === 15);
      if (isCorner) continue;
      if (z === 0 || z === 15) continue;
      if (x === 0 || x === 15) {
        baseWater.add(key(x, z));
      } else if (!isPlantable(x, z) && !isEdgeZ(z)) {
        baseWater.add(key(x, z));
      }
    }
  }
  // Waterlogged oak_leaves at (7,1) and (8,14) hydrate (6,1) and (9,14) without leaking any water
  baseWater.add(key(7, 1));
  baseWater.add(key(8, 14));

  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];

  let bestWater = new Set<string>();
  let bestCaneCount = -1;

  for (let offset = 0; offset < 5; offset++) {
    const w = new Set<string>(baseWater);
    const hyd = (x: number, z: number) =>
      dirs.some(([dx, dz]) => w.has(key(x + dx, z + dz)));

    for (let x = 2; x <= 13; x++) {
      for (let z = 2; z <= 13; z++) {
        if (!isPlantable(x, z)) continue;
        if ((x + 2 * z) % 5 === offset) {
          const useful = dirs.some(([dx, dz]) => {
            const nx = x + dx;
            const nz = z + dz;
            return isPlantable(nx, nz) && !hyd(nx, nz);
          });
          if (useful) w.add(key(x, z));
        }
      }
    }

    while (true) {
      const unhyd: [number, number][] = [];
      for (let x = 1; x <= 14; x++) {
        for (let z = 1; z <= 14; z++) {
          if (isPlantable(x, z) && !w.has(key(x, z)) && !hyd(x, z)) {
            unhyd.push([x, z]);
          }
        }
      }
      if (unhyd.length === 0) break;

      let bestPos: [number, number] | null = null;
      let bestScore = -1;
      for (let x = 1; x <= 14; x++) {
        for (let z = 2; z <= 13; z++) {
          if (!isPlantable(x, z) || w.has(key(x, z))) continue;
          let score = 0;
          for (const [dx, dz] of dirs) {
            const nx = x + dx;
            const nz = z + dz;
            if (isPlantable(nx, nz) && !w.has(key(nx, nz)) && !hyd(nx, nz)) {
              score++;
            }
          }
          if (score > bestScore) {
            bestScore = score;
            bestPos = [x, z];
          }
        }
      }
      if (!bestPos || bestScore <= 0) {
        break;
      }
      w.add(key(bestPos[0], bestPos[1]));
    }

    let caneCount = 0;
    for (let x = 1; x <= 14; x++) {
      for (let z = 1; z <= 14; z++) {
        if (isPlantable(x, z) && !w.has(key(x, z)) && hyd(x, z)) caneCount++;
      }
    }
    if (caneCount > bestCaneCount) {
      bestCaneCount = caneCount;
      bestWater = w;
    }
  }

  const bestHyd = (x: number, z: number) =>
    dirs.some(([dx, dz]) => bestWater.has(key(x + dx, z + dz)));

  const cane = new Set<string>();
  for (let x = 1; x <= 14; x++) {
    for (let z = 1; z <= 14; z++) {
      if (isPlantable(x, z) && !bestWater.has(key(x, z)) && bestHyd(x, z)) {
        cane.add(key(x, z));
      }
    }
  }

  return { water: bestWater, cane };
}

const { water, cane } = computeLayout();
const key = (x: number, z: number) => `${x},${z}`;

function buildFarmLayer(isTopLayer: boolean) {
  return part(isTopLayer ? "farm_layer_top" : "farm_layer", (b) => {
    // === Y = 0: Collection Floor (Hoppers + Outward-Facing Double Chests on x=0 and x=15) ===
    b.fill([0, 0, 0], [15, 0, 0], "smooth_stone");
    b.fill([0, 0, 15], [15, 0, 15], "smooth_stone");

    for (let z = 1; z <= 14; z++) {
      // Facing outward so chests never face into a solid wall
      const pairOdd = z % 2 === 1;
      b.set([0, 0, z], "chest", { facing: "west", type: pairOdd ? "right" : "left" });
      b.set([15, 0, z], "chest", { facing: "east", type: pairOdd ? "left" : "right" });

      for (let x = 1; x <= 7; x++) {
        b.set([x, 0, z], "hopper", { facing: "west" });
      }
      for (let x = 8; x <= 14; x++) {
        b.set([x, 0, z], "hopper", { facing: "east" });
      }
    }

    // === Y = 1: Planting Bed + Self-Starting Unstallable 2-Hopper Return Clocks in z=0 and z=15 ===
    b.fill([0, 1, 0], [15, 1, 0], "smooth_stone");
    b.fill([0, 1, 15], [15, 1, 15], "smooth_stone");

    for (let z = 1; z <= 14; z++) {
      b.set([0, 1, z], "oak_leaves", { persistent: "true", waterlogged: "true" });
      b.set([15, 1, z], "oak_leaves", { persistent: "true", waterlogged: "true" });
    }

    for (let x = 1; x <= 14; x++) {
      for (let z = 1; z <= 14; z++) {
        if (cane.has(key(x, z))) {
          b.set([x, 1, z], "mud");
        } else if (water.has(key(x, z))) {
          if (z === 1 || z === 14) {
            b.set([x, 1, z], "oak_leaves", { persistent: "true", waterlogged: "true" });
          } else {
            b.set([x, 1, z], "smooth_stone_slab", { type: "bottom", waterlogged: "true" });
          }
        } else {
          // Non-waterloggable mud (height 0.875) so water never spreads and hoppers still collect through it
          b.set([x, 1, z], "mud");
        }
      }
    }

    // North Return Clock at y=1, z=0: 2-hopper clock (16gt) -> copper_bulb divider (16gt ON / 16gt OFF = 32gt period)
    b.set([7, 1, 0], "smooth_stone", undefined, { overwrite: true });
    b.set([8, 1, 0], "comparator", { facing: "east", mode: "compare" }, { overwrite: true });
    b.set([9, 1, 0], "copper_bulb", undefined, { overwrite: true });
    b.set([10, 1, 0], "comparator", { facing: "east", mode: "compare" }, { overwrite: true });
    b.set(
      [11, 1, 0],
      "hopper",
      { facing: "east" },
      { overwrite: true, nbt: { Items: [{ id: "minecraft:stone", count: 1, Slot: 0 }] } }
    );
    b.set([12, 1, 0], "hopper", { facing: "west" }, { overwrite: true });

    // South Return Clock at y=1, z=15: 2-hopper clock (16gt) -> copper_bulb divider (16gt ON / 16gt OFF = 32gt period)
    b.set([8, 1, 15], "smooth_stone", undefined, { overwrite: true });
    b.set([7, 1, 15], "comparator", { facing: "west", mode: "compare" }, { overwrite: true });
    b.set([6, 1, 15], "copper_bulb", undefined, { overwrite: true });
    b.set([5, 1, 15], "comparator", { facing: "west", mode: "compare" }, { overwrite: true });
    b.set(
      [4, 1, 15],
      "hopper",
      { facing: "west" },
      { overwrite: true, nbt: { Items: [{ id: "minecraft:stone", count: 1, Slot: 0 }] } }
    );
    b.set([3, 1, 15], "hopper", { facing: "east" }, { overwrite: true });

    // === Y = 2: Sugar Cane Base + Solid Perimeter Walls ===
    b.fill([0, 2, 0], [15, 2, 0], "smooth_stone");
    b.fill([0, 2, 15], [15, 2, 15], "smooth_stone");
    b.fill([0, 2, 1], [0, 2, 14], "glass");
    b.fill([15, 2, 1], [15, 2, 14], "glass");

    // Torches inside z=0 and z=15 walls at y=2 driving the solid redstone_lamps at y=3
    b.set([7, 2, 0], "redstone_torch", undefined, { overwrite: true });
    b.set([8, 2, 15], "redstone_torch", undefined, { overwrite: true });

    for (let x = 1; x <= 14; x++) {
      for (let z = 1; z <= 14; z++) {
        if (cane.has(key(x, z))) {
          b.set([x, 2, z], "sugar_cane");
        }
      }
    }

    // === Y = 3: 100% Solid Containment Walls + Flying Machine ===
    const sideWall = isTopLayer ? "stone_brick_wall" : "white_glazed_terracotta";
    b.fill([0, 3, 1], [0, 3, 14], sideWall);
    b.fill([15, 3, 1], [15, 3, 14], sideWall);

    // North wall (z=0): 100% solid full blocks!
    const endWall = isTopLayer ? "stone_brick_wall" : "white_glazed_terracotta";
    b.fill([0, 3, 0], [15, 3, 0], endWall);
    b.set([6, 3, 0], "obsidian", undefined, { overwrite: true });
    b.set([7, 3, 0], "redstone_lamp", { lit: "true" }, { overwrite: true });

    // South wall (z=15): 100% solid full blocks!
    b.fill([0, 3, 15], [15, 3, 15], endWall);
    b.set([9, 3, 15], "obsidian", undefined, { overwrite: true });
    b.set([8, 3, 15], "redstone_lamp", { lit: "true" }, { overwrite: true });

    // 14-wide 1-block-tall 2-way Flying Machine (docked at z = 1..4)
    // Half A (11 blocks <= 12): glass(1,2), slime(2..7,2), SP_S(8,2), glass(2,1), glass(6,1), Obs_A(7,1)
    b.set([2, 3, 1], "glass");
    b.set([6, 3, 1], "glass");
    b.set([7, 3, 1], "observer", { facing: "north" });
    b.set([1, 3, 2], "glass");
    for (let x = 2; x <= 7; x++) {
      b.set([x, 3, 2], "slime_block");
    }
    b.set([8, 3, 2], "sticky_piston", { facing: "south" });

    // Half B (11 blocks <= 12): SP_N(7,3), slime(8..13,3), glass(14,3), Obs_B(8,4), glass(9,4), glass(13,4)
    b.set([7, 3, 3], "sticky_piston", { facing: "north" });
    for (let x = 8; x <= 13; x++) {
      b.set([x, 3, 3], "slime_block");
    }
    b.set([14, 3, 3], "glass");
    b.set([8, 3, 4], "observer", { facing: "south" });
    b.set([9, 3, 4], "glass");
    b.set([13, 3, 4], "glass");
  });
}

const stdLayer = buildFarmLayer(false);
const topLayer = buildFarmLayer(true);

export default part("sugarcane_cube_16", (b) => {
  b.place("layer", stdLayer, {
    at: [0, 0, 0],
    repeat: { count: 3, step: [0, 4, 0] },
  });
  b.place("layer_top", topLayer, {
    at: [0, 12, 0],
  });
});
