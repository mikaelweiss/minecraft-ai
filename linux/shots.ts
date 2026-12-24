#!/usr/bin/env bun
// Places a build in the real Minecraft client and saves a screenshot from each camera position.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { loadBuild } from "../src/loader";
import { writeStructureNbt } from "../src/nbt";
import { openWorld, running, send, start } from "./client";

const USAGE = `Usage: bun linux/shots.ts [BUILD] CAMERAS [options]

BUILD    .nbt, .litematic, .schem, .mcfunction or a TypeScript build. Leave it out to photograph the world as it is.
CAMERAS  text file with one picture per line: NAME X Y Z YAW PITCH
         X Y Z is where the eyes are, counted from the build's lowest corner, or in world coordinates without a build.

--out DIR      where the pictures go (default: shots)
--at=X,Y,Z     where the build's lowest corner goes (default: 0,-60,0, on the grass of the flat world)
--world DIR    world folder to use instead of the flat world; the game opens a copy
--time TIME    noon, sunset, midnight or a number of ticks (default: leave it)
--wait SECONDS how long water and redstone run before the first picture of a build (default: 1)`;

type Camera = { name: string; at: number[] };

function cameras(file: string): Camera[] {
  const lines = readFileSync(file, "utf8").split("\n").map(l => l.replace(/#.*/, "").trim()).filter(Boolean);
  const list = lines.map(line => {
    const [name, ...rest] = line.split(/\s+/);
    const at = rest.map(Number);
    if (at.length !== 5 || !at.every(Number.isFinite) || !/^[\w.-]+$/.test(name!)) throw new Error(`Bad camera line "${line}". Expected: NAME X Y Z YAW PITCH`);
    return { name: name!, at };
  });
  if (list.length === 0) throw new Error(`${file} has no cameras`);
  return list;
}

/** Returns the build as a vanilla structure file, the format the game places itself. */
async function structure(file: string, temp: string): Promise<string> {
  if (file.endsWith(".nbt")) return resolve(file);
  const build = await loadBuild(file);
  if (build.errors.length > 0) throw new Error(`${file}: ${build.errors.join("; ")}`);
  const nbt = join(temp, "build.nbt");
  writeFileSync(nbt, writeStructureNbt(build.grid).buffer);
  return nbt;
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      out: { type: "string", default: "shots" }, at: { type: "string", default: "0,-60,0" },
      world: { type: "string" }, time: { type: "string" }, wait: { type: "string", default: "1" }, help: { type: "boolean", short: "h" },
    },
  });
  if (values.help || positionals.length < 1 || positionals.length > 2) {
    console.log(USAGE);
    process.exit(values.help ? 0 : 1);
  }
  const list = cameras(positionals.at(-1)!);
  const build = positionals.length === 2 ? positionals[0]! : undefined;
  const at = values.at.split(",").map(Number);
  if (at.length !== 3 || !at.every(Number.isInteger)) throw new Error("--at needs three whole numbers, such as --at=0,-60,0");
  if (build && !existsSync(build)) throw new Error(`${build} does not exist`);
  const wait = Number(values.wait);
  if (!(wait >= 0 && wait <= 50)) throw new Error("--wait needs a number of seconds from 0 to 50");
  const world = values.world && resolve(values.world);
  const out = resolve(values.out);
  mkdirSync(out, { recursive: true });

  const temp = mkdtempSync(join(tmpdir(), "mcai-shots-"));
  try {
    const file = build && await structure(build, temp);
    if (!running() || openWorld() !== world) await start(world);
    if (values.time) await send({ do: "command", command: `time set ${values.time}` });
    if (file) {
      const since = performance.now();
      const { size } = await send({ do: "place", file, x: at[0], y: at[1], z: at[2] });
      console.log(`Placed ${build} (${(size as number[]).join(" x ")} blocks) in ${((performance.now() - since) / 1000).toFixed(1)} s`);
    }
    for (const [i, { name, at: [x, y, z, yaw, pitch] }] of list.entries()) {
      const since = performance.now();
      const from = build ? at : [0, 0, 0];
      const png = join(out, `${name}.png`);
      // Time for the light, the water and the redstone of a new build to settle. The game runs 20 ticks a second.
      await send({ do: "shot", file: png, x: x! + from[0]!, y: y! + from[1]!, z: z! + from[2]!, yaw, pitch, ticks: build && i === 0 ? wait * 20 : 0 });
      console.log(`${png} in ${((performance.now() - since) / 1000).toFixed(1)} s`);
    }
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

try {
  await main();
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
}
