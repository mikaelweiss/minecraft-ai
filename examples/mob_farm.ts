import { part } from "../src/index";

// Single modular mob-farm spawning floor (13x4x13) with 4 spawning pads,
// water flushing canals, open trapdoors over canals, and a 3x3 center drop chute.
export const spawningLayer = part("spawning_layer", (b) => {
  const S = "cobblestone";
  const W = "water";
  const T = ["oak_trapdoor", { facing: "north", half: "top", open: "true" }] as const;

  // Floor at y=0 with 4 pads, 2-block-wide water channels, and open 3x3 center chute
  b.layer(
    0,
    {
      S,
      W,
      _: "air",
    },
    [
      "SSSSSSSSSSSSS",
      "SSSSSWWWSSSSS",
      "SSSSSWWWSSSSS",
      "SSSSSWWWSSSSS",
      "SSSSSWWWSSSSS",
      "SWWWW___WWWWS",
      "SWWWW___WWWWS",
      "SWWWW___WWWWS",
      "SSSSSWWWSSSSS",
      "SSSSSWWWSSSSS",
      "SSSSSWWWSSSSS",
      "SSSSSWWWSSSSS",
      "SSSSSSSSSSSSS",
    ],
  );

  // Outer enclosure walls (y=1..3)
  b.fill([0, 1, 0], [12, 3, 12], "cobblestone", { mode: "walls" });

  // Spawning pads raised 1 block at y=1 with open trapdoors lining canal edges
  b.layer(
    1,
    {
      S: "stone_bricks",
      T: [T[0], { ...T[1] }],
    },
    [
      ".............",
      ".SSSST.TSSSS.",
      ".SSSST.TSSSS.",
      ".SSSST.TSSSS.",
      ".TTTT...TTTT.",
      ".............",
      ".............",
      ".............",
      ".TTTT...TTTT.",
      ".SSSST.TSSSS.",
      ".SSSST.TSSSS.",
      ".SSSST.TSSSS.",
      ".............",
    ],
  );

  b.socket("bottom", [0, 0, 0], "down");
  b.socket("top", [0, 4, 0], "up");
});

// Ground-level kill & hopper collection chamber beneath the drop chute
export const collectionChamber = part("collection_chamber", (b) => {
  b.fill([0, 0, 0], [6, 0, 6], "stone_bricks");
  b.fill([0, 1, 0], [6, 4, 6], "cobblestone", { mode: "walls" });

  // Center 3x3 hopper floor feeding into a double chest on the south face
  b.layer(
    1,
    {
      H: ["hopper", { facing: "south" }],
      C: ["chest", { facing: "south" }],
      S: "oak_slab",
    },
    [
      "...",
      "HHH",
      "HHH",
      "HHH",
      ".C.",
    ],
    { origin: [2, 1], overwrite: true },
  );

  // Viewing/kill slit on south wall with slabs
  b.fill([2, 2, 6], [4, 2, 6], "stone_brick_slab", { states: { type: "top" }, overwrite: true });
  b.carveBox([2, 1, 6], [4, 1, 6]);
  b.set([3, 1, 5], "chest", { facing: "south" }, { overwrite: true });
  b.set([2, 1, 6], "torch", undefined, { overwrite: true });
  b.set([4, 1, 6], "torch", undefined, { overwrite: true });

  // Ceiling connecting chamber walls to the drop tube, with 3x3 chute carved out
  b.fill([0, 4, 0], [6, 4, 6], "cobblestone", { overwrite: true });
  b.fill([1, 5, 1], [5, 7, 5], "cobblestone", { mode: "walls" });
  b.carveBox([2, 2, 2], [4, 7, 4]);
});

// Full mob farm: collection chamber + 3 stacked copies of spawningLayer + lightproof roof cap
export default part("mob_farm", (b) => {
  const base = b.place("collection", collectionChamber, { at: [3, 0, 3] });

  const stack = b.place("floor", spawningLayer, {
    align: { to: base, mode: "on_top_of" },
    repeat: { count: 3, step: [0, 4, 0] },
  });

  b.group("roof_cap", (g) => {
    const y = stack.box.maxY + 1;
    g.fill([stack.box.minX, y, stack.box.minZ], [stack.box.maxX, y, stack.box.maxZ], "deepslate_tile_slab", {
      states: { type: "bottom" },
    });
  });
});
