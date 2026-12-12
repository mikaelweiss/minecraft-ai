import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { resolveAssetsDir } from "../mcmodels";
import { ensureFabricCarpet, resolveServerJar, simStart, simStop } from "../sim";
import { formatReportMarkdown } from "./report";
import { runSingleArm } from "./run-arm";
import { scorePistonDoorArm } from "./score-piston-door";
import { scoreSugarcaneArm } from "./score-sugarcane";
import { scoreVisualArm } from "./score-visual";
import type { ArmId, ArmResult, BenchOptions, TaskId } from "./types";

export { parseStreamTranscript } from "./transcript";
export * from "./types";

export function parseDurationSeconds(raw: string): number {
  const m = raw.trim().match(/^(\d+(?:\.\d+)?)(s|m|h)?$/i);
  if (!m) throw new Error(`Invalid duration "${raw}" (use e.g. 15m or 900s)`);
  const val = Number(m[1]);
  const unit = (m[2] ?? "s").toLowerCase();
  if (unit === "h") return Math.round(val * 3600);
  if (unit === "m") return Math.round(val * 60);
  return Math.round(val);
}

export async function runBenchmark(opts: BenchOptions): Promise<ArmResult[]> {
  const outDir = resolve(opts.outDir);
  mkdirSync(outDir, { recursive: true });
  const jarPath = resolveServerJar(opts.jar);
  resolveAssetsDir(opts.assetsDir);
  // Download Fabric + Carpet once so parallel arms don't race on the cache
  await ensureFabricCarpet();

  const jobs: { task: TaskId; arm: ArmId }[] = opts.tasks.flatMap((task) => opts.arms.map((arm) => ({ task, arm })));
  console.log(`Launching ${jobs.length} arm(s) in parallel (${opts.runner} ${opts.model}, cutoff ${opts.timeoutSec}s)...`);
  const results = await Promise.all(jobs.map((j, slot) => runSingleArm(j.task, j.arm, slot, opts, jarPath)));

  // Live scoring runs sequentially on one fresh server so arms never share world state
  const sugarArms = results.filter((r) => r.task === "sugarcane");
  const doorArms = results.filter((r) => r.task === "piston-door");
  if (sugarArms.length > 0 || doorArms.length > 0) {
    const scoreSimDir = join(outDir, "_scorer_server");
    console.log(
      `\nScoring ${sugarArms.length + doorArms.length} live physics build(s) on fresh Minecraft 26.4 Fabric+Carpet server...`,
    );
    await simStart({ dir: scoreSimDir, jar: jarPath, port: 25690, rconPort: 25790, password: "mcai", carpet: true });
    try {
      for (const r of sugarArms) {
        console.log(`  Scoring sugarcane/${r.arm}...`);
        r.sugarcane = await scoreSugarcaneArm(r, scoreSimDir, opts);
        console.log(
          `    -> harvested=+${r.sugarcane.harvestedTotal}, eff=${r.sugarcane.efficiencyPct}%, 16x16x16=${r.sugarcane.fits16x16x16} (${r.sugarcane.size.join("x")})`,
        );
      }
      for (const r of doorArms) {
        console.log(`  Scoring piston-door/${r.arm}...`);
        r.pistonDoor = await scorePistonDoorArm(r, scoreSimDir, opts);
        console.log(
          `    -> 2x2Toggled=${r.pistonDoor.door2x2Toggled}, roundTrip=${r.pistonDoor.cleanRoundTrip}, changed=${r.pistonDoor.blocksChanged}, lever=${r.pistonDoor.leverFound}`,
        );
      }
    } finally {
      await simStop(scoreSimDir).catch(() => {});
    }
  }

  for (const key of ["castle", "windmill"] as const) {
    for (const r of results.filter((x) => x.task === key)) {
      console.log(`  Scoring ${key}/${r.arm}...`);
      const score = await scoreVisualArm(r, opts, key.toUpperCase());
      r[key] = score;
      console.log(`    -> blocks=${score.blockCount}, unique=${score.uniqueBlocks}, lintErr=${score.lintErrors}`);
    }
  }

  const reportMd = formatReportMarkdown(results, opts);
  const reportMdPath = join(outDir, "report.md");
  writeFileSync(reportMdPath, reportMd);
  writeFileSync(join(outDir, "report.json"), JSON.stringify({ options: opts, results }, null, 2) + "\n");

  console.log("\n" + reportMd);
  console.log(`Saved report: ${reportMdPath}`);
  return results;
}
