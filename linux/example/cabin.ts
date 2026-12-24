import { part } from "../../src/index";

export default part("cabin", (b) => {
  b.fill([0, 0, 0], [10, 0, 8], "cobblestone");
  b.fill([1, 1, 1], [9, 4, 7], "spruce_planks", { mode: "walls" });
  for (const x of [1, 9]) for (const z of [1, 7]) b.fill([x, 1, z], [x, 4, z], "stripped_oak_log");
  for (let step = 0; step <= 4; step++) {
    b.fill([0, 4 + step, step], [10, 4 + step, step], "dark_oak_stairs[facing=south]");
    b.fill([0, 4 + step, 8 - step], [10, 4 + step, 8 - step], "dark_oak_stairs[facing=north]");
    if (step > 0 && step < 4) for (const x of [1, 9]) b.fill([x, 4 + step, step + 1], [x, 4 + step, 7 - step], "spruce_planks");
  }
  b.fill([0, 8, 4], [10, 8, 4], "dark_oak_slab[type=bottom]");

  b.set([5, 1, 1], "oak_door[facing=south,half=lower]");
  b.set([5, 2, 1], "oak_door[facing=south,half=upper]");
  for (const x of [3, 7]) b.set([x, 2, 1], "glass_pane[east=true,west=true]");
  b.fill([3, 2, 7], [7, 3, 7], "glass_pane[east=true,west=true]");
  b.set([4, 3, 0], "wall_torch[facing=north]");
  b.set([6, 3, 0], "wall_torch[facing=north]");

  b.fill([2, 1, 2], [8, 1, 6], "red_carpet");
  b.set([2, 1, 6], "crafting_table");
  b.set([2, 1, 5], "chest[facing=east]");
  b.set([8, 1, 6], "furnace[facing=west,lit=true]");
  b.fill([8, 1, 2], [8, 3, 2], "bookshelf");
  b.set([5, 3, 4], "lantern[hanging=true]");
  b.fill([5, 4, 2], [5, 4, 6], "spruce_log[axis=z]");
});
