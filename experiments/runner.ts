import { createHash } from "node:crypto";
import { cpSync, lstatSync, rmSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { basename, delimiter, join, resolve } from "node:path";
import { unzipSync } from "fflate";
import { MINECRAFT_VERSION, ensureServerJar } from "../src/mojang";

export async function runExperiment(group: string, main: string, args: string[], prepare?: (cwd: string) => void, snapshot?: string) {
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
    const result = Bun.spawnSync(cmd, { cwd, stdout: "inherit", stderr: "inherit" });
    if (!result.success) throw new Error(`${cmd[0]} exited with status ${result.exitCode}`);
    return result.resourceUsage;
  }

  console.log(`Experiment directory: ${cwd}`);
  prepare?.(cwd);
  const cp = [cwd, ...paths].join(delimiter);
  run(["javac", "-proc:none", "-cp", cp, "-d", cwd, join(import.meta.dir, "TestWorld.java"), main]);
  const props: string[] = [];
  const target = join(cwd, "worlds/test");
  try {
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
    const usage = run(["java", ...props, "-Xms512m", "-Xmx2g", "-cp", cp, basename(main, ".java"), ...args]);
    console.log(`Peak JVM memory: ${(usage.maxRSS / 1024 ** 2).toFixed(1)} MiB`);
  } finally {
    if (snapshot) rmSync(target, { recursive: true, force: true });
  }
  if (existsSync(join(cwd, "results.csv"))) console.log(`Results: ${join(cwd, "results.csv")}`);
}
