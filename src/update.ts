import { createHash } from "node:crypto";
import {
  existsSync, mkdirSync, mkdtempSync, readFileSync, rmdirSync, rmSync, statSync, writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { CACHE } from "./mojang";

const project = resolve(import.meta.dir, "..");
export const version: string = JSON.parse(readFileSync(join(project, "package.json"), "utf8")).version;
export const settings = join(CACHE, "installation.json");
export const checked = join(CACHE, "last-check");
const repository = "mikaelweiss/minecraft-ai";
const day = 86_400_000;

export function installation(): { tools: string; command: string } | undefined {
  if (!existsSync(settings)) return;
  const config = JSON.parse(readFileSync(settings, "utf8"));
  if (typeof config.tools !== "string" || typeof config.command !== "string") throw new Error("Invalid mcai installation settings");
  return config;
}

interface Release {
  tag_name: string;
  draft: boolean;
  prerelease: boolean;
  assets: { name: string; digest: string | null }[];
}

async function download(url: string, timeout: number) {
  const response = await fetch(url, { signal: AbortSignal.timeout(timeout) });
  if (!response.ok) throw new Error(`GitHub returned HTTP ${response.status}`);
  return response;
}

async function applyRelease(release: Release, tools: string) {
  const tag = release.tag_name;
  const digest = release.assets.find(asset => asset.name === "mcai.tar.gz")?.digest;
  if (!digest?.startsWith("sha256:")) throw new Error("Missing release archive checksum");
  const url = `https://github.com/${repository}/releases/download/${tag}/mcai.tar.gz`;
  const archive = new Uint8Array(await (await download(url, 30000)).arrayBuffer());
  if ("sha256:" + createHash("sha256").update(archive).digest("hex") !== digest) {
    throw new Error("Release checksum mismatch");
  }
  const temp = mkdtempSync(join(CACHE, ".update-"));
  try {
    writeFileSync(join(temp, "mcai.tar.gz"), archive);
    const unpack = Bun.spawnSync(["tar", "-xzf", "mcai.tar.gz"], { cwd: temp });
    if (!unpack.success) throw new Error("Cannot unpack release");
    const pkg = JSON.parse(readFileSync(join(temp, "package.json"), "utf8"));
    if ("v" + pkg.version !== tag || pkg.name !== "minecraft-ai") throw new Error("Release version mismatch");
    const result = Bun.spawnSync([process.execPath, join(temp, "scripts/install.ts"), "--tools", tools], {
      cwd: temp, stderr: "pipe", stdout: "pipe",
    });
    if (!result.success) throw new Error(result.stderr.toString().trim() || "Release installation failed");
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

export async function update(manual: boolean) {
  if (!manual && (process.env.MCAI_AUTO_UPDATE === "0" || !project.startsWith(join(CACHE, "releases") + "/"))) return;
  const lock = join(CACHE, ".updating");
  let acquired = false;
  try {
    const config = installation();
    if (!config) {
      if (manual) throw new Error("Install mcai before updating it.");
      return;
    }
    if (!manual && existsSync(checked) && Date.now() - statSync(checked).mtimeMs < day) return;
    if (existsSync(lock) && Date.now() - statSync(lock).mtimeMs > 3600000) rmdirSync(lock);
    try {
      mkdirSync(lock);
      acquired = true;
    } catch (error) {
      if (existsSync(lock)) throw new Error("An update is already in progress.");
      throw error;
    }
    writeFileSync(checked, "");
    const response = await download(`https://api.github.com/repos/${repository}/releases/latest`, manual ? 15000 : 3000);
    const release = await response.json() as Release;
    const tag = release.tag_name;
    if (release.draft || release.prerelease || !/^v\d+\.\d+\.\d+$/.test(tag)) throw new Error("Expected a stable release");
    if (Bun.semver.order(tag.slice(1), version) <= 0) {
      if (manual) console.log(`mcai ${version} is up to date.`);
      return;
    }
    await applyRelease(release, config.tools);
    console.error(`Installed mcai ${tag}. The next command will use it.`);
  } catch (error) {
    if (manual) {
      console.error("Update failed.", error instanceof Error ? error.message : error);
      process.exitCode = 1;
    } else if (acquired) {
      console.error("Could not update mcai. Continuing with the installed version. Run mcai update to retry.");
    }
  } finally {
    if (acquired) rmdirSync(lock);
  }
}
