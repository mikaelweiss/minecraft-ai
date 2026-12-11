import { part } from "../src/index";

// 1. Smallest unit: a 4x2x3 repeater clock with an exposed output socket
export const repeaterClock = part("repeater_clock", (b) => {
  b.fill([0, 0, 0], [3, 0, 2], "smooth_stone");
  b.layer(
    1,
    {
      "*": "redstone_wire",
      ">": ["repeater", { facing: "east", delay: "3" }],
      "<": ["repeater", { facing: "west", delay: "3" }],
      L: "redstone_lamp",
    },
    [
      "*>>*",
      "*<<*",
      "...*",
    ],
  );
  b.socket("out", [3, 1, 2], "south");
});

// 2. Reusable 1-wide piston pusher module driven by an observer
export const pistonModule = part("piston_module", (b) => {
  b.fill([0, 0, 0], [0, 0, 3], "polished_deepslate");
  b.layer(
    1,
    {
      "*": "redstone_wire",
      O: ["observer", { facing: "north" }],
      P: ["sticky_piston", { facing: "south" }],
      S: "slime_block",
    },
    [
      "*",
      "O",
      "P",
      "S",
    ],
  );
  b.socket("in", [0, 1, 0], "north");
});

// 3. Compose: clock snapped into a 3-wide array of piston modules + mirrored clock wing
export default part("redstone_contraption", (b) => {
  const clock = b.place("clock", repeaterClock, { at: [0, 0, 0] });

  // Power bus distributing the clock output to 3 parallel piston modules
  b.group("bus", (g) => {
    g.fill([1, 0, 3], [5, 0, 3], "smooth_stone");
    g.fill([1, 1, 3], [5, 1, 3], "redstone_wire");
  });

  // Stamp 3 identical piston modules side-by-side along +X
  b.place("pusher", pistonModule, {
    at: [1, 0, 4],
    repeat: { count: 3, step: [2, 0, 0] },
  });

  // Reuse the exact same clock rotated 90 degrees clockwise on the east wing
  b.place("aux_clock", repeaterClock, {
    align: { to: clock, mode: "flush_east", offset: [2, 0, 0] },
    rotate: 90,
  });
});
