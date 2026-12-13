import { existsSync, mkdirSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { createHash } from "node:crypto";

export const MINECRAFT_VERSION = process.env.MCAI_MINECRAFT_VERSION === "26.3" ? "26.3" : "26.4";
export const DATA_VERSION = MINECRAFT_VERSION === "26.3" ? 5023 : 5136;

const VERSION_MANIFEST_URL = "https://piston-meta.mojang.com/mc/game/version_manifest_v2.json";

interface JarDownload {
  url: string;
  sha1: string;
  size: number;
}

async function fetchOk(url: string): Promise<Response> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Download failed (${res.status}) for ${url}`);
  return res;
}

export async function downloadJar(kind: "client" | "server"): Promise<Uint8Array> {
  const manifest = (await (await fetchOk(VERSION_MANIFEST_URL)).json()) as {
    versions: Array<{ id: string; url: string }>;
  };
  const entry = manifest.versions.find((v) => v.id === MINECRAFT_VERSION);
  if (!entry) throw new Error(`Minecraft ${MINECRAFT_VERSION} is missing from Mojang's version manifest.`);
  const version = (await (await fetchOk(entry.url)).json()) as { downloads: Record<string, JarDownload> };
  const jar = version.downloads[kind];

  console.error(
    `Downloading the Minecraft ${MINECRAFT_VERSION} ${kind} jar from Mojang (one time, ${Math.round(jar.size / 1_000_000)} MB)...`,
  );
  const bytes = new Uint8Array(await (await fetchOk(jar.url)).arrayBuffer());
  if (createHash("sha1").update(bytes).digest("hex") !== jar.sha1) {
    throw new Error(`The downloaded Minecraft ${kind} jar failed its checksum. Try again.`);
  }
  return bytes;
}

export const CACHE = process.env.MCAI_CACHE_DIR ?? join(homedir(), ".mcai");

export async function ensureServerJar(explicit = process.env.MINECRAFT_SERVER_JAR): Promise<string> {
  if (explicit) {
    const path = resolve(explicit);
    if (!existsSync(path)) throw new Error(`Minecraft server jar not found at ${path}.`);
    return path;
  }
  const name = `server-${MINECRAFT_VERSION}.jar`;
  const jar = join(CACHE, name);
  const existing = [
    jar,
    resolve(import.meta.dir, "../out/benchmark", name),
    join(homedir(), ".gradle/caches/fabric-loom", MINECRAFT_VERSION, "minecraft-server.jar"),
  ].find(existsSync);
  if (existing) return existing;

  const bytes = await downloadJar("server");
  mkdirSync(CACHE, { recursive: true });
  const temp = `${jar}.${process.pid}.partial`;
  writeFileSync(temp, bytes);
  renameSync(temp, jar);
  return jar;
}
