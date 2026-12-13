import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, delimiter, join, resolve } from "node:path";
import { unzipSync } from "fflate";
import { downloadJar, MINECRAFT_VERSION } from "../src/mojang";

export async function runExperiment(group: string, main: string, args: string[], prepare?: (cwd: string) => void) {
  const root = resolve(import.meta.dir, "../out", group);
  const cache = resolve(import.meta.dir, "../out/benchmark");
  const bundled = join(cache, `server-${MINECRAFT_VERSION}.jar`);
  const libs = join(cache, "jars");
  mkdirSync(libs, { recursive: true });
  mkdirSync(root, { recursive: true });
  const jar = process.env.MINECRAFT_SERVER_JAR ?? [
    bundled,
    join(homedir(), ".mcai", `server-${MINECRAFT_VERSION}.jar`),
    join(homedir(), ".gradle/caches/fabric-loom", MINECRAFT_VERSION, "minecraft-server.jar"),
  ].find(existsSync);
  if (!jar) writeFileSync(bundled, await downloadJar("server"));

  const cwd = mkdtempSync(join(root, "run-"));
  const jars = unzipSync(readFileSync(jar ?? bundled), {
    filter: ({ name }) => /^META-INF\/(versions|libraries)\/.+\.jar$/.test(name),
  });
  const paths = Object.values(jars).map(bytes => {
    const path = join(libs, createHash("sha256").update(bytes).digest("hex") + ".jar");
    if (!existsSync(path)) writeFileSync(path, bytes);
    return path;
  });

  function run(cmd: string[]) {
    const result = Bun.spawnSync(cmd, { cwd, stdout: "inherit", stderr: "inherit" });
    if (!result.success) process.exit(result.exitCode || 1);
    return result.resourceUsage;
  }

  console.log(`Experiment directory: ${cwd}`);
  prepare?.(cwd);
  const cp = [cwd, ...paths].join(delimiter);
  run(["javac", "-proc:none", "-cp", cp, "-d", cwd, join(import.meta.dir, "TestWorld.java"), main]);
  const usage = run(["java", "-Xms512m", "-Xmx2g", "-cp", cp, basename(main, ".java"), ...args]);
  console.log(`Peak JVM memory: ${(usage.maxRSS / 1024 ** 2).toFixed(1)} MiB`);
  if (existsSync(join(cwd, "results.csv"))) console.log(`Results: ${join(cwd, "results.csv")}`);
}
