import assert from "node:assert/strict";
import {
  existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";

const project = resolve(import.meta.dir, "..");
mkdirSync(join(project, "out"), { recursive: true });
const home = mkdtempSync(join(project, "out", "install test-"));
const cwd = join(home, "unrelated");
const bin = join(home, ".local/bin");
const command = join(bin, "mcai");
const setup = join(project, "install.sh");
const env = { ...process.env, HOME: home, PATH: bin + ":" + process.env.PATH };

function run(args: string[], fail = false) {
  const result = Bun.spawnSync(args, { cwd, env });
  const stdout = result.stdout.toString().trim();
  const stderr = result.stderr.toString().trim();
  assert.equal(result.success, !fail, `${args.join(" ")}\n${stdout}\n${stderr}`);
  return fail ? stderr : stdout;
}

try {
  for (const dir of [bin, cwd, join(home, ".claude"), join(home, ".agents/skills")]) {
    mkdirSync(dir, { recursive: true });
  }
  symlinkSync(join(home, ".agents/skills"), join(home, ".claude/skills"));
  symlinkSync(join(home, "missing/minecraft-ai/src/cli.ts"), command);
  run([setup]);
  const source = run([command, "source"]);
  const server = run([command, "source", "MinecraftServer"]);
  assert.equal(server, join(source, "net/minecraft/server/MinecraftServer.java"));
  assert.match(readFileSync(server, "utf8"), /class MinecraftServer/);
  assert.equal(run([command, "source", "net.minecraft.server.MinecraftServer"]), server);
  assert.match(run([command, "source", "UnknownClassXYZ"], true), /No server class/);
  assert.doesNotMatch(run([setup]), /Downloading/);
  assert.equal(run([command, "source"]), source);
  assert.equal(readdirSync(join(home, ".mcai/releases")).length, 1);

  const skill = "skills/minecraft-ai/SKILL.md";
  for (const dir of [".agents", ".claude", ".gemini/config"]) {
    assert.equal(readFileSync(join(home, dir, skill), "utf8"), readFileSync(join(project, skill), "utf8"));
  }
  assert(!existsSync(join(home, ".gemini/antigravity-cli/skills")));
  run([command, "init", "."]);
  run([command, "build", "build.ts"]);
  assert(existsSync(join(cwd, "out/build.litematic")));
  const help = run([command, "experiment", "--help"]);
  const java = help.match(/import java[^]*?\n}/)?.[0];
  assert(java);
  writeFileSync(join(cwd, "Trial.java"), java);
  assert.match(run([command, "experiment", "Trial.java", "--build", "out/build.litematic"]), /minecraft:stone_bricks/);

  writeFileSync(join(cwd, "build.ts"), "existing build");
  assert.match(run([command, "init", "."], true), /already exists/);
  assert.equal(readFileSync(join(cwd, "build.ts"), "utf8"), "existing build");
  const local = join(home, ".agents", skill);
  writeFileSync(local, "personal skill");
  assert.match(run([setup], true), /Refusing to overwrite/);
  assert.equal(readFileSync(local, "utf8"), "personal skill");
  console.log("Installation checks passed");
} finally {
  rmSync(home, { recursive: true, force: true });
}
