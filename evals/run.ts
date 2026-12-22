import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync, appendFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { writeStructureNbt } from "../src/nbt";
import { compilePart } from "../src/sdk";
import { readHands } from "./hands";
import { TASKS, type Score, type Task } from "./tasks";

const REPO = resolve(import.meta.dir, "..");
const ROOT = join(homedir(), ".mcai/evals");
const PROFILES = join(homedir(), "Library/Application Support/ModrinthApp/profiles");
const AGAIN = "can you do better?";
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
    jobs: { type: "string", default: "3" },
    bare: { type: "boolean", default: false },
    "held-out": { type: "boolean", default: false },
    "no-again": { type: "boolean", default: false },
  },
});
if (!opt.label) {
  console.error("Usage: bun evals/run.ts --label NAME [--tasks a,b] [--ref GIT_REF] [--repeat N] [--from N] [--jobs 3] [--bare] [--held-out] [--no-again] [--model ID] [--effort high]");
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

/** The agent must not find these tests, their results, or anything built before. */
function sandbox(run: string): string {
  const q = (p: string) => `(subpath ${JSON.stringify(p)})`;
  const home = homedir();
  const hidden = [REPO, join(dirname(REPO), "minecraft-ai-desktop"), join(home, ".mcai/lab"), join(home, ".mcai/sim"), join(home, ".mcai/releases"), join(ROOT, "runs"), PROFILES,
    join(home, ".claude/projects"), join(home, ".claude/plans"), join(home, ".codex"), join(home, ".gemini")];
  const own = join(home, ".claude/projects", join(run, "ws").replace(/[^a-zA-Z0-9]/g, "-"));
  return `(version 1)(allow default)(deny file-read-data ${hidden.map(q).join(" ")})(allow file-read-data ${q(run)} ${q(own)})(deny file-write* ${q(REPO)} ${q(PROFILES)})`;
}

interface Turn { ok: boolean; session: string; minutes: number; usd: number; output: number; steps: number; text: string }

async function turn(run: string, rt: string, port: number, prompt: string, name: string, resume?: string): Promise<Turn> {
  const ws = join(run, "ws");
  const args = ["sandbox-exec", "-p", sandbox(run), "claude", "--print", prompt, "--output-format", "stream-json", "--verbose", "--model", opt.model!, "--effort", opt.effort!,
    "--setting-sources", "", "--strict-mcp-config", "--dangerously-skip-permissions", "--append-system-prompt", instructions(rt, ws), ...(resume ? ["--resume", resume] : [])];
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !/^(CLAUDE|MCAI_|ANTHROPIC_)/.test(k)) env[k] = v;
  Object.assign(env, { MCAI_SIM_DIR: join(run, "sim"), MCAI_SIM_PORT: String(port), MCAI_SIM_RCON_PORT: String(port + 1) });
  const start = Date.now();
  const log = join(run, name + ".jsonl");
  const proc = Bun.spawn(args, { cwd: ws, env, stdin: "ignore", stdout: Bun.file(log), stderr: Bun.file(log + ".err") });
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
async function scoreBuild(task: Task, nbt: string, reply: string): Promise<Score> {
  if (!existsSync(nbt)) return { works: false, notes: ["no build was made"], metrics: {} };
  const hands = join(dirname(nbt), "hands.json");
  if (!task.looks) writeFileSync(hands, JSON.stringify(await readHands(task, nbt, reply, ROOT), null, 1));
  const p = Bun.spawn(["bun", join(import.meta.dir, "score.ts"), task.id, nbt, ...(task.looks ? [] : [hands])], { cwd: REPO, env: { ...process.env, MCAI_RUN_DIR: join(ROOT, "scoring") }, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const [out, err] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()]);
  const line = out.trim().split("\n").findLast((l) => l.startsWith("{"));
  return line ? JSON.parse(line) : { works: false, notes: ["scoring failed: " + err.slice(-300)], metrics: {} };
}

async function gradeAnswers(task: Task, text: string): Promise<Score> {
  const prompt = `Grade each answer against the key. An answer is right only if every fact in its key is right. Reply with only a JSON array of booleans, one per question.\n\nQuestions:\n${task.prompt}\n\nKey:\n${task.answers!.map((a, i) => `${i + 1}. ${a}`).join("\n")}\n\nAnswers:\n${text}`;
  const p = Bun.spawn(["claude", "--print", prompt, "--model", "claude-sonnet-5-5", "--setting-sources", "", "--strict-mcp-config", "--tools", ""], { stdin: "ignore", stdout: "pipe", cwd: ROOT });
  const right: boolean[] = JSON.parse((await new Response(p.stdout).text()).match(/\[[^\]]*\]/)?.[0] ?? "[]");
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

async function runTask(task: Task, n: number, slot: number) {
  const id = `${task.id}-${n}`;
  const run = join(ROOT, "runs", opt.label!, id), ws = join(run, "ws");
  // Finished stages are kept, so a stopped run can pick up where it left off.
  const done = (existsSync(results) ? readFileSync(results, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []).filter((r) => r.task === task.id && r.n === n);
  if (!done.length) rmSync(run, { recursive: true, force: true });
  mkdirSync(ws, { recursive: true });
  writeFileSync(join(ws, "mcai"), `#!/bin/sh\nset -eu\nexport MCAI_MINECRAFT_VERSION=26.4\ncd "$(dirname "$0")"\nexec sh '${rt}/install.sh' --mod-runtime "$@"\n`, { mode: 0o755 });
  for (const [file, build] of Object.entries(task.given ?? {})) writeFileSync(join(ws, file), writeStructureNbt(compilePart(build).grid).buffer);
  const base = { label: opt.label, task: task.id, n, commit, model: opt.model, effort: opt.effort, bare: opt.bare, at: new Date().toISOString() };
  const port = 41000 + slot * 10;
  let resume: string | undefined;
  for (const [stage, prompt] of [["first", task.prompt], ["again", AGAIN]] as const) {
    if (stage === "again" && (opt["no-again"] || task.answers || task.looks || !resume)) break;
    const before = done.find((r) => r.stage === stage);
    if (before) { resume = before.session; continue; }
    console.log(`${id}: ${stage} started`);
    const t = await turn(run, rt, port, prompt, stage, resume);
    resume = t.session;
    // Agents may ask something first, as they should. This player leaves it up to them.
    if (stage === "first" && t.ok && !task.answers && !existsSync(join(ws, "out/build.nbt"))) {
      const more = await turn(run, rt, port, ANSWER, "answered", resume);
      Object.assign(t, more, { minutes: t.minutes + more.minutes, usd: t.usd + more.usd, output: t.output + more.output, steps: t.steps + more.steps, asked: true });
    }
    const nbt = keep(run, stage);
    // A run that never got going says nothing about the agent, so it is not scored.
    if (!t.ok && !t.steps) { console.log(`${id}: ${stage} did not run: ${t.text.slice(0, 300)}`); break; }
    const s = task.answers ? await gradeAnswers(task, t.text) : await scoreBuild(task, nbt, t.text);
    if (!t.ok) s.notes.unshift("agent was cut off: " + t.text.slice(0, 160));
    const { text, session, ...cost } = t;
    writeFileSync(join(run, stage, "reply.md"), text);
    appendFileSync(results, JSON.stringify({ ...base, stage, ...s, ...cost, session }) + "\n");
    console.log(`${id}: ${stage} ${s.works ? "works" : "FAILS"} ${JSON.stringify(s.metrics)} ${s.notes.join("; ")} [${t.minutes} min, ${t.steps} steps, $${t.usd.toFixed(2)}]`);
    if (!t.ok) break;
  }
  const state = join(run, "sim/state.json");
  if (existsSync(state)) try { process.kill(JSON.parse(readFileSync(state, "utf8")).pid); } catch {}
  for (const junk of [join(ws, ".trials"), join(run, "sim")]) if (existsSync(junk) && statSync(junk).isDirectory()) rmSync(junk, { recursive: true, force: true });
}

const picked = TASKS.filter((t) => (opt.tasks ? opt.tasks.split(",").includes(t.id) : opt["held-out"] ? t.heldOut : !t.heldOut));
const queue = Array.from({ length: Number(opt.repeat) }, (_, i) => picked.map((t) => [t, i + Number(opt.from)] as const)).flat();
await Promise.all(Array.from({ length: Number(opt.jobs) }, async (_, slot) => {
  for (let next = queue.shift(); next; next = queue.shift()) await runTask(next[0], next[1], slot).catch((e) => console.log(`run crashed: ${e}`));
}));
