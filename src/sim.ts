import { spawn } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { loadBuild } from "./loader";
import { type ParsedStructureNbt, readAnvilRegion, writeStructureNbt } from "./nbt";
import { withRcon } from "./rcon";
import {
  type BlockSpec,
  VoxelGrid,
  formatBlockString,
  formatSnbt,
  normalizeBlockId,
} from "./voxel";

export const DEFAULT_SIM_DIR =
  process.env.MCAI_SIM_DIR ?? join(homedir(), ".mcai", "sim");

export const DEFAULT_FABRIC_DIR =
  process.env.MCAI_FABRIC_DIR ?? join(homedir(), ".mcai", "fabric-26.4");

export interface SimState {
  pid: number;
  host: string;
  port: number;
  rconPort: number;
  password: string;
  dir: string;
  jar: string;
  carpet?: boolean;
}

export interface SimStartOptions {
  dir?: string;
  jar?: string;
  port?: number;
  rconPort?: number;
  password?: string;
  memory?: string;
  carpet?: boolean;
  fabricDir?: string;
}

function stateFilePath(dir: string): string {
  return join(dir, "state.json");
}

function isPidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

export function readSimState(dir = DEFAULT_SIM_DIR): SimState | null {
  const p = stateFilePath(dir);
  if (!existsSync(p)) return null;
  try {
    return JSON.parse(readFileSync(p, "utf8")) as SimState;
  } catch {
    return null;
  }
}

export function resolveServerJar(explicit?: string): string {
  const candidates = [
    explicit,
    process.env.MINECRAFT_SERVER_JAR,
    join(homedir(), ".mcai", "server.jar"),
    "/Users/mikaelweiss/code/minecraft/jar/server.jar",
    "/private/tmp/claude-501/s/637026465814/scratchpad/server/server.jar",
  ].filter(Boolean) as string[];

  for (const c of candidates) {
    const abs = resolve(c);
    if (existsSync(abs)) return abs;
  }
  throw new Error(
    `Minecraft server.jar not found. Pass --jar <path>, set MINECRAFT_SERVER_JAR, or place it at ${join(homedir(), ".mcai", "server.jar")}.`,
  );
}

export async function ensureFabricCarpet(cacheDir = DEFAULT_FABRIC_DIR): Promise<{
  launcherJar: string;
  modsDir: string;
}> {
  const absCache = resolve(cacheDir);
  const launcherJar = join(absCache, "fabric-server-launch.jar");
  const modsDir = join(absCache, "mods");
  const fabricApiJar = join(modsDir, "fabric-api.jar");
  const carpetJar = join(modsDir, "carpet.jar");
  mkdirSync(modsDir, { recursive: true });

  const downloadIfMissing = async (url: string, dest: string): Promise<void> => {
    if (existsSync(dest)) return;
    const res = await fetch(url, { headers: { "User-Agent": "mcai/1.0" } });
    if (!res.ok) throw new Error(`Download failed (${res.status}) for ${url}`);
    writeFileSync(dest, Buffer.from(await res.arrayBuffer()));
  };

  if (!existsSync(launcherJar)) {
    const installers = (await (await fetch("https://meta.fabricmc.net/v2/versions/installer")).json()) as Array<{ version: string }>;
    const loaders = (await (await fetch("https://meta.fabricmc.net/v2/versions/loader/26.4")).json()) as Array<{ loader: { version: string } }>;
    const instVer = installers[0]?.version ?? "1.1.2";
    const loaderVer = loaders[0]?.loader?.version ?? "0.20.1";
    await downloadIfMissing(
      `https://meta.fabricmc.net/v2/versions/loader/26.4/${loaderVer}/${instVer}/server/jar`,
      launcherJar,
    );
  }

  for (const [slug, dest] of [
    ["fabric-api", fabricApiJar],
    ["carpet", carpetJar],
  ] as const) {
    if (existsSync(dest)) continue;
    const vers = (await (
      await fetch(`https://api.modrinth.com/v2/project/${slug}/version`, {
        headers: { "User-Agent": "mcai/1.0" },
      })
    ).json()) as Array<{
      game_versions?: string[];
      loaders?: string[];
      files?: Array<{ primary?: boolean; url: string }>;
    }>;
    const v = vers.find((x) => x.game_versions?.includes("26.4") && x.loaders?.includes("fabric"));
    const file = v?.files?.find((f) => f.primary) ?? v?.files?.[0];
    if (!file) throw new Error(`No Minecraft 26.4 Fabric jar found on Modrinth for "${slug}".`);
    await downloadIfMissing(file.url, dest);
  }

  return { launcherJar, modsDir };
}

export async function simStart(options?: SimStartOptions): Promise<SimState> {
  const dir = resolve(options?.dir ?? DEFAULT_SIM_DIR);
  mkdirSync(dir, { recursive: true });

  const existing = readSimState(dir);
  if (existing && isPidAlive(existing.pid)) {
    try {
      await withRcon(existing.host, existing.rconPort, existing.password, async (rcon) => {
        await rcon.send("list");
      }, 3000);
      return existing;
    } catch {
      // Stale or unresponsive process
    }
  }

  const vanillaJar = resolveServerJar(options?.jar);
  const fabricDir = resolve(options?.fabricDir ?? DEFAULT_FABRIC_DIR);
  const wantCarpet = options?.carpet ?? existsSync(join(fabricDir, "fabric-server-launch.jar"));

  let launchJar = vanillaJar;
  let carpetActive = false;
  if (wantCarpet) {
    const fc = await ensureFabricCarpet(fabricDir);
    launchJar = fc.launcherJar;
    carpetActive = true;
    const dstMods = join(dir, "mods");
    mkdirSync(dstMods, { recursive: true });
    for (const f of readdirSync(fc.modsDir)) {
      if (f.endsWith(".jar")) {
        copyFileSync(join(fc.modsDir, f), join(dstMods, f));
      }
    }
    writeFileSync(join(dir, "fabric-server-launcher.properties"), `serverJar=${vanillaJar}\n`);
  }

  const port = options?.port ?? Number(process.env.MCAI_SIM_PORT ?? "25566");
  const rconPort = options?.rconPort ?? Number(process.env.MCAI_SIM_RCON_PORT ?? "25575");
  const password = options?.password ?? process.env.MCAI_SIM_PASSWORD ?? "mcai";
  const memory = options?.memory ?? "2G";

  writeFileSync(join(dir, "eula.txt"), "eula=true\n");
  writeFileSync(
    join(dir, "server.properties"),
    [
      `server-port=${port}`,
      `enable-rcon=true`,
      `rcon.port=${rconPort}`,
      `rcon.password=${password}`,
      `online-mode=false`,
      `white-list=false`,
      `enforce-whitelist=false`,
      `pause-when-empty-seconds=0`,
      `level-type=minecraft\\:flat`,
      `gamemode=spectator`,
      `difficulty=peaceful`,
      `spawn-protection=0`,
      `view-distance=10`,
      `simulation-distance=10`,
      `generate-structures=false`,
      `motd=mcai test server`,
    ].join("\n") + "\n",
  );

  const logPath = join(dir, "server.log");
  const logFd = openSync(logPath, "a");
  const child = spawn("java", [`-Xmx${memory}`, "-jar", launchJar, "nogui"], {
    cwd: dir,
    detached: true,
    stdio: ["ignore", logFd, logFd],
  });
  child.unref();

  if (!child.pid) {
    throw new Error("Failed to spawn Java Minecraft server process.");
  }

  const state: SimState = {
    pid: child.pid,
    host: "127.0.0.1",
    port,
    rconPort,
    password,
    dir,
    jar: launchJar,
    carpet: carpetActive,
  };
  writeFileSync(stateFilePath(dir), JSON.stringify(state, null, 2) + "\n");

  // Wait for RCON to come online (Fabric first-boot remapping can take up to 60s)
  const deadline = Date.now() + 75000;
  let ready = false;
  while (Date.now() < deadline) {
    if (!isPidAlive(state.pid)) {
      throw new Error(`Minecraft server exited prematurely. Check ${logPath}`);
    }
    try {
      await withRcon(state.host, state.rconPort, state.password, async (rcon) => {
        await rcon.send("list");
        await rcon.send("gamerule advance_time false");
        await rcon.send("gamerule advance_weather false");
        await rcon.send("gamerule spawn_mobs false");
        await rcon.send("time set noon");
        await rcon.send("weather clear");
        if (carpetActive) {
          await rcon.send("carpet commandPlayer true");
        }
      }, 2500);
      ready = true;
      break;
    } catch {
      await Bun.sleep(500);
    }
  }

  if (!ready) {
    throw new Error(`Timed out waiting for Minecraft server RCON on port ${rconPort}. Check ${logPath}`);
  }

  return state;
}

export async function simStop(dir = DEFAULT_SIM_DIR): Promise<boolean> {
  const absDir = resolve(dir);
  const state = readSimState(absDir);
  if (!state) return false;

  if (isPidAlive(state.pid)) {
    try {
      await withRcon(state.host, state.rconPort, state.password, async (rcon) => {
        await rcon.send("stop");
      }, 4000);
    } catch {
      // Fall through to signal
    }

    const deadline = Date.now() + 10000;
    while (Date.now() < deadline && isPidAlive(state.pid)) {
      await Bun.sleep(250);
    }
    if (isPidAlive(state.pid)) {
      try {
        process.kill(state.pid, "SIGTERM");
      } catch {
        // ignore
      }
    }
  }

  const sf = stateFilePath(absDir);
  if (existsSync(sf)) rmSync(sf);
  return true;
}

export async function requireSimState(dir = DEFAULT_SIM_DIR): Promise<SimState> {
  const state = readSimState(resolve(dir));
  if (!state || !isPidAlive(state.pid)) {
    throw new Error(`No running mcai sim server in ${resolve(dir)}. Start one with: mcai sim start`);
  }
  return state;
}

export async function simStatus(dir = DEFAULT_SIM_DIR): Promise<{
  running: boolean;
  state: SimState | null;
  list?: string;
  tick?: string;
}> {
  const state = readSimState(resolve(dir));
  if (!state || !isPidAlive(state.pid)) {
    return { running: false, state: null };
  }
  try {
    const { list, tick } = await withRcon(state.host, state.rconPort, state.password, async (rcon) => {
      const l = await rcon.send("list");
      const t = await rcon.send("tick query");
      return { list: l.trim(), tick: t.trim() };
    }, 4000);
    return { running: true, state, list, tick };
  } catch {
    return { running: false, state };
  }
}

export async function simRcon(commands: string[], dir = DEFAULT_SIM_DIR): Promise<string[]> {
  const state = await requireSimState(dir);
  return withRcon(state.host, state.rconPort, state.password, (rcon) => rcon.sendMany(commands));
}

export async function simBot(
  action: "spawn" | "kill",
  options?: {
    name?: string;
    at?: [number, number, number];
    gamemode?: "creative" | "survival" | "spectator";
    dir?: string;
  },
): Promise<string> {
  const state = await requireSimState(options?.dir);
  const name = options?.name ?? "mcai_bot";
  const gm = options?.gamemode ?? "creative";
  return withRcon(state.host, state.rconPort, state.password, async (rcon) => {
    if (action === "kill") {
      return (await rcon.send(`player ${name} kill`)).trim();
    }
    const [x, y, z] = options?.at ?? [56, -50, 24];
    await rcon.send("carpet commandPlayer true");
    await rcon.send(`player ${name} kill`);
    await rcon.send(
      `player ${name} spawn at ${x} ${y} ${z} facing 0 0 in minecraft:overworld in ${gm}`,
    );
    await Bun.sleep(400);
    return (await rcon.send("list")).trim();
  });
}

export interface SimPlaceOptions {
  at: [number, number, number];
  exportName?: string;
  clearPad?: number;
  forceload?: boolean;
  dir?: string;
}

export async function simPlace(
  filePath: string,
  options: SimPlaceOptions,
): Promise<{
  label: string;
  worldOrigin: [number, number, number];
  size: [number, number, number];
  blockCount: number;
  entityCount: number;
  method: "template" | "setblock";
}> {
  const state = await requireSimState(options.dir);
  const loaded = await loadBuild(filePath, { exportName: options.exportName });
  const bounds = loaded.grid.bounds() ?? { minX: 0, minY: 0, minZ: 0, maxX: 0, maxY: 0, maxZ: 0 };
  const sx = bounds.maxX - bounds.minX + 1;
  const sy = bounds.maxY - bounds.minY + 1;
  const sz = bounds.maxZ - bounds.minZ + 1;

  const [ox, oy, oz] = options.at;
  const pad = options.clearPad ?? 2;

  const worldMinX = ox + bounds.minX;
  const worldMinY = oy + bounds.minY;
  const worldMinZ = oz + bounds.minZ;
  const worldMaxX = ox + bounds.maxX;
  const worldMaxY = oy + bounds.maxY;
  const worldMaxZ = oz + bounds.maxZ;

  const tileSize = 48;
  const baseStructName = `mcai_place_${Date.now()}`;
  let method: "template" | "setblock" = "template";

  await withRcon(state.host, state.rconPort, state.password, async (rcon) => {
    if (options.forceload !== false) {
      await rcon.send(
        `forceload add ${worldMinX - pad} ${worldMinZ - pad} ${worldMaxX + pad} ${worldMaxZ + pad}`,
      );
    }

    // Clear target volume in <=32k-block slabs to respect Minecraft /fill limits
    const clearMinY = Math.max(-63, worldMinY);
    const clearMaxY = Math.min(319, worldMaxY + pad);
    const clearW = sx + pad * 2;
    const clearD = sz + pad * 2;
    const maxSlabH = Math.max(1, Math.floor(30000 / Math.max(1, clearW * clearD)));
    for (let y = clearMinY; y <= clearMaxY; y += maxSlabH) {
      const yEnd = Math.min(clearMaxY, y + maxSlabH - 1);
      await rcon.send(
        `fill ${worldMinX - pad} ${y} ${worldMinZ - pad} ${worldMaxX + pad} ${yEnd} ${worldMaxZ + pad} minecraft:air`,
      );
    }
    await rcon.send(
      `kill @e[type=!player,x=${worldMinX - pad},y=${clearMinY},z=${worldMinZ - pad},dx=${clearW},dy=${clearMaxY - clearMinY + 1},dz=${clearD}]`,
    );

    // Tile into 48x48x48 .nbt structure templates for fast, atomic placement of arbitrarily large builds
    const structDir = join(state.dir, "world", "generated", "mcai", "structure");
    mkdirSync(structDir, { recursive: true });
    let tileIdx = 0;

    for (let ty = bounds.minY; ty <= bounds.maxY; ty += tileSize) {
      const tyMax = Math.min(bounds.maxY, ty + tileSize - 1);
      for (let tz = bounds.minZ; tz <= bounds.maxZ; tz += tileSize) {
        const tzMax = Math.min(bounds.maxZ, tz + tileSize - 1);
        for (let tx = bounds.minX; tx <= bounds.maxX; tx += tileSize) {
          const txMax = Math.min(bounds.maxX, tx + tileSize - 1);
          const sub = new VoxelGrid();
          for (let y = ty; y <= tyMax; y++) {
            for (let z = tz; z <= tzMax; z++) {
              for (let x = tx; x <= txMax; x++) {
                const blk = loaded.grid.get(x, y, z);
                if (blk) sub.set(x - tx, y - ty, z - tz, blk, { allowOverwrite: true });
              }
            }
          }
          if (sub.size === 0) continue;
          const subBounds = sub.bounds()!;
          const structName = `${baseStructName}_${tileIdx++}`;
          const nbtPath = join(structDir, `${structName}.nbt`);
          const { buffer } = writeStructureNbt(sub, { includeAir: false });
          writeFileSync(nbtPath, buffer);
          const px = ox + tx + subBounds.minX;
          const py = oy + ty + subBounds.minY;
          const pz = oz + tz + subBounds.minZ;
          if (py > 319) {
            try { rmSync(nbtPath); } catch {}
            continue;
          }
          const placeOut = await rcon.send(
            `place template mcai:${structName} ${px} ${py} ${pz} none none 1.0 0 strict`,
          );
          try {
            rmSync(nbtPath);
          } catch {
            // ignore cleanup error
          }
          if (placeOut.toLowerCase().includes("unknown") || placeOut.toLowerCase().includes("failed")) {
            method = "setblock";
          }
        }
      }
    }

    // Explicitly summon entities so Motion/NBT apply cleanly
    for (const ent of loaded.grid.entities) {
      const ex = ox + ent.pos[0];
      const ey = oy + ent.pos[1];
      const ez = oz + ent.pos[2];
      const nbt = ent.nbt && Object.keys(ent.nbt).length > 0 ? ` ${formatSnbt(ent.nbt)}` : "";
      await rcon.send(`summon minecraft:${ent.id} ${ex} ${ey} ${ez}${nbt}`);
    }
  }, 60000);

  return {
    label: loaded.label,
    worldOrigin: [worldMinX, worldMinY, worldMinZ],
    size: [sx, sy, sz],
    blockCount: loaded.grid.size,
    entityCount: loaded.grid.entities.length,
    method,
  };
}

export async function simScan(options: {
  at: [number, number, number];
  size: [number, number, number];
  dir?: string;
}): Promise<ParsedStructureNbt> {
  const state = await requireSimState(options.dir);
  await withRcon(state.host, state.rconPort, state.password, async (rcon) => {
    await rcon.send("save-all flush");
  });
  return readAnvilRegion(join(state.dir, "world"), options.at, options.size);
}

export interface DiffEntry {
  pos: [number, number, number];
  expected: string;
  actual: string;
}

export function diffGrids(expected: VoxelGrid, actual: VoxelGrid): DiffEntry[] {
  const eb = expected.bounds() ?? { minX: 0, minY: 0, minZ: 0, maxX: 0, maxY: 0, maxZ: 0 };
  const diffs: DiffEntry[] = [];
  const seen = new Set<string>();

  const fmt = (b: BlockSpec | undefined): string => {
    if (!b) return "air";
    return formatBlockString({ id: b.id, states: b.states });
  };

  for (const e of expected.entries()) {
    const rx = e.x - eb.minX;
    const ry = e.y - eb.minY;
    const rz = e.z - eb.minZ;
    seen.add(`${rx},${ry},${rz}`);
    const act = actual.get(rx, ry, rz);
    if (!act || act.id !== e.block.id) {
      diffs.push({ pos: [rx, ry, rz], expected: fmt(e.block), actual: fmt(act) });
      continue;
    }
    // Check explicit expected states match actual states
    if (e.block.states) {
      for (const [k, v] of Object.entries(e.block.states)) {
        if (act.states?.[k] !== undefined && act.states[k] !== v) {
          diffs.push({ pos: [rx, ry, rz], expected: fmt(e.block), actual: fmt(act) });
          break;
        }
      }
    }
  }

  for (const a of actual.entries()) {
    const k = `${a.x},${a.y},${a.z}`;
    if (seen.has(k)) continue;
    diffs.push({ pos: [a.x, a.y, a.z], expected: "air", actual: fmt(a.block) });
  }

  return diffs;
}

export interface ItemAudit {
  inContainers: Record<string, number>;
  containerDetails: { pos: [number, number, number]; block: string; items: Record<string, number> }[];
  inEntities: Record<string, number>;
  looseInside: { pos: [number, number, number]; item: string; count: number }[];
  looseOutside: { pos: [number, number, number]; item: string; count: number }[];
}

function extractItemStacks(nbt: Record<string, unknown> | undefined): Record<string, number> {
  const counts: Record<string, number> = {};
  if (!nbt) return counts;
  const items = nbt.Items as Record<string, unknown>[] | undefined;
  if (!Array.isArray(items)) return counts;
  for (const stack of items) {
    const id = normalizeBlockId(String(stack.id ?? "unknown"));
    const count = Number(stack.count ?? stack.Count ?? 1);
    counts[id] = (counts[id] ?? 0) + count;
  }
  return counts;
}

export async function simItems(options: {
  at: [number, number, number];
  size: [number, number, number];
  pad?: number;
  dir?: string;
}): Promise<ItemAudit> {
  const pad = options.pad ?? 4;
  const [x0, y0, z0] = options.at;
  const [sx, sy, sz] = options.size;
  const scanAt: [number, number, number] = [x0 - pad, y0, z0 - pad];
  const scanSize: [number, number, number] = [sx + pad * 2, sy + 2, sz + pad * 2];

  const scanned = await simScan({ at: scanAt, size: scanSize, dir: options.dir });
  const inContainers: Record<string, number> = {};
  const containerDetails: ItemAudit["containerDetails"] = [];
  const inEntities: Record<string, number> = {};
  const looseInside: ItemAudit["looseInside"] = [];
  const looseOutside: ItemAudit["looseOutside"] = [];

  for (const blk of scanned.rawBlocks) {
    const items = extractItemStacks(blk.nbt);
    if (Object.keys(items).length === 0) continue;
    for (const [k, v] of Object.entries(items)) {
      inContainers[k] = (inContainers[k] ?? 0) + v;
    }
    containerDetails.push({
      pos: [blk.pos[0] - pad, blk.pos[1], blk.pos[2] - pad],
      block: blk.id,
      items,
    });
  }

  for (const ent of scanned.rawEntities) {
    const lx = ent.pos[0] - pad;
    const ly = ent.pos[1];
    const lz = ent.pos[2] - pad;

    if (ent.id === "item") {
      const stack = ent.nbt.Item as Record<string, unknown> | undefined;
      const item = normalizeBlockId(String(stack?.id ?? "unknown"));
      const count = Number(stack?.count ?? stack?.Count ?? 1);
      const inside = lx >= 0 && lx <= sx && ly >= 0 && ly <= sy && lz >= 0 && lz <= sz;
      const rec = {
        pos: [Number(lx.toFixed(2)), Number(ly.toFixed(2)), Number(lz.toFixed(2))] as [number, number, number],
        item,
        count,
      };
      if (inside) looseInside.push(rec);
      else looseOutside.push(rec);
    } else {
      const entItems = extractItemStacks(ent.nbt);
      for (const [k, v] of Object.entries(entItems)) {
        inEntities[k] = (inEntities[k] ?? 0) + v;
      }
    }
  }

  return { inContainers, containerDetails, inEntities, looseInside, looseOutside };
}
