import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadBuild } from "../loader";
import { renderBuildSheet } from "../renderer";
import { diffGrids, simPlace, simRcon, simScan } from "../sim";
import { type VoxelGrid, formatBlockString } from "../voxel";
import { NO_ARTIFACT_ERROR, findArmArtifact, gridSize } from "./artifact";
import type { ArmResult, BenchOptions, PistonDoorScore } from "./types";

function failedScore(artifactFound: string | null, error: string): PistonDoorScore {
  return {
    artifactFound,
    blockCount: 0,
    size: [0, 0, 0],
    lintErrors: 0,
    lintWarnings: 0,
    leverFound: false,
    blocksChanged: 0,
    door2x2Toggled: false,
    cleanRoundTrip: false,
    state0RenderPath: null,
    state1RenderPath: null,
    error,
  };
}

function hasToggled2x2Doorway(a: VoxelGrid, b: VoxelGrid, sx: number, sy: number, sz: number): boolean {
  const isSolidDoorBlock = (grid: VoxelGrid, [x, y, z]: number[]): boolean => {
    const blk = grid.get(x, y, z);
    return Boolean(blk && blk.id !== "air" && blk.id !== "piston_head" && blk.id !== "moving_piston");
  };
  const isAir = (grid: VoxelGrid, [x, y, z]: number[]): boolean => !grid.get(x, y, z);
  const toggled = (coords: number[][]): boolean =>
    coords.every((c) => isSolidDoorBlock(a, c) && isAir(b, c)) ||
    coords.every((c) => isSolidDoorBlock(b, c) && isAir(a, c));

  for (let y = 0; y < sy - 1; y++) {
    for (let z = 0; z < sz; z++) {
      for (let x = 0; x < sx - 1; x++) {
        if (toggled([[x, y, z], [x + 1, y, z], [x, y + 1, z], [x + 1, y + 1, z]])) return true;
      }
    }
    for (let x = 0; x < sx; x++) {
      for (let z = 0; z < sz - 1; z++) {
        if (toggled([[x, y, z], [x, y, z + 1], [x, y + 1, z], [x, y + 1, z + 1]])) return true;
      }
    }
  }
  return false;
}

export async function scorePistonDoorArm(
  res: ArmResult,
  scoreSimDir: string,
  opts: BenchOptions,
): Promise<PistonDoorScore> {
  const artifact = findArmArtifact(res.workDir, res.arm);
  if (!artifact) return failedScore(null, NO_ARTIFACT_ERROR);

  try {
    const loaded = await loadBuild(artifact);
    const [sx, sy, sz] = gridSize(loaded.grid);

    await simRcon(["forceload add 32 0 95 63", "fill 42 -60 10 90 -10 58 minecraft:air"], scoreSimDir);
    await simPlace(artifact, { at: [48, -60, 16], clearPad: 4, dir: scoreSimDir });

    await simRcon(["tick step 40"], scoreSimDir);
    await Bun.sleep(300);

    const scanW = Math.min(40, sx + 2);
    const scanH = Math.min(32, sy + 2);
    const scanD = Math.min(40, sz + 2);
    const scan = async () =>
      (await simScan({ at: [48, -60, 16], size: [scanW, scanH, scanD], dir: scoreSimDir })).grid;
    const s0 = await scan();

    const leverEntry = s0.entries().find((e) => e.block.id === "lever");
    let blocksChanged = 0;
    let door2x2Toggled = false;
    let cleanRoundTrip = false;
    let s1 = s0;

    if (leverEntry) {
      const wx = 48 + leverEntry.x;
      const wy = -60 + leverEntry.y;
      const wz = 16 + leverEntry.z;
      const st = leverEntry.block.states ?? {};
      const face = st.face ?? "wall";
      const facing = st.facing ?? "north";
      const dirs: Record<string, [number, number, number]> = {
        north: [0, 0, -1],
        south: [0, 0, 1],
        east: [1, 0, 0],
        west: [-1, 0, 0],
      };
      const [adx, ady, adz] =
        face === "floor"
          ? [0, -1, 0]
          : face === "ceiling"
            ? [0, 1, 0]
            : [-(dirs[facing]?.[0] ?? 0), 0, -(dirs[facing]?.[2] ?? 0)];
      const supX = wx + adx;
      const supY = wy + ady;
      const supZ = wz + adz;
      const supBlk = s0.get(leverEntry.x + adx, leverEntry.y + ady, leverEntry.z + adz);
      const supSpec = supBlk ? formatBlockString(supBlk) : "minecraft:stone";
      const tmpSolid = supBlk?.id === "cobblestone" ? "minecraft:stone" : "minecraft:cobblestone";

      const origPowered = st.powered === "true" ? "true" : "false";
      const toggledPowered = origPowered === "true" ? "false" : "true";
      const setLever = (powered: string) =>
        simRcon(
          [
            `setblock ${wx} ${wy} ${wz} ${formatBlockString({ id: "lever", states: { ...st, powered } })} replace`,
            `setblock ${supX} ${supY} ${supZ} ${tmpSolid} replace`,
            `setblock ${supX} ${supY} ${supZ} ${supSpec} replace`,
          ],
          scoreSimDir,
        );

      await setLever(toggledPowered);
      await Bun.sleep(1500);
      s1 = await scan();
      blocksChanged = diffGrids(s0, s1).length;
      door2x2Toggled = hasToggled2x2Doorway(s0, s1, scanW, scanH, scanD);

      await setLever(origPowered);
      await Bun.sleep(1500);
      cleanRoundTrip = diffGrids(s0, await scan()).length === 0;
    }

    const renderState = (grid: VoxelGrid, file: string, title: string): string => {
      const path = join(res.workDir, file);
      writeFileSync(
        path,
        renderBuildSheet(grid, { annotated: true, title, lint: loaded.lint, assetsDir: opts.assetsDir }).sheetPng,
      );
      return path;
    };
    const arm = res.arm.toUpperCase();

    return {
      artifactFound: artifact,
      blockCount: loaded.grid.size,
      size: [sx, sy, sz],
      lintErrors: loaded.lint.errorCount,
      lintWarnings: loaded.lint.warningCount,
      leverFound: Boolean(leverEntry),
      blocksChanged,
      door2x2Toggled,
      cleanRoundTrip,
      state0RenderPath: renderState(s0, "scored_state0.png", `PISTON DOOR S0: ${arm}`),
      state1RenderPath: renderState(
        s1,
        "scored_state1.png",
        `PISTON DOOR S1: ${arm} (${door2x2Toggled ? "2X2 OK" : "NO 2X2"})`,
      ),
    };
  } catch (err) {
    return failedScore(artifact, (err as Error).message);
  }
}
