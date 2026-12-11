import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseMcfunction } from "../src/baseline";
import { lintGrid } from "../src/linter";
import { loadBuild } from "../src/loader";
import { MinecraftModelResolver } from "../src/mcmodels";
import { renderBuildSheet, renderComparisonImage } from "../src/renderer";
import { compilePart, part } from "../src/sdk";
import { renderHorizontalSlice } from "../src/slices";

const ROOT = join(import.meta.dir, "..");

describe("composable TypeScript SDK", () => {
  test("auto-rotates and auto-mirrors redstone facings, axes, and door hinges", () => {
    const unit = part("unit", (b) => {
      b.fill([0, 0, 0], [2, 0, 1], "stone");
      b.set([0, 1, 0], "repeater", { facing: "east", delay: "3" });
      b.set([1, 1, 0], "observer", { facing: "north" });
      b.set([2, 1, 0], "oak_log", { axis: "x" });
      b.door([0, 1, 1], "oak_door", "north", { hinge: "left" });
      b.socket("out", [2, 1, 0], "east");
    });

    const composed = part("test_transforms", (b) => {
      b.place("rot90", unit, { at: [0, 0, 0], rotate: 90 });
      b.place("mirX", unit, { at: [10, 0, 0], mirror: "x" });
    });

    const compiled = compilePart(composed);
    expect(compiled.errors).toEqual([]);

    // Under rotate=90 CW: east -> south, north -> east, axis x -> z
    const rotEntries = compiled.grid.filter({ focus: "rot90" }).entries();
    const repRot = rotEntries.find((e) => e.block.id === "repeater");
    const obsRot = rotEntries.find((e) => e.block.id === "observer");
    const logRot = rotEntries.find((e) => e.block.id === "oak_log");
    expect(repRot?.block.states?.facing).toBe("south");
    expect(repRot?.block.states?.delay).toBe("3");
    expect(obsRot?.block.states?.facing).toBe("east");
    expect(logRot?.block.states?.axis).toBe("z");

    // Under mirror="x": east -> west, door hinge left -> right
    const mirEntries = compiled.grid.filter({ focus: "mirX" }).entries();
    const repMir = mirEntries.find((e) => e.block.id === "repeater");
    const doorMir = mirEntries.find((e) => e.block.id === "oak_door");
    expect(repMir?.block.states?.facing).toBe("west");
    expect(doorMir?.block.states?.hinge).toBe("right");
  });

  test("snaps modules together via sockets with autoRotate", () => {
    const sender = part("sender", (b) => {
      b.fill([0, 0, 0], [1, 0, 0], "stone");
      b.set([0, 1, 0], "repeater", { facing: "east" });
      b.socket("out", [1, 1, 0], "east");
    });
    const receiver = part("receiver", (b) => {
      b.fill([0, 0, 0], [1, 0, 0], "stone");
      b.set([0, 1, 0], "observer", { facing: "west" });
      b.set([1, 1, 0], "sticky_piston", { facing: "east" });
      b.socket("in", [0, 1, 0], "west");
    });

    const world = part("snap_test", (b) => {
      const s = b.place("s", sender, { at: [0, 0, 0], rotate: 90 });
      b.place("r", receiver, {
        snap: { mySocket: "in", to: s, socket: "out", autoRotate: true },
        overwrite: true,
      });
    });

    const compiled = compilePart(world);
    expect(compiled.errors).toEqual([]);
    const rObs = compiled.grid.filter({ focus: "r" }).entries().find((e) => e.block.id === "observer");
    const rPiston = compiled.grid.filter({ focus: "r" }).entries().find((e) => e.block.id === "sticky_piston");
    // Sender rotated 90 -> out faces south -> receiver auto-rotates so in faces north and piston faces south
    expect(rObs?.block.states?.facing).toBe("north");
    expect(rPiston?.block.states?.facing).toBe("south");
  });
});

describe("diverse examples and multi-scale inspection", () => {
  test("redstone contraption passes lint and shows directional arrows in slices", async () => {
    const loaded = await loadBuild(join(ROOT, "examples/redstone_clock_piston.ts"));
    expect(loaded.errors).toEqual([]);
    expect(loaded.lint.ok).toBe(true);
    expect(loaded.lint.errorCount).toBe(0);

    const slice = renderHorizontalSlice(loaded.grid, 1);
    expect(slice).toContain(">");
    expect(slice).toContain("<");
    expect(slice).toContain("Technical/Redstone blocks on y=1");
  });

  test("mob farm compiles standalone unit via --export and full stacked farm cleanly", async () => {
    const unit = await loadBuild(join(ROOT, "examples/mob_farm.ts"), { exportName: "spawningLayer" });
    expect(unit.errors).toEqual([]);
    expect(unit.lint.ok).toBe(true);

    const full = await loadBuild(join(ROOT, "examples/mob_farm.ts"));
    expect(full.errors).toEqual([]);
    expect(full.lint.ok).toBe(true);
    expect(full.grid.size).toBeGreaterThan(unit.grid.size * 3);
  });

  test("castle keep passes lint and isolates nested throne_room via --focus", async () => {
    const full = await loadBuild(join(ROOT, "examples/castle_keep.ts"));
    expect(full.errors).toEqual([]);
    expect(full.lint.ok).toBe(true);

    const focused = await loadBuild(join(ROOT, "examples/castle_keep.ts"), {
      focus: "castle_keep/interior/throne_room",
    });
    expect(focused.grid.size).toBeGreaterThan(80);
    expect(focused.grid.size).toBeLessThan(full.grid.size / 5);

    const rendered = renderBuildSheet(focused.grid, {
      annotated: true,
      title: focused.label,
      focusPrefix: "castle_keep/interior/throne_room",
      lint: focused.lint,
    });
    expect(rendered.sheetPng.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
  });

  test("baseline linter catches unsupported redstone, floating blocks, and missing facing", () => {
    const src = readFileSync(join(ROOT, "examples/baseline_redstone.mcfunction"), "utf8");
    const parsed = parseMcfunction(src);
    expect(parsed.errors).toEqual([]);

    const lint = lintGrid(parsed.grid);
    expect(lint.ok).toBe(false);
    expect(lint.countsByCategory.floating).toBeGreaterThanOrEqual(1);
    expect(lint.countsByCategory.redstone_support).toBeGreaterThanOrEqual(1);
    expect(lint.countsByCategory.orientation).toBeGreaterThanOrEqual(1);
  });

  test("renders comparison image between TS redstone and raw baseline", async () => {
    const tsBuild = await loadBuild(join(ROOT, "examples/redstone_clock_piston.ts"));
    const baseBuild = await loadBuild(join(ROOT, "examples/baseline_redstone.mcfunction"));
    const png = renderComparisonImage(
      tsBuild.grid,
      baseBuild.grid,
      { title: tsBuild.label, lint: tsBuild.lint },
      { title: baseBuild.label, lint: baseBuild.lint },
    );
    expect(png.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
  });
});

describe("minecraft model resolver", () => {
  test("resolves real per-face textures, rotations, crossed plants, and multipart redstone", () => {
    const resolver = new MinecraftModelResolver();

    const obsWest = resolver.resolve({ id: "observer", states: { facing: "west" } });
    const frontQuad = obsWest.quads.find((q) => q.texture === "block/observer_front");
    const backQuad = obsWest.quads.find((q) => q.texture === "block/observer_back");
    expect(frontQuad).toBeDefined();
    expect(backQuad).toBeDefined();
    expect(frontQuad!.normal[0]).toBeLessThan(-0.9); // facing west (-X)
    expect(backQuad!.normal[0]).toBeGreaterThan(0.9); // output dot facing east (+X)

    const pistonWest = resolver.resolve({ id: "piston", states: { facing: "west" } });
    const headQuad = pistonWest.quads.find((q) => q.texture === "block/piston_top");
    expect(headQuad).toBeDefined();
    expect(headQuad!.normal[0]).toBeLessThan(-0.9);

    const cane = resolver.resolve({ id: "sugar_cane" });
    expect(cane.quads.length).toBe(4);
    expect(cane.quads[0].doubleSided).toBe(true);
    expect(cane.quads[0].tint).toBeDefined();

    const wire = resolver.resolve({
      id: "redstone_wire",
      states: { east: "side", west: "side", north: "none", south: "none" },
    });
    expect(wire.quads.some((q) => q.texture.includes("redstone_dust"))).toBe(true);
  });
});
