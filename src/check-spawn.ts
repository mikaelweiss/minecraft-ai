import { readFileSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { runExperiment } from "../experiments/runner";
import { loadBuild } from "./loader";
import { readStructureNbt, writeStructureNbt } from "./nbt";

const SPAWN_CHECK_JAVA = resolve(import.meta.dir, "../experiments/SpawnCheck.java");

export class SpawnCheckUsageError extends Error {}

export interface RawSpawnPosition {
  x: number;
  y: number;
  z: number;
  blockLight: number;
  skyLight: number;
  light: number;
  surface: string;
  mobs: string[];
}

export interface RawSpawnResult {
  dimension: string;
  ticks: number;
  skyDarken: number;
  size: [number, number, number];
  positions: RawSpawnPosition[];
}

export interface SpawnPosition {
  pos: [number, number, number];
  blockLight: number;
  skyLight: number;
  light: number;
  surface: string;
  mobs: string[];
}

export interface SpawnCheckReport {
  file: string;
  label: string;
  time: string;
  ticks: number;
  skyDarken: number;
  dimension: string;
  size: [number, number, number];
  origin: [number, number, number];
  count: number;
  layers: Record<string, SpawnPosition[]>;
  positions: SpawnPosition[];
}

export interface CheckSpawnOptions {
  time?: string;
  dimension?: string;
  world?: string;
  exportName?: string;
}

const TIME_PRESETS: Record<string, number> = {
  night: 18000,
  midnight: 18000,
  day: 1000,
  noon: 6000,
  dusk: 13000,
  sunset: 13000,
  dawn: 23000,
  sunrise: 23000,
};

export function parseSpawnTime(raw?: string): { label: string; ticks: number } {
  if (raw === undefined) return { label: "night", ticks: TIME_PRESETS.night };
  const lower = raw.trim().toLowerCase();
  if (lower in TIME_PRESETS) return { label: lower, ticks: TIME_PRESETS[lower] };
  if (/^\d+$/.test(lower)) {
    const ticks = Number(lower);
    if (!Number.isSafeInteger(ticks)) {
      throw new SpawnCheckUsageError(`Invalid --time "${raw}" (tick count out of range)`);
    }
    return { label: lower, ticks };
  }
  throw new SpawnCheckUsageError(
    `Invalid --time "${raw}" (expected night, midnight, day, noon, dusk, dawn, or a nonnegative tick count)`,
  );
}

export function normalizeDimension(raw?: string): string | undefined {
  if (raw === undefined) return undefined;
  const lower = raw.trim().toLowerCase();
  if (!lower) throw new SpawnCheckUsageError("Invalid empty --dimension");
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

export function buildSpawnReport(
  file: string,
  label: string,
  timeLabel: string,
  origin: [number, number, number],
  raw: RawSpawnResult,
): SpawnCheckReport {
  const positions: SpawnPosition[] = raw.positions
    .map((p) => ({
      pos: [origin[0] + p.x, origin[1] + p.y, origin[2] + p.z] as [number, number, number],
      blockLight: p.blockLight,
      skyLight: p.skyLight,
      light: p.light,
      surface: p.surface,
      mobs: p.mobs,
    }))
    .sort((a, b) => a.pos[1] - b.pos[1] || a.pos[2] - b.pos[2] || a.pos[0] - b.pos[0]);

  const layers: Record<string, SpawnPosition[]> = {};
  for (const spot of positions) {
    const key = String(spot.pos[1]);
    (layers[key] ??= []).push(spot);
  }

  return {
    file,
    label,
    time: timeLabel,
    ticks: raw.ticks,
    skyDarken: raw.skyDarken,
    dimension: raw.dimension,
    size: raw.size,
    origin,
    count: positions.length,
    layers,
    positions,
  };
}

export function formatSpawnReport(report: SpawnCheckReport, options?: { maxPerLayer?: number }): string {
  const maxPerLayer = options?.maxPerLayer ?? 64;
  const lines: string[] = [
    `Spawn check: ${report.label} (time=${report.time}, ticks=${report.ticks}, skyDarken=${report.skyDarken}, dimension=${report.dimension})`,
  ];
  if (report.count === 0) {
    lines.push("Spawnable positions: 0 (spawn-proof)");
    return lines.join("\n");
  }
  const layerKeys = Object.keys(report.layers).sort((a, b) => Number(a) - Number(b));
  const topY = report.origin[1] + report.size[1];
  lines.push(
    `Spawnable positions: ${report.count} across ${layerKeys.length} layer${layerKeys.length === 1 ? "" : "s"}`,
  );
  for (const key of layerKeys) {
    const spots = report.layers[key];
    const note = report.size[1] > 0 && Number(key) === topY ? ", on top" : "";
    lines.push("");
    lines.push(`  y=${key} (${spots.length}${note}):`);
    for (const s of spots.slice(0, maxPerLayer)) {
      lines.push(
        `    (${s.pos[0]}, ${s.pos[1]}, ${s.pos[2]})  light=${s.light} (block=${s.blockLight} sky=${s.skyLight})  on ${s.surface}  [${s.mobs.join(", ")}]`,
      );
    }
    if (spots.length > maxPerLayer) {
      lines.push(`    ... +${spots.length - maxPerLayer} more (use --json for all)`);
    }
  }
  return lines.join("\n");
}

export async function checkSpawn(filePath: string, options?: CheckSpawnOptions): Promise<SpawnCheckReport> {
  const absPath = resolve(filePath);
  const time = parseSpawnTime(options?.time);
  const dimension = normalizeDimension(options?.dimension);

  let nbtBuffer: Buffer;
  let origin: [number, number, number];
  let label: string;
  let empty: boolean;

  if (absPath.endsWith(".nbt")) {
    nbtBuffer = readFileSync(absPath);
    const parsed = readStructureNbt(nbtBuffer);
    origin = [0, 0, 0];
    label = basename(absPath);
    empty = parsed.grid.size === 0;
  } else {
    const loaded = await loadBuild(absPath, { exportName: options?.exportName });
    if (loaded.errors.length > 0) {
      throw new SpawnCheckUsageError(loaded.errors.join("\n"));
    }
    const built = writeStructureNbt(loaded.grid);
    nbtBuffer = built.buffer;
    origin = built.origin;
    label = loaded.label;
    empty = loaded.grid.size === 0;
  }

  if (empty) {
    const modTicks = time.ticks % 24000;
    return buildSpawnReport(absPath, label, time.label, [0, 0, 0], {
      dimension: dimension ?? "minecraft:overworld",
      ticks: time.ticks,
      skyDarken: modTicks >= 13670 && modTicks <= 22330 ? 11 : 0,
      size: [0, 0, 0],
      positions: [],
    });
  }

  const props = dimension ? [`-Dmcai.dimension=${dimension}`] : undefined;
  let raw: RawSpawnResult | undefined;
  await runExperiment(
    "check-spawn",
    SPAWN_CHECK_JAVA,
    [String(time.ticks), "result.json"],
    (dir) => writeFileSync(join(dir, "input.nbt"), nbtBuffer),
    options?.world,
    {
      quiet: true,
      props,
      cleanup: true,
      after: (dir) => {
        raw = JSON.parse(readFileSync(join(dir, "result.json"), "utf8")) as RawSpawnResult;
      },
    },
  );
  if (!raw) throw new Error("SpawnCheck did not produce result.json");
  return buildSpawnReport(absPath, label, time.label, origin, raw);
}
