import { createHash } from "node:crypto";
import { cpSync, lstatSync, rmSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { basename, delimiter, join, resolve } from "node:path";
import { unzipSync } from "fflate";
import { MINECRAFT_VERSION, ensureServerJar } from "../src/mojang";

export interface RunExperimentOptions {
  quiet?: boolean;
  props?: string[];
  cleanup?: boolean;
  after?: (cwd: string) => void;
}

export async function runExperiment(
  group: string,
  main: string,
  args: string[],
  prepare?: (cwd: string) => void,
  snapshot?: string,
  options?: RunExperimentOptions,
): Promise<{ cwd: string; maxRSS: number }> {
  const quiet = options?.quiet === true;
  const root = resolve(process.env.MCAI_RUN_DIR ?? resolve(import.meta.dir, "../out"), group);
  const cache = resolve(root, "../benchmark");
  const libs = join(cache, "jars");
  mkdirSync(libs, { recursive: true });
  mkdirSync(root, { recursive: true });
  const jar = await ensureServerJar();

  const cwd = mkdtempSync(join(root, "run-"));
  const jars = unzipSync(readFileSync(jar), {
    filter: ({ name }) => /^META-INF\/(versions|libraries)\/.+\.jar$/.test(name),
  });
  const paths = Object.values(jars).map(bytes => {
    const path = join(libs, createHash("sha256").update(bytes).digest("hex") + ".jar");
    if (!existsSync(path)) writeFileSync(path, bytes);
    return path;
  });

  function run(cmd: string[]) {
    const result = Bun.spawnSync(cmd, {
      cwd,
      // Without this, Bun looks for java on the PATH mcai started with, not the one with JDK 25 on it.
      env: process.env,
      stdout: quiet ? "pipe" : "inherit",
      stderr: quiet ? "pipe" : "inherit",
    });
    if (!result.success) {
      const detail = quiet
        ? [result.stderr?.toString("utf8").trim(), result.stdout?.toString("utf8").trim()].filter(Boolean).join("\n")
        : "";
      throw new Error(detail ? `${cmd[0]} exited with status ${result.exitCode}\n${detail}` : `${cmd[0]} exited with status ${result.exitCode}`);
    }
    return result.resourceUsage;
  }

  if (!quiet) console.log(`Experiment directory: ${cwd}`);
  const cp = [cwd, ...paths].join(delimiter);
  const props: string[] = [];
  const target = join(cwd, "worlds/test");
  let maxRSS = 0;
  try {
    prepare?.(cwd);
    run(["javac", "-proc:none", "-cp", cp, "-d", cwd, "-sourcepath", import.meta.dir, join(import.meta.dir, "TestWorld.java"), main]);
    if (snapshot) {
      const meta = JSON.parse(readFileSync(join(snapshot, "mcai.json"), "utf8"));
      if (meta.version !== MINECRAFT_VERSION || !existsSync(join(snapshot, "level.dat"))) throw new Error("Expected a matching Minecraft AI world snapshot");
      const values = [...meta.min, ...meta.size];
      if (values.length !== 6 || !values.every(Number.isSafeInteger) || meta.size.some((n: number) => n < 1 || n > 256))
        throw new Error("Invalid snapshot bounds");
      for (const [i, key] of ["x", "y", "z", "width", "height", "depth"].entries()) props.push(`-Dmcai.${key}=${values[i]}`);
      props.push(`-Dmcai.dimension=${meta.dimension}`);
      cpSync(snapshot, target, { recursive: true, filter: file => {
        if (lstatSync(file).isSymbolicLink()) throw new Error("Snapshot must not contain links");
        return true;
      } });
    }
    if (options?.props?.length) props.push(...options.props);
    const usage = run(["java", ...props, "-Xms512m", "-Xmx2g", "-cp", cp, basename(main, ".java"), ...args]);
    maxRSS = usage.maxRSS;
    if (!quiet) console.log(`Peak JVM memory: ${(usage.maxRSS / 1024 ** 2).toFixed(1)} MiB`);
    options?.after?.(cwd);
  } finally {
    if (snapshot) rmSync(target, { recursive: true, force: true });
    if (options?.cleanup) rmSync(cwd, { recursive: true, force: true });
  }
  if (!quiet && existsSync(join(cwd, "results.csv"))) console.log(`Results: ${join(cwd, "results.csv")}`);
  return { cwd, maxRSS };
}
