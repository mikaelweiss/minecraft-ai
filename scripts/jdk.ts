import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { CACHE } from "../src/mojang";

function java25(bin: string): boolean {
  return ["java", "javac"].every(tool => {
    const path = join(bin, tool);
    if (!existsSync(path)) return false;
    const result = Bun.spawnSync([path, "-version"]);
    return result.success && /(?:version "|javac )25[."]/.test(result.stdout.toString() + result.stderr.toString());
  });
}

export async function javaBin(): Promise<string> {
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
    if (!Bun.spawnSync(["tar", "-xzf", "jdk.tar.gz", "-C", "jdk", "--strip-components=1"], { cwd: temp }).success) throw new Error("JDK extraction failed");
    if (!java25(join(temp, "jdk", suffix))) throw new Error("Downloaded JDK did not pass its version check");
    renameSync(join(temp, "jdk"), jdk);
    return local;
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}
