import { part } from "/Volumes/The Vault/mcai-bench/repo/src/index.ts";

const CANE_COLS_LOWER = [1, 3, 5, 7, 8, 10, 12, 14] as const;
const RAIL_COLS_LOWER: ReadonlyArray<{
  x: number;
  pistonFacing: "east" | "west";
  waterlogged: boolean;
}> = [
  { x: 0, pistonFacing: "east", waterlogged: false },
  { x: 2, pistonFacing: "east", waterlogged: true },
  { x: 4, pistonFacing: "east", waterlogged: true },
  { x: 6, pistonFacing: "east", waterlogged: true },
  { x: 9, pistonFacing: "west", waterlogged: true },
  { x: 11, pistonFacing: "west", waterlogged: true },
  { x: 13, pistonFacing: "west", waterlogged: true },
  { x: 15, pistonFacing: "west", waterlogged: false },
];

const CANE_COLS_TOP = [1, 3, 6, 8, 11, 13] as const;
const WATER_COLS_TOP = [2, 7, 12] as const;
const RAIL_COLS_TOP: ReadonlyArray<{
  x: number;
  pistonFacing: "east" | "west";
}> = [
  { x: 0, pistonFacing: "east" },
  { x: 4, pistonFacing: "west" },
  { x: 5, pistonFacing: "east" },
  { x: 9, pistonFacing: "west" },
  { x: 10, pistonFacing: "east" },
  { x: 14, pistonFacing: "west" },
];

function isClockFootprint(layer: number, x: number, z: number): boolean {
  return layer === 0 && (x === 8 || x === 9) && z >= 1 && z <= 6;
}

export default part("ultra_dense_sugarcane_16cube", (b) => {
  // Lower 3 layers: y = 0..3, 4..7, 8..11 (8 cane rows x 13 long each, minus 6 plants for Layer 0 clock)
  for (let layer = 0; layer < 3; layer++) {
    const baseY = layer * 4;
    b.group(`layer_${layer}`, (g) => {
      // North (z=0) and South (z=15) outer perimeter walls + storage chests at baseY
      for (let x = 0; x <= 15; x++) {
        const isCaneCol = (CANE_COLS_LOWER as readonly number[]).includes(x);
        const isLayer0ClockCane = layer === 0 && x === 8;

        // z = 0 wall
        if (isCaneCol && !isLayer0ClockCane) {
          const chestType =
            x === 7 && layer !== 0
              ? "right"
              : x === 8 && layer !== 0
                ? "left"
                : "single";
          g.set([x, baseY, 0], "chest", { facing: "north", type: chestType });
        } else {
          g.set([x, baseY, 0], "smooth_stone");
        }
        g.set([x, baseY + 1, 0], "glass");
        g.set([x, baseY + 2, 0], "glass");
        g.set([x, baseY + 3, 0], "glass");

        // z = 15 wall
        if (isCaneCol) {
          const chestType = x === 7 ? "left" : x === 8 ? "right" : "single";
          g.set([x, baseY, 15], "chest", { facing: "south", type: chestType });
        } else {
          g.set([x, baseY, 15], "smooth_stone");
        }
        g.set([x, baseY + 1, 15], "glass");
        g.set([x, baseY + 2, 15], "glass");
        g.set([x, baseY + 3, 15], "glass");
      }

      // Cane columns (hopper + mud + sugar cane) for z=1..6 and z=8..14
      for (const x of CANE_COLS_LOWER) {
        for (let z = 1; z <= 14; z++) {
          if (z === 7 || isClockFootprint(layer, x, z)) continue;
          const hopperFacing = z < 7 ? "north" : "south";
          g.set([x, baseY, z], "hopper", { facing: hopperFacing });
          g.set([x, baseY + 1, z], "mud");
          g.set([x, baseY + 2, z], "sugar_cane");
        }
      }

      // Rail + Observer + Piston columns for z=1..6 and z=8..14
      for (const col of RAIL_COLS_LOWER) {
        for (let z = 1; z <= 14; z++) {
          if (z === 7 || isClockFootprint(layer, col.x, z)) continue;
          g.set([col.x, baseY, z], "smooth_stone");
          // x=9 starts unpowered (driven by lit=false intermediate torch / off target); other rails start powered
          g.set([col.x, baseY + 1, z], "powered_rail", {
            shape: "north_south",
            powered: col.x === 9 ? "false" : "true",
            waterlogged: col.waterlogged ? "true" : "false",
          });
          g.set([col.x, baseY + 2, z], "observer", { facing: "down" });
          g.set([col.x, baseY + 3, z], "piston", { facing: col.pistonFacing });
        }
      }

      // Central East-West trigger bus at z = 7
      for (let x = 0; x <= 15; x++) {
        if (x === 9) continue; // Vertical torch tower column handled below
        const isCaneCol = (CANE_COLS_LOWER as readonly number[]).includes(x);
        if (isCaneCol) {
          g.set([x, baseY, 7], "hopper", { facing: "south" });
          g.set([x, baseY + 1, 7], "hopper", { facing: "down" });
        } else {
          g.set([x, baseY, 7], "smooth_stone");
          g.set([x, baseY + 1, 7], "smooth_stone");
        }
        const wirePower = String(16 - Math.abs(x - 9));
        g.set([x, baseY + 2, 7], "redstone_wire", {
          east: x < 15 ? "side" : "none",
          west: x > 0 ? "side" : "none",
          north: "none",
          south: "none",
          power: wirePower,
        });
        g.set([x, baseY + 3, 7], "smooth_stone");
      }
    });
  }

  // Top layer (Layer 3, y = 12..15): 6 cane rows pushing into shared top-rim hoppers so zero items land on pistons
  b.group("layer_3_top", (g) => {
    const baseY = 12;

    // North (z=0) and South (z=15) walls with chests at y=12 and rim catch-hoppers at y=15
    for (let x = 0; x <= 15; x++) {
      const hasNorthDrain =
        (CANE_COLS_TOP as readonly number[]).includes(x) ||
        (WATER_COLS_TOP as readonly number[]).includes(x);

      if (hasNorthDrain) {
        const chestType =
          x === 1 || x === 6 || x === 11
            ? "right"
            : x === 2 || x === 7 || x === 12
              ? "left"
              : "single";
        g.set([x, baseY, 0], "chest", { facing: "north", type: chestType });
        const southType =
          x === 1 || x === 6 || x === 11
            ? "left"
            : x === 2 || x === 7 || x === 12
              ? "right"
              : "single";
        g.set([x, baseY, 15], "chest", { facing: "south", type: southType });
      } else {
        g.set([x, baseY, 0], "smooth_stone");
        if (x === 15) {
          g.set([15, baseY, 15], "chest", { facing: "south", type: "single" });
        } else {
          g.set([x, baseY, 15], "smooth_stone");
        }
      }

      g.set([x, baseY + 1, 0], "glass");
      g.set([x, baseY + 2, 0], "glass");
      g.set([x, baseY + 3, 0], "hopper", {
        facing: x < 15 ? "east" : "south",
      });

      if (x === 15) {
        // SE corner vertical drain from y=15 rim hoppers into (15, 12, 15) chest
        g.set([15, baseY + 1, 15], "hopper", { facing: "down" });
        g.set([15, baseY + 2, 15], "hopper", { facing: "down" });
        g.set([15, baseY + 3, 15], "hopper", { facing: "down" });
      } else {
        g.set([x, baseY + 1, 15], "glass");
        g.set([x, baseY + 2, 15], "glass");
        g.set([x, baseY + 3, 15], "hopper", { facing: "east" });
      }
    }

    // East outer wall x=15 (y=12..14 solid, y=15 rim catch-hopper draining south into SE corner)
    for (let z = 1; z <= 14; z++) {
      if (z === 7) continue;
      g.set([15, baseY, z], "smooth_stone");
      g.set([15, baseY + 1, z], "glass");
      g.set([15, baseY + 2, z], "glass");
      g.set([15, baseY + 3, z], "hopper", { facing: "south" });
    }

    // Cane columns (x = 1, 3, 6, 8, 11, 13)
    for (const x of CANE_COLS_TOP) {
      for (let z = 1; z <= 14; z++) {
        if (z === 7) continue;
        const hopperFacing = z < 7 ? "north" : "south";
        g.set([x, baseY, z], "hopper", { facing: hopperFacing });
        g.set([x, baseY + 1, z], "mud");
        g.set([x, baseY + 2, z], "sugar_cane");
      }
    }

    // Water + Top Catch-Hopper columns (x = 2, 7, 12)
    for (const x of WATER_COLS_TOP) {
      for (let z = 1; z <= 14; z++) {
        if (z === 7) continue;
        const hopperFacing = z < 7 ? "north" : "south";
        g.set([x, baseY, z], "hopper", { facing: hopperFacing });
        g.set([x, baseY + 1, z], "water");
        g.set([x, baseY + 3, z], "hopper", { facing: hopperFacing });
      }
    }

    // Dry Rail + Observer + Piston columns (x = 0, 4, 5, 9, 10, 14)
    for (const col of RAIL_COLS_TOP) {
      for (let z = 1; z <= 14; z++) {
        if (z === 7) continue;
        g.set([col.x, baseY, z], "smooth_stone");
        g.set([col.x, baseY + 1, z], "powered_rail", {
          shape: "north_south",
          powered: col.x === 9 ? "false" : "true",
          waterlogged: "false",
        });
        g.set([col.x, baseY + 2, z], "observer", { facing: "down" });
        g.set([col.x, baseY + 3, z], "piston", { facing: col.pistonFacing });
      }
    }

    // Central East-West trigger bus at z = 7 on Layer 3
    for (let x = 0; x <= 15; x++) {
      if (x === 9) continue; // Torch tower
      const isCatchCol =
        (CANE_COLS_TOP as readonly number[]).includes(x) ||
        (WATER_COLS_TOP as readonly number[]).includes(x);
      if (isCatchCol) {
        g.set([x, baseY, 7], "hopper", { facing: "south" });
        g.set([x, baseY + 1, 7], "hopper", { facing: "down" });
      } else {
        g.set([x, baseY, 7], "smooth_stone");
        g.set([x, baseY + 1, 7], "smooth_stone");
      }
      const wirePower = String(16 - Math.abs(x - 9));
      g.set([x, baseY + 2, 7], "redstone_wire", {
        east: x < 15 ? "side" : "none",
        west: x > 0 ? "side" : "none",
        north: "none",
        south: "none",
        power: wirePower,
      });
      g.set([x, baseY + 3, 7], "hopper", {
        facing: x < 15 ? "east" : "south",
      });
    }
  });

  // Self-starting Etho Hopper Clock on Layer 0 (x = 8..9, z = 1..6, y = 0..3)
  b.group("etho_clock", (g) => {
    for (let x = 8; x <= 9; x++) {
      for (let z = 1; z <= 6; z++) {
        g.set([x, 0, z], "smooth_stone");
      }
    }

    // Target block at (9, 1, 0) straightens (9, 1, 1) wire north-south so it never locks (10, 0, 1)
    g.set([9, 1, 0], "target", undefined, { overwrite: true });

    // x = 8: solid blocks, comparators, facing hoppers
    g.set([8, 1, 1], "smooth_stone");
    g.set([8, 1, 2], "comparator", { facing: "south", mode: "compare" });
    g.set(
      [8, 1, 3],
      "hopper",
      { facing: "south" },
      {
        nbt: {
          id: "minecraft:hopper",
          Items: [{ Slot: 0, id: "minecraft:stone", count: 5 }],
        },
      },
    );
    g.set([8, 1, 4], "hopper", { facing: "north" });
    g.set([8, 1, 5], "comparator", { facing: "north", mode: "compare" });
    g.set([8, 1, 6], "smooth_stone");

    // x = 9: wires, sticky pistons, sliding redstone block
    g.set([9, 1, 1], "redstone_wire", {
      north: "side",
      south: "side",
      east: "none",
      west: "none",
    });
    g.set([9, 1, 2], "sticky_piston", { facing: "south" });
    // (9, 1, 3) is air for redstone_block travel
    g.set([9, 1, 4], "redstone_block");
    g.set([9, 1, 5], "sticky_piston", { facing: "north" });
    g.set([9, 1, 6], "redstone_wire", {
      north: "side",
      south: "side",
      east: "none",
      west: "none",
    });

    // Seal clock room at y = 2..3 with glass so zero items from x=7 or x=10 enter the clock
    for (let x = 8; x <= 9; x++) {
      for (let z = 1; z <= 6; z++) {
        g.set([x, 2, z], "glass");
        g.set([x, 3, z], "glass");
      }
    }
  });

  // Vertical Redstone Torch Tower at (x = 9, z = 7) with physically consistent initial lit states
  b.group("torch_tower", (g) => {
    g.set([9, 0, 7], "smooth_stone");
    // Target block at (9, 1, 7) straightens (9, 1, 6) wire north-south so it never locks (10, 0, 6)
    g.set([9, 1, 7], "target");
    g.set([9, 2, 7], "redstone_torch", { lit: "true" }); // Powers Layer 0 wire (y=2)
    g.set([9, 3, 7], "smooth_stone");
    g.set([9, 4, 7], "redstone_torch", { lit: "false" });
    g.set([9, 5, 7], "smooth_stone");
    g.set([9, 6, 7], "redstone_torch", { lit: "true" }); // Powers Layer 1 wire (y=6)
    g.set([9, 7, 7], "smooth_stone");
    g.set([9, 8, 7], "redstone_torch", { lit: "false" });
    g.set([9, 9, 7], "smooth_stone");
    g.set([9, 10, 7], "redstone_torch", { lit: "true" }); // Powers Layer 2 wire (y=10)
    g.set([9, 11, 7], "smooth_stone");
    g.set([9, 12, 7], "redstone_torch", { lit: "false" });
    g.set([9, 13, 7], "smooth_stone");
    g.set([9, 14, 7], "redstone_torch", { lit: "true" }); // Powers Layer 3 wire (y=14)
    g.set([9, 15, 7], "hopper", { facing: "east" });
  });
});
