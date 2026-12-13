import { createHash } from "node:crypto";
import {
  copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync,
  readlinkSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { CACHE } from "../src/mojang";

const home = homedir();
const project = resolve(import.meta.dir, "..");
const launcher = join(CACHE, "bin/mcai");
const skill = "skills/minecraft-ai/SKILL.md";

function run(cmd: string[], cwd: string, env = process.env) {
  const result = Bun.spawnSync(cmd, { cwd, env, stdout: "inherit", stderr: "inherit" });
  if (!result.success) throw new Error(`${basename(cmd[0])} ${cmd[1]} failed`);
}

function java25(bin: string): boolean {
  return ["java", "javac"].every(tool => {
    const path = join(bin, tool);
    if (!existsSync(path)) return false;
    const result = Bun.spawnSync([path, "-version"]);
    return result.success && /(?:version "|javac )25[."]/.test(result.stdout.toString() + result.stderr.toString());
  });
}

async function javaBin(): Promise<string> {
  const jdk = join(CACHE, "jdk-25");
  const suffix = process.platform === "darwin" ? "Contents/Home/bin" : "bin";
  const local = join(jdk, suffix);
  const system = Bun.which("javac");
  const available = [process.env.JAVA_HOME && join(process.env.JAVA_HOME, "bin"), system && dirname(system), local]
    .find(path => path && java25(path));
  if (available) return resolve(available);

  const os = process.platform === "darwin" ? "mac" : process.platform;
  const arch = process.arch === "arm64" ? "aarch64" : process.arch;
  console.log("Downloading Temurin JDK 25...");
  const response = await fetch(`https://api.adoptium.net/v3/assets/latest/25/hotspot?architecture=${arch}&image_type=jdk&os=${os}`);
  if (!response.ok) throw new Error(`JDK lookup failed (HTTP ${response.status}). Install JDK 25 and retry.`);
  const releases = await response.json() as { binary: { package: { link: string, checksum: string } } }[];
  const pkg = releases[0]?.binary.package;
  if (!pkg) throw new Error("Install JDK 25 for this platform and retry.");
  const archive = await fetch(pkg.link);
  if (!archive.ok) throw new Error(`JDK download failed (HTTP ${archive.status})`);
  const bytes = new Uint8Array(await archive.arrayBuffer());
  if (createHash("sha256").update(bytes).digest("hex") !== pkg.checksum) throw new Error("JDK checksum mismatch");
  const temp = mkdtempSync(join(CACHE, ".jdk-"));
  try {
    writeFileSync(join(temp, "jdk.tar.gz"), bytes);
    mkdirSync(join(temp, "jdk"));
    run(["tar", "-xzf", "jdk.tar.gz", "-C", "jdk", "--strip-components=1"], temp);
    if (!java25(join(temp, "jdk", suffix))) throw new Error("Downloaded JDK did not pass its version check");
    renameSync(join(temp, "jdk"), jdk);
    return local;
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

function installApp(): string {
  const files = [
    "package.json", "bun.lock", "LICENSE", skill, "experiments/runner.ts", "experiments/TestWorld.java",
    ...readdirSync(join(project, "src")).filter(name => name.endsWith(".ts")).map(name => "src/" + name),
  ].sort();
  const hash = createHash("sha256");
  for (const file of files) hash.update(file).update(readFileSync(join(project, file)));
  const app = join(CACHE, "releases", hash.digest("hex").slice(0, 16));
  if (existsSync(app)) return app;
  mkdirSync(dirname(app), { recursive: true });
  const temp = mkdtempSync(join(dirname(app), ".install-"));
  try {
    for (const file of files) {
      mkdirSync(dirname(join(temp, file)), { recursive: true });
      copyFileSync(join(project, file), join(temp, file));
    }
    run([process.execPath, "install", "--frozen-lockfile", "--production", "--ignore-scripts"], temp);
    renameSync(temp, app);
    return app;
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

function shellQuote(value: string): string {
  return "'" + value.replaceAll("'", "'\\''") + "'";
}

function checkCLI(path: string) {
  const entry = lstatSync(path, { throwIfNoEntry: false });
  if (entry) {
    if (!entry.isSymbolicLink()) throw new Error(`Refusing to overwrite ${path}`);
    const previous = readlinkSync(path);
    if (previous === launcher) return;
    const staleCLI = path.endsWith("/bin/mcai") && !existsSync(path) && previous.endsWith("/minecraft-ai/src/cli.ts");
    if (!staleCLI) throw new Error(`Refusing to replace ${path} -> ${previous}`);
  }
}

function skillTargets(): string[] {
  const roots = new Set<string>();
  const legacy = ".gemini/antigravity-cli";
  const migrating = existsSync(join(home, legacy, "skills")) && !existsSync(join(home, ".gemini/config/.migrated"));
  for (const folder of [".agents", ".claude", migrating ? legacy : ".gemini/config"]) {
    const dir = join(home, folder, dirname(skill));
    mkdirSync(dir, { recursive: true });
    roots.add(realpathSync(dir));
  }
  const files = [...roots].map(dir => join(dir, "SKILL.md"));
  const releases = join(CACHE, "releases");
  for (const file of files) {
    if (!lstatSync(file, { throwIfNoEntry: false })) continue;
    const content = readFileSync(file);
    const managed = readdirSync(releases).some(name => {
      const previous = join(releases, name, skill);
      return existsSync(previous) && readFileSync(previous).equals(content);
    });
    if (!managed) throw new Error(`Refusing to overwrite ${file}`);
  }
  return files;
}

async function install() {
  const bins = [join(home, ".local/bin"), join(home, ".bun/bin")];
  const path = process.env.PATH?.split(":") ?? [];
  const bin = bins.find(dir => path.includes(dir)) ?? bins[0];
  const command = join(bin, "mcai");
  checkCLI(command);
  if (existsSync(launcher) && !readFileSync(launcher, "utf8").startsWith("#!/bin/sh\nexport PATH=")) {
    throw new Error(`Refusing to overwrite ${launcher}`);
  }
  mkdirSync(dirname(launcher), { recursive: true });
  const java = await javaBin();
  const app = installApp();
  const cli = join(app, "src/cli.ts");
  const targets = skillTargets();
  run([process.execPath, cli, "source"], app, { ...process.env, PATH: java + ":" + process.env.PATH });

  const wrapper = `#!/bin/sh
export PATH=${shellQuote(java)}:"$PATH"
exec ${shellQuote(process.execPath)} ${shellQuote(cli)} "$@"
`;
  const temp = launcher + `.${process.pid}.tmp`;
  writeFileSync(temp, wrapper, { mode: 0o755, flag: "wx" });
  renameSync(temp, launcher);
  mkdirSync(bin, { recursive: true });
  if (!existsSync(command)) {
    const link = command + `.${process.pid}.tmp`;
    symlinkSync(launcher, link);
    renameSync(link, command);
  }
  console.log(`Installed ${command}`);
  if (!path.includes(bin)) console.log(`To run mcai by name, add ${bin} to PATH.`);

  for (const file of targets) {
    const temp = file + `.${process.pid}.tmp`;
    copyFileSync(join(app, skill), temp);
    renameSync(temp, file);
    console.log(`Registered ${file}`);
  }
  console.log("Open a fresh Codex, Claude Code or Antigravity session and ask for a Minecraft build.");
}

try {
  await install();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
