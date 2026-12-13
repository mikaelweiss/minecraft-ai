import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const args = process.argv.slice(2);
const cwd = process.cwd();
if (args[0] === "game") {
  const action = args[1] ?? "status";
  if (action === "status") {
    console.log(readFileSync("context.json", "utf8"));
  } else {
    if (!["capture", "preview", "hide"].includes(action)) throw new Error("Use game status, capture, preview or hide");
    const id = crypto.randomUUID();
    writeFileSync("request.tmp", JSON.stringify({ action, id, time: Date.now() }));
    renameSync("request.tmp", "request.json");
    const end = Date.now() + 20000;
    while (true) {
      await Bun.sleep(200);
      if (existsSync("result.json")) {
        const result = JSON.parse(readFileSync("result.json", "utf8"));
        if (result.id === id) {
          console.log(result.message);
          if (!result.ok) process.exitCode = 1;
          break;
        }
      }
      if (Date.now() > end) throw new Error("Open this world and unpause Minecraft, then retry.");
    }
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
