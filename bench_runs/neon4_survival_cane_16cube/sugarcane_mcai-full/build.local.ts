import { part, type Vec3 } from "/Users/mikaelweiss/code/minecraft-ai/src/index.ts";

const STRUCT = "white_glazed_terracotta";
const WATER_LEAVES = "oak_leaves[waterlogged=true,persistent=true]";

const inSwept = (x: number, z: number): boolean => {
  if (x < 1 || x > 14 || z < 1 || z > 14) return false;
  if (x <= 6 && z <= 3) return false;
  if (x >= 9 && z >= 12) return false;
  return true;
};

const BOOSTERS: [number, number][] = [
  [10, 2],
  [8, 4],
  [8, 6],
  [8, 8],
  [8, 10],
  [5, 12],
];
const BOOSTER_SET = new Set(BOOSTERS.map(([x, z]) => `${x},${z}`));

const INTERNAL_WATER = new Set([
  "10,10", "10,5", "10,9", "11,5", "12,2", "12,3", "12,7", "12,8", "13,10", "13,5",
  "2,7", "2,9", "3,11", "3,12", "3,13", "3,5", "4,8", "5,10", "5,6", "6,13", "6,7",
  "7,11", "7,5", "7,9", "8,2", "9,3", "9,7",
]);

const buildTrack = (extendWest: boolean): [number, number][] => {
  const minX = extendWest ? 0 : 1;
  const pts: [number, number][] = [];
  for (let x = 14; x >= 6; x--) pts.push([x, 1]);
  for (let x = 6; x <= 15; x++) pts.push([x, 2]);
  for (let x = 15; x >= minX; x--) pts.push([x, 3]);
  for (let z = 4; z <= 11; z++) {
    if (z % 2 === 0) {
      for (let x = minX; x <= 15; x++) pts.push([x, z]);
    } else {
      for (let x = 15; x >= minX; x--) pts.push([x, z]);
    }
  }
  for (let x = minX; x <= 9; x++) pts.push([x, 12]);
  for (let x = 9; x >= minX; x--) pts.push([x, 13]);
  for (let x = minX; x <= 8; x++) pts.push([x, 14]);
  return pts;
};

const TRACK_L0 = buildTrack(false);
const TRACK_UPPER = buildTrack(true);

const railShape = (prev: [number, number] | null, cur: [number, number], next: [number, number] | null): string => {
  const dirs = new Set<string>();
  const addDir = (other: [number, number]) => {
    const dx = other[0] - cur[0];
    const dz = other[1] - cur[1];
    if (dx === 1) dirs.add("east");
    else if (dx === -1) dirs.add("west");
    else if (dz === 1) dirs.add("south");
    else if (dz === -1) dirs.add("north");
  };
  if (prev) addDir(prev);
  if (next) addDir(next);
  if (dirs.size === 1) {
    return dirs.has("north") || dirs.has("south") ? "north_south" : "east_west";
  }
  if (dirs.has("north") && dirs.has("south")) return "north_south";
  if (dirs.has("east") && dirs.has("west")) return "east_west";
  if (dirs.has("south") && dirs.has("east")) return "south_east";
  if (dirs.has("south") && dirs.has("west")) return "south_west";
  if (dirs.has("north") && dirs.has("west")) return "north_west";
  if (dirs.has("north") && dirs.has("east")) return "north_east";
  return "east_west";
};

const POWERED_RAILS = new Set<string>(["14,1", "13,1", "8,14", "7,14"]);
for (const [bx, bz] of BOOSTERS) {
  POWERED_RAILS.add(`${bx - 1},${bz}`);
  POWERED_RAILS.add(`${bx},${bz}`);
  POWERED_RAILS.add(`${bx + 1},${bz}`);
}

const isBorderWater = (x: number, z: number): boolean => {
  if (inSwept(x, z)) return false;
  if (x < 0 || x > 15 || z < 0 || z > 15) return false;
  if ((x === 6 && z === 0) || (x === 9 && z === 15)) return false;
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    if (inSwept(x + dx, z + dz)) return true;
  }
  return false;
};

const flyingMachine = part("flying_machine", (b) => {
  b.set([7, 0, 1], "observer[facing=north]");
  b.set([7, 0, 2], "sticky_piston[facing=south]");
  b.set([8, 0, 1], "slime_block");
  b.set([8, 0, 2], "slime_block");
  b.fill([9, 0, 1], [14, 0, 1], "slime_block");

  b.set([7, 0, 3], "slime_block");
  b.set([7, 0, 4], "slime_block");
  b.fill([1, 0, 4], [6, 0, 4], "slime_block");
  b.set([8, 0, 3], "sticky_piston[facing=north]");
  b.set([8, 0, 4], "observer[facing=south]");
});

const farmLayer = (layerIdx: number) =>
  part(`layer_${layerIdx}`, (b) => {
    const track = layerIdx === 0 ? TRACK_L0 : TRACK_UPPER;

    // y=0: Rail support floor + unloading hoppers (x=1..6, z=3 -> converge to x=4, z=3 -> north to x=4, z=2)
    for (const [x, z] of track) {
      if (z === 3 && x >= 1 && x <= 6) continue;
      b.set([x, 0, z], STRUCT);
    }
    // Close perimeter slot at y=0 of upper layers (y=5 and y=10) so items never escape between layers
    if (layerIdx > 0) {
      for (let z = 4; z <= 14; z++) b.set([0, 0, z], STRUCT, undefined, { overwrite: true });
      for (let z = 1; z <= 11; z++) b.set([15, 0, z], STRUCT, undefined, { overwrite: true });
      for (let x = 7; x <= 14; x++) b.set([x, 0, 0], STRUCT, undefined, { overwrite: true });
      for (let x = 1; x <= 8; x++) b.set([x, 0, 15], STRUCT, undefined, { overwrite: true });
      for (let x = 9; x <= 14; x++) b.set([x, 0, 12], STRUCT, undefined, { overwrite: true });
      b.set([6, 0, 1], STRUCT, undefined, { overwrite: true });
      b.set([6, 0, 2], STRUCT, undefined, { overwrite: true });
      b.set([9, 0, 13], STRUCT, undefined, { overwrite: true });
      b.set([9, 0, 14], STRUCT, undefined, { overwrite: true });
    }
    for (let x = 1; x <= 3; x++) {
      b.set([x, 0, 3], "hopper[facing=east]");
    }
    b.set([4, 0, 3], "hopper[facing=north]");
    b.set([5, 0, 3], "hopper[facing=west]");
    b.set([6, 0, 3], "hopper[facing=west]");

    // y=1: Serpentine track + end bouncers + hopper minecart
    for (let i = 0; i < track.length; i++) {
      const [x, z] = track[i];
      const prev = i > 0 ? track[i - 1] : null;
      const next = i < track.length - 1 ? track[i + 1] : null;
      const shape = railShape(prev, [x, z], next);
      const isPowered = POWERED_RAILS.has(`${x},${z}`);
      b.set([x, 1, z], isPowered ? `powered_rail[shape=${shape},powered=true]` : `rail[shape=${shape}]`);
    }
    // Close rail-layer North/South rims on upper layers (y=6, y=11) so squeezed items stay on the rail bed
    if (layerIdx > 0) {
      for (let x = 7; x <= 13; x++) b.set([x, 1, 0], STRUCT);
      for (let x = 1; x <= 6; x++) b.set([x, 1, 15], STRUCT);
      b.set([8, 1, 15], STRUCT);
    }
    b.set([15, 1, 1], STRUCT);
    b.set([14, 1, 0], "redstone_block");
    b.set([9, 1, 14], STRUCT);
    if (layerIdx === 0) {
      b.set([7, 0, 14], "redstone_block", undefined, { overwrite: true });
    } else {
      b.set([7, 1, 15], "redstone_block");
    }
    b.entity("hopper_minecart", [14.5, 1.0625, 1.5], { Motion: [-0.4, 0.0, 0.0] });

    // y=2: Planting bed + border waterlogged leaves + booster redstone blocks
    for (let x = 0; x <= 15; x++) {
      for (let z = 0; z <= 15; z++) {
        if (inSwept(x, z)) {
          const key = `${x},${z}`;
          if (BOOSTER_SET.has(key)) {
            b.set([x, 2, z], "redstone_block");
          } else if (INTERNAL_WATER.has(key)) {
            b.set([x, 2, z], WATER_LEAVES);
          } else {
            b.set([x, 2, z], "dirt");
            b.set([x, 3, z], "sugar_cane");
          }
        } else if (isBorderWater(x, z)) {
          b.set([x, 2, z], WATER_LEAVES);
        }
      }
    }

    // y=3..4 (and y=5 perimeter lip on top layer to stop items hopping over the rim)
    const maxWallY = layerIdx === 2 ? 5 : 4;
    for (let y = 3; y <= maxWallY; y++) {
      for (let z = 4; z <= 14; z++) b.set([0, y, z], STRUCT);
      for (let z = 1; z <= 11; z++) b.set([15, y, z], STRUCT);
      for (let x = 9; x <= 14; x++) b.set([x, y, 0], STRUCT);
      for (let x = 1; x <= 6; x++) b.set([x, y, 15], STRUCT);
      for (let x = 1; x <= 6; x++) b.set([x, y, 3], STRUCT);
      for (let x = 9; x <= 14; x++) b.set([x, y, 12], STRUCT);
      b.set([6, y, 1], STRUCT);
      b.set([6, y, 2], STRUCT);
      b.set([9, y, 13], STRUCT);
      b.set([9, y, 14], STRUCT);
    }
    if (layerIdx === 2) {
      b.set([7, 5, 0], STRUCT);
      b.set([8, 5, 0], STRUCT);
      b.set([7, 5, 15], STRUCT);
      b.set([8, 5, 15], STRUCT);
    }
    // North/South engine stoppers + triggers at y=4 (droppers are immovable)
    b.set([7, 3, 0], STRUCT);
    b.set([8, 3, 0], STRUCT);
    b.set([7, 3, 15], STRUCT);
    b.set([8, 3, 15], STRUCT);
    b.set([7, 4, 0], "dropper[facing=south]");
    b.set([8, 4, 0], "dropper[facing=south]");
    b.set([7, 4, 15], "dropper[facing=north]");
    b.set([8, 4, 15], "dropper[facing=north]");

    b.place("sweeper", flyingMachine, { at: [0, 4, 0] });
  });

const redstoneAndStorage = part("redstone_and_storage", (b) => {
  // Double chest at (4..5, 0, 2) + vertical hopper pipe at (4, 1..10, 2)
  b.set([4, 0, 2], "chest[facing=north,type=right]");
  b.set([5, 0, 2], "chest[facing=north,type=left]");
  for (let y = 1; y <= 10; y++) {
    b.set([4, y, 2], "hopper[facing=down]", undefined, { overwrite: true });
  }

  // Etho hopper clock at y=3 (x=0..5, z=0..1), 16 items = 6.4s half-period
  b.set([1, 2, 0], STRUCT);
  b.set([4, 2, 0], STRUCT);
  b.set([0, 2, 1], STRUCT);
  b.set([5, 2, 1], STRUCT);

  b.set([0, 3, 0], STRUCT);
  b.set([1, 3, 0], "comparator[facing=east]");
  b.set([2, 3, 0], "hopper[facing=east,enabled=false]");
  b.set([3, 3, 0], "hopper[facing=west,enabled=true]", undefined, {
    nbt: { Items: [{ Slot: 0, id: "minecraft:dirt", count: 16 }] },
  });
  b.set([4, 3, 0], "comparator[facing=west]");
  b.set([5, 3, 0], STRUCT);

  b.set([0, 3, 1], "redstone_wire");
  b.set([1, 3, 1], "sticky_piston[facing=east]");
  b.set([2, 3, 1], "redstone_block");
  b.set([4, 3, 1], "sticky_piston[facing=west]");
  b.set([5, 3, 1], "redstone_wire");

  // Clock output tap directly under (3, 3, 1) -> y=2 -> y=1 at z=0
  b.set([3, 1, 1], STRUCT);
  b.set([3, 2, 1], "redstone_wire");

  // Branch East to North Torch Tower (6, 1, 0) via z=0
  for (let x = 0; x <= 6; x++) b.set([x, 0, 0], STRUCT);
  b.set([3, 1, 0], "redstone_wire");
  b.set([4, 1, 0], "redstone_wire");
  b.set([5, 1, 0], "repeater[facing=west]");

  // Branch West via z=0 -> South along x=0, y=1 -> East along z=15, y=1 -> South Torch Tower (9, 1, 15)
  b.set([2, 1, 0], "redstone_wire");
  b.set([1, 1, 0], "redstone_wire");
  b.set([0, 1, 0], "redstone_wire");

  for (let z = 1; z <= 15; z++) {
    b.set([0, 0, z], STRUCT);
    if (z === 1 || z === 3 || z === 11) {
      b.set([0, 1, z], "repeater[facing=north]");
    } else {
      b.set([0, 1, z], "redstone_wire");
    }
  }
  for (let x = 1; x <= 9; x++) {
    b.set([x, 0, 15], STRUCT);
    if (x === 8) {
      b.set([x, 1, 15], "repeater[facing=west]");
    } else if (x < 8) {
      b.set([x, 1, 15], "redstone_wire");
    }
  }

  // Vertical torch towers: North at (6, 1..14, 0), South at (9, 1..14, 15)
  const buildTower = (tx: number, tz: number) => {
    for (let y = 1; y <= 14; y++) {
      if (y % 2 === 1) {
        b.set([tx, y, tz], STRUCT, undefined, { overwrite: true });
      } else {
        b.set([tx, y, tz], "redstone_torch", undefined, { overwrite: true });
      }
    }
  };
  buildTower(6, 0);
  buildTower(9, 15);
});

export default part("sugarcane_farm", (b) => {
  b.place("layer_0", farmLayer(0), { at: [0, 0, 0] });
  b.place("layer_1", farmLayer(1), { at: [0, 5, 0] });
  b.place("layer_2", farmLayer(2), { at: [0, 10, 0] });
  b.place("redstone_and_storage", redstoneAndStorage, { at: [0, 0, 0] });
});
