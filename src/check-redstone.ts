import { readFileSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { runExperiment } from "../experiments/runner";
import { loadBuild } from "./loader";
import { readStructureNbt, writeStructureNbt } from "./nbt";
import { parsePoint } from "./test";

const REDSTONE_CHECK_JAVA = resolve(import.meta.dir, "../experiments/RedstoneCheck.java");

export class RedstoneCheckUsageError extends Error {}

export type Pos3 = [number, number, number];

export interface WatchBox {
  min: Pos3;
  max: Pos3;
}

export interface RawComponentEvent {
  tick: number;
  block: string;
  pos: Pos3;
  action: string;
  detail?: string;
}

export interface RawHopperTransfer {
  tick: number;
  from: Pos3 | null;
  to: Pos3;
  item: string;
  count: number;
}

export interface RawBlockChange {
  tick: number;
  pos: Pos3;
  from: string;
  to: string;
}

export interface RawRedstoneResult {
  dimension: string;
  ticks: number;
  componentEvents: RawComponentEvent[];
  hopperTransfers: RawHopperTransfer[];
  blockChanges: RawBlockChange[];
}

export type TimelineEntry =
  | {
      kind: "tick";
      tick: number;
      events: string[];
    }
  | {
      kind: "repeat";
      startTick: number;
      endTick: number;
      period: number;
      repeats: number;
    };

export interface ComponentSummary {
  block: string;
  pos: Pos3;
  label: string;
  count: number;
  action: string;
  extra?: string;
  period: number | null;
  steadyAfterTick?: number;
}

export interface TransferSummary {
  from: Pos3 | null;
  to: Pos3;
  totalItems: number;
  items: Record<string, number>;
  transfers: number;
  period: number | null;
  steadyAfterTick?: number;
}

export interface RedstoneCheckReport {
  file: string;
  label: string;
  dimension: string;
  origin: Pos3;
  size: Pos3;
  ticks: number;
  watch?: WatchBox;
  activeTicks: number;
  lastActivityTick: number | null;
  timeline: TimelineEntry[];
  components: ComponentSummary[];
  transfers: TransferSummary[];
  blockChangeTotals: Record<string, number>;
  why?: string[];
  raw: {
    componentEvents: RawComponentEvent[];
    hopperTransfers: RawHopperTransfer[];
    blockChanges: RawBlockChange[];
  };
}

export interface RedstoneCheckOptions {
  ticks?: number;
  exportName?: string;
  world?: string;
  watch?: string;
  use?: string;
  why?: string;
}

function parseCoord(raw: string, full: string): Pos3 {
  const parts = raw.split(",").map((s) => s.trim());
  if (parts.length !== 3 || parts.some((p) => !/^-?\d+$/.test(p))) {
    throw new RedstoneCheckUsageError(`Invalid --watch "${full}" (expected X,Y,Z or X1,Y1,Z1:X2,Y2,Z2)`);
  }
  return [Number(parts[0]), Number(parts[1]), Number(parts[2])];
}

export function parseWatchRegion(raw?: string): WatchBox | undefined {
  if (raw === undefined) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new RedstoneCheckUsageError(`Invalid empty --watch (expected X,Y,Z or X1,Y1,Z1:X2,Y2,Z2)`);
  }
  const halves = trimmed.split(":");
  if (halves.length === 1) {
    const p = parseCoord(halves[0], raw);
    return { min: p, max: p };
  }
  if (halves.length === 2) {
    const a = parseCoord(halves[0], raw);
    const b = parseCoord(halves[1], raw);
    return {
      min: [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.min(a[2], b[2])],
      max: [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.max(a[2], b[2])],
    };
  }
  throw new RedstoneCheckUsageError(`Invalid --watch "${raw}" (expected X,Y,Z or X1,Y1,Z1:X2,Y2,Z2)`);
}

export function validateRedstoneCheckOptions(options?: RedstoneCheckOptions): {
  ticks: number;
  watch: WatchBox | undefined;
  extras: { use: { pos: Pos3; tick: number }[]; why?: Pos3; whyTick: number } | undefined;
} {
  const ticks = options?.ticks ?? 400;
  if (!Number.isInteger(ticks) || ticks < 1) {
    throw new RedstoneCheckUsageError(`Invalid --ticks "${ticks}" (expected a positive integer)`);
  }
  const watch = parseWatchRegion(options?.watch);
  if (options?.use === undefined && options?.why === undefined) return { ticks, watch, extras: undefined };
  const point = (raw: string) => {
    try {
      return parsePoint(raw);
    } catch (err) {
      throw new RedstoneCheckUsageError((err as Error).message);
    }
  };
  const use = (options.use?.trim().split(/\s+/) ?? []).map(point).map((p) => ({ pos: p.pos, tick: Math.max(0, p.tick) }));
  const why = options.why === undefined ? undefined : point(options.why);
  return { ticks, watch, extras: { use, why: why?.pos, whyTick: why?.tick ?? -1 } };
}

function inWatch(pos: Pos3, watch?: WatchBox): boolean {
  if (!watch) return true;
  return (
    pos[0] >= watch.min[0] &&
    pos[0] <= watch.max[0] &&
    pos[1] >= watch.min[1] &&
    pos[1] <= watch.max[1] &&
    pos[2] >= watch.min[2] &&
    pos[2] <= watch.max[2]
  );
}

function fmtPos(pos: Pos3): string {
  return `(${pos[0]},${pos[1]},${pos[2]})`;
}

function formatComponentEvent(e: RawComponentEvent): string {
  const loc = `${e.block}@${fmtPos(e.pos)}`;
  if (e.action === "signal" && e.detail) return `${loc} ${e.detail}`;
  if (e.detail) return `${loc} ${e.action} [${e.detail}]`;
  return `${loc} ${e.action}`;
}

function formatHopperTransfer(t: RawHopperTransfer): string {
  const from = t.from ? fmtPos(t.from) : "world";
  const to = fmtPos(t.to);
  return `hopper ${from}->${to} ${t.item} x${t.count}`;
}

function summarizeTickBlockChanges(changes: RawBlockChange[]): string[] {
  if (changes.length === 0) return [];
  const grouped = new Map<string, RawBlockChange[]>();
  for (const c of changes) {
    const key = `${c.from}->${c.to}`;
    let list = grouped.get(key);
    if (!list) {
      list = [];
      grouped.set(key, list);
    }
    list.push(c);
  }
  const parts: string[] = [];
  for (const [transition, list] of grouped) {
    if (list.length === 1) {
      parts.push(`block ${transition}@${fmtPos(list[0].pos)}`);
    } else {
      parts.push(`blocks ${list.length}x ${transition}`);
    }
  }
  return parts;
}

export function collapseTimeline(totalTicks: number, tickEvents: Map<number, string[]>): TimelineEntry[] {
  const sigs: string[] = new Array(totalTicks + 1).fill("");
  for (const [t, evs] of tickEvents) {
    if (t >= 1 && t <= totalTicks && evs.length > 0) {
      sigs[t] = evs.join(" | ");
    }
  }

  const entries: TimelineEntry[] = [];
  let t = 1;
  while (t <= totalTicks) {
    if (sigs[t] === "") {
      t++;
      continue;
    }

    const remaining = totalTicks - t + 1;
    const maxPeriod = Math.min(200, Math.floor(remaining / 2));
    let bestP = 0;
    let bestRuns = 0;
    let bestCoverage = 0;

    for (let p = 1; p <= maxPeriod; p++) {
      // Quick first-tick check before full period compare
      if (sigs[t + p] !== sigs[t]) continue;

      let runs = 1;
      const maxRuns = Math.floor(remaining / p);
      while (runs < maxRuns) {
        let match = true;
        const base = t + runs * p;
        for (let j = 0; j < p; j++) {
          if (sigs[base + j] !== sigs[t + j]) {
            match = false;
            break;
          }
        }
        if (!match) break;
        runs++;
      }

      if (runs < 2) continue;
      let activeInCycle = 0;
      for (let j = 0; j < p; j++) {
        if (sigs[t + j] !== "") activeInCycle++;
      }
      if (runs < 3 && activeInCycle < 2) continue;

      const coverage = runs * p;
      if (coverage > bestCoverage || (coverage === bestCoverage && p < bestP)) {
        bestCoverage = coverage;
        bestP = p;
        bestRuns = runs;
      }
    }

    if (bestP > 0) {
      for (let j = 0; j < bestP; j++) {
        const cur = t + j;
        const evs = tickEvents.get(cur);
        if (evs && evs.length > 0) {
          entries.push({ kind: "tick", tick: cur, events: evs });
        }
      }
      entries.push({
        kind: "repeat",
        startTick: t + bestP,
        endTick: t + bestRuns * bestP - 1,
        period: bestP,
        repeats: bestRuns - 1,
      });
      t += bestRuns * bestP;
    } else {
      entries.push({ kind: "tick", tick: t, events: tickEvents.get(t)! });
      t++;
    }
  }

  return entries;
}

export function detectPeriod(ticks: number[]): { period: number | null; steadyAfterTick?: number } {
  if (ticks.length < 2) return { period: null };
  const deltas: number[] = [];
  for (let i = 1; i < ticks.length; i++) {
    deltas.push(ticks[i] - ticks[i - 1]);
  }
  const first = deltas[0];
  if (deltas.every((d) => d === first)) {
    return { period: first };
  }
  // Check for steady-state regular period after an initial startup transient
  const last = deltas[deltas.length - 1];
  let suffixCount = 0;
  for (let i = deltas.length - 1; i >= 0; i--) {
    if (deltas[i] === last) suffixCount++;
    else break;
  }
  if (suffixCount >= 3) {
    const steadyStartIdx = deltas.length - suffixCount;
    return { period: last, steadyAfterTick: ticks[steadyStartIdx] };
  }
  return { period: null };
}

function summarizeComponents(events: RawComponentEvent[]): ComponentSummary[] {
  const byComp = new Map<string, { block: string; pos: Pos3; events: RawComponentEvent[] }>();
  for (const e of events) {
    const key = `${e.block}@${e.pos.join(",")}`;
    let entry = byComp.get(key);
    if (!entry) {
      entry = { block: e.block, pos: e.pos, events: [] };
      byComp.set(key, entry);
    }
    entry.events.push(e);
  }

  const summaries: ComponentSummary[] = [];
  for (const { block, pos, events: list } of byComp.values()) {
    const label = `${block}@${fmtPos(pos)}`;
    let primary: RawComponentEvent[];
    let actionLabel: string;
    let extra: string | undefined;

    if (block === "piston" || block === "sticky_piston") {
      const extendsList = list.filter((e) => e.action === "extend");
      const retracts = list.filter((e) => e.action === "retract").length;
      primary = extendsList.length > 0 ? extendsList : list;
      actionLabel = extendsList.length > 0 ? "extend" : "retract";
      if (extendsList.length > 0) extra = `${retracts} retract${retracts === 1 ? "" : "s"}`;
    } else if (block === "observer") {
      primary = list.filter((e) => e.action === "pulse");
      actionLabel = "pulse";
    } else if (block === "dispenser" || block === "dropper" || block === "crafter") {
      primary = list.filter((e) => e.action === "fire");
      actionLabel = "fire";
    } else if (block === "note_block") {
      primary = list;
      const muted = list.filter((e) => e.action === "muted").length;
      actionLabel = muted === list.length ? "muted" : "play";
      if (muted > 0 && muted < list.length) extra = `${muted} muted`;
    } else if (block === "comparator") {
      const rising = list.filter((e) => {
        if (!e.detail) return false;
        const [from, to] = e.detail.split("->").map(Number);
        return to > from;
      });
      primary = rising.length > 0 ? rising : list;
      actionLabel = "change";
      const total = list.length;
      const { period, steadyAfterTick } = detectPeriod(primary.map((e) => e.tick));
      summaries.push({
        block,
        pos,
        label,
        count: total,
        action: actionLabel,
        period,
        ...(steadyAfterTick !== undefined ? { steadyAfterTick } : {}),
      });
      continue;
    } else if (block === "hopper") {
      const locks = list.filter((e) => e.action === "lock");
      const unlocks = list.filter((e) => e.action === "unlock");
      primary = locks.length > 0 ? locks : unlocks;
      actionLabel = locks.length > 0 ? "lock" : "unlock";
      if (locks.length > 0 && unlocks.length > 0) {
        extra = `${unlocks.length} unlock${unlocks.length === 1 ? "" : "s"}`;
      }
    } else {
      // repeater, redstone_torch, redstone_wall_torch, copper_bulb, redstone_lamp
      const ons = list.filter((e) => e.action === "on");
      const offs = list.filter((e) => e.action === "off");
      primary = ons.length > 0 ? ons : offs;
      actionLabel = ons.length > 0 ? "on" : "off";
      if (ons.length > 0 && offs.length > 0) {
        extra = `${offs.length} off`;
      }
    }

    const { period, steadyAfterTick } = detectPeriod(primary.map((e) => e.tick));
    summaries.push({
      block,
      pos,
      label,
      count: primary.length,
      action: actionLabel,
      ...(extra ? { extra } : {}),
      period,
      ...(steadyAfterTick !== undefined ? { steadyAfterTick } : {}),
    });
  }

  summaries.sort(
    (a, b) =>
      a.pos[1] - b.pos[1] || a.pos[2] - b.pos[2] || a.pos[0] - b.pos[0] || a.block.localeCompare(b.block),
  );
  return summaries;
}

function summarizeTransfers(transfers: RawHopperTransfer[]): TransferSummary[] {
  const byEdge = new Map<
    string,
    { from: Pos3 | null; to: Pos3; items: Record<string, number>; ticks: number[]; totalItems: number }
  >();
  for (const t of transfers) {
    const key = `${t.from ? t.from.join(",") : "world"}->${t.to.join(",")}`;
    let entry = byEdge.get(key);
    if (!entry) {
      entry = { from: t.from, to: t.to, items: {}, ticks: [], totalItems: 0 };
      byEdge.set(key, entry);
    }
    entry.items[t.item] = (entry.items[t.item] ?? 0) + t.count;
    entry.totalItems += t.count;
    entry.ticks.push(t.tick);
  }

  const out: TransferSummary[] = [];
  for (const e of byEdge.values()) {
    const { period, steadyAfterTick } = detectPeriod(e.ticks);
    out.push({
      from: e.from,
      to: e.to,
      totalItems: e.totalItems,
      items: e.items,
      transfers: e.ticks.length,
      period,
      ...(steadyAfterTick !== undefined ? { steadyAfterTick } : {}),
    });
  }
  out.sort((a, b) => {
    const af = a.from ?? [-999999, -999999, -999999];
    const bf = b.from ?? [-999999, -999999, -999999];
    return af[1] - bf[1] || af[2] - bf[2] || af[0] - bf[0] || a.to[1] - b.to[1] || a.to[2] - b.to[2] || a.to[0] - b.to[0];
  });
  return out;
}

export function buildRedstoneCheckReport(
  raw: RawRedstoneResult,
  meta: {
    file: string;
    label: string;
    origin: Pos3;
    size: Pos3;
    watch?: WatchBox;
  },
): RedstoneCheckReport {
  const compEvents = raw.componentEvents.filter((e) => inWatch(e.pos, meta.watch));
  const transfers = raw.hopperTransfers.filter(
    (t) => inWatch(t.to, meta.watch) || (t.from !== null && inWatch(t.from, meta.watch)),
  );
  const blockChanges = raw.blockChanges.filter((b) => inWatch(b.pos, meta.watch));

  // Group events per tick
  const tickEvents = new Map<number, string[]>();
  const tickBlockChanges = new Map<number, RawBlockChange[]>();
  const pushTick = (tick: number, line: string) => {
    let arr = tickEvents.get(tick);
    if (!arr) {
      arr = [];
      tickEvents.set(tick, arr);
    }
    arr.push(line);
  };

  for (const e of compEvents) {
    pushTick(e.tick, formatComponentEvent(e));
  }
  for (const t of transfers) {
    pushTick(t.tick, formatHopperTransfer(t));
  }
  for (const b of blockChanges) {
    let arr = tickBlockChanges.get(b.tick);
    if (!arr) {
      arr = [];
      tickBlockChanges.set(b.tick, arr);
    }
    arr.push(b);
  }
  for (const [tick, list] of tickBlockChanges) {
    for (const summary of summarizeTickBlockChanges(list)) {
      pushTick(tick, summary);
    }
  }

  let lastActivityTick: number | null = null;
  for (const t of tickEvents.keys()) {
    if (lastActivityTick === null || t > lastActivityTick) lastActivityTick = t;
  }

  const timeline = collapseTimeline(raw.ticks, tickEvents);
  const components = summarizeComponents(compEvents);
  const transferSummaries = summarizeTransfers(transfers);

  const blockChangeTotals: Record<string, number> = {};
  for (const b of blockChanges) {
    const key = `${b.from}->${b.to}`;
    blockChangeTotals[key] = (blockChangeTotals[key] ?? 0) + 1;
  }

  return {
    file: meta.file,
    label: meta.label,
    dimension: raw.dimension,
    origin: meta.origin,
    size: meta.size,
    ticks: raw.ticks,
    ...(meta.watch ? { watch: meta.watch } : {}),
    activeTicks: tickEvents.size,
    lastActivityTick,
    timeline,
    components,
    transfers: transferSummaries,
    blockChangeTotals,
    raw: {
      componentEvents: compEvents,
      hopperTransfers: transfers,
      blockChanges,
    },
  };
}

function pluralAction(action: string, count: number): string {
  if (count === 1) return action;
  if (action === "on" || action === "off" || action === "muted") return action;
  if (action === "pulse" || action === "fire" || action === "change") return `${action}s`;
  return `${action}s`;
}

export function formatRedstoneCheckReport(report: RedstoneCheckReport, options?: { maxLines?: number }): string {
  const maxLines = options?.maxLines ?? 120;
  const lines: string[] = [];
  if (report.why) return report.why.join("\n");
  const dims = report.size.join("x");
  lines.push(`Redstone check: ${report.label} (${dims}, ${report.dimension}, ${report.ticks} ticks)`);
  if (report.watch) {
    lines.push(`Watch: ${fmtPos(report.watch.min)}..${fmtPos(report.watch.max)}`);
  }

  if (report.timeline.length === 0) {
    lines.push(`No redstone activity recorded in ${report.ticks} ticks.`);
    return lines.join("\n");
  }

  lines.push(
    `Activity: ${report.activeTicks} active tick${report.activeTicks === 1 ? "" : "s"} (last at t=${report.lastActivityTick})`,
  );
  lines.push("Timeline:");
  let printed = 0;
  for (const entry of report.timeline) {
    if (printed >= maxLines) {
      lines.push(`  ... +${report.timeline.length - printed} more entries (use --watch or --json)`);
      break;
    }
    if (entry.kind === "tick") {
      lines.push(`  t=${entry.tick}: ${entry.events.join("; ")}`);
    } else {
      lines.push(
        `  ticks ${entry.startTick}-${entry.endTick}: same ${entry.period}-tick cycle repeats ${entry.repeats}x`,
      );
    }
    printed++;
  }

  if (report.components.length > 0 || report.transfers.length > 0 || Object.keys(report.blockChangeTotals).length > 0) {
    lines.push("Summary:");
    for (const c of report.components) {
      const extra = c.extra ? ` (${c.extra})` : "";
      const period =
        c.period !== null
          ? c.steadyAfterTick !== undefined
            ? `, period ${c.period}t (steady after t=${c.steadyAfterTick})`
            : `, period ${c.period}t`
          : "";
      lines.push(`  ${c.label}: ${c.count} ${pluralAction(c.action, c.count)}${extra}${period}`);
    }
    for (const tr of report.transfers) {
      const from = tr.from ? fmtPos(tr.from) : "world";
      const to = fmtPos(tr.to);
      const itemList = Object.entries(tr.items)
        .map(([k, v]) => `${k} x${v}`)
        .join(", ");
      const period =
        tr.period !== null
          ? tr.steadyAfterTick !== undefined
            ? `, period ${tr.period}t (steady after t=${tr.steadyAfterTick})`
            : `, period ${tr.period}t`
          : "";
      lines.push(`  hopper ${from}->${to}: ${tr.totalItems} item${tr.totalItems === 1 ? "" : "s"} (${itemList})${period}`);
    }
    const changeEntries = Object.entries(report.blockChangeTotals).sort((a, b) => b[1] - a[1]);
    if (changeEntries.length > 0) {
      const summary = changeEntries.slice(0, 12).map(([k, v]) => `${k} x${v}`).join(", ");
      const more = changeEntries.length > 12 ? ` (+${changeEntries.length - 12} more)` : "";
      lines.push(`  block changes: ${summary}${more}`);
    }
  }

  return lines.join("\n");
}

export async function checkRedstone(
  filePath: string,
  options?: RedstoneCheckOptions,
): Promise<RedstoneCheckReport> {
  const absPath = resolve(filePath);
  const { ticks, watch, extras } = validateRedstoneCheckOptions(options);

  let nbtBuffer: Buffer;
  let origin: Pos3;
  let size: Pos3;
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
      throw new RedstoneCheckUsageError(loaded.errors.join("\n"));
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
    return buildRedstoneCheckReport(
      {
        dimension: "minecraft:overworld",
        ticks,
        componentEvents: [],
        hopperTransfers: [],
        blockChanges: [],
      },
      {
        file: absPath,
        label,
        origin: [0, 0, 0],
        size: [0, 0, 0],
        watch,
      },
    );
  }

  const args = [
    String(origin[0]),
    String(origin[1]),
    String(origin[2]),
    String(size[0]),
    String(size[1]),
    String(size[2]),
    String(ticks),
    "result.json",
    ...(extras ? ["extras.json"] : []),
  ];

  let raw: RawRedstoneResult | undefined;
  let why: string[] | undefined;
  await runExperiment(
    "check-redstone",
    REDSTONE_CHECK_JAVA,
    args,
    (dir) => {
      writeFileSync(join(dir, "input.nbt"), nbtBuffer);
      if (extras) writeFileSync(join(dir, "extras.json"), JSON.stringify(extras));
    },
    options?.world,
    {
      quiet: true,
      cleanup: true,
      after: (dir) => {
        raw = JSON.parse(readFileSync(join(dir, "result.json"), "utf8")) as RawRedstoneResult;
        if (extras?.why) why = readFileSync(join(dir, "why.txt"), "utf8").trimEnd().split("\n");
      },
    },
  );
  if (!raw) throw new Error("RedstoneCheck did not produce result.json");
  return {
    ...buildRedstoneCheckReport(raw, {
      file: absPath,
      label,
      origin,
      size,
      watch,
    }),
    ...(why ? { why } : {}),
  };
}
