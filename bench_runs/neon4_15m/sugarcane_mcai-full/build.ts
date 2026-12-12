import { part } from "/Volumes/The Vault/mcai-bench/repo/src/index.ts";

const CANE_Z = [1, 3, 5, 7, 8, 10, 12, 14] as const;
const SOUTH_PISTON_Z = [0, 2, 4, 6] as const;
const NORTH_PISTON_Z = [9, 11, 13, 15] as const;
const ALL_RAIL_Z = [...SOUTH_PISTON_Z, ...NORTH_PISTON_Z] as const;
const RAIL_Z_SET = new Set<number>(ALL_RAIL_Z);

function buildHorizontalTriggerRow(b: Parameters<Parameters<typeof part>[1]>[0], y: number) {
  for (const x of [0, 15]) {
    b.set([x, y, 0], "observer", { facing: "south" });
    b.set([x, y, 1], "observer", { facing: "down" });
    for (let z = 2; z <= 15; z++) {
      b.set([x, y, z], "observer", { facing: "north" });
    }
  }
}

const farmLayer = part("farm_layer", (b) => {
  // dy = 0: hoppers under mud, solid stone under rails, solid observer/stone walls on x=0 and x=15
  for (const x of [0, 15]) {
    for (let z = 0; z <= 15; z++) {
      if (z === 1 || RAIL_Z_SET.has(z)) {
        b.set([x, 0, z], "observer", { facing: "down" });
      } else {
        b.set([x, 0, z], "stone");
      }
    }
  }

  for (const z of CANE_Z) {
    const centerFacing = z <= 7 ? "north" : "south";
    for (let x = 1; x <= 6; x++) {
      b.set([x, 0, z], "hopper", { facing: "east" });
    }
    b.set([7, 0, z], "hopper", { facing: centerFacing });
    for (let x = 8; x <= 14; x++) {
      b.set([x, 0, z], "hopper", { facing: "west" });
    }
  }

  for (const z of ALL_RAIL_Z) {
    for (let x = 1; x <= 14; x++) {
      b.set([x, 0, z], "stone");
    }
  }

  // dy = 1: mud on cane rows, waterlogged/dry rails on rail rows, stone powering rails on x=0/15, vertical observer spine at z=1
  for (const x of [0, 15]) {
    for (let z = 0; z <= 15; z++) {
      if (z === 1) {
        b.set([x, 1, z], "observer", { facing: "down" });
      } else if (RAIL_Z_SET.has(z)) {
        b.set([x, 1, z], "stone");
      } else {
        b.set([x, 1, z], "tinted_glass");
      }
    }
  }

  for (const z of CANE_Z) {
    for (let x = 1; x <= 14; x++) {
      b.set([x, 1, z], "mud");
    }
  }

  for (const z of ALL_RAIL_Z) {
    const waterlogged = z !== 0 && z !== 15 ? "true" : "false";
    for (let x = 1; x <= 7; x++) {
      b.set([x, 1, z], "powered_rail", {
        shape: "east_west",
        waterlogged,
      });
    }
    for (let x = 8; x <= 14; x++) {
      b.set([x, 1, z], "activator_rail", {
        shape: "east_west",
        waterlogged,
      });
    }
  }

  // dy = 2: sugar cane height 1, observers watching rails below, vertical spine at z=1, tinted_glass walls
  for (const x of [0, 15]) {
    for (let z = 0; z <= 15; z++) {
      if (z === 1) {
        b.set([x, 2, z], "observer", { facing: "down" });
      } else {
        b.set([x, 2, z], "tinted_glass");
      }
    }
  }

  for (const z of CANE_Z) {
    for (let x = 1; x <= 14; x++) {
      b.set([x, 2, z], "sugar_cane");
    }
  }

  for (const z of ALL_RAIL_Z) {
    for (let x = 1; x <= 14; x++) {
      b.set([x, 2, z], "observer", { facing: "down" });
    }
  }

  // dy = 3: air for cane height 2, pistons facing cane, horizontal observer chain on x=0 and x=15
  buildHorizontalTriggerRow(b, 3);

  for (const z of SOUTH_PISTON_Z) {
    for (let x = 1; x <= 14; x++) {
      b.set([x, 3, z], "piston", { facing: "south" });
    }
  }

  for (const z of NORTH_PISTON_Z) {
    for (let x = 1; x <= 14; x++) {
      b.set([x, 3, z], "piston", { facing: "north" });
    }
  }
});

// Self-starting 8-hopper ring + copper_bulb T-flip-flop: exactly ONE 2gt observer pulse every 64gt (3.2s)
const clockBase = part("clock_base", (b) => {
  b.fill([0, 0, 0], [15, 0, 15], "stone");
  // Non-conductive full cubes isolate this segment's clock wire from the previous segment's vertical observer spine
  b.set([0, 0, 1], "glowstone", undefined, { overwrite: true });
  b.set([15, 0, 1], "glowstone", undefined, { overwrite: true });

  // 8-hopper ring at y=1, x=5..8, z=4..5
  b.set([5, 1, 4], "hopper", { facing: "east" }, {
    nbt: { Items: [{ Slot: 0, id: "minecraft:stone", count: 1 }] },
  });
  b.set([6, 1, 4], "hopper", { facing: "east" });
  b.set([7, 1, 4], "hopper", { facing: "east" });
  b.set([8, 1, 4], "hopper", { facing: "south" });
  b.set([8, 1, 5], "hopper", { facing: "west" });
  b.set([7, 1, 5], "hopper", { facing: "west" });
  b.set([6, 1, 5], "hopper", { facing: "west" });
  b.set([5, 1, 5], "hopper", { facing: "north" });

  // Comparator reads [6,1,4] -> toggles copper_bulb [6,1,2] on rising edge only -> comparator [6,1,1] reads bulb -> [6,1,0] wire
  b.set([6, 1, 3], "comparator", { facing: "south", mode: "compare" });
  b.set([6, 1, 2], "copper_bulb");
  b.set([6, 1, 1], "comparator", { facing: "south", mode: "compare" });
  b.set([6, 1, 0], "redstone_wire");

  b.set([5, 1, 0], "repeater", { facing: "east", delay: "1" });
  for (let x = 4; x >= 0; x--) {
    b.set([x, 1, 0], "redstone_wire");
  }
  b.set([0, 1, 1], "redstone_wire");

  b.set([7, 1, 0], "repeater", { facing: "west", delay: "1" });
  for (let x = 8; x <= 15; x++) {
    b.set([x, 1, 0], "redstone_wire");
  }
  b.set([15, 1, 1], "redstone_wire");

  // y=2: horizontal observer trigger row feeding the segment's first farm layer
  buildHorizontalTriggerRow(b, 2);
});

const LAYERS_PER_SEGMENT = 15;
const SEGMENTS = 4; // 60 layers = 6,720 sugar cane plants, total height = 253 blocks

const farmSegment = part("farm_segment", (b) => {
  b.place("clock", clockBase, { at: [0, 0, 0] });
  b.place("layers", farmLayer, {
    at: [0, 3, 0],
    repeat: { count: LAYERS_PER_SEGMENT, step: [0, 4, 0] },
  });
});

export default part("sugarcane_farm", (b) => {
  const segHeight = 3 + LAYERS_PER_SEGMENT * 4;
  b.place("seg", farmSegment, {
    at: [0, 0, 0],
    repeat: { count: SEGMENTS, step: [0, segHeight, 0] },
  });
  const topY = SEGMENTS * segHeight;
  b.fill([0, topY, 0], [15, topY, 15], "tinted_glass");
});
