import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { runExperiment } from "../experiments/runner";
import { type LoadedBuild, loadBuild } from "./loader";
import { writeStructureNbt } from "./nbt";
import { type PartDef, type Pos3, compilePart, isPartDef } from "./sdk";
import type { VoxelGrid } from "./voxel";

const BUILD_TEST_JAVA = resolve(import.meta.dir, "../experiments/BuildTest.java");

export interface WithinOptions {
  /** Keep ticking for up to this many ticks until it is true. */
  within?: number;
}

/** The steps of one test, in order. Positions are build coordinates. */
export interface Steps {
  /** Right-click a block: levers, buttons, doors, repeaters. */
  use(pos: Pos3): void;
  /** Add items to a container. */
  put(pos: Pos3, item: string, count?: number): void;
  set(pos: Pos3, block: string): void;
  /** Run a server command standing at 0,0,0, so ~3 ~1 ~2 is [3, 1, 2]. */
  run(command: string): void;
  wait(ticks: number): void;
  /** Only the states you write have to match. */
  expectBlock(pos: Pos3, block: string, options?: WithinOptions): void;
  /** The container holds exactly these items. */
  expectItems(pos: Pos3, items: Record<string, number>, options?: WithinOptions): void;
}

interface Step {
  kind: string;
  pos?: Pos3;
  text?: string;
  count?: number;
  items?: Record<string, number>;
  within?: number;
}

interface Registered {
  name: string;
  build: PartDef | string;
  steps: Step[];
}

export interface TestResult {
  name: string;
  ok: boolean;
  ticks: number;
  details: string[];
}

// A test file may import another copy of the SDK than the one running it.
const registry = ((globalThis as Record<symbol, unknown>)[Symbol.for("mcai.tests")] ??= []) as Registered[];

function count(value: number, what: string): number {
  if (!Number.isInteger(value) || value < 0) throw new Error(`${what} must be a whole number, got ${value}`);
  return value;
}

/** Describe what a build should do. build is a part() or the path of a build file, relative to the test. */
export function test(name: string, build: PartDef | string, describe: (t: Steps) => void): void {
  const steps: Step[] = [];
  describe({
    use: (pos) => steps.push({ kind: "use", pos }),
    put: (pos, item, amount = 1) => steps.push({ kind: "put", pos, text: item, count: count(amount, "Item count") }),
    set: (pos, block) => steps.push({ kind: "set", pos, text: block }),
    run: (command) => steps.push({ kind: "run", text: command }),
    wait: (ticks) => steps.push({ kind: "wait", count: count(ticks, "Ticks") }),
    expectBlock: (pos, block, options) =>
      steps.push({ kind: "expectBlock", pos, text: block, within: count(options?.within ?? 0, "within") }),
    expectItems: (pos, items, options) =>
      steps.push({ kind: "expectItems", pos, items, within: count(options?.within ?? 0, "within") }),
  });
  registry.push({ name, build, steps });
}

export function parsePoint(raw: string): { pos: Pos3; tick: number } {
  const match = /^(-?\d+),(-?\d+),(-?\d+)(?:@(\d+))?$/.exec(raw.trim());
  if (!match) throw new Error(`Invalid position "${raw}" (expected X,Y,Z or X,Y,Z@TICK)`);
  return { pos: [Number(match[1]), Number(match[2]), Number(match[3])], tick: match[4] ? Number(match[4]) : -1 };
}

async function gridOf(build: PartDef | string, folder: string): Promise<VoxelGrid> {
  const { grid, errors }: Pick<LoadedBuild, "grid" | "errors"> = isPartDef(build)
    ? compilePart(build)
    : await loadBuild(resolve(folder, build));
  if (errors.length > 0) throw new Error(errors.join("\n"));
  if (grid.size === 0) throw new Error("The build has no blocks");
  return grid;
}

export async function runTests(file: string, options?: { name?: string; why?: string }): Promise<TestResult[]> {
  const path = resolve(file);
  registry.length = 0;
  await import(pathToFileURL(path).href);
  const chosen = registry.filter((t) => !options?.name || t.name.includes(options.name));
  if (chosen.length === 0) {
    const names = registry.map((t) => `"${t.name}"`).join(", ");
    throw new Error(names ? `No test matches "${options?.name}". Tests: ${names}` : `No test() in ${path}`);
  }
  const why = options?.why ? parsePoint(options.why) : undefined;

  const builds = new Map<PartDef | string, { file: string; origin: Pos3; nbt: Buffer }>();
  for (const { build } of chosen) {
    if (builds.has(build)) continue;
    const { buffer, origin } = writeStructureNbt(await gridOf(build, dirname(path)), { includeAir: false });
    builds.set(build, { file: `build${builds.size}.nbt`, origin, nbt: buffer });
  }
  const script = {
    tests: chosen.map(({ name, build, steps }) => ({
      name,
      build: builds.get(build)!.file,
      origin: builds.get(build)!.origin,
      steps,
    })),
    why: why?.pos,
    whyTick: why?.tick ?? -1,
  };

  let results: TestResult[] = [];
  await runExperiment(
    "test",
    BUILD_TEST_JAVA,
    [],
    (dir) => {
      for (const build of builds.values()) writeFileSync(join(dir, build.file), build.nbt);
      writeFileSync(join(dir, "script.json"), JSON.stringify(script));
    },
    undefined,
    {
      quiet: true,
      cleanup: true,
      after: (dir) => {
        results = JSON.parse(readFileSync(join(dir, "result.json"), "utf8")) as TestResult[];
      },
    },
  );
  return results;
}

export function formatTestResults(results: TestResult[]): string {
  const lines = results.flatMap((r) => [
    `${r.ok ? "✓" : "✗"} ${r.name} (${r.ticks} ticks)`,
    ...r.details.map((line) => `    ${line}`),
  ]);
  const failed = results.filter((r) => !r.ok).length;
  if (results.length > 1) lines.push(failed ? `${failed} of ${results.length} failed` : `All ${results.length} passed`);
  return lines.join("\n");
}
