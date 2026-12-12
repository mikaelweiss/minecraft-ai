import { part } from "/Volumes/The Vault/mcai-bench/repo/src/index.ts";

const PISTON_ROWS: Array<{ z: number; facing: "south" | "north" }> = [
  { z: 0, facing: "south" },
  { z: 2, facing: "south" },
  { z: 4, facing: "south" },
  { z: 6, facing: "south" },
  { z: 8, facing: "south" },
  { z: 10, facing: "south" },
  { z: 12, facing: "south" },
  { z: 15, facing: "north" },
];

const CANE_ROWS = [1, 3, 5, 7, 9, 11, 13, 14];

const LAYER_H = 5;
const LAYERS_PER_HALF = 8; // 8 down + 8 up = 16 layers per 84-block section
const NUM_SECTIONS = 3; // 3 sections = 48 layers = 5,376 sugar cane plants!

function makeFarmLayer(name: string, towerDir: "up" | "down") {
  // towerDir="up": signal travels UP -> observer[facing=down]
  // towerDir="down": signal travels DOWN -> observer[facing=up]
  const obsFacing = towerDir === "up" ? "down" : "up";
  return part(name, (b) => {
    for (const z of CANE_ROWS) {
      for (let dy = 0; dy <= 4; dy++) {
        b.set([0, dy, z], "glass");
      }

      for (let x = 1; x <= 14; x++) {
        b.set([x, 0, z], "hopper", { facing: "east" });
        b.set([x, 1, z], "mud");
        b.set([x, 2, z], "sugar_cane");
        // dy=3 is air for 2nd sugar cane stalk + piston head
        b.set([x, 4, z], "glass");
      }

      if (z === 13) {
        b.set([15, 0, z], "chest", { facing: "west", type: "right" });
      } else if (z === 14) {
        b.set([15, 0, z], "chest", { facing: "west", type: "left" });
      } else {
        b.set([15, 0, z], "chest", { facing: "west", type: "single" });
      }
      for (let dy = 1; dy <= 4; dy++) {
        b.set([15, dy, z], "glass");
      }
    }

    for (const row of PISTON_ROWS) {
      const z = row.z;

      for (let dy = 0; dy <= 4; dy++) {
        b.set([0, dy, z], "observer", { facing: obsFacing });
      }

      for (let x = 1; x <= 14; x++) {
        // Waterlogged mangrove_roots: full 1x1x1 collision cube -> 0 water leak on all 6 faces, hydrates mud!
        b.set([x, 1, z], "mangrove_roots", { waterlogged: "true" });
        b.set([x, 2, z], "smooth_stone");
        b.set([x, 3, z], "piston", { facing: row.facing });
      }

      b.set([1, 4, z], "observer", { facing: "west" });
      for (let x = 2; x <= 14; x++) {
        b.set([x, 4, z], "smooth_stone");
      }

      for (let dy = 0; dy <= 4; dy++) {
        b.set([15, dy, z], "smooth_stone");
      }
    }
  });
}

const layerDown = makeFarmLayer("farm_layer_down", "down");
const layerUp = makeFarmLayer("farm_layer_up", "up");

const powerBus = part("power_bus", (b) => {
  for (const row of PISTON_ROWS) {
    for (let x = 1; x <= 14; x++) {
      b.set([x, 0, row.z], "redstone_wire");
    }
  }
});

// 4-block-tall bi-directional mid-clock:
// dy=0: power_bus for the layer directly below + observer[facing=up] at x=0 piston rows
// dy=1: smooth_stone floor (x=1..15) + observer[facing=up] at x=0 piston rows (watches dy=2 wire, outputs DOWN)
// dy=2: self-starting 33-tick torch+8-repeater clock + x=0 redstone_wire spine (z=0..15)
// dy=3: observer[facing=down] at x=0 piston rows (watches dy=2 wire, outputs UP) + perimeter containment
const midClock = part("mid_clock", (b) => {
  // dy=0: cap lower layer + bus
  for (let z = 0; z <= 15; z++) {
    b.set([0, 0, z], "glass");
    b.set([15, 0, z], "smooth_stone");
  }
  for (const z of CANE_ROWS) {
    for (let x = 1; x <= 14; x++) {
      b.set([x, 0, z], "glass");
    }
  }
  for (const row of PISTON_ROWS) {
    b.set([0, 0, row.z], "observer", { facing: "up" }, { overwrite: true });
    for (let x = 1; x <= 14; x++) {
      b.set([x, 0, row.z], "redstone_wire");
    }
  }

  // dy=1: solid floor under clock (x=1..15) + observer[facing=up] under spine at x=0 piston rows
  b.fill([0, 1, 0], [15, 1, 15], "smooth_stone");
  for (const row of PISTON_ROWS) {
    b.set([0, 1, row.z], "observer", { facing: "up" }, { overwrite: true });
  }

  // dy=2..3: walls on East/North/South edges (skip x=0 for spine/observers)
  b.fill([1, 2, 0], [15, 3, 0], "smooth_stone");
  b.fill([1, 2, 15], [15, 3, 15], "smooth_stone");
  b.fill([15, 2, 0], [15, 3, 15], "smooth_stone");

  // dy=2: redstone spine at x=0, z=0..15
  b.line([0, 2, 0], [0, 2, 15], "redstone_wire");

  // dy=2: Self-starting 33-tick half-period torch + 8-repeater clock (support-first X order!)
  // Stone at (2, 2, 6) placed BEFORE wall torch at (3, 2, 6)
  b.set([2, 2, 4], "redstone_wire");
  b.set([2, 2, 5], "repeater", { facing: "north", delay: "4" });
  b.set([2, 2, 6], "smooth_stone");
  b.set([3, 2, 6], "redstone_wall_torch", { facing: "east" });
  for (let x = 4; x <= 6; x++) {
    b.set([x, 2, 6], "repeater", { facing: "west", delay: "4" });
  }
  b.set([7, 2, 6], "redstone_wire");
  b.set([7, 2, 5], "redstone_wire");
  b.set([7, 2, 4], "redstone_wire");
  for (let x = 3; x <= 6; x++) {
    b.set([x, 2, 4], "repeater", { facing: "east", delay: "4" });
  }

  // Tap off from wall torch at (3, 2, 6) South -> (3, 2, 7) repeater -> (3, 2, 8) -> (2, 2, 8) -> (1, 2, 8) repeater -> (0, 2, 8) spine
  b.set([3, 2, 7], "repeater", { facing: "north", delay: "1" });
  b.set([3, 2, 8], "redstone_wire");
  b.set([2, 2, 8], "redstone_wire");
  b.set([1, 2, 8], "repeater", { facing: "east", delay: "1" });

  // dy=3: start upward observer towers at x=0 piston rows
  for (let z = 0; z <= 15; z++) {
    b.set([0, 3, z], "smooth_stone");
  }
  for (const row of PISTON_ROWS) {
    b.set([0, 3, row.z], "observer", { facing: "down" }, { overwrite: true });
  }
});

// 12-layer bi-directional section: height = 64 blocks (6*5 + 4 + 6*5 = 64)
const section12 = part("section_12", (b) => {
  // Lower 6 layers (y = 0..29), powered by observers going DOWN from midClock at y=30..33
  for (let i = 0; i < LAYERS_PER_HALF; i++) {
    const y = i * LAYER_H;
    b.place(`down_${i}`, layerDown, { at: [0, y, 0] });
    // Power bus for layer i sits at y + 5 (which is layer i+1's dy=0; for i=5 it's inside midClock dy=0!)
    if (i < LAYERS_PER_HALF - 1) {
      b.place(`bus_down_${i}`, powerBus, { at: [0, y + LAYER_H, 0] });
    }
  }

  // Bi-directional mid-clock at y = 30..33
  const clockY = LAYERS_PER_HALF * LAYER_H;
  b.place("clock", midClock, { at: [0, clockY, 0] });

  // Upper 6 layers (y = 34..63), powered by observers going UP from midClock
  const upBaseY = clockY + 4;
  for (let i = 0; i < LAYERS_PER_HALF; i++) {
    const y = upBaseY + i * LAYER_H;
    b.place(`up_${i}`, layerUp, { at: [0, y, 0] });
    if (i < LAYERS_PER_HALF - 1) {
      b.place(`bus_up_${i}`, powerBus, { at: [0, y + LAYER_H, 0] });
    }
  }
});

export default part("sugarcane_chunk_farm", (b) => {
  const SECTION_H = LAYERS_PER_HALF * LAYER_H * 2 + 4; // 64

  for (let s = 0; s < NUM_SECTIONS; s++) {
    const sy = s * SECTION_H;
    b.place(`sec_${s}`, section12, { at: [0, sy, 0] });
    // Top layer of section s (at sy + 59..63) needs its power bus at sy + 64!
    b.place(`sec_bus_${s}`, powerBus, { at: [0, sy + SECTION_H, 0] });
  }

  // Clean cap at topY = NUM_SECTIONS * SECTION_H
  const topY = NUM_SECTIONS * SECTION_H;
  for (let z = 0; z <= 15; z++) {
    b.set([0, topY, z], "glass");
    b.set([15, topY, z], "smooth_stone");
  }
  for (const z of CANE_ROWS) {
    for (let x = 1; x <= 14; x++) {
      b.set([x, topY, z], "glass");
    }
  }
});
