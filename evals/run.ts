import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync, appendFileSync } from "node:fs";
import { availableParallelism, totalmem } from "node:os";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import { writeStructureNbt } from "../src/nbt";
import { compilePart } from "../src/sdk";
import { AWAY, awayTurn } from "./aspen";
import { ask, ASKS, readHands } from "./hands";
import { FABRIC, PROFILES, REPO, ROOT, sandboxed } from "./sandbox";
import { TASKS, type Score, type Task } from "./tasks";

const ANSWER = "idk, whatever you think is best";
const TURN_LIMIT = 75 * 60_000;

const { values: opt } = parseArgs({
  options: {
    label: { type: "string" },
    tasks: { type: "string" },
    ref: { type: "string" },
    model: { type: "string", default: "claude-opus-5-6" },
    effort: { type: "string", default: "high" },
    repeat: { type: "string", default: "1" },
    from: { type: "string", default: "1" },
    jobs: { type: "string" },
    bare: { type: "boolean", default: false },
    aspen: { type: "boolean", default: false },
    "held-out": { type: "boolean", default: false },
  },
});
if (!opt.label) {
  console.error("Usage: bun evals/run.ts --label NAME [--tasks a,b] [--ref GIT_REF] [--repeat N] [--from N] [--jobs N] [--bare] [--held-out] [--aspen] [--model ID] [--effort high]");
  process.exit(1);
}

function sh(cmd: string[], cwd = REPO): string {
  const r = Bun.spawnSync(cmd, { cwd });
  if (!r.success) throw new Error(cmd.join(" ") + "\n" + r.stderr.toString());
  return r.stdout.toString();
}

/** Unpacks the tools exactly as they are at a commit, or as they are on disk now, so later edits cannot reach a running agent. */
function runtime(): { dir: string; commit: string } {
  const commit = (opt.ref ? sh(["git", "rev-parse", opt.ref]) : sh(["git", "stash", "create"]).trim() || sh(["git", "rev-parse", "HEAD"])).trim();
  const tree = sh(["git", "rev-parse", commit + "^{tree}"]).trim().slice(0, 12);
  const dir = join(ROOT, "runtime-" + tree);
  if (!existsSync(dir)) {
    const temp = dir + ".tmp";
    rmSync(temp, { recursive: true, force: true });
    mkdirSync(temp, { recursive: true });
    sh(["sh", "-c", `git archive ${commit} src mod/runtime.ts mod/world.ts mod/src/dev/mcai/Agent.java experiments scripts install.sh package.json LICENSE | tar -x -C '${temp}'`]);
    for (const m of ["pngjs", "fflate"]) cpSync(join(REPO, "node_modules", m), join(temp, "node_modules", m), { recursive: true });
    renameSync(temp, dir);
  }
  return { dir, commit: opt.ref ? commit : sh(["git", "rev-parse", "--short", "HEAD"]).trim() + (sh(["git", "status", "--porcelain", "--", "src", "mod", "experiments", "scripts"]).trim() ? "+edits" : "") };
}

/** Reads the prompt the mod ships, so the two cannot drift. There is no live game here, so live-game commands are left out. */
function instructions(runtimeDir: string, ws: string): string {
  const java = readFileSync(join(runtimeDir, "mod/src/dev/mcai/Agent.java"), "utf8");
  const block = (after: string) => {
    const start = java.indexOf('"""', java.indexOf(after)) + 4;
    const lines = java.slice(start, java.indexOf('"""', start)).split("\n");
    const indent = Math.min(...lines.filter((l) => l.trim()).map((l) => l.length - l.trimStart().length));
    return lines.map((l) => l.slice(indent)).join("\n").replaceAll('\\"', '"').replaceAll("\\\\", "\\").trimEnd();
  };
  const tools = opt.bare ? "./mcai is a command-line tool for making and testing Minecraft builds. ./mcai --help lists its commands."
    : block("String TOOLS =").split("\n").filter((l) => !l.includes("./mcai game")).join("\n");
  const fill = ["26.4", ws, "", tools];
  const text = block("static String instructions(").split("\n").filter((l) => !l.includes("context JSON")).join("\n").replace(/%s/g, () => fill.shift()!);
  return text.replace(/\n{3,}/g, "\n\n") + "\nThe player isn't in the world right now. When you finish, they load out/build.litematic.\n";
}

interface Turn { ok: boolean; session: string; minutes: number; usd: number; output: number; steps: number; text: string }

async function turn(run: string, rt: string, port: number, prompt: string, name: string, resume?: string): Promise<Turn> {
  const ws = join(run, "ws");
  const args = ["claude", "--print", prompt, "--output-format", "stream-json", "--verbose", "--model", opt.model!, "--effort", opt.effort!,
    "--setting-sources", "", "--strict-mcp-config", "--dangerously-skip-permissions", "--append-system-prompt", instructions(rt, ws), ...(resume ? ["--resume", resume] : [])];
  const env: Record<string, string> = {};
  const wanted = process.platform === "linux" ? /^(PATH|HOME|USER|LANG|SHELL|TZ)$/ : /^(?!CLAUDE|MCAI_|ANTHROPIC_)/;
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined && wanted.test(k)) env[k] = v;
  Object.assign(env, { MCAI_FABRIC_DIR: FABRIC, MCAI_SIM_DIR: join(run, "sim"), MCAI_SIM_PORT: String(port), MCAI_SIM_RCON_PORT: String(port + 1) });
  const start = Date.now();
  const log = join(run, name + ".jsonl");
  const proc = Bun.spawn(sandboxed(run, rt, args, env), { cwd: ws, env, stdin: "ignore", stdout: Bun.file(log), stderr: Bun.file(log + ".err") });
  const timer = setTimeout(() => proc.kill(), TURN_LIMIT);
  await proc.exited;
  clearTimeout(timer);
  const lines = readFileSync(log, "utf8").split("\n").filter(Boolean).flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });
  const end = lines.findLast((l) => l.type === "result");
  return {
    ok: end?.subtype === "success" && !end.is_error,
    session: end?.session_id ?? lines.find((l) => l.session_id)?.session_id ?? "",
    minutes: Math.round((Date.now() - start) / 6000) / 10,
    usd: end?.total_cost_usd ?? 0,
    output: end?.usage?.output_tokens ?? 0,
    steps: lines.filter((l) => l.type === "assistant").flatMap((l) => l.message.content).filter((c: any) => c.type === "tool_use").length,
    text: end?.result ?? readFileSync(log + ".err", "utf8").slice(-400),
  };
}

function keep(run: string, name: string): string {
  const to = join(run, name);
  mkdirSync(to, { recursive: true });
  const out = join(run, "ws/out");
  if (existsSync(out)) for (const f of ["build.nbt", "build.litematic", "annotated.png", "iso_se.png", "manifest.json"]) if (existsSync(join(out, f))) cpSync(join(out, f), join(to, f));
  for (const f of readdirSync(join(run, "ws"))) if (/\.(ts|java|md)$/.test(f)) cpSync(join(run, "ws", f), join(to, f));
  return join(to, "build.nbt");
}

/** Scoring runs in its own process, because it blocks and would hold up the other agents. */
async function scoreBuild(task: Task, nbt: string, reply: string): Promise<Score | null> {
  if (!existsSync(nbt)) return { works: false, notes: ["no build was made"], metrics: {} };
  const hands = join(dirname(nbt), "hands.json");
  if (!task.looks) {
    const read = await readHands(task, nbt, reply, opt.aspen!);
    if (!read) return null;
    writeFileSync(hands, JSON.stringify(read, null, 1));
  }
  const p = Bun.spawn(["bun", join(import.meta.dir, "score.ts"), task.id, nbt, ...(task.looks ? [] : [hands])], { cwd: REPO, env: { ...process.env, MCAI_RUN_DIR: join(ROOT, "scoring") }, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const [out, err] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()]);
  const line = out.trim().split("\n").findLast((l) => l.startsWith("{"));
  return line ? JSON.parse(line) : { works: false, notes: ["scoring failed: " + err.slice(-300)], metrics: {} };
}

async function gradeAnswers(task: Task, text: string): Promise<Score | null> {
  const prompt = `Grade each answer against the key. An answer is right only if every fact in its key is right. Reply with only a JSON array of booleans, one per question.\n\nQuestions:\n${task.prompt}\n\nKey:\n${task.answers!.map((a, i) => `${i + 1}. ${a}`).join("\n")}\n\nAnswers:\n${text}`;
  const graded = await ask(prompt, ["--model", "claude-sonnet-5-5"], opt.aspen!);
  if (graded === null) return null;
  const right: boolean[] = JSON.parse(graded.match(/\[[^\]]*\]/)?.[0] ?? "[]");
  const missed = task.answers!.flatMap((_, i) => (right[i] ? [] : [i + 1]));
  return { works: missed.length === 0, notes: missed.length ? ["wrong: question " + missed.join(", ")] : [], metrics: { right: task.answers!.length - missed.length, of: task.answers!.length } };
}

const { dir: rt, commit } = runtime();
const results = join(import.meta.dir, "results", opt.label + ".jsonl");
mkdirSync(dirname(results), { recursive: true });
if (!existsSync(join(ROOT, "cache"))) {
  const from = join(PROFILES, "Main/minecraft-ai/cache");
  if (existsSync(from)) sh(["cp", "-Rc", from, join(ROOT, "cache")]);
}
// Everything the agents need is fetched before the first one starts, since they cannot write to the cache.
process.env.MCAI_CACHE_DIR = join(ROOT, "cache");
mkdirSync(process.env.MCAI_CACHE_DIR, { recursive: true });
const { javaBin } = await import("../scripts/jdk");
process.env.PATH = (await javaBin()) + ":" + dirname(process.execPath) + ":" + process.env.PATH;
sh(["bun", "-e", `const { ensureAssets } = await import("./src/assets"); const { sourceDirectory } = await import("./src/source"); const { ensureFabricCarpet } = await import("./src/sim"); const { ensureServerJar } = await import("./src/mojang"); await ensureServerJar(); await ensureAssets(); await sourceDirectory(); await ensureFabricCarpet(${JSON.stringify(FABRIC)});`]);
// Each agent can have a couple of game servers of its own, at up to 2 GB each.
const jobs = Number(opt.jobs ?? Math.max(1, Math.min(4, Math.floor(availableParallelism() * 0.75), Math.floor(totalmem() / 2 ** 30 / 5))));

/** Whether another chat can start. One is open from when it starts until its answer is brought back. */
const runs = join(ROOT, "runs", opt.label);
const room = () => [...new Bun.Glob("*/chat.txt").scanSync(runs)].filter((f) => !existsSync(join(runs, dirname(f), "turn.json"))).length < jobs;

async function runTask(task: Task, n: number, slot: number) {
  const id = `${task.id}-${n}`;
  const run = join(ROOT, "runs", opt.label!, id), ws = join(run, "ws");
  // Finished runs are kept, so a stopped batch can pick up where it left off.
  const done = (existsSync(results) ? readFileSync(results, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []).filter((r) => r.task === task.id && r.n === n);
  if (done.length) return;
  // An answer that came back from another machine may still be waiting for its score.
  const saved = join(run, "turn.json");
  const before = opt.aspen && existsSync(saved) ? JSON.parse(readFileSync(saved, "utf8")) : null;
  if (!before && !(opt.aspen && existsSync(join(run, "chat.txt")))) rmSync(run, { recursive: true, force: true });
  mkdirSync(ws, { recursive: true });
  writeFileSync(join(ws, "mcai"), `#!/bin/sh\nset -eu\nexport MCAI_MINECRAFT_VERSION=26.4\ncd "$(dirname "$0")"\nexec sh '${rt}/install.sh' --mod-runtime "$@"\n`, { mode: 0o755 });
  for (const [file, build] of Object.entries(task.given ?? {})) writeFileSync(join(ws, file), writeStructureNbt(compilePart(build).grid).buffer);
  const base = before?.base ?? { label: opt.label, task: task.id, n, commit, model: opt.model, effort: opt.effort, bare: opt.bare, at: new Date().toISOString() };
  const port = 41000 + (process.pid % 1000) * 20 + slot * 2;
  if (!opt.aspen) console.log(`${id}: started`);
  const t = before?.t ?? (opt.aspen ? await awayTurn(run, rt, task, instructions(rt, AWAY).trimEnd(), ANSWER, room) : await turn(run, rt, port, task.prompt, "first"));
  if (!t) return;
  if (opt.aspen && t.ok && !before) writeFileSync(saved, JSON.stringify({ base, t }));
  // Agents may ask something first, as they should. This player leaves it up to them.
  if (!opt.aspen && t.ok && !task.answers && !existsSync(join(ws, "out/build.nbt"))) {
    const more = await turn(run, rt, port, ANSWER, "answered", t.session);
    Object.assign(t, more, { minutes: t.minutes + more.minutes, usd: t.usd + more.usd, output: t.output + more.output, steps: t.steps + more.steps, asked: true });
  }
  const nbt = keep(run, "first");
  // A run that never got going says nothing about the agent, so it is not scored.
  if (!t.ok && (!t.steps || opt.aspen)) console.log(`${id}: did not run: ${t.text.slice(0, 300)}`);
  else {
    const s = task.answers ? await gradeAnswers(task, t.text) : await scoreBuild(task, nbt, t.text);
    if (!s) return console.log(`${id}: waiting for an answer in ${ASKS}`);
    if (!t.ok) s.notes.unshift("agent was cut off: " + t.text.slice(0, 160));
    const { text, session, ...cost } = t;
    writeFileSync(join(run, "first", "reply.md"), text);
    appendFileSync(results, JSON.stringify({ ...base, stage: "first", ...s, ...cost, session }) + "\n");
    console.log(`${id}: ${s.works ? "works" : "FAILS"} ${JSON.stringify(s.metrics)} ${s.notes.join("; ")} [${t.minutes} min, ${t.steps} steps, $${t.usd.toFixed(2)}]`);
  }
  const state = join(run, "sim/state.json");
  // On Linux it already ended with the sandbox, and its number means nothing out here.
  if (process.platform !== "linux" && existsSync(state)) try { process.kill(JSON.parse(readFileSync(state, "utf8")).pid); } catch {}
  for (const junk of [join(ws, ".trials"), join(run, "sim")]) if (existsSync(junk) && statSync(junk).isDirectory()) rmSync(junk, { recursive: true, force: true });
}

const picked = TASKS.filter((t) => (opt.tasks ? opt.tasks.split(",").includes(t.id) : opt["held-out"] ? t.heldOut : !t.heldOut));
const queue = Array.from({ length: Number(opt.repeat) }, (_, i) => picked.map((t) => [t, i + Number(opt.from)] as const)).flat();
// Finished chats are collected before new ones start, so they make room for them.
const open = ([task, n]: readonly [Task, number]) => Number(existsSync(join(runs, `${task.id}-${n}`, "chat.txt")));
if (opt.aspen) queue.sort((a, b) => open(b) - open(a));
await Promise.all(Array.from({ length: jobs }, async (_, slot) => {
  for (let next = queue.shift(); next; next = queue.shift()) await runTask(next[0], next[1], slot).catch((e) => console.log(`run crashed: ${e}`));
}));
