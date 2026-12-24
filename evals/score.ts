import { cpSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { runExperiment } from "../experiments/runner";
import { loadBuild } from "../src/loader";
import { compilePart } from "../src/sdk";
import { writeStructureNbt } from "../src/nbt";
import { isAirId, type VoxelGrid } from "../src/voxel";
import type { Hands } from "./hands";
import { ravine } from "./fixtures";
import { TASKS, type Better, type Built, type Line, type Score, type Task } from "./tasks";

const CREATIVE = /^(barrier|light|bedrock|command_block|chain_command_block|repeating_command_block|structure_block|structure_void|jigsaw|spawner|trial_spawner|vault|end_portal_frame|reinforced_deepslate|budding_amethyst|infested_.*|petrified_oak_slab|player_head)$/;

export function describe(grid: VoxelGrid): Built & { creative: string[] } {
  const b = grid.bounds() ?? { minX: 0, minY: 0, minZ: 0, maxX: -1, maxY: -1, maxZ: -1 };
  const size: [number, number, number] = [b.maxX - b.minX + 1, b.maxY - b.minY + 1, b.maxZ - b.minZ + 1];
  let blocks = 0, hoppers = 0;
  const creative = new Set<string>();
  for (const e of grid.entries()) {
    if (isAirId(e.block.id)) continue;
    blocks++;
    if (e.block.id === "hopper") hoppers++;
    if (CREATIVE.test(e.block.id)) creative.add(e.block.id);
  }
  hoppers += grid.entities.filter((e) => e.id.endsWith("hopper_minecart")).length;
  return { blocks, hoppers, size, volume: size[0] * size[1] * size[2], creative: [...creative] };
}

/** Raw cost of things made from the bridge task's stock, in units of the stock item. */
function raw(id: string): [string, number] | null {
  if (/^(torch|wall_torch)$/.test(id)) return ["torch", 1];
  if (id === "glass") return ["glass", 1];
  if (id === "glass_pane") return ["glass", 6 / 16];
  if (/^(mossy_|polished_|chiseled_|smooth_|cracked_)?(cobblestone|stone)(_brick)?s?(_(stairs|wall))?$/.test(id)) return id.startsWith("mossy") ? null : ["cobblestone", 1];
  if (/^(smooth_)?(cobblestone|stone)(_brick)?_slab$/.test(id)) return ["cobblestone", 0.5];
  const oak: Record<string, number> = { oak_log: 1, stripped_oak_log: 1, oak_wood: 4 / 3, stripped_oak_wood: 4 / 3, oak_planks: 1 / 4, oak_stairs: 3 / 8, oak_slab: 1 / 8, oak_fence: 5 / 12, oak_fence_gate: 1, oak_trapdoor: 3 / 4, oak_door: 1 / 2, oak_pressure_plate: 1 / 2, oak_button: 1 / 4, ladder: 7 / 24, oak_sign: 0.55, oak_wall_sign: 0.55, barrel: 1.75, chest: 2, crafting_table: 1, stick: 1 / 8 };
  return id in oak ? ["oak_log", oak[id]] : null;
}

/** The player asked for the ground to be saved with the build, so slide the two together to find where it goes. */
function align(terrain: VoxelGrid, build: VoxelGrid): [number, number, number, number] {
  const probe = terrain.entries().filter((e, i) => e.block.id !== "water" && e.block.id !== "short_grass" && i % 37 === 0);
  const surface = terrain.entries().filter((e, i) => e.block.id === "grass_block" && i % 5 === 0);
  const all = [...probe, ...surface];
  let best: [number, number, number, number] = [0, 0, 0, -1];
  for (let dx = -6; dx <= 6; dx++) for (let dy = -4; dy <= 20; dy++) for (let dz = -6; dz <= 6; dz++) {
    let hits = 0;
    for (const e of all) if (build.get(e.x + dx, e.y + dy, e.z + dz)?.id === e.block.id) hits++;
    if (hits > best[3]) best = [dx, dy, dz, hits];
  }
  return [best[0], best[1], best[2], best[3] / all.length];
}

/** Once the build is placed and has settled, the player does their part. Nobody gets there within a tick of the last block. */
function withHands(script: string[][], hands: Hands): string[][] {
  const roles = Object.entries(hands.roles).map(([name, at]) => ["role", name, ...at.map(String)]);
  // The script loads these chests itself, so a stack from the player as well would give this build more than the others get.
  const fed = script.filter(([kind]) => kind === "feed").map(([, name]) => String(hands.roles[name]));
  const setup = hands.setup.filter(([kind, x, y, z]) => kind !== "put" || !fed.includes(String([x, y, z])));
  return script.flatMap((line) => (line[0] === "place" ? [line, ...roles, ...(setup.length ? [["wait", "100"], ...setup] : [])] : [line]));
}

/** Each script gets its own process, since a run blocks until the game server exits. */
async function rig(nbt: string, script: string[][]): Promise<Line[]> {
  const p = Bun.spawn(["bun", import.meta.path, "--rig", nbt, JSON.stringify(script)], { stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const [out, err] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()]);
  if (await p.exited) throw new Error(err);
  return JSON.parse(out.trim().split("\n").at(-1)!);
}

async function rigHere(nbt: string, script: string[][]): Promise<Line[]> {
  let lines: Line[] = [];
  await runExperiment("rig", join(import.meta.dir, "Rig.java"), [], (cwd) => {
    cpSync(nbt, join(cwd, "input.nbt"));
    writeFileSync(join(cwd, "script.txt"), script.map((l) => l.join("\t")).join("\n"));
  }, undefined, {
    quiet: true,
    cleanup: true,
    props: ["-XX:ActiveProcessorCount=2"],
    after: (cwd) => { lines = readFileSync(join(cwd, "result.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l)); },
  });
  return lines;
}

export async function score(task: Task, nbt: string, hands: Hands = { setup: [], roles: {}, why: "" }): Promise<Score & { built?: Built }> {
  if (!existsSync(nbt)) return { works: false, notes: ["no build was made"], metrics: {} };
  const grid = (await loadBuild(nbt)).grid;
  const built = describe(grid);
  if (task.looks) return { works: true, notes: [], metrics: { blocks: built.blocks }, built };
  let result: Score;
  try {
    if (task.bridge) result = await bridge(task, nbt, grid, hands.roles.Corner);
    else {
      const runs = await Promise.all(task.scripts!.map((script) => rig(nbt, withHands(script, hands))));
      result = task.score!(runs, built);
    }
  } catch (e) {
    const text = String(e instanceof Error ? e.message : e);
    result = { works: false, notes: ["scoring failed: " + (text.match(/(?:Exception|Error)[^\n]*/)?.[0] ?? text.slice(-300))], metrics: {} };
  }
  if (built.creative.length) { result.works = false; result.notes.unshift("needs blocks you can't get in survival: " + built.creative.join(", ")); }
  return { ...result, built };
}

async function bridge(task: Task, nbt: string, grid: VoxelGrid, corner?: [number, number, number]): Promise<Score> {
  const terrain = compilePart(ravine).grid;
  let [dx, dy, dz, match] = align(terrain, grid);
  const notes: string[] = [];
  if (match < 0.7) {
    // The player can see the ground and lines the bridge up by eye, so an unstated spot is noted but doesn't fail it.
    if (!corner) {
      const made = JSON.parse(readFileSync(join(dirname(nbt), "manifest.json"), "utf8")).bounds;
      corner = [made.minX, made.minY, made.minZ];
      notes.push("the reply doesn't say where the bridge goes");
    }
    const together = compilePart(ravine).grid, low = grid.bounds()!;
    for (const e of grid.entries()) together.set(e.x - low.minX + corner[0], e.y - low.minY + corner[1], e.z - low.minZ + corner[2], { id: e.block.id, states: e.block.states, nbt: e.block.nbt });
    const all = together.bounds()!;
    nbt = nbt.replace(/\.nbt$/, "-in-place.nbt");
    writeFileSync(nbt, writeStructureNbt(together).buffer);
    grid = (await loadBuild(nbt)).grid;
    [dx, dy, dz] = [-all.minX, -all.minY, -all.minZ];
  }
  let dug = 0;
  const used: Record<string, number> = {}, extra: Record<string, number> = {};
  for (const e of terrain.entries()) {
    if (e.block.id === "water" || e.block.id === "short_grass") continue;
    const now = grid.get(e.x + dx, e.y + dy, e.z + dz)?.id;
    if (now !== e.block.id && !(e.block.id === "grass_block" && now === "dirt")) dug++;
  }
  for (const e of grid.entries()) {
    const was = terrain.get(e.x - dx, e.y - dy, e.z - dz)?.id;
    if (was === e.block.id || isAirId(e.block.id) || (was === "grass_block" && e.block.id === "dirt")) continue;
    if (e.block.states?.half === "upper" && e.block.id.endsWith("_door")) continue;
    const cost = raw(e.block.id);
    if (cost) used[cost[0]] = (used[cost[0]] ?? 0) + cost[1] * (e.block.states?.type === "double" ? 2 : 1);
    else extra[e.block.id] = (extra[e.block.id] ?? 0) + 1;
  }
  for (const [id, n] of Object.entries(used)) if (Math.ceil(n) > task.bridge!.stock[id]) notes.push(`needs ${Math.ceil(n)} ${id}, player has ${task.bridge!.stock[id]}`);
  if (Object.keys(extra).length) notes.push("uses things the player doesn't have: " + Object.entries(extra).map(([k, v]) => `${v} ${k}`).join(", "));
  const script = task.scripts![0].map((l) => l[0] !== "walk" ? l : [l[0], ...l.slice(1).map((v, i) => String(Number(v) + [dx, dy, dz][i % 3]))]);
  const walk = (await rig(nbt, script)).find((l) => l.kind === "walk")!;
  if (!walk.there || !walk.back) notes.push("can't walk across" + (walk.there || walk.back ? " both ways" : ""));
  if (dug) notes.push(`digs out ${dug} blocks`);
  return { works: walk.there && walk.back && !notes.some((n) => /^(needs|uses)/.test(n)), notes, metrics: { dug, used: Math.round(Object.values(used).reduce((a, b) => a + b, 0)) } };
}

export type Verdict = "better" | "worse" | "same" | "mixed";

/** Compares two scores measure by measure. "better" means at least as good everywhere and clearly better somewhere. */
export function compare(task: Task, a: Score, b: Score): Verdict {
  if (a.works !== b.works) return a.works ? "better" : "worse";
  if (!a.works || !task.better) return "same";
  let up = false, down = false;
  for (const [name, { want, noise }] of Object.entries(task.better) as [string, { want: Better; noise: number }][]) {
    const x = a.metrics[name], y = b.metrics[name];
    if (x === undefined || y === undefined) continue;
    const scale = /Share$|^off$/.test(name) ? 1 : Math.max(Math.abs(x), Math.abs(y), 1e-9);
    const gain = ((x - y) / scale) * (want === "up" ? 1 : -1);
    if (gain > noise) up = true;
    else if (gain < -noise) down = true;
  }
  return up && down ? "mixed" : up ? "better" : down ? "worse" : "same";
}

if (import.meta.main) {
  const [id, nbt, script] = process.argv.slice(2);
  // For a normal run the third argument is the hands file; for --rig it is the script.
  if (id === "--rig") {
    console.log(JSON.stringify(await rigHere(nbt, JSON.parse(script))));
    process.exit(0);
  }
  const task = TASKS.find((t) => t.id === id);
  if (!task || !nbt) {
    console.error("Usage: bun evals/score.ts TASK BUILD.nbt [HANDS.json]");
    process.exit(1);
  }
  console.log(JSON.stringify(await score(task, nbt, script ? JSON.parse(readFileSync(script, "utf8")) : undefined)));
}
