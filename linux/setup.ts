// Downloads everything the real 26.4 client needs on Linux and lays it out like the
// Modrinth App does, so mod/build.py finds it. Safe to run again: finished files are kept.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { javaBin } from "../scripts/jdk";
import { CACHE } from "../src/mojang";

const MINECRAFT = "26.4";
const LOADER = "0.20.1";
const LWJGL = "3.4.3";
const HOME = process.env.MODRINTH_HOME ?? join(CACHE, "client");
const PROFILE = join(HOME, "profiles", "linux");
const VERSION = `${MINECRAFT}-${LOADER}`;

// The newest Modrinth releases made for exactly 26.4. Later ones are for 26.4.1.
const MODS = [
  { project: "fabric-api", version: "0.169.4+26.4" },
  { project: "malilib", version: "0.31.0" },
  { project: "litematica", version: "0.30.0" },
];

interface Artifact { path: string; url: string; sha1?: string; sha512?: string }
interface Library { name: string; url?: string; sha1?: string; rules?: Rule[]; downloads?: { artifact?: Artifact } }
interface Rule { action: string; os?: { name?: string } }

if (process.platform !== "linux") throw new Error("This script sets up the client on Linux only.");
const arm = process.arch === "arm64";

async function get(url: string): Promise<Response> {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url);
      if (res.ok) return res;
      if (res.status < 500 || attempt === 4) throw new Error(`Download failed (HTTP ${res.status}) for ${url}`);
    } catch (e) {
      if (attempt === 4 || (e instanceof Error && e.message.startsWith("Download failed"))) throw e;
    }
    await Bun.sleep(500 * attempt);
  }
}

const json = async (url: string) => (await get(url)).json() as Promise<any>;
const digest = (kind: string, bytes: Uint8Array) => createHash(kind).update(bytes).digest("hex");

async function save(file: string, { url, sha1, sha512 }: Omit<Artifact, "path">) {
  const good = (bytes: Uint8Array) => (!sha1 || digest("sha1", bytes) === sha1) && (!sha512 || digest("sha512", bytes) === sha512);
  if (existsSync(file) && good(readFileSync(file))) return;
  const bytes = new Uint8Array(await (await get(url)).arrayBuffer());
  if (!good(bytes)) throw new Error(`Checksum mismatch for ${url}`);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(`${file}.partial`, bytes);
  renameSync(`${file}.partial`, file);
}

async function each<T>(items: T[], workers: number, run: (item: T) => Promise<void>) {
  const queue = [...items];
  await Promise.all(Array.from({ length: workers }, async () => {
    for (let item = queue.shift(); item !== undefined; item = queue.shift()) await run(item);
  }));
}

function mavenPath(name: string): string {
  const [group, artifact, version, classifier] = name.split(":");
  return `${group.replaceAll(".", "/")}/${artifact}/${version}/${[artifact, version, classifier].filter(Boolean).join("-")}.jar`;
}

const allowed = (rules?: Rule[]) => !rules || rules.some(r => r.action === "allow" && (!r.os?.name || r.os.name === "linux"));

async function maven(base: string, name: string): Promise<Library> {
  const path = mavenPath(name);
  const sha1 = (await (await get(`${base}/${path}.sha1`)).text()).trim().split(/\s/)[0];
  return { name, downloads: { artifact: { path, url: `${base}/${path}`, sha1 } } };
}

const started = performance.now();
const step = (text: string) => console.log(`[${((performance.now() - started) / 1000).toFixed(0)}s] ${text}`);

mkdirSync(CACHE, { recursive: true });
step(`JDK 25: ${await javaBin()}`);

const manifest = await json("https://piston-meta.mojang.com/mc/game/version_manifest_v2.json");
const vanilla = await json(manifest.versions.find((v: { id: string }) => v.id === MINECRAFT).url);
const fabric = await json(`https://meta.fabricmc.net/v2/versions/loader/${MINECRAFT}/${LOADER}/profile/json`);

const libraries: Library[] = [];
for (const lib of vanilla.libraries as Library[]) {
  if (!allowed(lib.rules)) continue;
  // Mojang ships Linux natives for x64 only. LWJGL's own arm64 build of the same version is on Maven Central.
  if (arm && lib.name.endsWith(":natives-linux")) {
    const [group, artifact] = lib.name.split(":");
    if (group === "org.lwjgl") libraries.push(await maven("https://repo1.maven.org/maven2", `${group}:${artifact}:${LWJGL}:natives-linux-arm64`));
    continue;
  }
  libraries.push(lib);
}
for (const lib of fabric.libraries as Library[]) {
  libraries.push(lib.sha1
    ? { name: lib.name, downloads: { artifact: { path: mavenPath(lib.name), url: lib.url + mavenPath(lib.name), sha1: lib.sha1 } } }
    : await maven(lib.url!.replace(/\/$/, ""), lib.name));
}

step(`${libraries.length} libraries and the ${MINECRAFT} client`);
await each(libraries, 16, lib => save(join(HOME, "meta/libraries", lib.downloads!.artifact!.path), lib.downloads!.artifact!));
const versionDir = join(HOME, "meta/versions", VERSION);
await save(join(versionDir, `${VERSION}.jar`), vanilla.downloads.client);

const assets = join(HOME, "meta/assets");
await save(join(assets, "indexes", `${vanilla.assetIndex.id}.json`), vanilla.assetIndex);
const index = JSON.parse(readFileSync(join(assets, "indexes", `${vanilla.assetIndex.id}.json`), "utf8"));
const objects = [...new Set(Object.values(index.objects as Record<string, { hash: string }>).map(o => o.hash))];
step(`${objects.length} asset files`);
await each(objects, 48, hash => save(join(assets, "objects", hash.slice(0, 2), hash), {
  url: `https://resources.download.minecraft.net/${hash.slice(0, 2)}/${hash}`, sha1: hash,
}));

step("Mods");
const mods = join(PROFILE, "mods");
rmSync(mods, { recursive: true, force: true });
for (const { project, version } of MODS) {
  const found = (await json(`https://api.modrinth.com/v2/project/${project}/version?game_versions=${encodeURIComponent(`["${MINECRAFT}"]`)}&loaders=${encodeURIComponent('["fabric"]')}`))
    .find((v: { version_number: string }) => v.version_number === version);
  const file = found.files.find((f: { primary: boolean }) => f.primary) ?? found.files[0];
  await save(join(mods, file.filename), { url: file.url, sha512: file.hashes.sha512 });
}

mkdirSync(versionDir, { recursive: true });
writeFileSync(join(versionDir, `${VERSION}.json`), JSON.stringify({
  id: VERSION, mainClass: fabric.mainClass, assets: vanilla.assetIndex.id, libraries,
}, null, 1));
step(`Ready in ${HOME}`);
