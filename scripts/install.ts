import { createHash } from "node:crypto";
import {
  copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync,
  readlinkSync, renameSync, rmSync, symlinkSync, writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { CACHE } from "../src/mojang";
import { checked, installation, settings, version } from "../src/update";
import { chooseTools, parseTools, skillPath, type Tool } from "./integrations";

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

function skillChanges(tools: Tool[], previous: Tool[], app: string) {
  const selected = new Set(tools.map(skillPath));
  const files = new Set([...selected, ...previous.map(skillPath)]);
  const releases = join(CACHE, "releases");
  const changes = new Map<string, string | null>();
  for (const file of files) {
    if (lstatSync(file, { throwIfNoEntry: false })) {
      const content = readFileSync(file);
      const managed = readdirSync(releases).some(name => {
        const original = join(releases, name, skill);
        return existsSync(original) && readFileSync(original).equals(content);
      });
      if (!managed) {
        if (selected.has(file)) throw new Error(`Refusing to overwrite ${file}`);
        continue;
      }
    }
    changes.set(file, selected.has(file) ? readFileSync(join(app, skill), "utf8") : null);
  }
  return changes;
}

function activate(changes: Map<string, string | null>, command: string) {
  const backups: [string, string | undefined][] = [];
  try {
    for (const [file, content] of changes) {
      mkdirSync(dirname(file), { recursive: true });
      const next = file + `.${process.pid}.tmp`;
      const backup = file + `.${process.pid}.bak`;
      const existing = lstatSync(file, { throwIfNoEntry: false });
      if (content === null && !existing) continue;
      if (content !== null) {
        if (file === command) symlinkSync(launcher, next);
        else writeFileSync(next, content, { mode: file === launcher ? 0o755 : 0o644, flag: "wx" });
      }
      if (existing?.isSymbolicLink()) symlinkSync(readlinkSync(file), backup);
      else if (existing) copyFileSync(file, backup);
      backups.push([file, existing ? backup : undefined]);
      if (content !== null) renameSync(next, file);
      else rmSync(file);
    }
  } catch (error) {
    for (const [file, backup] of backups.reverse()) {
      if (backup) renameSync(backup, file);
      else rmSync(file, { force: true });
    }
    throw error;
  }
  for (const [, backup] of backups) if (backup) rmSync(backup);
}

async function install() {
  const config = installation();
  const previous = config && parseTools(config.tools);
  const tools = chooseTools(previous);
  const bins = [join(home, ".local/bin"), join(home, ".bun/bin")];
  const path = process.env.PATH?.split(":") ?? [];
  const bin = config ? dirname(config.command) : bins.find(dir => path.includes(dir)) ?? bins[0];
  if (!bins.includes(bin)) throw new Error("Invalid installation path");
  const command = join(bin, "mcai");
  checkCLI(command);
  if (existsSync(launcher) && !readFileSync(launcher, "utf8").startsWith("#!/bin/sh\nexport PATH=")) {
    throw new Error(`Refusing to overwrite ${launcher}`);
  }
  mkdirSync(dirname(launcher), { recursive: true });
  const java = await javaBin();
  const app = installApp();
  const cli = join(app, "src/cli.ts");
  const changes = skillChanges(tools, previous ?? [], app);
  const env = { ...process.env, PATH: java + ":" + process.env.PATH, MCAI_AUTO_UPDATE: "0" };
  run([process.execPath, cli, "source"], app, env);

  const wrapper = `#!/bin/sh
export PATH=${shellQuote(java)}:"$PATH"
exec ${shellQuote(process.execPath)} ${shellQuote(cli)} "$@"
`;
  const selection = tools.join(",") || "none";
  changes.set(settings, JSON.stringify({ tools: selection, command }) + "\n");
  changes.set(checked, "");
  if (!existsSync(command)) changes.set(command, launcher);
  changes.set(launcher, wrapper);
  activate(changes, command);
  console.log(`Installed mcai ${version} at ${command}`);
  if (!path.includes(bin)) console.log(`To run mcai by name, add ${bin} to PATH.`);
  if (tools.length) console.log(`Open a fresh session to use the Minecraft skill (${selection}).`);
}

try {
  await install();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
