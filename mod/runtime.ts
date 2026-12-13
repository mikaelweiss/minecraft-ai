import { mkdirSync } from "node:fs";
import { game } from "./world";
import { join } from "node:path";

const args = process.argv.slice(2);
const cwd = process.cwd();
if (args[0] === "game") {
  try {
    const result = await game(args[1] ?? "status", ...args.slice(2));
    console.log(typeof result === "string" ? result : JSON.stringify(result));
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e));
    process.exitCode = 1;
  }
} else {
  process.env.MCAI_MINECRAFT_VERSION = "26.3";
  process.env.MCAI_AUTO_UPDATE = "0";
  process.env.MCAI_RUN_DIR = join(cwd, ".trials");
  process.env.MCAI_CACHE_DIR = join(import.meta.dir, "../../cache");
  mkdirSync(process.env.MCAI_CACHE_DIR, { recursive: true });
  if (["prepare", "experiment", "source", "sim"].includes(args[0])) {
    const { javaBin } = await import("../scripts/jdk");
    process.env.PATH = (await javaBin()) + ":" + process.env.PATH;
  }
  if (args[0] === "prepare") {
    const { ensureAssets } = await import("../src/assets");
    const { sourceDirectory } = await import("../src/source");
    await ensureAssets();
    await sourceDirectory();
  } else {
    await import("../src/cli");
  }
}
