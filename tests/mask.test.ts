import { describe, expect, test } from "bun:test";
import { readLeaveAloneMask, writeLeaveAloneMask } from "../src/mask";
import { compilePart, part } from "../src/sdk";
import { VoxelGrid } from "../src/voxel";

describe("VoxelGrid carve tracking", () => {
  test("tracks carved cells separately from untouched cells and clears on later set", () => {
    const grid = new VoxelGrid();
    grid.set(0, 0, 0, { id: "stone" });
    grid.set(2, 0, 0, { id: "stone" });
    grid.carve(1, 0, 0);
    expect(grid.isCarved(1, 0, 0)).toBe(true);
    expect(grid.isCarved(0, 0, 0)).toBe(false);

    // Setting air marks carved
    grid.set(0, 0, 0, { id: "air" });
    expect(grid.has(0, 0, 0)).toBe(false);
    expect(grid.isCarved(0, 0, 0)).toBe(true);

    // Later non-air set clears carved
    grid.set(1, 0, 0, { id: "glass" });
    expect(grid.has(1, 0, 0)).toBe(true);
    expect(grid.isCarved(1, 0, 0)).toBe(false);
  });

  test("SDK carve, carveBox, hollow fill, air set, layer _, and rotated place preserve carved cells", () => {
    const child = part("room", (b) => {
      b.fill([0, 0, 0], [2, 2, 2], "stone", { mode: "hollow" }); // (1,1,1) carved
      b.carve([2, 1, 1]); // doorway carved
      b.set([0, 1, 1], "air"); // air set -> carved
    });

    const main = part("main", (b) => {
      b.place("r", child, { at: [0, 0, 0] });
      // Pillar far away to create untouched air in bounding box
      b.set([4, 2, 2], "oak_planks");
    });

    const { grid } = compilePart(main);
    expect(grid.isCarved(1, 1, 1)).toBe(true);
    expect(grid.isCarved(2, 1, 1)).toBe(true);
    expect(grid.isCarved(0, 1, 1)).toBe(true);
    // (3, 1, 1) was never touched
    expect(grid.has(3, 1, 1)).toBe(false);
    expect(grid.isCarved(3, 1, 1)).toBe(false);

    const encoded = writeLeaveAloneMask(grid);
    const decoded = readLeaveAloneMask(encoded);
    expect(decoded.size).toEqual([5, 3, 3]);
    const at = (x: number, y: number, z: number) => decoded.untouched[(y * 3 + z) * 5 + x];

    // Placed block -> touched (0)
    expect(at(0, 0, 0)).toBe(0);
    expect(at(4, 2, 2)).toBe(0);
    // Explicitly carved -> touched (0)
    expect(at(1, 1, 1)).toBe(0);
    expect(at(2, 1, 1)).toBe(0);
    expect(at(0, 1, 1)).toBe(0);
    // Untouched air -> untouched (1)
    expect(at(3, 1, 1)).toBe(1);
    expect(at(4, 0, 0)).toBe(1);
  });

  test("encodes a 30x65x30 build compactly", () => {
    const grid = new VoxelGrid();
    grid.set(0, 0, 0, { id: "stone" });
    grid.set(29, 64, 29, { id: "stone" });
    for (let x = 5; x < 10; x++) {
      for (let z = 5; z < 10; z++) {
        grid.set(x, 10, z, { id: "stone" });
        grid.carve(x, 11, z);
      }
    }
    const buf = writeLeaveAloneMask(grid);
    expect(buf.length).toBeLessThan(128);
    const decoded = readLeaveAloneMask(buf);
    expect(decoded.size).toEqual([30, 65, 30]);
    expect(decoded.untouched[(11 * 30 + 6) * 30 + 6]).toBe(0); // carved
    expect(decoded.untouched[(10 * 30 + 6) * 30 + 6]).toBe(0); // stone
    expect(decoded.untouched[(12 * 30 + 6) * 30 + 6]).toBe(1); // untouched air
  });
});
