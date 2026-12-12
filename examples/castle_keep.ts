import { part } from "../src/index";

// Reusable corner watchtower (5x12x5) with crenellated battlements and arrow slits
export const cornerTower = part("corner_tower", (b) => {
  b.fill([0, 0, 0], [4, 0, 4], "deepslate_bricks");
  b.fill([0, 1, 0], [4, 9, 4], "stone_bricks", { mode: "walls" });
  b.fill([1, 5, 1], [3, 5, 3], "spruce_planks");
  b.fill([1, 9, 1], [3, 9, 3], "stone_bricks");

  // Arrow slits on mid-level
  b.carveBox([2, 6, 0], [2, 7, 0]);
  b.carveBox([2, 6, 4], [2, 7, 4]);
  b.carveBox([0, 6, 2], [0, 7, 2]);
  b.carveBox([4, 6, 2], [4, 7, 2]);

  // Crenellations along top perimeter
  b.layer(
    10,
    { S: "stone_bricks", "=": "stone_brick_slab" },
    [
      "S=S=S",
      "=...=",
      "S...S",
      "=...=",
      "S=S=S",
    ],
  );
  b.set([2, 10, 2], "lantern");
});

// Reusable wall torch sconce
const wallSconce = part("sconce", (b) => {
  b.set([0, 0, 0], "stone_brick_stairs", { facing: "north", half: "top" });
  b.set([0, 1, 0], "lantern");
});

// Finely detailed interior room: Throne Room (inspectable standalone or via --focus)
export const throneRoom = part("throne_room", (b) => {
  // Checkered stone floor
  for (let z = 0; z < 9; z++) {
    for (let x = 0; x < 9; x++) {
      const mat = (x + z) % 2 === 0 ? "polished_deepslate" : "stone_bricks";
      b.set([x, 0, z], mat);
    }
  }

  // Red royal carpet runner leading to the dais
  b.group("carpet", (g) => {
    g.fill([3, 1, 2], [5, 1, 8], "red_carpet");
    g.fill([4, 1, 2], [4, 1, 8], "yellow_carpet", { overwrite: true });
  });

  // Raised throne dais + gilded throne seat on north end
  b.group("throne", (g) => {
    g.fill([2, 1, 0], [6, 1, 2], "deepslate_bricks", { overwrite: true });
    g.fill([3, 1, 2], [5, 1, 2], "deepslate_brick_stairs", {
      states: { facing: "north", half: "bottom" },
      overwrite: true,
    });
    // Seat & backrest
    g.set([4, 2, 1], "spruce_stairs", { facing: "north", half: "bottom" });
    g.set([3, 2, 1], "dark_oak_slab", { type: "bottom" });
    g.set([5, 2, 1], "dark_oak_slab", { type: "bottom" });
    g.fill([3, 2, 0], [5, 4, 0], "dark_oak_planks");
    g.set([4, 4, 0], "gold_block", undefined, { overwrite: true });
    g.set([2, 2, 0], "red_banner");
    g.set([6, 2, 0], "red_banner");
  });

  // Side bookshelves & wall sconces
  b.group("furnishings", (g) => {
    g.fill([0, 1, 3], [0, 3, 6], "bookshelf");
    g.fill([8, 1, 3], [8, 3, 6], "bookshelf");
    g.set([1, 1, 4], "oak_stairs", { facing: "west", half: "bottom" });
    g.set([7, 1, 4], "oak_stairs", { facing: "east", half: "bottom" });
  });

  // Hanging chandelier suspended from ceiling height y=6
  b.group("chandelier", (g) => {
    g.set([4, 6, 4], "chain");
    g.set([4, 5, 4], "dark_oak_fence");
    g.set([3, 5, 4], "dark_oak_fence");
    g.set([5, 5, 4], "dark_oak_fence");
    g.set([4, 5, 3], "dark_oak_fence");
    g.set([4, 5, 5], "dark_oak_fence");
    g.set([3, 4, 4], "lantern", { hanging: "true" });
    g.set([5, 4, 4], "lantern", { hanging: "true" });
    g.set([4, 4, 3], "lantern", { hanging: "true" });
    g.set([4, 4, 5], "lantern", { hanging: "true" });
  });
});

// Finely detailed guard barracks on the upper floor
export const guardBarracks = part("guard_barracks", (b) => {
  b.fill([0, 0, 0], [8, 0, 8], "spruce_planks");

  // Bunk beds along west and east walls + gear chests
  b.layer(
    1,
    {
      F: ["red_bed", { facing: "west", part: "foot" }],
      H: ["red_bed", { facing: "west", part: "head" }],
      f: ["blue_bed", { facing: "east", part: "foot" }],
      h: ["blue_bed", { facing: "east", part: "head" }],
      C: ["chest", { facing: "south" }],
      W: "crafting_table",
      U: ["furnace", { facing: "south" }],
      T: "lantern",
    },
    [
      ".C.W.U.C.",
      ".........",
      "HF.....fh",
      ".........",
      "HF..T..fh",
      ".........",
      "HF.....fh",
      ".........",
      ".........",
    ],
  );
});

// Full Castle Keep combining macro exterior fortifications + micro interior rooms
export default part("castle_keep", (b) => {
  // Foundation plinth
  b.fill([0, 0, 0], [16, 0, 16], "deepslate_bricks");

  // Curtain walls & battlements
  b.group("walls", (g) => {
    g.fill([2, 1, 2], [14, 10, 14], "stone_bricks", { mode: "walls" });
    // Roof ceiling over keep at y=10
    g.fill([3, 10, 3], [13, 10, 13], "deepslate_bricks");
    // Battlement parapet around y=11
    for (let x = 3; x <= 13; x += 2) {
      g.set([x, 11, 2], "stone_bricks");
      g.set([x, 11, 14], "stone_bricks");
    }
    for (let z = 3; z <= 13; z += 2) {
      g.set([2, 11, z], "stone_bricks");
      g.set([14, 11, z], "stone_bricks");
    }
  });

  // 4 identical corner towers placed via bounding-box corner coordinates
  b.place("tower_nw", cornerTower, { at: [0, 0, 0], pivot: "bounds", overwrite: true });
  b.place("tower_ne", cornerTower, { at: [12, 0, 0], rotate: 90, pivot: "bounds", overwrite: true });
  b.place("tower_se", cornerTower, { at: [12, 0, 12], rotate: 180, pivot: "bounds", overwrite: true });
  b.place("tower_sw", cornerTower, { at: [0, 0, 12], rotate: 270, pivot: "bounds", overwrite: true });

  // South gatehouse entrance archway
  b.group("gatehouse", (g) => {
    g.carveBox([7, 1, 14], [9, 4, 14]);
    g.set([8, 1, 14], "dark_oak_door", { facing: "north", half: "lower", hinge: "left", open: "false" }, { overwrite: true });
    g.set([8, 2, 14], "dark_oak_door", { facing: "north", half: "upper", hinge: "left", open: "false" }, { overwrite: true });
    g.set([7, 1, 14], "deepslate_bricks", undefined, { overwrite: true });
    g.set([7, 2, 14], "deepslate_bricks", undefined, { overwrite: true });
    g.set([9, 1, 14], "deepslate_bricks", undefined, { overwrite: true });
    g.set([9, 2, 14], "deepslate_bricks", undefined, { overwrite: true });
    g.set([7, 4, 14], "stone_brick_stairs", { facing: "west", half: "top" }, { overwrite: true });
    g.set([9, 4, 14], "stone_brick_stairs", { facing: "east", half: "top" }, { overwrite: true });
    g.set([6, 4, 15], "dark_oak_fence");
    g.set([10, 4, 15], "dark_oak_fence");
    g.set([6, 3, 15], "lantern", { hanging: "true" });
    g.set([10, 3, 15], "lantern", { hanging: "true" });
  });

  // Exterior wall sconces
  b.place("sconce_w", wallSconce, { at: [1, 4, 8], rotate: 270, pivot: "bounds" });
  b.place("sconce_e", wallSconce, { at: [15, 4, 8], rotate: 90, pivot: "bounds" });

  // Detailed multi-story interior rooms (inspectable via --focus castle_keep/interior/throne_room)
  b.group("interior", (g) => {
    const throne = g.place("throne_room", throneRoom, { at: [4, 0, 4], overwrite: true });
    g.place("guard_barracks", guardBarracks, {
      align: { to: throne, mode: "on_top_of" },
      overwrite: true,
    });
  });
});
