import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import type { VoxelGrid } from "../voxel";
import type { ArmId } from "./types";

export const NO_ARTIFACT_ERROR = "No build artifact found at cutoff";

export function findArmArtifact(workDir: string, arm: ArmId): string | null {
  const candidates =
    arm === "mcai-blind" || arm === "mcai-static" || arm === "mcai-full"
      ? ["build.ts", "out/build.nbt", "out/build.mcfunction", "result.nbt", "result.mcfunction"]
      : arm === "litemapy" || arm === "litemapy-full"
        ? ["result.litematic", "result.nbt", "result.mcfunction"]
        : arm === "mcschematic" || arm === "mcschematic-full"
          ? ["result.schem", "result.nbt", "result.mcfunction"]
          : arm === "rcon-mcp"
            ? ["result.mcfunction", "result.nbt", "rcon_snapshot.nbt"]
            : ["result.mcfunction", "result.nbt", "result.litematic", "result.schem"];

  for (const rel of candidates) {
    const p = join(workDir, rel);
    if (existsSync(p)) return p;
  }
  if (existsSync(workDir)) {
    for (const f of readdirSync(workDir)) {
      if (/\.(litematic|schem|nbt|mcfunction)$/.test(f) && !f.startsWith("entities.")) {
        return join(workDir, f);
      }
    }
  }
  return null;
}

export function gridSize(grid: VoxelGrid): [number, number, number] {
  const b = grid.bounds() ?? { minX: 0, minY: 0, minZ: 0, maxX: 0, maxY: 0, maxZ: 0 };
  return [b.maxX - b.minX + 1, b.maxY - b.minY + 1, b.maxZ - b.minZ + 1];
}

export function uniqueBlockCount(grid: VoxelGrid): number {
  return new Set(grid.entries().map((e) => e.block.id)).size;
}
