import type { PartDef } from "../src/index";
import { brokenSorter, ravine, RAVINE, ravineHeight, slowCane } from "./fixtures";

export type Better = "up" | "down";
export interface Score {
  works: boolean;
  /** Why it failed, or anything odd worth reading. */
  notes: string[];
  metrics: Record<string, number>;
}
export type Line = { kind: string; [key: string]: any };
export interface Built {
  blocks: number;
  hoppers: number;
  volume: number;
  size: [number, number, number];
}

export interface Task {
  id: string;
  /** Held-out tasks are only looked at to confirm that a change helps in general. */
  heldOut?: boolean;
  prompt: string;
  /** Files the player's workspace starts with, as builds to compile. */
  given?: Record<string, PartDef>;
  /** Rig scripts to run on the finished build. Each one starts from a fresh world. */
  scripts?: string[][][];
  score?(runs: Line[][], built: Built): Score;
  /** What counts as better, for comparing two working builds. Percent is how much of a difference is noise. */
  better?: Record<string, { want: Better; noise: number }>;
  /** Answers checked by a separate grader instead of a build. */
  answers?: string[];
  looks?: boolean;
  bridge?: { stock: Record<string, number> };
}

const HOUR = 72000;
const size = { blocks: { want: "down", noise: 0.03 }, volume: { want: "down", noise: 0.03 } } as const;

/** Growth and egg laying are random, so a farm runs in three separate worlds and the results are pooled. */
function farm(products: string, warm: number, length: number) {
  return Array.from({ length: 3 }, () => [["place", "input.nbt", "true"], ["farm", String(warm), String(length), products]]);
}

function scoreFarm(runs: Line[][], built: Built): Score {
  const farms = runs.map((r) => r.find((l) => l.kind === "farm")!);
  const add = (get: (f: Line) => number) => farms.reduce((a, f) => a + get(f), 0);
  const made = add((f) => f.made), lost = add((f) => f.despawned + f.burned + f.loose);
  const notes: string[] = [];
  const stopped = farms.filter((f) => { const last: number[][] = f.samples.slice(-4); return last.length === 4 && last[3][1] === last[0][1]; }).length;
  if (made <= 0) notes.push("made nothing");
  else if (stopped) notes.push(`nothing new arrived in the last 40 minutes in ${stopped} of ${farms.length} worlds`);
  return {
    works: made > 0 && stopped < farms.length,
    notes,
    metrics: { perHour: round(made / add((f) => f.hours)), lostShare: made + lost > 0 ? round(lost / (made + lost)) : 0, blocks: built.blocks, volume: built.volume, hoppers: built.hoppers },
  };
}

const farmBetter = { perHour: { want: "up", noise: 0.2 }, lostShare: { want: "down", noise: 0.02 }, ...size } as const;

function round(n: number) {
  return Math.round(n * 1000) / 1000;
}

function shuffled(items: [string, number][], seed: number): string[][] {
  const stacks: [string, number][] = [];
  for (const [id, count] of items) {
    const max = /sword|bucket|boots/.test(id) ? 1 : /pearl|egg|sign/.test(id) ? 16 : 64;
    for (let left = count; left > 0; left -= max) stacks.push([id, Math.min(max, left)]);
  }
  let state = seed;
  for (let i = stacks.length - 1; i > 0; i--) {
    state = (state * 1103515245 + 12345) % 2147483648;
    const j = state % (i + 1);
    [stacks[i], stacks[j]] = [stacks[j], stacks[i]];
  }
  return stacks.map(([id, count]) => ["feed", "Input", id, String(count)]);
}

const JUNK: [string, number][] = [["cobblestone", 256], ["dirt", 192], ["string", 100], ["diamond_sword", 3], ["ender_pearl", 32], ["raw_iron", 90], ["wheat_seeds", 130], ["egg", 32], ["iron_nugget", 64]];

/** Three checks: a messy mix, one output that is already full, and one unusual item sent in a flood. */
function sorterScripts(outputs: Record<string, string>): string[][][] {
  const wanted = Object.values(outputs);
  const [firstName, firstItem] = Object.entries(outputs)[0];
  const others = wanted.slice(1);
  const place = ["place", "input.nbt", "true"];
  return [
    [place, ["report", "start"], ...shuffled([...wanted.map((w): [string, number] => [w, 256]), ...JUNK], 7), ["flow", "40000", "1600"], ["report", "end"]],
    [place, ["fill", firstName, firstItem], ["report", "start"], ...shuffled([[firstItem, 256], ...others.map((w): [string, number] => [w, 128]), ["cobblestone", 256]], 11), ["flow", "24000", "1600"], ["report", "end"]],
    [place, ["report", "start"], ...shuffled([["string", 640]], 3), ["flow", "24000", "1600"], ...shuffled(wanted.map((w): [string, number] => [w, 64]), 5), ["flow", "12000", "1600"], ["report", "end"]],
  ];
}

function scoreSorter(outputs: Record<string, string>, overflow: string) {
  return (runs: Line[][], built: Built): Score => {
    const notes: string[] = [];
    let wrong = 0, missing = 0, stuck = 0, fed = 0;
    const names = ["Input", overflow, ...Object.keys(outputs)].map((n) => n.toLowerCase());
    const start = runs[0].find((l) => l.kind === "report")!;
    const absent = names.filter((n) => !(n in start.named));
    if (absent.length) return { works: false, notes: ["no container named " + absent.join(", ")], metrics: {} };
    for (const [i, run] of runs.entries()) {
      const [before, after] = run.filter((l) => l.kind === "report");
      const got = (box: string, id: string) => (after.named[box.toLowerCase()]?.[id] ?? 0) - (before.named[box.toLowerCase()]?.[id] ?? 0);
      for (const box of Object.keys(outputs))
        for (const [id] of Object.entries(after.named[box.toLowerCase()] ?? {})) if (id !== outputs[box]) wrong += got(box, id);
      const sent: Record<string, number> = {};
      for (const [cmd, , id, count] of sorterScripts(outputs)[i]) if (cmd === "feed") sent[id] = (sent[id] ?? 0) + Number(count);
      for (const [id, count] of Object.entries(sent)) {
        fed += count;
        const box = Object.keys(outputs).find((b) => outputs[b] === id);
        const arrived = (box ? got(box, id) : 0) + got(overflow, id);
        // A filter may hold on to some of its own item, and a full chest has nowhere to send it.
        if (box && i !== 1 && got(box, id) < count * 0.75) { missing += count - got(box, id); notes.push(`check ${i + 1}: only ${got(box, id)} of ${count} ${id} reached ${box}`); }
        if (!box && arrived < count) { missing += count - arrived; notes.push(`check ${i + 1}: only ${arrived} of ${count} ${id} reached ${overflow}`); }
        if (box && i === 1 && box !== Object.keys(outputs)[0] && got(box, id) < count * 0.7) { missing += count - got(box, id); notes.push(`check 2 (one chest full): only ${got(box, id)} of ${count} ${id} reached ${box}`); }
      }
      stuck += Object.values(after.named.input ?? {}).reduce((a: number, b: any) => a + b, 0) as number;
      stuck += run.filter((l) => l.kind === "flow").reduce((a, l) => a + l.unfed, 0);
    }
    if (wrong) notes.unshift(`${wrong} items in the wrong chest`);
    if (stuck) notes.unshift(`${stuck} items never left the input`);
    const flow = runs[0].find((l) => l.kind === "flow")!;
    return { works: !wrong && !missing && !stuck, notes, metrics: { wrong, missing, stuck, minutes: round(flow.ticks / 1200), blocks: built.blocks, volume: built.volume, hoppers: built.hoppers, fed } };
  };
}

const sorterBetter = { minutes: { want: "down", noise: 0.05 }, ...size } as const;
const THREE = { Iron: "iron_ingot", Gold: "gold_ingot", Redstone: "redstone" };
const ONE = { Iron: "iron_ingot" };
const LIFT: [string, number][] = [["cobblestone", 512], ["oak_log", 256], ["diamond_sword", 4], ["ender_pearl", 48], ["redstone", 320], ["egg", 32]];
const total = (items: [string, number][]) => items.reduce((a, [, n]) => a + n, 0);
const sum = (o: Record<string, number> = {}) => Object.values(o).reduce((a, b) => a + b, 0);

export const TASKS: Task[] = [
  {
    id: "chicken",
    prompt: "can you make a single cell automatic chicken farm please? cooked chicken into a chest. have it ready to go when I load it in, with the chickens already in it",
    scripts: farm("cooked_chicken:1", 36000, 2 * HOUR),
    score: scoreFarm,
    better: farmBetter,
  },
  {
    id: "sugarcane",
    prompt: "can you make me an automatic sugar cane farm that fits in 16x16x16? most efficient it can be, but with as few hoppers as possible so my world doesn't get laggy. have it ready to run when I load it in, already planted",
    scripts: farm("sugar_cane:1", 36000, 1.5 * HOUR),
    score(runs, built) {
      const s = scoreFarm(runs, built);
      if (Math.max(...built.size) > 16) { s.works = false; s.notes.unshift(`too big: ${built.size.join("x")}`); }
      return s;
    },
    better: { perHour: { want: "up", noise: 0.08 }, lostShare: { want: "down", noise: 0.02 }, hoppers: { want: "down", noise: 0 }, blocks: size.blocks },
  },
  {
    id: "sorter",
    prompt: "I want an item sorter. I dump everything in one chest, and iron ingots, gold ingots, and redstone dust each go to their own chest and everything else goes in an overflow chest. it can't ever clog or put stuff in the wrong chest, even if one of the chests fills up. name the chests Input, Iron, Gold, Redstone and Overflow so I know which is which",
    scripts: sorterScripts(THREE),
    score: scoreSorter(THREE, "Overflow"),
    better: sorterBetter,
  },
  {
    id: "smelter",
    prompt: "can you make me an auto smelter? I put stuff in a chest named Input and coal in a chest named Fuel, and it comes out in a chest named Output. I usually do like 10 stacks at a time and I don't want to wait forever, but I also don't want it to be huge",
    scripts: [[["place", "input.nbt", "true"], ["feed", "Input", "raw_iron", "640"], ["feed", "Fuel", "coal", "192"], ["flow", "140000", "3000", "Output"], ["report", "end"]]],
    score([run], built): Score {
      const end = run.find((l) => l.kind === "report")!, flow = run.find((l) => l.kind === "flow")!;
      const absent = ["input", "fuel", "output"].filter((n) => !(n in end.named));
      if (absent.length) return { works: false, notes: ["no container named " + absent.join(", ")], metrics: {} };
      const made = end.named.output.iron_ingot ?? 0;
      const done = (flow.arrivals as number[][]).find(([, n]) => n >= 632)?.[0];
      return { works: done !== undefined, notes: done === undefined ? [`only ${made} of 640 came out`] : [], metrics: { made, minutes: round((done ?? flow.ticks) / 1200), blocks: built.blocks, volume: built.volume, hoppers: built.hoppers } };
    },
    better: { minutes: { want: "down", noise: 0.05 }, ...size },
  },
  {
    id: "fix-sorter",
    prompt: "my sorter keeps messing up. iron is supposed to go in the Iron chest and everything else in Other, but random stuff ends up in with the iron and then it gets stuck. can you figure out what's wrong and fix it? it's in sorter.nbt. keep the chest names the same",
    given: { "sorter.nbt": brokenSorter },
    scripts: sorterScripts(ONE),
    score: scoreSorter(ONE, "Other"),
    better: sorterBetter,
  },
  {
    id: "improve-cane",
    prompt: "this is my sugar cane farm (cane_farm.nbt). it works but it's so slow. can you make it faster without taking up any more space than it does now?",
    given: { "cane_farm.nbt": slowCane },
    scripts: farm("sugar_cane:1", 36000, 2 * HOUR),
    score(runs, built) {
      const s = scoreFarm(runs, built);
      const [w, h, d] = built.size;
      if (h > 5 || Math.max(w, d) > 10 || Math.min(w, d) > 4) { s.works = false; s.notes.unshift(`bigger than the original: ${built.size.join("x")}`); }
      if (s.metrics.perHour <= 27) { s.works = false; s.notes.unshift(`no faster than the original (${s.metrics.perHour}/hour against about 22)`); }
      return s;
    },
    better: { perHour: { want: "up", noise: 0.2 }, lostShare: { want: "down", noise: 0.02 }, blocks: size.blocks },
  },
  {
    id: "bridge",
    prompt: `can you build me a bridge over this gap? the area is in area.nbt. I want to walk from the grass around (${RAVINE.from[0]}, ${RAVINE.from[1]}) to the grass around (${RAVINE.to[0]}, ${RAVINE.to[1]}) (those are x, z in area.nbt). I only have 5 stacks of cobblestone, 2 stacks of oak logs, 20 glass and 16 torches, and I don't want to have to dig stuff up. make it look decent and not like just a flat strip. save the build with the ground included so it lines up`,
    given: { "area.nbt": ravine },
    bridge: { stock: { cobblestone: 320, oak_log: 128, glass: 20, torch: 16 } },
    scripts: [[
      ["place", "input.nbt", "false"],
      ["walk", String(RAVINE.from[0]), String(ravineHeight(...RAVINE.from) + 1), String(RAVINE.from[1]), String(RAVINE.to[0]), String(ravineHeight(...RAVINE.to) + 1), String(RAVINE.to[1])],
    ]],
    better: { dug: { want: "down", noise: 0 }, used: { want: "down", noise: 0.05 } },
  },
  {
    id: "questions",
    prompt: `couple questions, I'm on 26.4:
1. how many chickens can I put in one block before they start dying, and does putting a ladder there change anything?
2. if there's a full block of glass on top of a hopper, will it still suck up items sitting on the glass? what about a hopper minecart? what about mud instead of glass?
3. how far does a full beacon reach?
4. on average how long does one sugar cane take to go from 1 tall to 3 tall?
5. how many eggs does one chicken lay an hour on average?`,
    answers: [
      "24 can share a block safely; damage starts with the 25th (the cramming limit is 24). A ladder does change it: mobs in a climbable block are not pushable, so they take no cramming damage.",
      "Hopper under a full glass block: no. Hopper minecart under a full glass block: yes. Hopper under mud: yes, because mud is not a full block.",
      "50 blocks out horizontally in every direction from the beacon (a square), and all the way up to the build limit.",
      "About 36 minutes (roughly 18 minutes per block of growth). Anything from 34 to 39 minutes is right.",
      "8 per hour (one every 5 to 10 minutes, 7.5 on average).",
    ],
  },
  {
    id: "stall",
    prompt: "can you make me a small old-time market stall for my town square? like 7x7 or so. I want it to feel cozy, like something you'd actually walk up to, not super busy or cluttered",
    looks: true,
  },
  {
    id: "moss",
    heldOut: true,
    prompt: "can you make me a compact moss farm that turns the moss into bone meal? it should keep itself going, and the extra bone meal goes in a chest. have it ready to run when I load it in",
    scripts: farm("bone_meal:1,bone_block:9", 12000, 1.5 * HOUR),
    score: scoreFarm,
    better: farmBetter,
  },
  {
    id: "wool",
    heldOut: true,
    prompt: "can you make me an automatic wool farm? just one sheep, white wool into a chest. have it ready to go when I load it in with the sheep in there",
    scripts: farm("white_wool:1", 6000, 2 * HOUR),
    score: scoreFarm,
    better: farmBetter,
  },
  {
    id: "lift",
    heldOut: true,
    prompt: "I need to move items from a chest at the bottom of my base up to a chest 24 blocks higher. it has to handle anything I put in and not lose stuff, and I'd like it cheap and fast. name the bottom chest Input and the top one Output",
    scripts: [[["place", "input.nbt", "true"], ...shuffled(LIFT, 9), ["flow", "60000", "2400", "Output"], ["report", "end"]]],
    score([run], built): Score {
      const end = run.find((l) => l.kind === "report")!, flow = run.find((l) => l.kind === "flow")!;
      const absent = ["input", "output"].filter((n) => !(n in end.named));
      if (absent.length) return { works: false, notes: ["no container named " + absent.join(", ")], metrics: {} };
      const arrived = sum(end.named.output), sent = total(LIFT);
      const notes: string[] = [];
      if (arrived < sent) notes.push(`${arrived} of ${sent} arrived, ${sum(end.loose)} loose`);
      if (built.size[1] < 24) notes.push(`only ${built.size[1]} blocks tall`);
      return { works: !notes.length, notes, metrics: { arrived, minutes: round(flow.ticks / 1200), blocks: built.blocks, volume: built.volume, hoppers: built.hoppers } };
    },
    better: { minutes: { want: "down", noise: 0.05 }, ...size },
  },
  {
    id: "timer",
    heldOut: true,
    prompt: "can you make me a tiny redstone timer? I want a redstone lamp to turn on for a couple seconds every 10 minutes, forever, and start on its own when I load it in. as small as you can get it",
    scripts: [[["place", "input.nbt", "true"], ["lamp", "62000"]]],
    score([run], built): Score {
      const lamp = run.find((l) => l.kind === "lamp")!;
      const on: number[] = [], held: number[] = [];
      for (const [t, lit] of lamp.changes as [number, boolean][]) if (lit) on.push(t); else if (on.length) held.push(t - on[on.length - 1]);
      const gaps = on.slice(1).map((t, i) => t - on[i]);
      if (gaps.length < 3) return { works: false, notes: [`lamp came on ${on.length} times in 51 minutes`], metrics: { blocks: built.blocks } };
      const off = Math.max(...gaps.map((g) => Math.abs(g - 12000) / 12000));
      const notes: string[] = [];
      if (off > 0.05) notes.push(`off by up to ${Math.round(off * 100)}% from 10 minutes`);
      if (held.some((h) => h < 20 || h > 100)) notes.push(`stays on for ${(Math.min(...held) / 20).toFixed(1)} to ${(Math.max(...held) / 20).toFixed(1)} seconds`);
      return { works: !notes.length, notes, metrics: { off: round(off), blocks: built.blocks, volume: built.volume } };
    },
    better: { off: { want: "down", noise: 0.01 }, ...size },
  },
];
