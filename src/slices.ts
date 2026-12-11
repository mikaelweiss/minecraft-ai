import type { RoomMeta } from "./scene";
import {
  type BlockSpec,
  VoxelGrid,
  isDoorId,
  isFenceId,
  isGlassId,
  isLightFixtureId,
  isLogId,
  isSlabId,
  isStairsId,
  isTrapdoorId,
} from "./voxel";

export function blockToSymbol(block: BlockSpec | undefined): string {
  if (!block) return ".";
  const id = block.id;
  if (isDoorId(id)) return "D";
  if (isGlassId(id)) return "G";
  if (isFenceId(id)) return "F";
  if (isTrapdoorId(id)) return "T";
  if (isLightFixtureId(id)) return "*";
  if (isStairsId(id)) return "R";
  if (isSlabId(id)) return "=";
  if (isLogId(id)) return "L";
  if (
    id.includes("cobblestone") ||
    id.includes("stone") ||
    id.includes("deepslate") ||
    id.includes("brick") ||
    id.includes("andesite")
  ) {
    return "S";
  }
  if (id.includes("plank") || id.includes("wool") || id.includes("terracotta") || id.includes("concrete")) {
    return "W";
  }
  return "#";
}

export const SLICE_LEGEND =
  "Legend: . air | W wall/planks | S stone/brick | L log/post | R stairs/roof | = slab | G glass | D door | F fence | T trapdoor | * light";

function padNum(n: number, width = 3): string {
  return String(n).padStart(width, " ");
}

export function renderHorizontalSlice(grid: VoxelGrid, y: number, label?: string): string {
  const b = grid.bounds();
  if (!b) return "(empty build)";
  const lines: string[] = [];
  lines.push(`Floor Plan y=${y}${label ? ` (${label})` : ""}  [X: ${b.minX}..${b.maxX}, Z: ${b.minZ}..${b.maxZ}] (North=up, South=down)`);

  // X coordinate header (tens & ones for compact alignment)
  let tens = "     ";
  let ones = "     ";
  for (let x = b.minX; x <= b.maxX; x++) {
    const abs = Math.abs(x);
    tens += x < 0 ? "-" : abs >= 10 ? String(Math.floor(abs / 10) % 10) : " ";
    ones += String(abs % 10);
  }
  lines.push(tens);
  lines.push(ones);

  for (let z = b.minZ; z <= b.maxZ; z++) {
    let row = `${padNum(z)}| `;
    for (let x = b.minX; x <= b.maxX; x++) {
      row += blockToSymbol(grid.get(x, y, z));
    }
    lines.push(row);
  }
  return lines.join("\n");
}

export function renderVerticalSliceZ(grid: VoxelGrid, z: number, label?: string): string {
  const b = grid.bounds();
  if (!b) return "(empty build)";
  const lines: string[] = [];
  lines.push(`Cross-Section z=${z}${label ? ` (${label})` : ""}  [X: ${b.minX}..${b.maxX}, Y: ${b.minY}..${b.maxY}] (Front view)`);

  for (let y = b.maxY; y >= b.minY; y--) {
    let row = `${padNum(y)}| `;
    for (let x = b.minX; x <= b.maxX; x++) {
      row += blockToSymbol(grid.get(x, y, z));
    }
    lines.push(row);
  }
  let ones = "     ";
  for (let x = b.minX; x <= b.maxX; x++) {
    ones += String(Math.abs(x) % 10);
  }
  lines.push(ones);
  return lines.join("\n");
}

export function renderVerticalSliceX(grid: VoxelGrid, x: number, label?: string): string {
  const b = grid.bounds();
  if (!b) return "(empty build)";
  const lines: string[] = [];
  lines.push(`Cross-Section x=${x}${label ? ` (${label})` : ""}  [Z: ${b.minZ}..${b.maxZ}, Y: ${b.minY}..${b.maxY}] (Side view, N=left S=right)`);

  for (let y = b.maxY; y >= b.minY; y--) {
    let row = `${padNum(y)}| `;
    for (let z = b.minZ; z <= b.maxZ; z++) {
      row += blockToSymbol(grid.get(x, y, z));
    }
    lines.push(row);
  }
  let ones = "     ";
  for (let z = b.minZ; z <= b.maxZ; z++) {
    ones += String(Math.abs(z) % 10);
  }
  lines.push(ones);
  return lines.join("\n");
}

export function renderKeySlices(grid: VoxelGrid, rooms?: RoomMeta[]): string {
  const b = grid.bounds();
  if (!b) return "(empty build)";

  const midX = Math.floor((b.minX + b.maxX) / 2);
  const midZ = Math.floor((b.minZ + b.maxZ) / 2);
  const floorY = rooms?.[0] ? rooms[0].interior.minY : b.minY + 1;
  const windowY = Math.min(floorY + 1, b.maxY);

  const sections: string[] = [
    SLICE_LEGEND,
    "",
    renderHorizontalSlice(grid, Math.min(floorY, b.maxY), "ground/door level"),
    "",
    renderHorizontalSlice(grid, windowY, "window level"),
    "",
    renderVerticalSliceX(grid, midX, "center side section"),
    "",
    renderVerticalSliceZ(grid, midZ, "center front section"),
  ];

  return sections.join("\n");
}
