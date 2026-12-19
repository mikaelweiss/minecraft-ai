import { readFileSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { runExperiment } from "../experiments/runner";
import { loadBuild } from "./loader";
import { readStructureNbt, writeStructureNbt } from "./nbt";

const FLUID_CHECK_JAVA = resolve(import.meta.dir, "../experiments/FluidCheck.java");

export class FluidCheckUsageError extends Error {}

export type FluidKind = "water" | "lava";
export type FluidLeakReason = "outside_bounds" | "fluid_replaced" | "unintended_air" | "waterlogged" | "washed_away";
export type FluidHitEffect = "washed_away" | "waterlogged" | "adjacent";

export interface FluidCounts {
  water: number;
  lava: number;
}

export interface FluidLeak {
  pos: [number, number, number];
  fluid: FluidKind;
  source: boolean;
  falling: boolean;
  level: number;
  outsideBounds: boolean;
  reason: FluidLeakReason;
  was: string;
}

export interface FluidBlockHit {
  pos: [number, number, number];
  block: string;
  fluid: FluidKind;
  effect: FluidHitEffect;
  tick?: number;
  from?: [number, number, number];
}

export interface RawFluidSimResult {
  dimension: string;
  settled: boolean;
  ticks: number;
  maxTicks: number;
  initialFluids: FluidCounts;
  finalFluids: FluidCounts;
  leaks: FluidLeak[];
  containers: FluidBlockHit[];
  redstone: FluidBlockHit[];
}

export interface FluidCheckSummary {
  leaks: number;
  outsideBounds: number;
  insideBounds: number;
  containers: number;
  redstone: number;
}

export interface FluidCheckReport extends RawFluidSimResult {
  ok: boolean;
  file: string;
  label: string;
  origin: [number, number, number];
  size: [number, number, number];
  summary: FluidCheckSummary;
}

export interface FluidCheckOptions {
  exportName?: string;
  maxTicks?: number;
  pad?: number;
  dimension?: string;
  world?: string;
}

export function normalizeDimension(raw?: string): string | undefined {
  if (raw === undefined) return undefined;
  const lower = raw.trim().toLowerCase();
  if (!lower) throw new FluidCheckUsageError("Invalid empty --dimension");
  switch (lower) {
    case "overworld":
      return "minecraft:overworld";
    case "nether":
    case "the_nether":
      return "minecraft:the_nether";
    case "end":
    case "the_end":
      return "minecraft:the_end";
    default:
      return lower.includes(":") ? lower : `minecraft:${lower}`;
  }
}

export function computePlacementY(sizeY: number, dimension: string): number {
  const maxY = dimension === "minecraft:overworld" ? 319 : 255;
  const minAirY = 4;
  if (sizeY > maxY - minAirY + 1) {
    throw new FluidCheckUsageError(`Schematic height (${sizeY}) exceeds available height in ${dimension}`);
  }
  const preferred = 8;
  return Math.min(preferred, maxY - sizeY + 1);
}

export function validateFluidCheckOptions(options?: FluidCheckOptions): {
  maxTicks: number;
  pad: number;
  dimension: string | undefined;
} {
  const maxTicks = options?.maxTicks ?? 2000;
  const pad = options?.pad ?? 16;
  if (!Number.isInteger(maxTicks) || maxTicks < 1) {
    throw new FluidCheckUsageError(`Invalid --max-ticks "${maxTicks}" (expected a positive integer)`);
  }
  if (!Number.isInteger(pad) || pad < 0) {
    throw new FluidCheckUsageError(`Invalid --pad "${pad}" (expected a nonnegative integer)`);
  }
  const dimension = normalizeDimension(options?.dimension);
  return { maxTicks, pad, dimension };
}

export function buildFluidCheckReport(
  raw: RawFluidSimResult,
  meta: {
    file: string;
    label: string;
    origin: [number, number, number];
    size: [number, number, number];
  },
): FluidCheckReport {
  const outsideBounds = raw.leaks.filter((l) => l.outsideBounds).length;
  const insideBounds = raw.leaks.length - outsideBounds;
  const ok =
    raw.settled &&
    raw.leaks.length === 0 &&
    raw.containers.length === 0 &&
    raw.redstone.length === 0;
  return {
    ok,
    file: meta.file,
    label: meta.label,
    origin: meta.origin,
    size: meta.size,
    ...raw,
    summary: {
      leaks: raw.leaks.length,
      outsideBounds,
      insideBounds,
      containers: raw.containers.length,
      redstone: raw.redstone.length,
    },
  };
}

export async function checkFluids(
  filePath: string,
  options?: FluidCheckOptions,
): Promise<FluidCheckReport> {
  const absPath = resolve(filePath);
  const { maxTicks, pad, dimension } = validateFluidCheckOptions(options);

  let nbtBuffer: Buffer;
  let origin: [number, number, number];
  let size: [number, number, number];
  let label: string;
  let empty: boolean;

  if (absPath.endsWith(".nbt")) {
    nbtBuffer = readFileSync(absPath);
    const parsed = readStructureNbt(nbtBuffer);
    origin = [0, 0, 0];
    size = parsed.size;
    label = basename(absPath);
    empty = parsed.grid.size === 0;
  } else {
    const loaded = await loadBuild(absPath, { exportName: options?.exportName });
    if (loaded.errors.length > 0) {
      throw new FluidCheckUsageError(loaded.errors.join("\n"));
    }
    label = loaded.label;
    empty = loaded.grid.size === 0;
    if (empty) {
      nbtBuffer = Buffer.alloc(0);
      origin = [0, 0, 0];
      size = [0, 0, 0];
    } else {
      const built = writeStructureNbt(loaded.grid, { includeAir: false });
      nbtBuffer = built.buffer;
      origin = built.origin;
      size = built.size;
    }
  }

  if (empty) {
    return buildFluidCheckReport(
      {
        dimension: dimension ?? "minecraft:overworld",
        settled: true,
        ticks: 0,
        maxTicks,
        initialFluids: { water: 0, lava: 0 },
        finalFluids: { water: 0, lava: 0 },
        leaks: [],
        containers: [],
        redstone: [],
      },
      {
        file: absPath,
        label,
        origin: [0, 0, 0],
        size: [0, 0, 0],
      },
    );
  }

  const props: string[] = [];
  if (!options?.world) {
    const targetDim = dimension ?? "minecraft:overworld";
    const placeY = computePlacementY(size[1], targetDim);
    props.push(`-Dmcai.y=${placeY}`, `-Dmcai.dimension=${targetDim}`);
  } else if (dimension) {
    props.push(`-Dmcai.dimension=${dimension}`);
  }

  const args = [
    String(origin[0]),
    String(origin[1]),
    String(origin[2]),
    String(size[0]),
    String(size[1]),
    String(size[2]),
    String(maxTicks),
    String(pad),
    "result.json",
  ];

  let raw: RawFluidSimResult | undefined;
  await runExperiment(
    "check-fluids",
    FLUID_CHECK_JAVA,
    args,
    (dir) => writeFileSync(join(dir, "input.nbt"), nbtBuffer),
    options?.world,
    {
      quiet: true,
      props,
      cleanup: true,
      after: (dir) => {
        raw = JSON.parse(readFileSync(join(dir, "result.json"), "utf8")) as RawFluidSimResult;
      },
    },
  );
  if (!raw) throw new Error("FluidCheck did not produce result.json");
  return buildFluidCheckReport(raw, {
    file: absPath,
    label,
    origin,
    size,
  });
}

export function formatFluidCheckReport(report: FluidCheckReport): string {
  const lines: string[] = [];
  const dims = report.size.join("x");
  lines.push(`Fluid check: ${report.label} (${dims}, ${report.dimension})`);

  const initialTotal = report.initialFluids.water + report.initialFluids.lava;
  const counts = `water ${report.initialFluids.water}->${report.finalFluids.water}, lava ${report.initialFluids.lava}->${report.finalFluids.lava}`;

  if (report.ok) {
    lines.push(
      `PASS — settled in ${report.ticks} tick${report.ticks === 1 ? "" : "s"} (${initialTotal} intended fluid block${initialTotal === 1 ? "" : "s"}; ${counts}; 0 leaks, 0 container hits, 0 redstone hits)`,
    );
    return lines.join("\n");
  }

  const status = report.settled
    ? `settled in ${report.ticks} tick${report.ticks === 1 ? "" : "s"}`
    : `did not settle within ${report.maxTicks} tick${report.maxTicks === 1 ? "" : "s"}`;
  lines.push(`FAIL — ${status} (${counts})`);

  if (report.leaks.length > 0) {
    lines.push(
      `  Leaks: ${report.summary.leaks} (${report.summary.outsideBounds} outside bounds, ${report.summary.insideBounds} inside bounds)`,
    );
    for (const leak of report.leaks.slice(0, 25)) {
      const state = leak.source ? "source" : leak.falling ? "falling" : `level ${leak.level}`;
      const detail = leak.outsideBounds ? leak.reason : `${leak.reason}, was ${leak.was}`;
      lines.push(`    ${leak.fluid} (${state}) @ (${leak.pos.join(", ")}) [${detail}]`);
    }
    if (report.leaks.length > 25) {
      lines.push(`    ... +${report.leaks.length - 25} more (use --json for all)`);
    }
  }

  if (report.containers.length > 0) {
    lines.push(`  Container hits: ${report.summary.containers}`);
    for (const hit of report.containers.slice(0, 25)) {
      const via = hit.from ? ` from (${hit.from.join(", ")})` : "";
      const tick = hit.tick !== undefined ? ` (tick ${hit.tick})` : "";
      lines.push(`    ${hit.block} @ (${hit.pos.join(", ")}) — ${hit.fluid} ${hit.effect}${via}${tick}`);
    }
    if (report.containers.length > 25) {
      lines.push(`    ... +${report.containers.length - 25} more (use --json for all)`);
    }
  }

  if (report.redstone.length > 0) {
    lines.push(`  Redstone hits: ${report.summary.redstone}`);
    for (const hit of report.redstone.slice(0, 25)) {
      const via = hit.from ? ` from (${hit.from.join(", ")})` : "";
      const tick = hit.tick !== undefined ? ` (tick ${hit.tick})` : "";
      lines.push(`    ${hit.block} @ (${hit.pos.join(", ")}) — ${hit.fluid} ${hit.effect}${via}${tick}`);
    }
    if (report.redstone.length > 25) {
      lines.push(`    ... +${report.redstone.length - 25} more (use --json for all)`);
    }
  }

  return lines.join("\n");
}
