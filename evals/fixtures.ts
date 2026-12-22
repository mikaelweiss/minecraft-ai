import { part, type PartDef } from "../src/index";

/** A one-item sorter whose filter hopper is missing its blocker items, so other items get in and jam it. */
export const brokenSorter: PartDef = part("sorter", (b) => {
  const named = (name: string) => ({ nbt: { CustomName: name } });
  b.set([1, 4, 1], "chest[facing=north]", undefined, named("Input"));
  b.set([1, 3, 1], "hopper[facing=east]");
  b.set([2, 3, 1], "hopper[facing=east]");
  b.set([3, 3, 1], "chest[facing=north]", undefined, named("Other"));
  b.set([1, 2, 1], "hopper[facing=west]", undefined, { nbt: { Items: [{ Slot: 0, id: "minecraft:iron_ingot", count: 22 }] } });
  b.set([0, 2, 1], "smooth_stone");
  b.set([1, 1, 1], "hopper[facing=north,enabled=false]");
  b.set([1, 1, 0], "chest[facing=north]", undefined, named("Iron"));
  b.set([1, 1, 2], "smooth_stone");
  b.set([1, 2, 2], "comparator[facing=north]");
  for (const z of [3, 4]) {
    b.set([1, 1, z], "smooth_stone");
    b.set([1, 2, z], "redstone_wire");
  }
  b.set([1, 1, 5], "redstone_wall_torch[facing=south]");
  for (const z of [2, 3, 4, 5]) {
    b.set([2, 0, z], "smooth_stone");
    b.set([2, 2, z], "smooth_stone");
    b.set([2, 1, z], `redstone_wire[north=side,south=side,east=none,west=${z === 5 ? "side" : "none"},power=${10 + z}]`);
  }
  b.set([2, 1, 1], "smooth_stone");
});

/** A working but slow row of eight sugar canes. */
export const slowCane: PartDef = part("cane_farm", (b) => {
  for (let x = 0; x < 8; x++) {
    b.set([x, 0, 1], "hopper[facing=west]");
    b.set([x, 0, 0], "stone_bricks");
    b.set([x, 1, 0], "water");
    b.set([x, 1, 1], "mud");
    b.set([x, 1, 2], "stone_bricks");
    b.set([x, 2, 0], "glass");
    b.set([x, 3, 0], "glass");
    b.set([x, 4, 0], "glass");
    b.set([x, 2, 1], "sugar_cane");
    b.set([x, 2, 2], "stone_bricks");
    b.set([x, 3, 2], "piston[facing=north]");
    b.set([x, 4, 2], "observer[facing=north]");
    b.set([x, 3, 3], "stone_bricks");
    b.set([x, 4, 3], "redstone_wire");
  }
  for (const x of [-1, 8]) {
    b.fill([x, 1, 0], [x, 4, 1], "stone_bricks");
    b.set([x, 1, 2], "stone_bricks");
  }
  b.set([-1, 0, 1], "chest[facing=west]");
});

export const RAVINE = { width: 38, depth: 21, from: [3, 10], to: [34, 10] } as const;

/** Height of the top block at a column: two uneven banks with a deep gap between them. */
export function ravineHeight(x: number, z: number): number {
  const wobble = Math.sin(x * 0.9 + z * 0.55) + Math.cos(z * 0.8 - x * 0.35);
  const bank = (x < 19 ? 14 : 16) + Math.round(wobble * 0.8);
  const edge = 1.6 * Math.sin(z * 0.6);
  const inside = Math.min(x - (11 + edge), 27 + edge - x);
  if (inside <= 0) return bank;
  return Math.max(3, bank - Math.round(inside * 4));
}

export const ravine: PartDef = part("ravine", (b) => {
  for (let x = 0; x < RAVINE.width; x++) for (let z = 0; z < RAVINE.depth; z++) {
    const top = ravineHeight(x, z);
    const bank = top >= 13;
    for (let y = 0; y <= top; y++) b.set([x, y, z], !bank ? "stone" : y === top ? "grass_block" : y > top - 3 ? "dirt" : "stone");
    for (let y = top + 1; y <= 4; y++) b.set([x, y, z], "water");
    if (bank && (x * 7 + z * 13) % 11 === 0) b.set([x, top + 1, z], "short_grass");
  }
});
