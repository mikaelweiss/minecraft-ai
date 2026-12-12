import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadBuild } from "../loader";
import { renderBuildSheet } from "../renderer";
import { simBot, simItems, simPlace, simRcon, simScan, simStatus } from "../sim";
import { NO_ARTIFACT_ERROR, findArmArtifact, gridSize, uniqueBlockCount } from "./artifact";
import type { ArmResult, BenchOptions, SugarcaneScore } from "./types";

function failedScore(artifactFound: string | null, error: string): SugarcaneScore {
  return {
    artifactFound,
    blockCount: 0,
    uniqueBlocks: 0,
    entityCount: 0,
    size: [0, 0, 0],
    fits16x16x16: false,
    lintErrors: 0,
    lintWarnings: 0,
    harvestedTotal: 0,
    initialStored: 0,
    inContainers: 0,
    inEntities: 0,
    looseInside: 0,
    looseOutside: 0,
    efficiencyPct: 0,
    renderPath: null,
    error,
  };
}

export async function scoreSugarcaneArm(
  res: ArmResult,
  scoreSimDir: string,
  opts: BenchOptions,
): Promise<SugarcaneScore> {
  const artifact = findArmArtifact(res.workDir, res.arm);
  if (!artifact) return failedScore(null, NO_ARTIFACT_ERROR);

  try {
    const loaded = await loadBuild(artifact);
    const [sx, sy, sz] = gridSize(loaded.grid);
    const fits = sx <= 16 && sy <= 16 && sz <= 16;

    // Clear the scoring volume so earlier arms never contaminate this one
    await simRcon(
      [
        "forceload add 32 0 79 47",
        "gamerule random_tick_speed 3",
        "gamerule advance_time true",
        "fill 42 -60 10 69 40 37 minecraft:air",
        "fill 42 41 10 69 140 37 minecraft:air",
        "fill 42 141 10 69 240 37 minecraft:air",
        "fill 42 241 10 69 319 37 minecraft:air",
      ],
      scoreSimDir,
    );

    await simPlace(artifact, { at: [48, -60, 16], clearPad: 4, dir: scoreSimDir });

    // Arms that write schematics put entities in a separate file
    const entFile = join(res.workDir, "entities.mcfunction");
    if (existsSync(entFile)) {
      const lines = readFileSync(entFile, "utf8")
        .split("\n")
        .map((l) => l.trim())
        .filter((l) => l && !l.startsWith("#"));
      if (lines.length > 0) {
        await simRcon(
          lines.map((l) => `execute positioned 48 -60 16 run ${l}`),
          scoreSimDir,
        );
      }
    }

    // Random ticks only happen within 128 blocks of a player
    await simBot("spawn", { name: "mcai_bot", at: [56.5, -36, 24.5], gamemode: "creative", dir: scoreSimDir });

    // Let placement quirks drain before measuring sustained growth
    await simRcon(["tick step 40", "kill @e[type=item]"], scoreSimDir);
    await Bun.sleep(400);
    const auditBox = {
      at: [48, -60, 16],
      size: [sx, Math.min(375, sy), sz],
      pad: 4,
      dir: scoreSimDir,
    } satisfies Parameters<typeof simItems>[0];
    const beforeAudit = await simItems(auditBox);
    const initialStored = (beforeAudit.inContainers.sugar_cane ?? 0) + (beforeAudit.inEntities.sugar_cane ?? 0);

    const rts = opts.randomTickSpeed ?? 300;
    const sprintTicks = opts.sprintTicks ?? 6000;
    await simRcon(
      [
        "forceload add 32 0 79 47",
        "kill @e[type=item]",
        `gamerule random_tick_speed ${rts}`,
        `tick sprint ${sprintTicks}`,
      ],
      scoreSimDir,
    );

    const sprintDeadline = Date.now() + 120000;
    while (Date.now() < sprintDeadline) {
      await Bun.sleep(600);
      const st = await simStatus(scoreSimDir);
      if (st.tick && !st.tick.toLowerCase().includes("sprinting")) break;
    }

    await simRcon(["tick sprint stop", "gamerule random_tick_speed 3"], scoreSimDir);
    await Bun.sleep(600);

    const audit = await simItems(auditBox);
    const inContainers = audit.inContainers.sugar_cane ?? 0;
    const inEntities = audit.inEntities.sugar_cane ?? 0;
    const harvestedTotal = Math.max(0, inContainers + inEntities - initialStored);
    const looseCane = (stacks: typeof audit.looseInside) =>
      stacks.filter((x) => x.item === "sugar_cane").reduce((s, x) => s + x.count, 0);
    const looseInside = looseCane(audit.looseInside);
    const looseOutside = looseCane(audit.looseOutside);
    const grandTotal = harvestedTotal + looseInside + looseOutside;
    const efficiencyPct = grandTotal > 0 ? Number(((harvestedTotal / grandTotal) * 100).toFixed(1)) : 0;

    const liveScan = await simScan({
      at: [48, -60, 16],
      size: [Math.min(32, sx), Math.min(32, sy), Math.min(32, sz)],
      dir: scoreSimDir,
    });
    const renderPath = join(res.workDir, "scored_live.png");
    const rendered = renderBuildSheet(liveScan.grid, {
      annotated: true,
      title: `SUGARCANE: ${res.arm.toUpperCase()} (+${harvestedTotal} CANE)`,
      lint: loaded.lint,
      assetsDir: opts.assetsDir,
    });
    writeFileSync(renderPath, rendered.sheetPng);

    return {
      artifactFound: artifact,
      blockCount: loaded.grid.size,
      uniqueBlocks: uniqueBlockCount(loaded.grid),
      entityCount: loaded.grid.entities.length,
      size: [sx, sy, sz],
      fits16x16x16: fits,
      lintErrors: loaded.lint.errorCount,
      lintWarnings: loaded.lint.warningCount,
      harvestedTotal,
      initialStored,
      inContainers,
      inEntities,
      looseInside,
      looseOutside,
      efficiencyPct,
      renderPath,
    };
  } catch (err) {
    return failedScore(artifact, (err as Error).message);
  }
}
