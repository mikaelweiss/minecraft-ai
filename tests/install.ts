import assert from "node:assert/strict";
import {
  cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, utimesSync, writeFileSync,
} from "node:fs";
import { createHash } from "node:crypto";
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
  run([setup, "--tools", "all"]);
  assert.equal(run([command, "--version"]), "mcai " + JSON.parse(readFileSync(join(project, "package.json"), "utf8")).version);
  const source = run([command, "source"]);
  const server = run([command, "source", "MinecraftServer"]);
  assert.equal(server, join(source, "net/minecraft/server/MinecraftServer.java"));
  assert.match(readFileSync(server, "utf8"), /class MinecraftServer/);
  assert.equal(run([command, "source", "net.minecraft.server.MinecraftServer"]), server);
  assert.match(run([command, "source", "UnknownClassXYZ"], true), /No server class/);
  assert.doesNotMatch(run([setup, "--tools", "all"]), /Downloading/);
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

  run([setup, "--tools", "none"]);
  assert(!existsSync(join(home, ".agents", skill)));
  assert(!existsSync(join(home, ".gemini/config", skill)));
  run([setup, "--tools", "codex"]);
  assert(!existsSync(join(home, ".gemini/config", skill)));

  const cache = join(home, ".mcai");
  const releases = join(cache, "releases");
  const installed = join(releases, readdirSync(releases)[0], "src/cli.ts");
  const newer = join(home, "upgrade");
  for (const item of ["LICENSE", "package.json", "bun.lock", "scripts", "skills", "src", "experiments/runner.ts", "experiments/TestWorld.java"]) {
    cpSync(join(project, item), join(newer, item), { recursive: true });
  }
  const pkg = JSON.parse(readFileSync(join(newer, "package.json"), "utf8"));
  const target = (Number(pkg.version.split(".")[0]) + 1) + ".0.0";
  writeFileSync(join(newer, "package.json"), JSON.stringify({ ...pkg, version: target }));
  writeFileSync(join(newer, skill), "Updated skill");
  const archive = join(home, "upgrade.tar.gz");
  run(["tar", "-czf", archive, "-C", newer, "."]);
  const digest = "sha256:" + createHash("sha256").update(readFileSync(archive)).digest("hex");
  const mock = join(home, "github.ts");
  function release(checksum: string) {
    const metadata = { tag_name: "v" + target, assets: [{ name: "mcai.tar.gz", digest: checksum }] };
    writeFileSync(mock, `
      globalThis.fetch = async url => url.endsWith("/releases/latest")
        ? Response.json(${JSON.stringify(metadata)})
        : new Response(Bun.file(${JSON.stringify(archive)}));
    `);
  }
  const cli = [process.execPath, "--preload", mock, installed];
  release("sha256:invalid");
  assert.match(run([...cli, "update"], true), /checksum mismatch/);
  const old = run([command, "--version"]);
  release(digest);
  run([...cli, "api"]);
  assert.equal(run([command, "--version"]), old);
  utimesSync(join(cache, "last-check"), 0, 0);
  run([...cli, "api"]);
  assert.equal(run([command, "--version"]), "mcai " + target);
  assert.equal(readFileSync(join(home, ".agents", skill), "utf8"), "Updated skill");
  assert(!existsSync(join(home, ".gemini/config", skill)));
  assert.equal(JSON.parse(readFileSync(join(cache, "installation.json"), "utf8")).tools, "codex");

  writeFileSync(join(cwd, "build.ts"), "existing build");
  assert.match(run([command, "init", "."], true), /already exists/);
  assert.equal(readFileSync(join(cwd, "build.ts"), "utf8"), "existing build");
  const local = join(home, ".agents", skill);
  writeFileSync(local, "personal skill");
  assert.match(run([setup, "--tools", "all"], true), /Refusing to overwrite/);
  assert.equal(readFileSync(local, "utf8"), "personal skill");
  console.log("Installation checks passed");
} finally {
  rmSync(home, { recursive: true, force: true });
}
