import { describe, expect, test } from "bun:test";
import { compilePart, part } from "../src/sdk";
import { analyzeWiring, formatWiringReport } from "../src/wiring";

describe("analyzeWiring - hoppers", () => {
  test("reports hopper outputs, non-containers, nothing, and push/above feeders", () => {
    const build = part("hopper_test", (b) => {
      b.set([0, 2, 0], "chest");
      b.set([0, 1, 0], "hopper", { facing: "east" });
      b.set([1, 1, 0], "hopper", { facing: "east" });
      b.set([2, 1, 0], "dropper", { facing: "south" });
      // Hopper pointing into nothing (down into air)
      b.set([4, 1, 0], "hopper", { facing: "down" });
      // Hopper pointing into solid non-container block
      b.set([6, 1, 0], "hopper", { facing: "east" });
      b.set([7, 1, 0], "stone");
    });

    const { grid } = compilePart(build);
    const report = analyzeWiring(grid);

    expect(report.hoppers).toHaveLength(4);
    const byPos = new Map(report.hoppers.map((h) => [h.pos.join(","), h]));

    expect(byPos.get("0,1,0")).toEqual({
      pos: [0, 1, 0],
      facing: "east",
      outputsTo: { pos: [1, 1, 0], block: "hopper", container: true },
      fedBy: [{ pos: [0, 2, 0], block: "chest", via: "above" }],
    });
    expect(byPos.get("1,1,0")).toEqual({
      pos: [1, 1, 0],
      facing: "east",
      outputsTo: { pos: [2, 1, 0], block: "dropper", container: true },
      fedBy: [{ pos: [0, 1, 0], block: "hopper", via: "push" }],
    });
    expect(byPos.get("4,1,0")).toEqual({
      pos: [4, 1, 0],
      facing: "down",
      outputsTo: null,
      fedBy: [],
    });
    expect(byPos.get("6,1,0")).toEqual({
      pos: [6, 1, 0],
      facing: "east",
      outputsTo: { pos: [7, 1, 0], block: "stone", container: false },
      fedBy: [],
    });

    const text = formatWiringReport(report);
    expect(text).toContain("(0,1,0) [east] -> hopper@(1,1,0) | fed by: chest@(0,2,0) (above)");
    expect(text).toContain("(4,1,0) [down] -> nothing");
    expect(text).toContain("(6,1,0) [east] -> stone@(7,1,0) [non-container]");
  });

  test("groups 3+ identical hopper patterns in compact text output", () => {
    const build = part("hopper_floor", (b) => {
      for (let x = 0; x < 5; x++) {
        b.set([x, 1, 0], "hopper", { facing: "down" });
        b.set([x, 0, 0], "chest");
      }
    });
    const { grid } = compilePart(build);
    const report = analyzeWiring(grid);
    expect(report.hoppers).toHaveLength(5);

    const text = formatWiringReport(report);
    expect(text).toContain("5x [down] -> chest");
    expect(text).toContain("+2 more");
  });
});

describe("analyzeWiring - redstone wire networks", () => {
  test("splits disconnected networks, follows step-ups, and respects wire connection direction", () => {
    const build = part("wire_test", (b) => {
      b.fill([0, 0, 0], [8, 0, 4], "stone");

      // Network 1: east-west wire along z=1 from x=1..3, stepping up at x=4,y=2,z=1
      b.set([1, 1, 1], "redstone_wire");
      b.set([2, 1, 1], "redstone_wire");
      b.set([3, 1, 1], "redstone_wire");
      b.set([4, 1, 1], "stone");
      b.set([4, 2, 1], "redstone_wire");
      // Piston next to straight wire (2,1,1) at (2,1,2) — wire runs E-W so does NOT point south into piston!
      b.set([2, 1, 2], "piston", { facing: "south" });
      // Redstone lamp at the end of wire (1,1,1) on west side (0,1,1) — wire points west into lamp!
      b.set([0, 1, 1], "redstone_lamp");
      // Observer watching the elevated wire (4,2,1) from (5,2,1) facing west
      b.set([5, 2, 1], "observer", { facing: "west" });

      // Network 2: separate wire at z=3 feeding a repeater and touching a comparator side
      b.set([1, 1, 3], "redstone_wire");
      b.set([2, 1, 3], "redstone_wire");
      // Repeater at (3,1,3) facing west (reads from wire at (2,1,3))
      b.set([3, 1, 3], "repeater", { facing: "west", delay: 2 });
      // Comparator at (1,1,4) facing west -> north side (1,1,3) is a side input!
      b.set([1, 1, 4], "comparator", { facing: "west" });
    });

    const { grid } = compilePart(build);
    const report = analyzeWiring(grid);

    expect(report.networks).toHaveLength(2);
    const net1 = report.networks[0];
    const net2 = report.networks[1];

    expect(net1.wireCount).toBe(4);
    // Lamp at (0,1,1) is powered; piston at (2,1,2) is NOT touched because wire runs E-W
    expect(net1.components.some((c) => c.block === "redstone_lamp" && c.pos.join(",") === "0,1,1")).toBe(true);
    expect(net1.components.some((c) => c.block === "piston")).toBe(false);
    // Observer watching (4,2,1) is detected as watched_by
    expect(net1.components.some((c) => c.block === "observer" && c.role === "watched_by")).toBe(true);

    expect(net2.wireCount).toBe(2);
    expect(net2.components).toContainEqual({ pos: [3, 1, 3], block: "repeater", role: "powers" });
    expect(net2.components).toContainEqual({ pos: [1, 1, 4], block: "comparator", role: "side_input" });
  });

  test("does not connect wires across a solid block cutting a step-up", () => {
    const build = part("cut_wire", (b) => {
      b.set([0, 0, 0], "stone");
      b.set([0, 1, 0], "redstone_wire");
      b.set([0, 2, 0], "stone"); // cuts step-up from (0,1,0) to (1,2,0)
      b.set([1, 1, 0], "stone");
      b.set([1, 2, 0], "redstone_wire");
    });

    const { grid } = compilePart(build);
    const report = analyzeWiring(grid);
    expect(report.networks).toHaveLength(2);
    expect(report.networks[0].wireCount).toBe(1);
    expect(report.networks[1].wireCount).toBe(1);
  });

  test("detects wire on top of hopper", () => {
    const build = part("wire_on_hopper", (b) => {
      b.set([0, 0, 0], "hopper", { facing: "down" });
      b.set([0, 1, 0], "redstone_wire");
    });
    const { grid } = compilePart(build);
    const report = analyzeWiring(grid);
    expect(report.networks).toHaveLength(1);
    expect(report.networks[0].components).toContainEqual({
      pos: [0, 0, 0],
      block: "hopper",
      role: "powers",
    });
  });
});

describe("analyzeWiring - torches, repeaters, comparators, observers", () => {
  test("reports attachments, reads (including comparator through solid block), and powered targets", () => {
    const build = part("comp_test", (b) => {
      b.fill([0, 0, 0], [8, 0, 3], "stone");
      // Wall torch attached to (1,1,1) facing east -> at (2,1,1), powering block above (2,2,1) and wire at (3,1,1)
      b.set([1, 1, 1], "stone");
      b.set([2, 1, 1], "redstone_wall_torch", { facing: "east" });
      b.set([2, 2, 1], "stone");
      b.set([3, 1, 1], "redstone_wire");

      // Comparator at (6,1,1) facing west reading chest at (4,1,1) through stone at (5,1,1), powering lamp at (7,1,1)
      b.set([4, 1, 1], "chest");
      b.set([5, 1, 1], "stone");
      b.set([6, 1, 1], "comparator", { facing: "west", mode: "subtract" });
      b.set([7, 1, 1], "redstone_lamp");

      // Observer at (0,1,3) facing east watching stone at (1,1,3), powering copper_bulb at (-1,1,3)
      b.set([1, 1, 3], "stone");
      b.set([0, 1, 3], "observer", { facing: "east" });
      b.set([-1, 1, 3], "copper_bulb");
    });

    const { grid } = compilePart(build);
    const report = analyzeWiring(grid);
    const byBlock = new Map(report.components.map((c) => [c.block, c]));

    const torch = byBlock.get("redstone_wall_torch")!;
    expect(torch.attachedTo).toEqual({ pos: [1, 1, 1], block: "stone" });
    expect(torch.powers).toContainEqual({ pos: [2, 2, 1], block: "stone" });
    expect(torch.powers).toContainEqual({ pos: [3, 1, 1], block: "redstone_wire" });
    // Must not power the block it's attached to
    expect(torch.powers.some((p) => p.pos.join(",") === "1,1,1")).toBe(false);

    const comp = byBlock.get("comparator")!;
    expect(comp.readsFrom).toEqual({
      pos: [4, 1, 1],
      block: "chest",
      through: { pos: [5, 1, 1], block: "stone" },
    });
    expect(comp.powers).toEqual([{ pos: [7, 1, 1], block: "redstone_lamp" }]);

    const obs = byBlock.get("observer")!;
    expect(obs.readsFrom).toEqual({ pos: [1, 1, 3], block: "stone" });
    expect(obs.powers).toEqual([{ pos: [-1, 1, 3], block: "copper_bulb" }]);

    const text = formatWiringReport(report);
    expect(text).toContain("redstone_wall_torch@(2,1,1) [east]: on stone@(1,1,1) -> powers redstone_wire@(3,1,1), stone@(2,2,1)");
    expect(text).toContain("comparator@(6,1,1) [west, subtract]: reads chest@(4,1,1) via stone@(5,1,1) -> powers redstone_lamp@(7,1,1)");
    expect(text).toContain("observer@(0,1,3) [east]: watches stone@(1,1,3) -> powers copper_bulb@(-1,1,3)");
  });

  test("returns empty string when build has no redstone or hoppers", () => {
    const build = part("plain_box", (b) => {
      b.fill([0, 0, 0], [2, 2, 2], "stone");
    });
    const { grid } = compilePart(build);
    expect(formatWiringReport(analyzeWiring(grid))).toBe("");
  });
});
