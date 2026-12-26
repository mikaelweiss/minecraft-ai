import { describe, expect, test } from "bun:test";
import {
  RedstoneCheckUsageError,
  buildRedstoneCheckReport,
  collapseTimeline,
  detectPeriod,
  formatRedstoneCheckReport,
  parseWatchRegion,
  validateRedstoneCheckOptions,
  type RawRedstoneResult,
} from "../src/check-redstone";
import { parsePoint } from "../src/test";

describe("parsePoint", () => {
  test("reads a position and an optional tick", () => {
    expect(parsePoint("3,1,-2")).toEqual({ pos: [3, 1, -2], tick: -1 });
    expect(parsePoint("3,1,-2@40")).toEqual({ pos: [3, 1, -2], tick: 40 });
  });

  test("rejects anything else", () => {
    for (const raw of ["", "1,2", "1,2,3@", "1,2,3@-1", "1.5,2,3"]) expect(() => parsePoint(raw)).toThrow("Invalid position");
  });
});

describe("parseWatchRegion", () => {
  test("parses single point and box coordinates", () => {
    expect(parseWatchRegion(undefined)).toBeUndefined();
    expect(parseWatchRegion("3,1,-2")).toEqual({ min: [3, 1, -2], max: [3, 1, -2] });
    expect(parseWatchRegion("5,2,4:1,0,-3")).toEqual({ min: [1, 0, -3], max: [5, 2, 4] });
  });

  test("rejects malformed watch strings", () => {
    expect(() => parseWatchRegion("")).toThrow(RedstoneCheckUsageError);
    expect(() => parseWatchRegion("1,2")).toThrow(RedstoneCheckUsageError);
    expect(() => parseWatchRegion("1,2,3:4,5,6:7,8,9")).toThrow(RedstoneCheckUsageError);
    expect(() => parseWatchRegion("1,a,3")).toThrow(RedstoneCheckUsageError);
  });
});

describe("validateRedstoneCheckOptions", () => {
  test("defaults ticks to 400 and rejects invalid values", () => {
    expect(validateRedstoneCheckOptions()).toEqual({ ticks: 400, watch: undefined, extras: undefined });
    expect(() => validateRedstoneCheckOptions({ ticks: 0 })).toThrow(RedstoneCheckUsageError);
    expect(() => validateRedstoneCheckOptions({ ticks: -5 })).toThrow(RedstoneCheckUsageError);
    expect(() => validateRedstoneCheckOptions({ ticks: 1.5 })).toThrow(RedstoneCheckUsageError);
  });
});

describe("collapseTimeline", () => {
  test("collapses repeating multi-tick cycles after startup transient", () => {
    const tickEvents = new Map<number, string[]>();
    // Startup at t=2
    tickEvents.set(2, ["observer@(0,1,0) pulse"]);
    // 12-tick cycle starting at t=10 through t=93 (7 full runs: 10..21, 22..93)
    for (let run = 0; run < 7; run++) {
      const base = 10 + run * 12;
      tickEvents.set(base, ["observer@(1,1,0) pulse"]);
      tickEvents.set(base + 2, ["sticky_piston@(2,1,0) extend"]);
      tickEvents.set(base + 4, ["sticky_piston@(2,1,0) retract"]);
    }
    const timeline = collapseTimeline(100, tickEvents);
    expect(timeline).toEqual([
      { kind: "tick", tick: 2, events: ["observer@(0,1,0) pulse"] },
      { kind: "tick", tick: 10, events: ["observer@(1,1,0) pulse"] },
      { kind: "tick", tick: 12, events: ["sticky_piston@(2,1,0) extend"] },
      { kind: "tick", tick: 14, events: ["sticky_piston@(2,1,0) retract"] },
      { kind: "repeat", startTick: 22, endTick: 93, period: 12, repeats: 6 },
    ]);
  });

  test("preserves non-repeating ticks", () => {
    const tickEvents = new Map<number, string[]>([
      [1, ["dropper@(0,1,0) fire"]],
      [5, ["repeater@(1,1,0) on"]],
      [19, ["redstone_lamp@(2,1,0) on"]],
    ]);
    const timeline = collapseTimeline(20, tickEvents);
    expect(timeline.length).toBe(3);
    expect(timeline.every((e) => e.kind === "tick")).toBe(true);
  });
});

describe("detectPeriod", () => {
  test("detects exact, steady-state, and irregular periods", () => {
    expect(detectPeriod([5])).toEqual({ period: null });
    expect(detectPeriod([2, 8, 14, 20])).toEqual({ period: 6 });
    expect(detectPeriod([2, 7, 12, 18, 24, 30, 36])).toEqual({ period: 6, steadyAfterTick: 12 });
    expect(detectPeriod([1, 3, 9, 12, 25])).toEqual({ period: null });
  });
});

describe("buildRedstoneCheckReport & formatRedstoneCheckReport", () => {
  const sampleRaw: RawRedstoneResult = {
    dimension: "minecraft:overworld",
    ticks: 40,
    componentEvents: [
      { tick: 2, block: "observer", pos: [0, 1, 0], action: "pulse" },
      { tick: 4, block: "sticky_piston", pos: [1, 1, 0], action: "extend" },
      { tick: 6, block: "sticky_piston", pos: [1, 1, 0], action: "retract" },
      { tick: 8, block: "observer", pos: [0, 1, 0], action: "pulse" },
      { tick: 10, block: "sticky_piston", pos: [1, 1, 0], action: "extend" },
      { tick: 12, block: "sticky_piston", pos: [1, 1, 0], action: "retract" },
      { tick: 14, block: "observer", pos: [0, 1, 0], action: "pulse" },
      { tick: 16, block: "sticky_piston", pos: [1, 1, 0], action: "extend" },
      { tick: 18, block: "sticky_piston", pos: [1, 1, 0], action: "retract" },
    ],
    hopperTransfers: [
      { tick: 8, from: [0, 2, 0], to: [0, 1, 0], item: "stone", count: 1 },
      { tick: 16, from: [0, 2, 0], to: [0, 1, 0], item: "stone", count: 1 },
    ],
    blockChanges: [
      { tick: 10, pos: [2, 1, 0], from: "air", to: "stone" },
      { tick: 10, pos: [3, 1, 0], from: "air", to: "stone" },
    ],
  };

  test("summarizes components, transfers, and grouped block changes", () => {
    const report = buildRedstoneCheckReport(sampleRaw, {
      file: "/tmp/test.ts",
      label: "demo",
      origin: [0, 0, 0],
      size: [4, 3, 1],
    });
    expect(report.components).toHaveLength(2);
    expect(report.components[0]).toMatchObject({ block: "observer", count: 3, period: 6 });
    expect(report.components[1]).toMatchObject({ block: "sticky_piston", count: 3, extra: "3 retracts", period: 6 });
    expect(report.transfers).toHaveLength(1);
    expect(report.transfers[0]).toMatchObject({ totalItems: 2, period: 8 });
    expect(report.blockChangeTotals).toEqual({ "air->stone": 2 });

    const text = formatRedstoneCheckReport(report);
    expect(text).toContain("blocks 2x air->stone");
    expect(text).toContain("observer@(0,1,0): 3 pulses, period 6t");
    expect(text).toContain("hopper (0,2,0)->(0,1,0): 2 items (stone x2), period 8t");
  });

  test("filters timeline and summary with --watch", () => {
    const report = buildRedstoneCheckReport(sampleRaw, {
      file: "/tmp/test.ts",
      label: "demo",
      origin: [0, 0, 0],
      size: [4, 3, 1],
      watch: parseWatchRegion("1,1,0"),
    });
    expect(report.components).toHaveLength(1);
    expect(report.components[0].block).toBe("sticky_piston");
    expect(report.transfers).toHaveLength(0);
    expect(report.blockChangeTotals).toEqual({});
  });
});
