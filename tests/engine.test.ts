import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseMcfunction } from "../src/baseline";
import { lintGrid } from "../src/linter";
import { renderBuildSheet, renderComparisonImage } from "../src/renderer";
import { type SceneDoc, compileScene } from "../src/scene";
import { renderKeySlices } from "../src/slices";

const ROOT = join(import.meta.dir, "..");

describe("structured scene compiler", () => {
  test("compiles cottage example with zero lint errors", () => {
    const doc = JSON.parse(readFileSync(join(ROOT, "examples/cottage.json"), "utf8")) as SceneDoc;
    const compiled = compileScene(doc);
    expect(compiled.errors).toEqual([]);
    expect(compiled.grid.size).toBeGreaterThan(400);

    const lint = lintGrid(compiled.grid, { rooms: compiled.rooms, symmetry: doc.symmetry });
    expect(lint.errorCount).toBe(0);
    expect(lint.ok).toBe(true);
  });

  test("compiles edited cottage (wider porch, dormer, palette swap) cleanly", () => {
    const doc = JSON.parse(
      readFileSync(join(ROOT, "examples/cottage_edited.json"), "utf8"),
    ) as SceneDoc;
    const compiled = compileScene(doc);
    expect(compiled.errors).toEqual([]);

    const partBounds = compiled.grid.computePartBounds();
    const porch = partBounds.get("front_porch");
    expect(porch).toBeDefined();
    expect(porch!.maxX - porch!.minX + 1).toBe(9);
    expect(partBounds.has("front_dormer")).toBe(true);

    const lint = lintGrid(compiled.grid, { rooms: compiled.rooms, symmetry: doc.symmetry });
    expect(lint.errorCount).toBe(0);
    expect(lint.ok).toBe(true);
  });

  test("exports valid mcfunction that round-trips block count", () => {
    const doc = JSON.parse(readFileSync(join(ROOT, "examples/cottage.json"), "utf8")) as SceneDoc;
    const compiled = compileScene(doc);
    const mcfunc = compiled.grid.toMcfunction();
    const reparsed = parseMcfunction(mcfunc);
    expect(reparsed.errors).toEqual([]);
    expect(reparsed.grid.size).toBe(compiled.grid.size);
  });
});

describe("baseline parser and spatial linter", () => {
  test("catches floating blocks, roof leaks, malformed doors, and missing stair facing", () => {
    const src = readFileSync(join(ROOT, "examples/cottage_baseline.mcfunction"), "utf8");
    const parsed = parseMcfunction(src);
    expect(parsed.errors).toEqual([]);

    const lint = lintGrid(parsed.grid);
    expect(lint.ok).toBe(false);
    expect(lint.countsByCategory.floating).toBeGreaterThanOrEqual(1);
    expect(lint.countsByCategory.roof_leak).toBeGreaterThanOrEqual(1);
    expect(lint.countsByCategory.door_malformed).toBeGreaterThanOrEqual(1);
    expect(lint.countsByCategory.orientation).toBeGreaterThanOrEqual(1);
  });
});

describe("slices and PNG renderer", () => {
  test("renders annotated sheet, plain sheet, slices, and comparison PNG", () => {
    const doc = JSON.parse(readFileSync(join(ROOT, "examples/cottage_edited.json"), "utf8")) as SceneDoc;
    const compiled = compileScene(doc);
    const lint = lintGrid(compiled.grid, { rooms: compiled.rooms });

    const slices = renderKeySlices(compiled.grid, compiled.rooms);
    expect(slices).toContain("Floor Plan");
    expect(slices).toContain("Cross-Section");

    const annotated = renderBuildSheet(compiled.grid, {
      annotated: true,
      title: doc.name,
      lint,
    });
    expect(annotated.sheetPng.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");

    const base = parseMcfunction(
      readFileSync(join(ROOT, "examples/cottage_baseline.mcfunction"), "utf8"),
    );
    const baseLint = lintGrid(base.grid);
    const comp = renderComparisonImage(
      compiled.grid,
      base.grid,
      { title: "structured", lint },
      { title: "baseline", lint: baseLint },
    );
    expect(comp.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
  });
});
