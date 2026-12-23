import { existsSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";

export const REPO = resolve(import.meta.dir, "..");
export const ROOT = join(homedir(), ".mcai/evals");
export const FABRIC = join(ROOT, "cache/fabric-26.4");
export const PROFILES = join(homedir(), "Library/Application Support/ModrinthApp/profiles");

/** The agent must not find these tests, their results, or anything built before. */
export function sandboxed(run: string, rt: string, cmd: string[], env: Record<string, string>): string[] {
  return process.platform === "linux" ? ["bwrap", ...linuxSandbox(run, rt, env), "--", ...cmd] : ["sandbox-exec", "-p", macSandbox(run), ...cmd];
}

/** Starts from an empty machine and adds only what the agent needs. It gets its own process list, so it cannot look into other runs through /proc. */
function linuxSandbox(run: string, rt: string, env: Record<string, string>): string[] {
  const claude = join(homedir(), ".claude");
  const own = ["projects", "sessions", "plans", "todos", "tasks", "shell-snapshots", "session-env", "file-history", "debug", "backups"];
  for (const d of own) for (const at of [join(claude, d), join(run, "claude", d)]) mkdirSync(at, { recursive: true });
  const args = ["--die-with-parent", "--new-session", "--unshare-pid", "--unshare-ipc", "--unshare-uts", "--hostname", "minecraft", "--clearenv"];
  for (const [k, v] of Object.entries(env)) args.push("--setenv", k, v);
  for (const d of ["/usr", "/etc", "/opt"]) args.push("--ro-bind", d, d);
  for (const d of ["bin", "sbin", "lib", "lib64"]) if (existsSync("/" + d)) args.push("--symlink", "usr/" + d, "/" + d);
  args.push("--proc", "/proc", "--dev", "/dev", "--tmpfs", "/tmp", "--ro-bind", rt, rt, "--ro-bind", join(ROOT, "cache"), join(ROOT, "cache"), "--ro-bind", dirname(process.execPath), dirname(process.execPath), "--bind", run, run, "--bind", claude, claude);
  for (const d of own) args.push("--bind", join(run, "claude", d), join(claude, d));
  return [...args, "--chdir", join(run, "ws")];
}

function macSandbox(run: string): string {
  const q = (p: string) => `(subpath ${JSON.stringify(p)})`;
  const home = homedir();
  const hidden = [REPO, join(dirname(REPO), "minecraft-ai-desktop"), join(home, ".mcai/lab"), join(home, ".mcai/sim"), join(home, ".mcai/releases"), join(ROOT, "runs"), PROFILES,
    join(home, ".claude/projects"), join(home, ".claude/plans"), join(home, ".codex"), join(home, ".gemini")];
  const own = join(home, ".claude/projects", join(run, "ws").replace(/[^a-zA-Z0-9]/g, "-"));
  return `(version 1)(allow default)(deny file-read-data ${hidden.map(q).join(" ")})(allow file-read-data ${q(run)} ${q(own)})(deny file-write* ${q(REPO)} ${q(PROFILES)})`;
}
