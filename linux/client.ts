#!/usr/bin/env bun
// Starts, stops and controls the real Minecraft client on a Linux machine without a monitor.
import { spawn } from "node:child_process";
import { closeSync, cpSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { delimiter, join, resolve } from "node:path";
import { javaBin } from "../scripts/jdk";
import { CACHE, DATA_VERSION } from "../src/mojang";

const ROOT = resolve(import.meta.dir, "..");
const HOME = process.env.MODRINTH_HOME ?? join(CACHE, "client");
const PROFILE = join(HOME, "profiles", "linux");
const VERSION = "26.4-0.20.1";
const RUN = join(HOME, "run");
const ORDERS = join(RUN, "orders");
const PID = join(RUN, "pid");
const WORLD = join(RUN, "world");
const FLAT = join(HOME, "worlds", "flat");
const SAVE = "shots";
export const LOG = join(RUN, "client.log");

const OPTIONS = {
  version: DATA_VERSION,
  pauseOnLostFocus: false,
  soundCategory_master: "0.0",
  // Any other preset replaces the picture options below when the game starts.
  graphicsPreset: '"custom"',
  renderDistance: 8,
  simulationDistance: 5,
  maxFps: 60,
  inactivityFpsLimit: '"minimized"',
  chunkSectionFadeInTime: "0.0",
  renderClouds: '"false"',
  guiScale: 2,
  preferredGraphicsBackend: '"opengl"',
  onboardAccessibility: false,
  narrator: 0,
  tutorialStep: "none",
  joinedFirstServer: true,
  skipMultiplayerWarning: true,
};

const seconds = (since: number) => ((performance.now() - since) / 1000).toFixed(1);

function alive(pid: number): boolean {
  try { process.kill(pid, 0); return true; } catch { return false; }
}

export function running(): boolean {
  return existsSync(PID) && alive(Number(readFileSync(PID, "utf8"))) && existsSync(join(ORDERS, "ready"));
}

/** The world folder the running client was started with, or undefined for the flat world. */
export const openWorld = () => readFileSync(WORLD, "utf8") || undefined;

let orders = 0;

/** Gives the helper mod one order and waits for its answer. */
export async function send(order: { do: string } & Record<string, unknown>): Promise<Record<string, unknown>> {
  if (!running()) throw new Error("The client is not running. Start it with: bun linux/client.ts start");
  const name = `${Date.now()}-${process.pid}-${String(orders++).padStart(4, "0")}`;
  const file = join(ORDERS, `${name}.json`), done = join(ORDERS, `${name}.done`);
  writeFileSync(`${file}.partial`, JSON.stringify(order));
  renameSync(`${file}.partial`, file);
  while (!existsSync(done)) {
    if (!running()) throw new Error(`The client stopped while it worked on "${order.do}". See ${LOG}`);
    await Bun.sleep(20);
  }
  const answer = JSON.parse(readFileSync(done, "utf8"));
  rmSync(done);
  if (!answer.ok) throw new Error(answer.error);
  return answer;
}

export async function stop() {
  if (!existsSync(PID)) return;
  const pid = Number(readFileSync(PID, "utf8"));
  if (running()) await send({ do: "stop" });
  for (let i = 0; i < 150 && alive(pid); i++) await Bun.sleep(100);
  if (alive(pid)) process.kill(-pid, "SIGKILL");
  rmSync(PID);
}

function run(command: string[]) {
  const result = Bun.spawnSync(command, { cwd: ROOT, stdout: "pipe", stderr: "pipe" });
  if (!result.success) throw new Error(`${command[0]} failed:\n${result.stdout}${result.stderr}`);
}

/** Builds the mod and the helper from the current source and puts both in the profile. */
async function install(java: string) {
  run(["python3", "mod/build.py", "26.4"]);
  const out = join(ROOT, "out/mod"), mods = join(PROFILE, "mods");
  const nested = join(out, "META-INF/jars");
  const classpath = [
    readFileSync(join(out, "client.cp"), "utf8"),
    ...readdirSync(nested).map(f => join(nested, f)),
  ].join(delimiter);
  const helper = join(ROOT, "linux/helper"), classes = join(ROOT, "out/shots-helper");
  rmSync(classes, { recursive: true, force: true });
  run([join(java, "javac"), "--release", "25", "-proc:none", "-cp", classpath, "-d", classes, join(helper, "src/dev/mcai/shots/Shots.java")]);
  run([join(java, "jar"), "--create", "--file", join(mods, "mcai-shots.jar"), "-C", classes, ".", "-C", helper, "fabric.mod.json"]);
  cpSync(join(out, "minecraft-ai-26.4.jar"), join(mods, "minecraft-ai-26.4.jar"));
}

async function launch(java: string, extra: { jvm?: string[]; game?: string[] }) {
  rmSync(ORDERS, { recursive: true, force: true });
  mkdirSync(ORDERS, { recursive: true });
  const info = JSON.parse(readFileSync(join(HOME, "meta/versions", VERSION, `${VERSION}.json`), "utf8"));
  const log = openSync(LOG, "w");
  const child = spawn("xvfb-run", [
    "-a", "-s", "-screen 0 1280x720x24 -nolisten tcp",
    join(java, "java"), "-Xmx3G", "-XX:+UseCompactObjectHeaders",
    "--enable-native-access=ALL-UNNAMED", "--add-exports", "java.base/jdk.internal.misc=ALL-UNNAMED",
    "-DFabricMcEmu=net.minecraft.client.main.Main", `-Dmcai.shots=${ORDERS}`, ...extra.jvm ?? [],
    "-cp", readFileSync(join(ROOT, "out/mod/client.cp"), "utf8"), info.mainClass,
    "--username", "Tester", "--accessToken", "0", "--version", "26.4", "--offlineDeveloperMode",
    "--gameDir", PROFILE, "--assetsDir", join(HOME, "meta/assets"), "--assetIndex", info.assets,
    "--width", "1280", "--height", "720", ...extra.game ?? [],
  ], {
    cwd: PROFILE, detached: true, stdio: ["ignore", log, log],
    // Xvfb's own OpenGL (GLX) has no sRGB window format, which the game requires. Mesa's EGL has one.
    env: { ...process.env, SDL_VIDEO_FORCE_EGL: "1", LIBGL_ALWAYS_SOFTWARE: "1" },
  });
  closeSync(log);
  await new Promise((ok, fail) => { child.once("spawn", ok); child.once("error", () => fail(new Error("xvfb-run is missing. Install it with: sudo apt-get install -y xvfb xauth"))); });
  child.unref();
  writeFileSync(PID, String(child.pid));
  const started = performance.now();
  while (!running()) {
    const dead = !alive(child.pid!);
    if (dead || performance.now() - started > 180_000) {
      const tail = readFileSync(LOG, "utf8").trimEnd().split("\n").slice(-15).join("\n");
      if (!dead) process.kill(-child.pid!, "SIGKILL");
      rmSync(PID, { force: true });
      throw new Error(`The client ${dead ? "stopped" : "did not open the world within 3 minutes"}. End of ${LOG}:\n${tail}`);
    }
    await Bun.sleep(50);
  }
}

/** Starts the client in a fresh copy of the world, so the original is never changed. */
export async function start(world?: string) {
  if (!existsSync(join(HOME, "meta/versions", VERSION, `${VERSION}.json`))) throw new Error("The game is not downloaded yet. Run: bun linux/setup.ts");
  if (world && !existsSync(join(world, "level.dat"))) throw new Error(`${world} is not a Minecraft world folder (it has no level.dat)`);
  await stop();
  const java = await javaBin();
  let since = performance.now();
  await install(java);
  console.log(`Built the mod in ${seconds(since)} s`);
  writeFileSync(join(PROFILE, "options.txt"), Object.entries(OPTIONS).map(([k, v]) => `${k}:${v}\n`).join(""));

  const save = join(PROFILE, "saves", SAVE);
  rmSync(save, { recursive: true, force: true });
  if (!world && !existsSync(FLAT)) {
    since = performance.now();
    await launch(java, { jvm: [`-Dmcai.createFlat=${SAVE}`] });
    await send({ do: "command", command: "time set noon" });
    await stop();
    cpSync(save, FLAT, { recursive: true });
    rmSync(save, { recursive: true });
    console.log(`Made the flat world in ${seconds(since)} s (first start only)`);
  }
  since = performance.now();
  cpSync(world ?? FLAT, save, { recursive: true });
  writeFileSync(WORLD, world ?? "");
  await launch(java, { game: ["--quickPlaySingleplayer", SAVE] });
  await send({ do: "command", command: "gamemode creative @a" });
  console.log(`Client ready in ${seconds(since)} s`);
}

if (import.meta.main) {
  const [action, ...rest] = process.argv.slice(2);
  try {
    if (action === "start") await start(rest[0] && resolve(rest[0]));
    else if (action === "stop") await stop();
    else if (action === "send" && rest[0]) console.log(JSON.stringify(await send(JSON.parse(rest[0]))));
    else throw new Error("Usage: bun linux/client.ts start [WORLD_FOLDER] | stop | send '{\"do\":\"...\"}'");
  } catch (e) {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  }
}
