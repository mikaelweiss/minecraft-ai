import { part } from "../src/index";

const FLOOR = "stone_bricks";
const BLOCK = "smooth_stone";
const TRIM = "polished_andesite";

export default part("item_splitter_1to3", (b) => {
  b.fill([0, 0, 0], [11, 0, 13], FLOOR);

  b.set([1, 1, 13], TRIM);
  b.set([5, 1, 13], TRIM);
  b.set([7, 1, 13], TRIM);

  b.group("item_pipeline", (g) => {
    g.set([2, 1, 13], "chest", { facing: "south" });
    g.set([4, 1, 13], "chest", { facing: "south" });
    g.set([6, 1, 13], "chest", { facing: "south" });

    g.set([3, 1, 13], "hopper", { facing: "west" });
    g.set([3, 1, 12], "hopper", { facing: "south" });
    g.set([4, 1, 12], "hopper", { facing: "south" });
    g.set([6, 1, 12], "hopper", { facing: "south" });

    g.set([1, 2, 12], "hopper", { facing: "east" });
    g.set([2, 2, 12], "dropper", { facing: "east" });
    g.set([3, 2, 12], "hopper", { facing: "east" });
    g.set([4, 2, 12], "hopper", { facing: "east" });
    g.set([5, 2, 12], "hopper", { facing: "east" });
    g.set([6, 2, 12], "hopper", { facing: "down" });

    g.set([1, 3, 12], "chest", { facing: "south" });
    g.set([2, 3, 12], BLOCK);
  });

  b.group("gated_clock", (g) => {
    g.fill([0, 1, 6], [2, 1, 11], BLOCK);
    g.fill([2, 1, 0], [2, 1, 5], BLOCK);
    g.set([0, 2, 6], BLOCK);

    g.set([2, 2, 11], "comparator", { facing: "south", mode: "compare" });
    g.set([2, 2, 10], "repeater", { facing: "south", delay: 1 });
    g.set([2, 2, 9], "redstone_wire");
    g.set([1, 2, 9], "redstone_wire");
    g.set([1, 2, 10], "redstone_wire");
    g.set([1, 2, 11], "repeater", { facing: "north", delay: 1 });

    g.set([2, 2, 8], "comparator", { facing: "south", mode: "subtract" });
    g.set([2, 2, 7], "redstone_wire");
    g.set([1, 2, 7], "redstone_wire");
    g.set([0, 2, 7], "redstone_wire");
    g.set([0, 2, 8], "redstone_wire");
    g.set([1, 2, 8], "repeater", { facing: "west", delay: 4 });

    for (let z = 0; z <= 6; z++) {
      g.set([2, 2, z], "redstone_wire");
    }

    g.set([0, 3, 6], "redstone_wire");
    g.fill([1, 2, 6], [1, 3, 6], BLOCK);
    g.set([1, 3, 7], BLOCK);
    g.set([1, 3, 8], BLOCK);
    g.fill([2, 3, 8], [2, 3, 11], BLOCK);

    g.set([1, 4, 6], "redstone_wire");
    g.set([1, 4, 7], "redstone_wire");
    g.set([1, 4, 8], "redstone_wire");
    for (let z = 8; z <= 12; z++) {
      g.set([2, 4, z], "redstone_wire");
    }
  });

  b.group("pulse_limiter", (g) => {
    g.set([3, 1, 0], "redstone_wire");
    g.set([4, 1, 0], "repeater", { facing: "west", delay: 4 });
    g.set([5, 1, 0], "repeater", { facing: "west", delay: 1 });
    for (let x = 6; x <= 11; x++) {
      g.set([x, 1, 0], "redstone_wire");
    }
    g.set([8, 1, 1], "redstone_wire");
    g.set([9, 1, 1], "redstone_wire");
    g.set([10, 1, 1], "repeater", { facing: "west", delay: 2 });
    g.set([11, 1, 1], "comparator", { facing: "north", mode: "subtract" });
    g.set([11, 1, 2], "redstone_wire");

    for (let x = 6; x <= 11; x++) {
      g.set([x, 1, 3], "redstone_wire");
    }
    g.set([6, 1, 4], "redstone_wire");
    g.set([10, 1, 4], "redstone_wire");
  });

  b.group("mod3_counter", (g) => {
    g.set([6, 1, 5], "comparator", { facing: "north", mode: "subtract" });
    g.set([6, 1, 6], "copper_bulb", { lit: false, powered: false });
    g.set([6, 1, 7], "comparator", { facing: "north", mode: "compare" });

    g.set([10, 1, 5], "comparator", { facing: "north", mode: "subtract" });
    g.set([10, 1, 6], "copper_bulb", { lit: false, powered: false });
    g.set([10, 1, 7], "comparator", { facing: "north", mode: "compare" });

    g.set([6, 1, 8], "redstone_wire");
    g.set([7, 1, 8], "redstone_wire");
    g.set([8, 1, 8], "redstone_wire");
    g.set([8, 1, 7], "redstone_wire");
    g.set([8, 1, 6], "redstone_wire");
    g.set([8, 1, 5], "redstone_wire");
    g.set([9, 1, 5], "repeater", { facing: "west", delay: 1 });

    g.set([5, 1, 8], "repeater", { facing: "east", delay: 1 });

    g.set([6, 1, 9], "repeater", { facing: "north", delay: 1 });

    g.set([10, 1, 8], "redstone_wire");
    g.set([11, 1, 8], "redstone_wire");

    g.set([10, 1, 9], "repeater", { facing: "north", delay: 1 });
    g.set([10, 1, 10], BLOCK);
    g.set([9, 1, 10], "redstone_wall_torch", { facing: "west" });
    g.set([8, 1, 10], "redstone_wire");
    g.set([7, 1, 10], "redstone_wire");
    g.set([6, 1, 10], "redstone_wire");
    g.set([5, 1, 10], "redstone_wire");
    g.set([4, 1, 10], "redstone_wire");
    g.set([4, 1, 11], "repeater", { facing: "north", delay: 4 });

    g.set([11, 1, 9], BLOCK);
    g.set([11, 2, 9], "redstone_wire");
    g.fill([5, 2, 9], [10, 2, 9], BLOCK);
    g.set([10, 3, 9], "redstone_wire");
    g.set([9, 3, 9], "redstone_wire");
    g.set([8, 3, 9], "redstone_wire");
    g.set([7, 3, 9], "redstone_wire");
    g.set([6, 3, 9], "repeater", { facing: "east", delay: 1 });
    g.set([5, 3, 9], "redstone_wire");

    g.set([4, 1, 9], BLOCK);
    g.set([4, 2, 9], "redstone_wire");
    g.set([4, 1, 8], "redstone_wire");
    g.set([4, 1, 7], "redstone_wire");
    g.set([4, 1, 6], BLOCK);
    g.set([4, 1, 5], "redstone_wall_torch", { facing: "north" });
    g.set([5, 1, 5], "redstone_wire");

    g.set([3, 1, 8], "redstone_wire");
    g.set([3, 1, 9], "redstone_wire");
    g.set([3, 2, 9], BLOCK);
    g.set([4, 2, 10], BLOCK);
    g.set([3, 1, 10], "repeater", { facing: "north", delay: 1 });
    g.set([3, 1, 11], BLOCK);
  });
});
