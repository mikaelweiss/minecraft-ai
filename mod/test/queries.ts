import { join } from "node:path";
import { pathToFileURL } from "node:url";

const {game} = await import(pathToFileURL(join(process.cwd(), "world.ts")).href);
const measurements = [];
for (const [name, action, ...args] of [
  ["location", "status"],
  ["search", "find", "stone_bricks"],
  ["block", "block", 0, 64, 0],
  ["inventory", "inventory", 2, 65, 13],
  ["heights", "heightmap", 0, 0, 16, 16],
  ["terrain", "heightmap", -64, -64, 128, 128],
  ["region", "region", 0, 64, 0, 11, 68, 13],
  ["small", "capture", 4],
  ["large", "capture", 31],
  ["capture", "capture", 12],
] as const) {
  const start = performance.now();
  const data = await game(action, ...args);
  measurements.push([name, Math.round(performance.now() - start)]);
  if (action !== "capture") await Bun.write(name + ".json", JSON.stringify(data));
}
await Bun.write("timings.json", JSON.stringify(measurements));
