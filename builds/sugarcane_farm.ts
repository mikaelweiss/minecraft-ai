import { part } from "../src/index";

// One-chunk sugar cane farm (Java). Fill one 16x16 chunk, x and z from 0 to 15.
// y=3 is the soil row: cane grows at y=4..6 and the flying machines cut it at y=6.
// Hopper minecarts loop under the soil and collect through it. Hoppers under the
// north return row unload them into the chests at y=0.

const SOIL_Y = 3;
const CUT_Y = 6;
const FIRST_ROW = 4;
const LAST_ROW = 14;
const WATER_COLUMNS = [3, 6, 9, 12];
const CANE_COLUMNS = [1, 2, 4, 5, 7, 8, 10, 11, 13, 14];

// Both pistons are sticky. A sticky piston that pushes on a 2-tick observer pulse
// drops the block instead of pulling it back, so the same engine runs either way:
// whichever piston fires first sets the direction.
// The front unit and its blade row are honey: a piston-moved slime block launches the
// cane it knocks loose out of the farm, and honey never sticks to the slime rear unit.
// Local layout: x=0 is the engine column, z=0 is the north end, y=0 the lower row.
const flyingMachine = (name: string, lateral: Record<number, "honey" | "blade">) =>
  part(name, (b) => {
    b.set([0, 0, 0], "observer", { facing: "north" });
    b.set([0, 0, 1], "sticky_piston", { facing: "south" });
    b.set([0, 0, 2], "honey_block");
    b.set([0, 0, 3], "honey_block");
    b.set([0, 1, 0], "slime_block");
    b.set([0, 1, 1], "slime_block");
    b.set([0, 1, 2], "sticky_piston", { facing: "north" });
    b.set([0, 1, 3], "observer", { facing: "south" });
    for (const [dx, kind] of Object.entries(lateral)) {
      b.set([Number(dx), 0, 3], kind === "honey" ? "honey_block" : "smooth_stone");
    }
  });

// Engine A rides over water column 3 and cuts cane columns 1, 2, 4, 5, 7.
const machineA = flyingMachine("machine_a", { [-2]: "blade", [-1]: "honey", 1: "honey", 2: "honey", 3: "honey", 4: "blade" });
// Engine B rides over water column 12 and cuts cane columns 8, 10, 11, 13, 14.
const machineB = flyingMachine("machine_b", { [-4]: "blade", [-3]: "honey", [-2]: "honey", [-1]: "honey", 1: "honey", 2: "blade" });

// North station. Local x=0 is the engine column, z=1 is where the parked rear observer sits.
// The side observer sees the machine park and, after three repeaters, powers the
// note block in front of the machine's observer, which starts the trip south.
// Nothing here faces the machine's own observer, so the two can never form a clock.
const northStation = (name: string, withButton: boolean) => part(name, (b) => {
  b.set([0, 0, 0], "note_block");
  b.set([0, 1, 0], "obsidian");
  b.set([1, 0, 1], "observer", { facing: "west" });
  b.fill([1, -1, 0], [3, -1, 0], "smooth_stone");
  b.fill([2, -1, 1], [3, -1, 1], "smooth_stone");
  b.layer(0, {
    ">": ["repeater", { facing: "west", delay: "4" }],
    "<": ["repeater", { facing: "east", delay: "4" }],
    "*": "redstone_wire",
  }, [
    ".<<*",
    "..>*",
  ], { origin: [0, 0], overwrite: true });
  if (withButton) {
    b.set([4, 0, 1], "stone_button", { face: "wall", facing: "west" });
    b.set([5, 0, 1], "smooth_stone");
  }
  b.fill([3, -CUT_Y, 0], [3, -2, 0], "smooth_stone");
});

// South station. Local x=0 is the engine column, z=0 is where the parked front observer sits.
// The observer above it sees the machine park and powers the note block in front of it.
export const southStation = part("south_station", (b) => {
  b.fill([0, SOIL_Y + 1 - CUT_Y, 1], [0, -1, 1], "smooth_stone");
  b.set([0, 0, 1], "obsidian");
  b.set([0, 1, 1], "note_block");
  b.set([0, 2, 0], "observer", { facing: "down" });
  b.set([0, 3, 0], "smooth_stone");
  b.set([0, 2, 1], "smooth_stone");
  b.set([1, 2, 0], "smooth_stone");
  b.set([2, 2, 0], "smooth_stone");
  b.set([1, 3, 0], "repeater", { facing: "west", delay: "4" });
  b.set([2, 3, 0], "redstone_wire");
  b.set([1, 1, 1], "smooth_stone");
  b.set([2, 1, 1], "smooth_stone");
  b.set([1, 2, 1], "repeater", { facing: "east", delay: "4" });
  b.set([2, 2, 1], "redstone_wire");
});

export default part("sugarcane_chunk_farm", (b) => {
  b.group("field", (g) => {
    g.fill([0, SOIL_Y, FIRST_ROW - 1], [15, SOIL_Y, FIRST_ROW - 1], "smooth_stone");
    g.fill([0, SOIL_Y, LAST_ROW + 1], [15, SOIL_Y, LAST_ROW + 1], "smooth_stone");
    // The edge columns hold their water in stairs, whose full outer face keeps it from
    // spilling out of the chunk. Stray cane that drifts sideways lands on them.
    g.fill([0, SOIL_Y, FIRST_ROW], [0, SOIL_Y, LAST_ROW], "stone_stairs", { states: { facing: "west", half: "bottom", waterlogged: "true" } });
    g.fill([15, SOIL_Y, FIRST_ROW], [15, SOIL_Y, LAST_ROW], "stone_stairs", { states: { facing: "east", half: "bottom", waterlogged: "true" } });
    for (const x of WATER_COLUMNS) {
      g.fill([x, SOIL_Y, FIRST_ROW], [x, SOIL_Y, LAST_ROW], "smooth_stone_slab", { states: { type: "bottom", waterlogged: "true" } });
    }
    for (const x of CANE_COLUMNS) {
      g.fill([x, SOIL_Y, FIRST_ROW], [x, SOIL_Y, LAST_ROW], "dirt");
      g.fill([x, SOIL_Y + 1, FIRST_ROW], [x, SOIL_Y + 1, LAST_ROW], "sugar_cane");
    }
  });

  b.place("machine_a", machineA, { at: [3, CUT_Y, 1] });
  b.place("machine_b", machineB, { at: [12, CUT_Y, 1] });
  // The button between the two north stations starts both machines: it powers
  // station A's wire directly and station B's wire through the block it sits on.
  b.place("north_station_a", northStation("north_station_a", true), { at: [3, CUT_Y, 0] });
  b.place("north_station_b", northStation("north_station_b", false), { at: [12, CUT_Y, 0], mirror: "x" });
  b.place("south_station_a", southStation, { at: [3, CUT_Y, 14] });
  b.place("south_station_b", southStation, { at: [12, CUT_Y, 14] });

  // Moving honey carries any cane that lands on top of it. These fixed obsidian
  // blocks sit just above the honey where each machine parks, so riding cane is held
  // back and drops onto the field. Honey cannot drag obsidian.
  b.group("scrapers", (g) => {
    for (const x of [2, 4, 5, 6, 9, 10, 11, 13]) {
      g.set([x, CUT_Y + 1, FIRST_ROW], "obsidian");
      g.set([x, CUT_Y + 1, LAST_ROW], "obsidian");
    }
    g.set([2, CUT_Y + 2, LAST_ROW], "smooth_stone");
    g.set([11, CUT_Y + 2, LAST_ROW], "smooth_stone");
  });

  // The south edge of the chunk is open, and the blade row pushes loose cane toward it.
  // This wall keeps that cane on the last row of dirt. The top course is obsidian
  // because the parked honey row touches it.
  b.group("south_wall", (g) => {
    for (let x = 0; x < 16; x++) {
      if (x === 3 || x === 12) continue;
      g.fill([x, SOIL_Y + 1, LAST_ROW + 1], [x, CUT_Y - 1, LAST_ROW + 1], "smooth_stone");
      g.set([x, CUT_Y, LAST_ROW + 1], "obsidian");
    }
  });

  // One rail loop under every column: south on even columns, north on odd ones,
  // back west along z=2 over the unloading hoppers.
  b.group("rails", (g) => {
    const RAIL_Y = SOIL_Y - 1;
    for (let x = 0; x < 16; x++) {
      for (let z = FIRST_ROW; z <= LAST_ROW; z++) {
        const powered = z === 6 || z === 12;
        g.set([x, RAIL_Y, z], powered ? "powered_rail" : "rail", powered ? { shape: "north_south", powered: "true" } : { shape: "north_south" });
        g.set([x, RAIL_Y - 1, z], powered ? "redstone_block" : "smooth_stone");
      }
      const south = x % 2 === 0 ? "north_east" : "north_west";
      g.set([x, RAIL_Y, LAST_ROW + 1], "rail", { shape: south });
      g.set([x, RAIL_Y - 1, LAST_ROW + 1], "smooth_stone");
      const north = x === 0 || x === 15 ? "north_south" : x % 2 === 1 ? "south_east" : "south_west";
      g.set([x, RAIL_Y, FIRST_ROW - 1], "rail", { shape: north });
      g.set([x, RAIL_Y - 1, FIRST_ROW - 1], "smooth_stone");
      const ret = x === 0 ? "south_east" : x === 15 ? "south_west" : "east_west";
      g.set([x, RAIL_Y, FIRST_ROW - 2], "rail", { shape: ret });
      g.set([x, RAIL_Y - 1, FIRST_ROW - 2], "hopper", { facing: x === 15 ? "down" : "east" });
    }
    g.set([14, 0, FIRST_ROW - 2], "chest", { facing: "north", type: "left" });
    g.set([15, 0, FIRST_ROW - 2], "chest", { facing: "north", type: "right" });
  });
});
