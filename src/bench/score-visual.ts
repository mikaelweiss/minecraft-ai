import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { lintGrid } from "../linter";
import { loadBuild } from "../loader";
import { renderBuildSheet } from "../renderer";
import { NO_ARTIFACT_ERROR, findArmArtifact, gridSize, uniqueBlockCount } from "./artifact";
import type { ArmResult, BenchOptions, VisualScore } from "./types";

function failedScore(artifactFound: string | null, error: string): VisualScore {
  return {
    artifactFound,
    blockCount: 0,
    uniqueBlocks: 0,
    entityCount: 0,
    size: [0, 0, 0],
    lintErrors: 0,
    lintWarnings: 0,
    exteriorRenderPath: null,
    cutawayRenderPath: null,
    error,
  };
}

export async function scoreVisualArm(res: ArmResult, opts: BenchOptions, label: string): Promise<VisualScore> {
  const artifact = findArmArtifact(res.workDir, res.arm);
  if (!artifact) return failedScore(null, NO_ARTIFACT_ERROR);

  try {
    const loaded = await loadBuild(artifact);
    const [sx, sy, sz] = gridSize(loaded.grid);
    const arm = res.arm.toUpperCase();

    const extPath = join(res.workDir, "scored_exterior.png");
    const extRendered = renderBuildSheet(loaded.grid, {
      annotated: true,
      title: `${label}: ${arm} (${loaded.grid.size} BLK)`,
      lint: loaded.lint,
      assetsDir: opts.assetsDir,
    });
    writeFileSync(extPath, extRendered.sheetPng);

    // Cut at 40% height so furnished ground-floor rooms are visible
    const minY = loaded.grid.bounds()?.minY ?? 0;
    const cutY = minY + Math.max(3, Math.min(sy - 2, Math.floor(sy * 0.4)));
    const cutGrid = loaded.grid.filter({ maxY: cutY });
    const cutPath = join(res.workDir, "scored_cutaway.png");
    const cutRendered = renderBuildSheet(cutGrid, {
      annotated: true,
      title: `${label} CUTAWAY (Y<=${cutY}): ${arm}`,
      lint: lintGrid(cutGrid),
      assetsDir: opts.assetsDir,
    });
    writeFileSync(cutPath, cutRendered.sheetPng);

    return {
      artifactFound: artifact,
      blockCount: loaded.grid.size,
      uniqueBlocks: uniqueBlockCount(loaded.grid),
      entityCount: loaded.grid.entities.length,
      size: [sx, sy, sz],
      lintErrors: loaded.lint.errorCount,
      lintWarnings: loaded.lint.warningCount,
      exteriorRenderPath: extPath,
      cutawayRenderPath: cutPath,
    };
  } catch (err) {
    return failedScore(artifact, (err as Error).message);
  }
}
