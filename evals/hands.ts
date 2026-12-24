import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { loadBuild } from "../src/loader";
import { formatBlockString, isAirId } from "../src/voxel";
import { ROOT } from "./sandbox";
import type { Task } from "./tasks";

/** What the player does after loading a build, as scorer commands, plus which container is which. */
export interface Hands { setup: string[][]; roles: Record<string, [number, number, number]>; why: string }

/** Where questions for another model wait when `claude` can't be run here. File names say nothing about which version was tested. */
export const ASKS = join(ROOT, "asks");

/** Asks a model that has no tools. With `byFile`, the question is left in a file, and this returns null until its answer is there. */
export async function ask(prompt: string, args: string[], byFile: boolean): Promise<string | null> {
  if (byFile) {
    mkdirSync(ASKS, { recursive: true });
    const file = join(ASKS, createHash("sha256").update(prompt).digest("hex").slice(0, 10));
    if (existsSync(file + ".answer")) return readFileSync(file + ".answer", "utf8");
    writeFileSync(file + ".txt", prompt);
    return null;
  }
  const p = Bun.spawn(["claude", "--print", ...args, "--setting-sources", "", "--strict-mcp-config", "--tools", ""],
    { cwd: ROOT, stdin: new TextEncoder().encode(prompt), stdout: "pipe", stderr: "pipe" });
  return new Response(p.stdout).text();
}

const FULL_LIST = 500;
const NOTABLE = /chest|barrel|shulker|hopper|dropper|dispenser|furnace|smoker|crafter|composter|lever|button|lamp|comparator|cauldron|slab|glass|carpet|trapdoor|fence|door|sand|dirt|mud|grass|moss/;

/**
 * Prompts are worded the way a player types them, so they never say to stock the animals or label the chests.
 * A separate model reads the agent's reply and does what the player would do with it. It sees no scores.
 */
export async function readHands(task: Task, nbt: string, reply: string, byFile: boolean): Promise<Hands | null> {
  const grid = (await loadBuild(nbt)).grid;
  const b = grid.bounds()!;
  const entries = grid.entries().filter((e) => !isAirId(e.block.id));
  const listed = entries.length <= FULL_LIST ? entries : entries.filter((e) => NOTABLE.test(e.block.id)).slice(0, 1500);
  const blocks = listed.map((e) => `${e.x - b.minX},${e.y - b.minY},${e.z - b.minZ} ${formatBlockString(e.block)}${e.block.nbt ? " " + JSON.stringify(e.block.nbt).slice(0, 240) : ""}`);
  const animals = new Map<string, number>();
  for (const e of grid.entities) { const k = `${e.id} at ${e.pos.map((p, i) => Math.round((p - [b.minX, b.minY, b.minZ][i]) * 10) / 10).join(",")}`; animals.set(k, (animals.get(k) ?? 0) + 1); }
  const roles = task.bridge ? ["Corner"] : task.roles ?? [];
  const prompt = `A Minecraft player asked an assistant for a build, got the reply below, and has just loaded the build into their world. Work out what the player does next to use it.

The player follows the reply's setup steps. If something the build plainly cannot start without is missing and the reply does not cover it, such as animals for an animal farm, the player does the ordinary thing. If the reply does not say how many animals, use 24, the most that fit in one block. The player never repairs, improves or adds to the build, and does nothing if it is already running by itself. Buckets, seeds and items the build already contains do not need adding again.

Reply with only JSON:
{"setup": [...], "roles": {...}, "why": "one short sentence"}

Each setup step is one of:
["summon", "minecraft:chicken", "24", "x", "y", "z"]   add adult animals, at the middle of a cell such as 1.5, 3, 1.5
["put", "x", "y", "z", "minecraft:bone_meal", "64"]    put items in a container
["use", "x", "y", "z"]                                  flip a lever, press a button, or open or shut a door, gate or trapdoor once
["set", "x", "y", "z", "minecraft:redstone_block"]     place or replace one block, or air to break it
["wait", "40"]                                          wait this many game ticks
All values are strings. Coordinates are build coordinates as listed below; the smallest corner is 0,0,0.

"roles" ${roles.length ? (task.bridge
    ? `must have "Corner": [x, y, z], where the build's smallest corner goes in the coordinates of the area the player gave, according to the reply. If the build already contains that ground, use [0, 0, 0]. If the reply does not say, leave Corner out.`
    : `must say which container the player uses as each of: ${roles.join(", ")}. Give [x, y, z] numbers for each. Input is where the player puts items, and an output is the chest where that item ends up. If one container serves two roles, give it for both. Leave a role out if the build has nothing for it.`) : "is {}."}

Player asked: ${task.prompt}

Reply:
${reply}

Build size: ${b.maxX - b.minX + 1} x ${b.maxY - b.minY + 1} x ${b.maxZ - b.minZ + 1}
Animals and minecarts already in it: ${[...animals].slice(0, 60).map(([k, n]) => `${n} ${k}`).join("; ") || "none"}
Blocks${listed.length < entries.length ? " (only the notable ones)" : ""}:
${blocks.join("\n")}`;
  const text = await ask(prompt, ["--model", "claude-opus-5-6", "--effort", "medium"], byFile);
  if (text === null) return null;
  const found = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)) as Hands;
  return { setup: (found.setup ?? []).map((s) => s.map(String)), roles: Object.fromEntries(Object.entries(found.roles ?? {}).filter(([, at]) => Array.isArray(at) && at.length === 3).map(([k, at]) => [k, at.map(Number) as [number, number, number]])), why: found.why ?? "" };
}
