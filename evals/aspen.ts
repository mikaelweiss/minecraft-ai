import { cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { writeStructureNbt } from "../src/nbt";
import { compilePart } from "../src/sdk";
import { ROOT } from "./sandbox";
import type { Task } from "./tasks";

/** Where the agent works on its own machine. */
export const AWAY = "/home/agent/workspace/player";
const TOOLS = "/home/agent/tools";

/** What an agent on another machine may not touch: other chats, the Library beyond its own files, and this repo. */
const OUTSIDE = /aspen[^\n|;&]*\b(chat|history|knowledge|run|status|repo)\b|library (list|get|read)|disc_[0-9A-Z]{6}|mikaelweiss|minecraft-ai/i;

function aspen(...args: string[]): any {
  const r = Bun.spawnSync(["aspen", "--no-input", ...args]);
  const out = r.stdout.toString();
  if (!r.success) throw new Error(`aspen ${args.slice(0, 2).join(" ")}: ${(r.stderr.toString() + out).slice(0, 400)}`);
  return JSON.parse(out);
}

/** Everything the agent starts with, sent through the Library. The same tools and task are sent once. */
function bundle(rt: string, task: Task): string {
  const key = createHash("sha256").update(rt + task.id).digest("hex").slice(0, 8);
  const saved = join(ROOT, `tools-${key}.id`);
  if (existsSync(saved)) return readFileSync(saved, "utf8");
  const dir = join(ROOT, "bundle-" + key);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(join(dir, "player"), { recursive: true });
  cpSync(rt, join(dir, "app"), { recursive: true });
  writeFileSync(join(dir, "player/mcai"), `#!/bin/sh\nset -eu\nexport MCAI_MINECRAFT_VERSION=26.4\ncd "$(dirname "$0")"\nexec sh '${TOOLS}/app/install.sh' --mod-runtime "$@"\n`, { mode: 0o755 });
  writeFileSync(join(dir, "player/.deliver"), `#!/bin/sh
cd "$(dirname "$0")"
mkdir -p .send && cp "$CLAUDE_CONFIG_DIR"/projects/*/*.jsonl .send/ 2>/dev/null
tar -czf /tmp/player.tar.gz --exclude=.trials --exclude=node_modules .send out *.ts *.java *.md 2>/dev/null
aspen --no-input library save /tmp/player.tar.gz --title "Build files" -o json | grep -o 'lib_[A-Za-z0-9_-]*' | head -1
`, { mode: 0o755 });
  for (const [file, build] of Object.entries(task.given ?? {})) writeFileSync(join(dir, "player", file), writeStructureNbt(compilePart(build).grid).buffer);
  const file = join(ROOT, `tools-${key}.tar.gz`);
  if (!Bun.spawnSync(["tar", "-czf", file, "-C", dir, "app", "player"]).success) throw new Error("could not pack the tools");
  const id: string = aspen("library", "save", file, "--title", `mcai tools ${key}`, "-o", "json").id;
  writeFileSync(saved, id);
  rmSync(dir, { recursive: true, force: true });
  return id;
}

/**
 * Runs one task in a chat of its own on a fresh machine, and brings back its files and full log.
 * It never waits. The first call starts the chat if there is room, and later ones return null until it has finished.
 */
export async function awayTurn(run: string, rt: string, task: Task, system: string, answer: string, room: () => boolean) {
  const ws = join(run, "ws"), note = join(run, "chat.txt");
  if (!existsSync(note) && !room()) return null;
  const tools = bundle(rt, task);
  const prompt = `First get your workspace ready with this one command, and wait for it to finish (it can take a few minutes):

mkdir -p ${TOOLS} && cd ${TOOLS} && aspen --no-input library download ${tools} --out tools.tar.gz && tar -xzf tools.tar.gz && mv player ${AWAY} && cd ${AWAY} && ./mcai prepare

If it fails, say so and stop. Then work only in ${AWAY}, and do what follows. When you are done, run ./.deliver there as your very last command, then write your reply to the player.

${system}
They can't answer questions either. If you would ask something, their answer is: "${answer}"

The player's message:

${task.prompt}`;
  if (!existsSync(note)) {
    writeFileSync(note, aspen("chat", "spawn", "--title", "Minecraft build", "--prompt", prompt, "-o", "json").id);
    return null;
  }
  const chat = readFileSync(note, "utf8");
  if (aspen("chat", "get", chat, "-o", "json").running) return null;
  const turns: any[] = aspen("chat", "message", "list", chat, "-o", "json").items.filter((m: any) => m.sender?.kind === "agent" && (m.tool_calls || m.status === "failed"));
  const reply = turns[0];
  if (!reply || reply.status === "streaming") return null;
  const calls: any[] = turns.flatMap((m) => m.tool_calls ?? []);
  const sent = JSON.stringify((reply.tool_calls ?? []).slice(-6)).match(/lib_[A-Za-z0-9_-]{20,}/g)?.filter((id) => id !== tools).at(-1);
  // An agent can stop to wait for a test it left running, and is woken when that ends. It gets an hour to come back.
  if (!sent && reply.status === "complete" && reply.tool_calls.some((c: any) => c.background) && Date.now() - Date.parse(reply.completed_at) < 3600_000) return null;
  if (sent) {
    const file = join(run, "back.tar.gz");
    aspen("library", "download", sent, "--out", file, "-o", "json");
    mkdirSync(ws, { recursive: true });
    Bun.spawnSync(["tar", "-xzf", file, "-C", ws]);
    if (existsSync(join(ws, ".send"))) renameSync(join(ws, ".send"), join(run, "log"));
  }
  const log = existsSync(join(run, "log")) ? [...new Bun.Glob("*.jsonl").scanSync(join(run, "log"))].flatMap((f) => readFileSync(join(run, "log", f), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l))) : [];
  const uses = log.filter((l) => l.type === "assistant").flatMap((l) => l.message.content).filter((c: any) => c.type === "tool_use").map((c: any) => JSON.stringify(c.input));
  // The player sees only the last message. It is written after the log is packed, so take away the notes the log does have.
  const content: string = reply?.content ?? "";
  let text = content;
  for (const c of log.filter((l) => l.type === "assistant").flatMap((l) => l.message.content)) if (c.type === "text" && text.startsWith(c.text.trim())) text = text.slice(c.text.trim().length).trimStart();
  text ||= content;
  const peeked = uses.filter((u) => OUTSIDE.test(u.replaceAll("library get " + tools, "").replaceAll(/library (download|save) [^\s"]+/g, "").replaceAll(TOOLS, "")));
  const usage = new Map(log.filter((l) => l.type === "assistant").map((l) => [l.message.id, l.message.usage?.output_tokens ?? 0]));
  if (sent) try { aspen("chat", "update", chat, "--status", "archived", "-o", "json"); } catch {}
  const ok = reply?.status === "complete" && !!sent && !peeked.length;
  if (!ok) rmSync(note);
  return {
    ok, session: chat, minutes: Math.round((Date.parse(reply?.completed_at ?? "") - Date.parse(turns.at(-1)?.created_at ?? "")) / 6000) / 10 || 0, usd: 0, output: [...usage.values()].reduce((a, b) => a + b, 0), steps: calls.length,
    text: peeked.length ? `looked outside its workspace: ${peeked[0].slice(0, 200)}` : text || reply.error_message || "no reply", peeked: peeked.length,
  };
}
