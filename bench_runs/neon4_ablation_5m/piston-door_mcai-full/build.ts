import { part } from "/Volumes/The Vault/mcai-bench/repo/src/index.ts";

const doorUnit = part("door_unit", (b) => {
  // Stone floor
  b.fill([0, 0, 0], [11, 0, 5], "stone");

  // Front stone wall (flush at z=1, 12 wide x 4 high above floor)
  b.fill([0, 1, 1], [11, 4, 1], "stone");

  // Solid stone ceiling & redstone deck at y=3
  b.fill([1, 3, 2], [10, 3, 4], "stone");
  // Rear ledge supporting input redstone line at z=5
  b.fill([2, 3, 5], [5, 3, 5], "stone");

  // Side walls at z=2..4
  b.fill([0, 1, 2], [0, 4, 4], "stone");
  b.fill([11, 1, 2], [11, 4, 4], "stone");

  // Back wall at z=4 (leaves clean 2x2 walk-through opening at x=5..6, y=1..2)
  b.fill([1, 1, 4], [4, 2, 4], "stone");
  b.fill([7, 1, 4], [10, 2, 4], "stone");

  // Pistons in closed (extended) steady state
  b.group("pistons", (g) => {
    for (const y of [1, 2]) {
      // Left side pistons (Group S, facing east)
      for (const z of [2, 3]) {
        g.set([3, y, z], "sticky_piston[facing=east,extended=true]");
        g.set([4, y, z], "piston_head[facing=east,type=sticky,short=false]");
      }
      // Right side pistons (Group S, facing west)
      for (const z of [2, 3]) {
        g.set([8, y, z], "sticky_piston[facing=west,extended=true]");
        g.set([7, y, z], "piston_head[facing=west,type=sticky,short=false]");
      }
      // Center front-push pistons (Group F, facing north)
      for (const x of [5, 6]) {
        g.set([x, y, 3], "sticky_piston[facing=north,extended=true]");
        g.set([x, y, 2], "piston_head[facing=north,type=sticky,short=false]");
      }
    }
  });

  // Lever (OFF = closed, ON = open) and redstone timing circuit
  b.group("redstone", (g) => {
    g.set([1, 2, 0], "lever[face=wall,facing=north,powered=false]");
    g.set([1, 2, 2], "redstone_wall_torch[facing=south,lit=true]");

    const inputWire: [number, number, number, number][] = [
      [1, 4, 2, 15],
      [1, 4, 3, 14],
      [1, 4, 4, 13],
      [2, 4, 4, 12],
      [2, 4, 5, 11],
      [3, 4, 5, 10],
      [4, 4, 5, 9],
      [5, 4, 5, 8],
      [5, 4, 4, 7],
      [5, 4, 3, 6],
      [6, 4, 3, 5],
    ];
    for (const [x, y, z, power] of inputWire) {
      g.set([x, y, z], `redstone_wire[power=${power}]`);
    }

    // 2-tick repeaters delay Group S relative to Group F so F always retracts first
    g.set([4, 4, 3], "repeater[facing=east,delay=2,powered=true]");
    g.set([3, 4, 3], "redstone_wire[power=15]");
    g.set([3, 4, 2], "redstone_wire[power=14]");

    g.set([7, 4, 3], "repeater[facing=west,delay=2,powered=true]");
    g.set([8, 4, 3], "redstone_wire[power=15]");
    g.set([8, 4, 2], "redstone_wire[power=14]");
  });
});

export default part("flush_2x2_piston_door", (b) => {
  // Orient front flush stone wall and lever facing south (+Z)
  b.place("assembly", doorUnit, { at: [0, 0, 0], rotate: 180 });
});
