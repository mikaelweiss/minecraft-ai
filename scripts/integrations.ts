import { existsSync, readSync, realpathSync } from "node:fs";
import { isatty } from "node:tty";
import { homedir } from "node:os";
import { join } from "node:path";

const home = homedir();
const gemini = join(home, ".gemini");
const legacy = existsSync(join(gemini, "antigravity-cli/skills")) && !existsSync(join(gemini, "config/.migrated"));

const tools = {
  claude: { label: "Claude Code", bin: "claude", root: ".claude" },
  codex: { label: "Codex", bin: "codex", root: ".agents" },
  antigravity: { label: "Antigravity", bin: "agy", root: legacy ? ".gemini/antigravity-cli" : ".gemini/config" },
};
export type Tool = keyof typeof tools;
const ids = Object.keys(tools) as Tool[];

export function parseTools(value: string): Tool[] {
  if (value === "all") return ids;
  if (value === "none") return [];
  const selected = new Set(value.split(","));
  const result = ids.filter(id => selected.has(id));
  if (selected.size !== result.length) throw new Error("Use --tools all, none, or a comma-separated list of claude,codex,antigravity.");
  return result;
}

export function skillPath(id: Tool): string {
  const dir = join(home, tools[id].root, "skills");
  return join(existsSync(dir) ? realpathSync(dir) : dir, "minecraft-ai", "SKILL.md");
}

function stty(...args: string[]) {
  const result = Bun.spawnSync(["stty", ...args], { stdin: "inherit" });
  if (!result.success) throw new Error("Cannot read terminal settings. Use --tools to select integrations.");
  return result.stdout.toString().trim();
}

export function chooseTools(previous?: Tool[]): Tool[] {
  const args = process.argv.slice(2);
  if (args.length === 2 && args[0] === "--tools") return parseTools(args[1]);
  if (args.length) throw new Error("Usage: install.sh [--tools all|none|claude,codex,antigravity]");
  if (!isatty(0) || !isatty(1)) {
    if (previous) return previous;
    throw new Error("Choose integrations with --tools all, none, or a comma-separated list of claude,codex,antigravity.");
  }

  const detected = ids.filter(id => Bun.which(tools[id].bin));
  const selected = new Set(previous ?? detected);
  let cursor = 0;
  console.log("Which AI tools should get the Minecraft skill?");
  if (new Set(ids.map(skillPath)).size < ids.length) {
    console.log("Some tools share a skills folder. Selecting one also enables the others in that folder.");
  }
  console.log("↑/↓ move    Space toggle    Enter install    q cancel");
  function draw() {
    for (const [i, id] of ids.entries()) {
      console.log(`\x1b[2K${cursor === i ? ">" : " "} [${selected.has(id) ? "x" : " "}] ${tools[id].label}${detected.includes(id) ? " (detected)" : ""}`);
    }
  }
  draw();
  const terminal = stty("-g");
  const byte = Buffer.alloc(1);
  try {
    stty("-icanon", "-echo", "-isig", "min", "1", "time", "0");
    while (readSync(0, byte, 0, 1, null)) {
      const key = byte.toString();
      if (key === "\r" || key === "\n") return ids.filter(id => selected.has(id));
      if (key === "q" || key === "\x03" || key === "\x04") break;
      if (key === "A" || key === "k") cursor = (cursor + ids.length - 1) % ids.length;
      else if (key === "B" || key === "j") cursor = (cursor + 1) % ids.length;
      else if (key === " ") {
        if (!selected.delete(ids[cursor])) selected.add(ids[cursor]);
      } else continue;
      process.stdout.write(`\x1b[${ids.length}A`);
      draw();
    }
    throw new Error("Installation cancelled.");
  } finally {
    stty(terminal);
  }
}
