import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkLayers, formatLayersReport, type LayersReport } from "../src/check-layers";
import { readLitematic, writeLitematic } from "../src/litematic";
import { VoxelGrid } from "../src/voxel";

function fill(
  grid: VoxelGrid,
  x1: number,
  y1: number,
  z1: number,
  x2: number,
  y2: number,
  z2: number,
  id: string,
  states?: Record<string, string>,
): void {
  for (let x = x1; x <= x2; x++) {
    for (let y = y1; y <= y2; y++) {
      for (let z = z1; z <= z2; z++) {
        grid.set(x, y, z, states ? { id, states } : { id }, { allowOverwrite: true });
      }
    }
  }
}

const DIRS_6: [number, number, number][] = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1],
];

// Verify every disconnected layer's bridges are:
// 1. Inside air (do not overwrite existing blocks at y <= layer.y) and at y <= layer.y
// 2. Placeable in survival (every bridge block is 6-connected to an existing block at y <= layer.y or ground)
// 3. Sufficient to connect the entire layer when added as temporary stone blocks
function assertBridgesPlaceableAndConnect(
  grid: VoxelGrid,
  report: LayersReport,
  options?: { ground?: boolean },
): void {
  const bounds = grid.bounds();
  const minY = bounds?.minY ?? 0;

  for (const layer of report.layers) {
    if (layer.connected) {
      expect(layer.bridges).toEqual([]);
      continue;
    }
    expect(layer.unreachable).toBeFalsy();
    expect(layer.bridges.length).toBeGreaterThan(0);

    const bridgeKeys = new Set<string>();
    for (const [bx, by, bz] of layer.bridges) {
      expect(by).toBeLessThanOrEqual(layer.y);
      expect(grid.has(bx, by, bz)).toBe(false);
      bridgeKeys.add(`${bx},${by},${bz}`);
    }

    // Verify 6-connectivity of bridge blocks to existing world at y <= layer.y (or ground)
    const anchored = new Set<string>();
    const queue: [number, number, number][] = [];
    for (const [bx, by, bz] of layer.bridges) {
      const touchesWorld = DIRS_6.some(([dx, dy, dz]) => {
        const ny = by + dy;
        if (options?.ground && ny === minY - 1) return true;
        return ny <= layer.y && grid.has(bx + dx, ny, bz + dz);
      });
      if (touchesWorld) {
        const k = `${bx},${by},${bz}`;
        anchored.add(k);
        queue.push([bx, by, bz]);
      }
    }
    for (let head = 0; head < queue.length; head++) {
      const [bx, by, bz] = queue[head];
      for (const [dx, dy, dz] of DIRS_6) {
        const nk = `${bx + dx},${by + dy},${bz + dz}`;
        if (bridgeKeys.has(nk) && !anchored.has(nk)) {
          anchored.add(nk);
          queue.push([bx + dx, by + dy, bz + dz]);
        }
      }
    }
    expect(anchored.size).toBe(bridgeKeys.size);

    // Clone grid, add bridges as stone, and confirm layer is now connected
    const augmented = new VoxelGrid();
    for (const e of grid.entries()) {
      augmented.set(e.x, e.y, e.z, e.block, { allowOverwrite: true });
    }
    for (const [bx, by, bz] of layer.bridges) {
      augmented.set(bx, by, bz, { id: "dirt" });
    }
    const recheck = checkLayers(augmented, { y: layer.y, ground: options?.ground });
    expect(recheck.layers).toHaveLength(1);
    expect(recheck.layers[0].connected).toBe(true);
  }
}

describe("checkLayers", () => {
  test("empty grid and single block", () => {
    const empty = checkLayers(new VoxelGrid());
    expect(empty.ok).toBe(true);
    expect(empty.totalLayers).toBe(0);
    expect(empty.disconnectedLayers).toBe(0);

    const one = new VoxelGrid();
    one.set(0, 0, 0, { id: "stone" });
    const res = checkLayers(one);
    expect(res.ok).toBe(true);
    expect(res.totalLayers).toBe(1);
    expect(res.layers[0].connected).toBe(true);
    expect(res.layers[0].groups).toHaveLength(1);
  });

  test("single connected platform and 1-block-tall walls need no bridges", () => {
    const g = new VoxelGrid();
    fill(g, 0, 0, 0, 6, 0, 4, "stone");
    g.set(0, 1, 0, { id: "stone" });
    g.set(6, 1, 4, { id: "stone" });

    const report = checkLayers(g);
    expect(report.ok).toBe(true);
    expect(report.totalLayers).toBe(2);
    expect(report.disconnectedLayers).toBe(0);
    expect(report.totalBridges).toBe(0);
  });

  test("horizontal gap prevents parkour and finds exact bridge", () => {
    const g = new VoxelGrid();
    fill(g, 0, 0, 0, 1, 0, 1, "stone");
    fill(g, 4, 0, 0, 5, 0, 1, "stone");

    const report = checkLayers(g);
    expect(report.ok).toBe(false);
    expect(report.disconnectedLayers).toBe(1);
    expect(report.layers[0].groups).toHaveLength(2);
    expect(report.layers[0].bridges).toHaveLength(2);
    assertBridgesPlaceableAndConnect(g, report);
  });

  test("circular diagonal ring is walkable unless corner squeeze is blocked by walls", () => {
    const ring = new VoxelGrid();
    for (const [x, z] of [
      [1, 0],
      [2, 1],
      [1, 2],
      [0, 1],
    ]) {
      ring.set(x, 0, z, { id: "stone" });
    }
    expect(checkLayers(ring).ok).toBe(true);

    // Two platforms touching diagonally at (0,0,0) and (1,0,1), pinched by fences at (1,1,0) and (0,1,1)
    const pinchedFence = new VoxelGrid();
    pinchedFence.set(0, 0, 0, { id: "stone" });
    pinchedFence.set(1, 0, 1, { id: "stone" });
    pinchedFence.set(1, 0, 0, { id: "stone" });
    pinchedFence.set(0, 0, 1, { id: "stone" });
    pinchedFence.set(1, 1, 0, { id: "oak_fence" });
    pinchedFence.set(0, 1, 1, { id: "oak_fence" });
    pinchedFence.set(0, 1, 0, { id: "redstone_wire" });
    pinchedFence.set(1, 1, 1, { id: "redstone_wire" });
    const r = checkLayers(pinchedFence, { y: 1 });
    expect(r.layers[0].connected).toBe(false);
    expect(r.layers[0].groups).toHaveLength(2);
    assertBridgesPlaceableAndConnect(pinchedFence, r);
  });

  test("floating diagonal gap requires face-placeable 6-connected bridge blocks", () => {
    const g = new VoxelGrid();
    g.set(0, 0, 0, { id: "stone" });
    g.set(2, 0, 2, { id: "stone" });

    const report = checkLayers(g);
    expect(report.layers[0].connected).toBe(false);
    // Single floating block at (1,0,1) is impossible to place in survival; needs 2 face-supported blocks
    expect(report.layers[0].bridges).toHaveLength(2);
    assertBridgesPlaceableAndConnect(g, report);
  });

  test("two tall pillars on shared floor switch from step blocks to skybridge as height grows", () => {
    const g = new VoxelGrid();
    fill(g, 0, 0, 0, 6, 0, 0, "stone");
    fill(g, 0, 1, 0, 0, 4, 0, "stone");
    fill(g, 6, 1, 0, 6, 4, 0, "stone");

    const report = checkLayers(g);
    expect(report.layers[0].connected).toBe(true); // y=0
    expect(report.layers[1].connected).toBe(true); // y=1
    // y=2: 2 step blocks on floor beats 5-block skybridge
    expect(report.layers[2].connected).toBe(false);
    expect(report.layers[2].bridges).toHaveLength(2);
    // y=3: 4 stepped blocks via floor beats 5-block skybridge
    expect(report.layers[3].connected).toBe(false);
    expect(report.layers[3].bridges).toHaveLength(4);
    // y=4: 5-block horizontal skybridge beats 6+ stair blocks
    expect(report.layers[4].connected).toBe(false);
    expect(report.layers[4].bridges).toHaveLength(5);
    assertBridgesPlaceableAndConnect(g, report);
  });

  test("floating balcony above floor uses 3-block support staircase instead of long skybridge", () => {
    const g = new VoxelGrid();
    fill(g, 0, 0, 0, 12, 0, 0, "stone");
    // Left tower with ladder all the way up to y=3
    fill(g, 0, 1, 0, 0, 3, 0, "stone");
    fill(g, 1, 1, 0, 1, 3, 0, "ladder", { facing: "east" });
    // Floating balcony at (12, 3, 0) with air underneath at y=1,2
    g.set(12, 3, 0, { id: "stone" });

    const r = checkLayers(g, { y: 3 });
    expect(r.layers[0].connected).toBe(false);
    expect(r.layers[0].groups).toHaveLength(2);
    // Climbing from floor: (10,1,0) + support (11,1,0) + step (11,2,0) = 3 blocks (beats 11-block skybridge!)
    expect(r.layers[0].bridges).toHaveLength(3);
    assertBridgesPlaceableAndConnect(g, r);
  });

  test("one-way safe drop is not mutually walkable, but drop + ladder loop is (SCC)", () => {
    const oneWay = new VoxelGrid();
    fill(oneWay, 0, 0, 0, 8, 0, 0, "stone");
    // Left tower height 3: sheer drop, no way back up
    fill(oneWay, 1, 1, 0, 1, 3, 0, "stone");
    // Right tower height 3: stairs up from floor
    fill(oneWay, 7, 1, 0, 7, 3, 0, "stone");
    oneWay.set(5, 1, 0, { id: "stone" });
    oneWay.set(6, 2, 0, { id: "stone" });

    const y3 = checkLayers(oneWay, { y: 3 });
    expect(y3.layers[0].connected).toBe(false);
    expect(y3.layers[0].groups).toHaveLength(2);
    // Only left tower needs stairs (2 blocks: (3,1,0) and (2,2,0) + support? No, (2,1,0) + (2,2,0) + (3,1,0) = 3, or (2,2,0) anchored to (1,2,0)!
    // Wait: (2,2,0) IS face-adjacent to (1,2,0)! So (3,1,0) on floor + (2,2,0) on tower face = 2 blocks!)
    expect(y3.layers[0].bridges).toHaveLength(2);
    assertBridgesPlaceableAndConnect(oneWay, y3);

    // Add a ladder on the left tower -> now mutually reachable!
    fill(oneWay, 2, 1, 0, 2, 3, 0, "ladder", { facing: "east" });
    expect(checkLayers(oneWay, { y: 3 }).layers[0].connected).toBe(true);
  });

  test("ladders, scaffolding, and water elevator connect vertical levels", () => {
    for (const climbId of ["ladder", "scaffolding", "water"]) {
      const g = new VoxelGrid();
      fill(g, 0, 0, 0, 6, 0, 0, "stone");
      fill(g, 0, 1, 0, 0, 4, 0, "stone");
      fill(g, 6, 1, 0, 6, 4, 0, "stone");
      fill(g, 1, 1, 0, 1, 4, 0, climbId, climbId === "ladder" ? { facing: "east" } : undefined);
      fill(g, 5, 1, 0, 5, 4, 0, climbId, climbId === "ladder" ? { facing: "west" } : undefined);
      expect(checkLayers(g).ok).toBe(true);
    }
  });

  test("ceiling headroom: 1-high tunnel blocks, 2-high tunnel passes, top-slab over bottom-slab passes", () => {
    // 1-high ceiling at (4,2,0) blocks walking along floor y=0
    const low = new VoxelGrid();
    fill(low, 0, 0, 0, 8, 0, 0, "stone");
    low.set(1, 1, 0, { id: "stone" });
    low.set(0, 2, 0, { id: "stone" });
    low.set(7, 1, 0, { id: "stone" });
    low.set(8, 2, 0, { id: "stone" });
    low.set(4, 2, 0, { id: "stone" });
    const rLow = checkLayers(low, { y: 2 });
    expect(rLow.layers[0].connected).toBe(false);
    expect(rLow.layers[0].groups).toHaveLength(3);
    assertBridgesPlaceableAndConnect(low, rLow);

    // 2-high ceiling at (4,3,0) leaves y=1..2 clear underneath -> connected!
    const high = new VoxelGrid();
    fill(high, 0, 0, 0, 8, 0, 0, "stone");
    fill(high, 0, 1, 0, 0, 3, 0, "stone");
    fill(high, 1, 1, 0, 1, 3, 0, "ladder", { facing: "east" });
    fill(high, 8, 1, 0, 8, 3, 0, "stone");
    fill(high, 7, 1, 0, 7, 3, 0, "ladder", { facing: "west" });
    high.set(4, 3, 0, { id: "stone" });
    fill(high, 3, 1, 0, 3, 3, 0, "scaffolding"); // climbable beside (4,3,0), leaving (4,1..2,0) clear!
    expect(checkLayers(high, { y: 3 }).layers[0].connected).toBe(true);

    // Bottom slab floor at y=0 (surf=0.5) under top slab ceiling at y=2 (bot=2.5): 2.0 clearance >= 1.8 -> passable!
    const cleanSlab = new VoxelGrid();
    fill(cleanSlab, 0, 0, 0, 4, 0, 0, "stone_slab", { type: "bottom" });
    cleanSlab.set(2, 2, 0, { id: "stone_slab", states: { type: "top" } });
    cleanSlab.set(2, 1, 1, { id: "ladder", states: { facing: "south" } });
    cleanSlab.set(2, 2, 1, { id: "ladder", states: { facing: "south" } });
    cleanSlab.set(2, 0, 1, { id: "stone_slab", states: { type: "bottom" } });
    cleanSlab.set(0, 1, 0, { id: "stone_slab", states: { type: "bottom" } }); // surf=1.5 (1.0 jump from 0.5)
    cleanSlab.set(4, 1, 0, { id: "stone_slab", states: { type: "bottom" } });
    cleanSlab.set(0, 2, 0, { id: "torch" });
    cleanSlab.set(4, 2, 0, { id: "torch" });
    expect(checkLayers(cleanSlab, { y: 2 }).layers[0].connected).toBe(true);
  });

  test("slabs vs bottom stairs entry height physics", () => {
    // Bottom slab at y=0 (0.5) to full stone at y=1 (2.0): +1.5 > 1.25 -> disconnected
    const slabToStone = new VoxelGrid();
    fill(slabToStone, 0, 0, 0, 2, 0, 0, "stone_slab", { type: "bottom" });
    slabToStone.set(0, 1, 0, { id: "stone" });
    slabToStone.set(2, 1, 0, { id: "stone" });
    const r1 = checkLayers(slabToStone, { y: 1 });
    expect(r1.layers[0].connected).toBe(false);
    expect(r1.layers[0].bridges).toEqual([[1, 1, 0]]);
    assertBridgesPlaceableAndConnect(slabToStone, r1);

    // Bottom slab at y=0 (0.5) to bottom stairs at y=1 (entry=1.5, top=2.0): +1.0 <= 1.25 -> connected!
    const slabToStairs = new VoxelGrid();
    fill(slabToStairs, 0, 0, 0, 2, 0, 0, "stone_slab", { type: "bottom" });
    slabToStairs.set(0, 1, 0, { id: "stone_stairs", states: { facing: "west", half: "bottom" } });
    slabToStairs.set(2, 1, 0, { id: "stone_stairs", states: { facing: "east", half: "bottom" } });
    expect(checkLayers(slabToStairs, { y: 1 }).layers[0].connected).toBe(true);
  });

  test("fences block crossing but isolated fence posts and fence-only layers stay connected", () => {
    const divided = new VoxelGrid();
    fill(divided, 0, 0, 0, 6, 0, 2, "stone");
    fill(divided, 3, 1, 0, 3, 1, 2, "oak_fence");
    divided.set(0, 1, 1, { id: "stone" });
    divided.set(6, 1, 1, { id: "stone" });
    const rDiv = checkLayers(divided, { y: 1 });
    expect(rDiv.layers[0].connected).toBe(false);
    expect(rDiv.layers[0].groups).toHaveLength(2);
    assertBridgesPlaceableAndConnect(divided, rDiv);

    const posts = new VoxelGrid();
    fill(posts, 0, 0, 0, 6, 0, 2, "stone");
    posts.set(0, 1, 1, { id: "oak_fence" });
    posts.set(6, 1, 1, { id: "oak_fence" });
    expect(checkLayers(posts, { y: 1 }).layers[0].connected).toBe(true);

    const wallOnly = new VoxelGrid();
    fill(wallOnly, 0, 0, 0, 6, 0, 2, "stone");
    fill(wallOnly, 3, 1, 0, 3, 1, 2, "oak_fence");
    expect(checkLayers(wallOnly, { y: 1 }).layers[0].connected).toBe(true);
  });

  test("wooden doors are passable while closed iron doors block walking", () => {
    const makeFenceDoor = (doorId: string) => {
      const g = new VoxelGrid();
      fill(g, 0, 0, 0, 4, 0, 2, "stone");
      g.set(2, 1, 0, { id: "oak_fence" });
      g.set(2, 1, 2, { id: "oak_fence" });
      g.set(2, 1, 1, { id: doorId, states: { facing: "east", half: "lower", open: "false" } });
      g.set(0, 1, 1, { id: "stone" });
      g.set(4, 1, 1, { id: "stone" });
      return g;
    };
    expect(checkLayers(makeFenceDoor("oak_door"), { y: 1 }).layers[0].connected).toBe(true);
    expect(checkLayers(makeFenceDoor("iron_door"), { y: 1 }).layers[0].connected).toBe(false);

    // Freestanding 2-high oak door on floor stays connected on y=2 via two-below fallback
    const freestanding = new VoxelGrid();
    fill(freestanding, 0, 0, 0, 4, 0, 0, "stone");
    freestanding.set(0, 1, 0, { id: "oak_door", states: { facing: "east", half: "lower" } });
    freestanding.set(0, 2, 0, { id: "oak_door", states: { facing: "east", half: "upper" } });
    freestanding.set(4, 1, 0, { id: "oak_door", states: { facing: "west", half: "lower" } });
    freestanding.set(4, 2, 0, { id: "oak_door", states: { facing: "west", half: "upper" } });
    expect(checkLayers(freestanding).ok).toBe(true);
  });

  test("non-standable blocks: redstone, wall torches, water, lava, and campfires", () => {
    const rs = new VoxelGrid();
    fill(rs, 0, 0, 0, 4, 0, 0, "stone");
    rs.set(0, 1, 0, { id: "redstone_wire" });
    rs.set(4, 1, 0, { id: "redstone_wire" });
    expect(checkLayers(rs, { y: 1 }).layers[0].connected).toBe(true);

    // Wall torch on connected wall stays in the wall's group
    const wall = new VoxelGrid();
    fill(wall, 0, 0, 0, 3, 2, 0, "stone");
    wall.set(1, 2, 1, { id: "wall_torch", states: { facing: "south" } });
    expect(checkLayers(wall).ok).toBe(true);

    // Lava channel forces bridging around hazard without overwriting lava
    const lava = new VoxelGrid();
    fill(lava, 0, 0, 0, 4, 0, 0, "stone");
    fill(lava, 1, 1, 0, 3, 1, 0, "lava");
    lava.set(0, 1, 0, { id: "stone" });
    lava.set(4, 1, 0, { id: "stone" });
    const rLava = checkLayers(lava, { y: 1 });
    expect(rLava.layers[0].connected).toBe(false);
    expect(rLava.layers[0].bridges.every(([x, y, z]) => !(y === 1 && z === 0 && x >= 1 && x <= 3))).toBe(true);
    assertBridgesPlaceableAndConnect(lava, rLava);

    // Lit campfire is a hazard, unlit campfire is standable
    const campLit = new VoxelGrid();
    campLit.set(0, 0, 0, { id: "stone" });
    campLit.set(1, 0, 0, { id: "campfire", states: { lit: "true" } });
    campLit.set(2, 0, 0, { id: "stone" });
    expect(checkLayers(campLit).ok).toBe(false);

    const campUnlit = new VoxelGrid();
    campUnlit.set(0, 0, 0, { id: "stone" });
    campUnlit.set(1, 0, 0, { id: "campfire", states: { lit: "false" } });
    campUnlit.set(2, 0, 0, { id: "stone" });
    expect(checkLayers(campUnlit).ok).toBe(true);
  });

  test("Steiner tree optimality: 3-island Y-junction, 3-island triangle, 4-island cross, 8-island Prim", () => {
    // 3-island Y-junction -> exact 7 blocks (beats 8-block pairwise MST)
    const yShape = new VoxelGrid();
    yShape.set(0, 0, 3, { id: "stone" });
    yShape.set(6, 0, 3, { id: "stone" });
    yShape.set(3, 0, 0, { id: "stone" });
    const rY = checkLayers(yShape);
    expect(rY.layers[0].groups).toHaveLength(3);
    expect(rY.layers[0].bridges).toHaveLength(7);
    assertBridgesPlaceableAndConnect(yShape, rY);

    // 3-island diagonal triangle -> exact 3 face-placeable blocks
    const tri = new VoxelGrid();
    tri.set(0, 0, 0, { id: "stone" });
    tri.set(2, 0, 2, { id: "stone" });
    tri.set(4, 0, 0, { id: "stone" });
    const rTri = checkLayers(tri);
    expect(rTri.layers[0].groups).toHaveLength(3);
    expect(rTri.layers[0].bridges).toHaveLength(3);
    assertBridgesPlaceableAndConnect(tri, rTri);

    // 4-island cross -> exact 4-block face-supported diagonal diamond via Dreyfus-Wagner + pruning (beats 5-block cross)
    const cross = new VoxelGrid();
    cross.set(0, 0, 2, { id: "stone" });
    cross.set(4, 0, 2, { id: "stone" });
    cross.set(2, 0, 0, { id: "stone" });
    cross.set(2, 0, 4, { id: "stone" });
    const rCross = checkLayers(cross);
    expect(rCross.layers[0].groups).toHaveLength(4);
    expect(rCross.layers[0].bridges).toHaveLength(4);
    assertBridgesPlaceableAndConnect(cross, rCross);

    // 8-island fallback (Steiner Prim + pruning)
    const eight = new VoxelGrid();
    for (let i = 0; i < 8; i++) {
      eight.set((i % 4) * 3, 0, Math.floor(i / 4) * 3, { id: "stone" });
    }
    const rEight = checkLayers(eight);
    expect(rEight.layers[0].groups).toHaveLength(8);
    assertBridgesPlaceableAndConnect(eight, rEight);
  });

  test("negative coordinates and --ground option", () => {
    const g = new VoxelGrid();
    fill(g, -5, -3, -2, -5, -1, -2, "stone");
    fill(g, -2, -3, -2, -2, -1, -2, "stone");

    const noGround = checkLayers(g);
    expect(noGround.layers[0].y).toBe(-3);
    expect(noGround.layers[0].connected).toBe(false);
    expect(noGround.layers[0].bridges).toEqual([
      [-4, -3, -2],
      [-3, -3, -2],
    ]);
    assertBridgesPlaceableAndConnect(g, noGround);

    // With ground at y=-4: y=-3 is connected via ground; y=-2 needs 2 step blocks on ground (or 2 horizontal)!
    const withGround = checkLayers(g, { ground: true });
    expect(withGround.layers[0].y).toBe(-3);
    expect(withGround.layers[0].connected).toBe(true);
    expect(withGround.layers[1].y).toBe(-2);
    expect(withGround.layers[1].connected).toBe(false);
    expect(withGround.layers[1].bridges).toHaveLength(2);
    assertBridgesPlaceableAndConnect(g, withGround, { ground: true });
  });
});

describe("CLI end-to-end with demo .litematic", () => {
  const workDir = mkdtempSync(join(tmpdir(), "mcai-check-layers-"));
  const demoPath = join(workDir, "twin-towers.litematic");

  afterAll(() => {
    rmSync(workDir, { recursive: true, force: true });
  });

  test("writes demo .litematic and runs `mcai check layers` (text, --all, --y, --ground, --json)", async () => {
    const demo = new VoxelGrid();
    fill(demo, 0, 0, 0, 8, 0, 4, "stone_bricks");
    fill(demo, 0, 1, 0, 1, 3, 1, "stone_bricks");
    fill(demo, 7, 1, 0, 8, 3, 1, "stone_bricks");
    demo.set(4, 3, 4, { id: "oak_planks" });
    fill(demo, 0, 4, 0, 8, 4, 1, "stone_bricks");

    writeFileSync(demoPath, writeLitematic(demo, { name: "twin_towers" }));

    const reloaded = readLitematic(Buffer.from(await Bun.file(demoPath).arrayBuffer()));
    const directReport = checkLayers(reloaded);
    expect(directReport.totalLayers).toBe(5);
    expect(directReport.layers[0].connected).toBe(true);
    expect(directReport.layers[1].connected).toBe(true);
    expect(directReport.layers[2].connected).toBe(false);
    expect(directReport.layers[2].groups).toHaveLength(2);
    expect(directReport.layers[3].connected).toBe(false);
    expect(directReport.layers[3].groups).toHaveLength(3);
    expect(directReport.layers[4].connected).toBe(true);
    assertBridgesPlaceableAndConnect(reloaded, directReport);

    const cliPath = join(import.meta.dir, "../src/cli.ts");
    const env = { ...process.env, MCAI_AUTO_UPDATE: "0" };

    const jsonProc = Bun.spawnSync(["bun", "run", cliPath, "check", "layers", demoPath, "--json"], { env });
    expect(jsonProc.exitCode).toBe(0);
    const parsed = JSON.parse(jsonProc.stdout.toString());
    expect(parsed.ok).toBe(false);
    expect(parsed.label).toBe("twin-towers.litematic");
    expect(parsed.totalLayers).toBe(5);
    expect(parsed.disconnectedLayers).toBe(2);
    expect(parsed.layers[2].y).toBe(2);
    expect(parsed.layers[2].bridges).toHaveLength(2);
    expect(parsed.layers[3].y).toBe(3);
    expect(parsed.layers[3].groups).toHaveLength(3);

    const txtProc = Bun.spawnSync(["bun", "run", cliPath, "check", "layers", demoPath, "--all"], { env });
    expect(txtProc.exitCode).toBe(0);
    const out = txtProc.stdout.toString();
    expect(out).toContain("Layer check: twin-towers.litematic");
    expect(out).toContain("2 of 5 layer(s) disconnected");
    expect(out).toContain("y=0: ok");
    expect(out).toContain("y=2: 2 groups");
    expect(out).toContain("y=3: 3 groups");
    expect(out).toContain("y=4: ok");

    const yProc = Bun.spawnSync(["bun", "run", cliPath, "check", "layers", demoPath, "--y", "2"], { env });
    expect(yProc.exitCode).toBe(0);
    const yOut = yProc.stdout.toString();
    expect(yOut).toContain("y=2: 2 groups");
    expect(yOut).not.toContain("y=3:");

    const flat = new VoxelGrid();
    fill(flat, 0, 0, 0, 2, 0, 2, "stone");
    expect(formatLayersReport(checkLayers(flat), "flat.litematic")).toContain(
      "All 1 layer(s) walkable (0 temporary bridge blocks needed)",
    );
  });
});
