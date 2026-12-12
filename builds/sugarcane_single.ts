import { part } from "../src/index";

// The observer watches the third cane block, not the one the piston pushes,
// so the piston head moving never retriggers it.
export default part("sugarcane_single", (b) => {
  b.fill([0, 0, 0], [3, 0, 2], "smooth_stone");

  b.layer(1, { S: "sand", W: "water", "#": "smooth_stone" }, [
    "..#.",
    ".SW#",
    "..#.",
  ]);

  b.set([1, 2, 1], "sugar_cane");
  b.set([3, 2, 1], "smooth_stone");

  b.set([2, 3, 1], "piston", { facing: "west" });
  b.set([3, 3, 1], "redstone_wire", { east: "side", west: "side", north: "none", south: "none" });

  b.set([2, 4, 1], "observer", { facing: "west" });
  b.set([3, 4, 1], "smooth_stone");
});
