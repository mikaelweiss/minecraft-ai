import { existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { unzipSync } from "fflate";
import { MINECRAFT_VERSION, downloadJar } from "./mojang";

const JAR_ASSETS_PREFIX = "assets/minecraft/";
const RENDERER_FOLDERS = ["blockstates", "models", "textures"];

function assetsDir(): string {
  return process.env.MINECRAFT_ASSETS_DIR ?? join(homedir(), ".mcai", `assets-${MINECRAFT_VERSION}`);
}

function hasAssets(dir: string): boolean {
  return existsSync(join(dir, "blockstates"));
}

export function resolveAssetsDir(): string {
  const dir = assetsDir();
  if (!hasAssets(dir)) {
    throw new Error(`Minecraft assets not found at ${dir}. Call ensureAssets() or run \`mcai build\` once to download them.`);
  }
  return dir;
}

export async function ensureAssets(): Promise<void> {
  const dir = assetsDir();
  if (hasAssets(dir)) return;
  if (process.env.MINECRAFT_ASSETS_DIR) {
    throw new Error(`MINECRAFT_ASSETS_DIR is set to ${dir}, which has no blockstates folder.`);
  }

  const files = unzipSync(await downloadJar("client"), {
    filter: (file) => RENDERER_FOLDERS.some((folder) => file.name.startsWith(`${JAR_ASSETS_PREFIX}${folder}/`)),
  });

  // Extracting beside the final folder and renaming it into place means an interrupted download never looks complete
  const staging = `${dir}.partial-${process.pid}`;
  for (const [name, data] of Object.entries(files)) {
    if (name.endsWith("/")) continue;
    const dest = join(staging, name.slice(JAR_ASSETS_PREFIX.length));
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, data);
  }
  if (hasAssets(dir)) {
    rmSync(staging, { recursive: true, force: true });
    return;
  }
  rmSync(dir, { recursive: true, force: true });
  renameSync(staging, dir);
}
