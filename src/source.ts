import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { unzipSync } from "fflate";
import { CACHE, ensureServerJar, MINECRAFT_VERSION } from "./mojang";

const VINEFLOWER = "1.12.0";
const SHA256 = "1dfcfe974395734fa467ce620661c7623d05ba83670de0529b1fbd63ff548b9d";

async function decompiler(): Promise<string> {
  const name = `vineflower-${VINEFLOWER}.jar`;
  const jar = join(CACHE, name);
  const valid = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex") === SHA256;
  if (existsSync(jar) && valid(readFileSync(jar))) return jar;
  const response = await fetch(`https://repo.maven.apache.org/maven2/org/vineflower/vineflower/${VINEFLOWER}/${name}`);
  if (!response.ok) throw new Error(`Vineflower download failed (HTTP ${response.status})`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (!valid(bytes)) throw new Error("Vineflower checksum mismatch");
  const temp = `${jar}.${process.pid}.partial`;
  writeFileSync(temp, bytes);
  renameSync(temp, jar);
  return jar;
}

export function extractServer(bundle: Uint8Array): Uint8Array {
  const path = `META-INF/versions/${MINECRAFT_VERSION}/server-${MINECRAFT_VERSION}.jar`;
  const server = unzipSync(bundle, { filter: file => file.name === path })[path];
  if (!server) throw new Error(`Expected the Minecraft Java ${MINECRAFT_VERSION} server bundle from Mojang`);
  return server;
}

export async function sourceDirectory(): Promise<string> {
  const bundle = readFileSync(await ensureServerJar());
  const id = createHash("sha256").update(bundle).digest("hex").slice(0, 16);
  const root = join(CACHE, "sources");
  const dest = join(root, `${MINECRAFT_VERSION}-${id}-vf${VINEFLOWER}`);
  const serverClass = "net/minecraft/server/MinecraftServer.java";
  if (existsSync(join(dest, serverClass))) return dest;

  mkdirSync(root, { recursive: true });
  const temp = mkdtempSync(join(root, ".decompile-"));
  try {
    const jar = join(temp, "server.jar");
    const output = join(temp, "source");
    writeFileSync(jar, extractServer(bundle));
    const tool = await decompiler();
    console.error(`Decompiling Minecraft Java ${MINECRAFT_VERSION} server sources locally...`);
    const result = Bun.spawnSync([
      "java", "-Xmx6G", "-jar", tool, "--folder", "--skip-extra-files=true",
      "--log-level=error", "--thread-count=4", jar, output,
    ], { env: process.env, stdout: "pipe", stderr: "inherit" });
    if (!result.success || !existsSync(join(output, serverClass))) {
      throw new Error("Minecraft decompilation failed. Check Java 25 and available memory.");
    }
    try {
      renameSync(output, dest);
    } catch (error) {
      if (!existsSync(join(dest, serverClass))) throw error;
    }
    return dest;
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

export function findClasses(dir: string, name: string): string[] {
  const suffix = name.replace(/\.java$/, "").replaceAll(".", "/");
  return readdirSync(dir, { recursive: true, encoding: "utf8" })
    .filter(file => file === suffix + ".java" || file.endsWith(`/${suffix}.java`))
    .sort().map(file => join(dir, file));
}
