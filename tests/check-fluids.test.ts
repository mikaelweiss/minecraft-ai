import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  buildFluidCheckReport,
  checkFluids,
  computePlacementY,
  formatFluidCheckReport,
  normalizeDimension,
  validateFluidCheckOptions,
} from "../src/check-fluids";
import { readLitematic, writeLitematic } from "../src/litematic";
import { loadBuild } from "../src/loader";
import { readStructureNbt, writeStructureNbt } from "../src/nbt";
import { VoxelGrid } from "../src/voxel";

const ROOT = resolve(import.meta.dir, "..");
const CLEAN_FIXTURE = join(ROOT, "tests/fixtures/fluid-clean.litematic");
const LEAK_FIXTURE = join(ROOT, "tests/fixtures/fluid-leak.litematic");

describe("fluid check fixtures", () => {
  test("fluid-clean.litematic seals water away from redstone and chest", async () => {
    const loaded = await loadBuild(CLEAN_FIXTURE);
    expect(loaded.mode).toBe("litematic");
    expect(loaded.errors).toEqual([]);
    expect(loaded.lint.ok).toBe(true);

    const grid = readLitematic(readFileSync(CLEAN_FIXTURE));
    expect(grid.bounds()).toEqual({ minX: 0, minY: 0, minZ: 0, maxX: 4, maxY: 1, maxZ: 2 });
    expect(grid.get(1, 1, 1)?.id).toBe("water");
    expect(grid.get(0, 1, 1)?.id).toBe("stone");
    expect(grid.get(2, 1, 1)?.id).toBe("stone");
    expect(grid.get(3, 1, 1)?.id).toBe("redstone_wire");
    expect(grid.get(4, 1, 1)?.id).toBe("chest");

    const nbt = writeStructureNbt(grid);
    expect(nbt.size).toEqual([5, 2, 3]);
    expect(nbt.origin).toEqual([0, 0, 0]);
    const parsed = readStructureNbt(nbt.buffer);
    expect(parsed.grid.get(1, 1, 1)?.id).toBe("water");
    expect(parsed.grid.get(4, 1, 1)?.id).toBe("chest");
  });

  test("fluid-leak.litematic leaves openings toward outside bounds and redstone/chest", async () => {
    const loaded = await loadBuild(LEAK_FIXTURE);
    expect(loaded.mode).toBe("litematic");
    expect(loaded.errors).toEqual([]);
    expect(loaded.lint.ok).toBe(true);

    const grid = readLitematic(readFileSync(LEAK_FIXTURE));
    expect(grid.bounds()).toEqual({ minX: 0, minY: 0, minZ: 0, maxX: 4, maxY: 1, maxZ: 2 });
    expect(grid.get(1, 1, 1)?.id).toBe("water");
    expect(grid.get(0, 1, 1)).toBeUndefined();
    expect(grid.get(2, 1, 1)).toBeUndefined();
    expect(grid.get(3, 1, 1)?.id).toBe("redstone_wire");
    expect(grid.get(4, 1, 1)?.id).toBe("chest");
  });
});

describe("check-fluids helpers", () => {
  test("normalizeDimension handles shorthand and namespaced dimensions", () => {
    expect(normalizeDimension(undefined)).toBeUndefined();
    expect(normalizeDimension("overworld")).toBe("minecraft:overworld");
    expect(normalizeDimension("nether")).toBe("minecraft:the_nether");
    expect(normalizeDimension("the_nether")).toBe("minecraft:the_nether");
    expect(normalizeDimension("end")).toBe("minecraft:the_end");
    expect(normalizeDimension("minecraft:the_end")).toBe("minecraft:the_end");
    expect(() => normalizeDimension("   ")).toThrow(/dimension/);
  });

  test("computePlacementY keeps room above flat floor and respects dimension height", () => {
    expect(computePlacementY(5, "minecraft:overworld")).toBe(8);
    expect(computePlacementY(315, "minecraft:overworld")).toBe(5);
    expect(computePlacementY(316, "minecraft:overworld")).toBe(4);
    expect(() => computePlacementY(317, "minecraft:overworld")).toThrow(/exceeds/);
    expect(computePlacementY(250, "minecraft:the_nether")).toBe(6);
  });

  test("validateFluidCheckOptions rejects invalid maxTicks and pad", () => {
    expect(() => validateFluidCheckOptions({ maxTicks: 0 })).toThrow(/max-ticks/);
    expect(() => validateFluidCheckOptions({ pad: -1 })).toThrow(/pad/);
    expect(validateFluidCheckOptions()).toEqual({ maxTicks: 2000, pad: 16, dimension: undefined });
  });

  test("buildFluidCheckReport and formatFluidCheckReport handle pass and fail", () => {
    const pass = buildFluidCheckReport(
      {
        dimension: "minecraft:overworld",
        settled: true,
        ticks: 10,
        maxTicks: 2000,
        initialFluids: { water: 1, lava: 0 },
        finalFluids: { water: 1, lava: 0 },
        leaks: [],
        containers: [],
        redstone: [],
      },
      { file: CLEAN_FIXTURE, label: "fluid-clean.litematic", origin: [0, 0, 0], size: [5, 2, 3] },
    );
    expect(pass.ok).toBe(true);
    expect(formatFluidCheckReport(pass)).toContain("PASS");

    const fail = buildFluidCheckReport(
      {
        dimension: "minecraft:overworld",
        settled: true,
        ticks: 60,
        maxTicks: 2000,
        initialFluids: { water: 1, lava: 0 },
        finalFluids: { water: 4, lava: 0 },
        leaks: [
          {
            pos: [-1, 1, 1],
            fluid: "water",
            source: false,
            falling: false,
            level: 6,
            outsideBounds: true,
            reason: "outside_bounds",
            was: "minecraft:air",
          },
          {
            pos: [3, 1, 1],
            fluid: "water",
            source: false,
            falling: false,
            level: 6,
            outsideBounds: false,
            reason: "washed_away",
            was: "minecraft:redstone_wire",
          },
        ],
        containers: [
          {
            pos: [4, 1, 1],
            block: "minecraft:chest",
            fluid: "water",
            effect: "adjacent",
            from: [3, 1, 1],
          },
        ],
        redstone: [
          {
            pos: [3, 1, 1],
            block: "minecraft:redstone_wire",
            fluid: "water",
            effect: "washed_away",
            tick: 15,
          },
        ],
      },
      { file: LEAK_FIXTURE, label: "fluid-leak.litematic", origin: [0, 0, 0], size: [5, 2, 3] },
    );
    expect(fail.ok).toBe(false);
    expect(fail.summary).toEqual({
      leaks: 2,
      outsideBounds: 1,
      insideBounds: 1,
      containers: 1,
      redstone: 1,
    });
    const text = formatFluidCheckReport(fail);
    expect(text).toContain("FAIL");
    expect(text).toContain("minecraft:chest @ (4, 1, 1)");
    expect(text).toContain("minecraft:redstone_wire @ (3, 1, 1)");
    expect(text).toContain("outside_bounds");
  });

  test("checkFluids returns ok immediately for empty schematic", async () => {
    const dir = mkdtempSync(join(tmpdir(), "mcai-fluids-empty-"));
    try {
      const file = join(dir, "empty.litematic");
      writeFileSync(file, writeLitematic(new VoxelGrid(), { name: "empty" }));
      const report = await checkFluids(file);
      expect(report.ok).toBe(true);
      expect(report.settled).toBe(true);
      expect(report.ticks).toBe(0);
      expect(report.leaks).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("CLI check fluids wiring", () => {
  test("check and check fluids help work cleanly", () => {
    const checkHelp = Bun.spawnSync(["bun", "run", "src/cli.ts", "check", "--help"], {
      cwd: ROOT,
      env: { ...process.env, MCAI_AUTO_UPDATE: "0" },
    });
    expect(checkHelp.exitCode).toBe(0);
    expect(checkHelp.stdout.toString()).toContain("mcai check fluids <file>");

    const fluidsHelp = Bun.spawnSync(["bun", "run", "src/cli.ts", "check", "fluids", "--help"], {
      cwd: ROOT,
      env: { ...process.env, MCAI_AUTO_UPDATE: "0" },
    });
    expect(fluidsHelp.exitCode).toBe(0);
    expect(fluidsHelp.stdout.toString()).toContain("--json");
    expect(fluidsHelp.stdout.toString()).toContain("--max-ticks");
  });

  test("rejects invalid --max-ticks before launching JVM", () => {
    const bad = Bun.spawnSync(["bun", "run", "src/cli.ts", "check", "fluids", CLEAN_FIXTURE, "--max-ticks", "0"], {
      cwd: ROOT,
      env: { ...process.env, MCAI_AUTO_UPDATE: "0" },
    });
    expect(bad.exitCode).toBe(1);
    expect(bad.stderr.toString()).toContain("Invalid --max-ticks");
  });
});

if (process.env.MCAI_RUN_JAVA_TESTS === "1") {
  describe("live fluid simulator", () => {
    test("fluid-clean.litematic passes", async () => {
      const report = await checkFluids(CLEAN_FIXTURE);
      expect(report.ok).toBe(true);
      expect(report.settled).toBe(true);
      expect(report.leaks).toEqual([]);
      expect(report.containers).toEqual([]);
      expect(report.redstone).toEqual([]);
    });

    test("fluid-leak.litematic reports leaks, container hit, and redstone hit", async () => {
      const report = await checkFluids(LEAK_FIXTURE);
      expect(report.ok).toBe(false);
      expect(report.settled).toBe(true);
      expect(report.summary.outsideBounds).toBeGreaterThan(0);
      expect(report.containers.some((h) => h.block === "minecraft:chest")).toBe(true);
      expect(report.redstone.some((h) => h.block === "minecraft:redstone_wire" && h.effect === "washed_away")).toBe(
        true,
      );
    });
  });
}
