import {
  type BlockSpec,
  VoxelGrid,
  formatBlockString,
  isDirectionalRedstoneId,
  isDoorId,
  isFenceId,
  isFluidId,
  isGlassId,
  isLightFixtureId,
  isLogId,
  isRedstoneRelatedId,
  isSlabId,
  isStairsId,
  isTrapdoorId,
  visualArrowDirection,
} from "./voxel";

function facingArrow(facing: string | undefined): string {
  switch (facing) {
    case "north":
      return "^";
    case "south":
      return "v";
    case "east":
      return ">";
    case "west":
      return "<";
    case "up":
      return "U";
    case "down":
      return "V";
    default:
      return "?";
  }
}

export function blockToSymbol(block: BlockSpec | undefined): string {
  if (!block) return ".";
  const id = block.id;
  if (isDirectionalRedstoneId(id)) return facingArrow(visualArrowDirection(block));
  if (id === "redstone_wire") return "*";
  if (id === "redstone_block") return "B";
  if (id === "redstone_lamp") return "O";
  if (id === "redstone_torch" || id === "redstone_wall_torch") return "i";
  if (id === "water") return "~";
  if (id === "lava") return "!";
  if (isDoorId(id)) return "D";
  if (isGlassId(id)) return "G";
  if (isFenceId(id)) return "F";
  if (isTrapdoorId(id)) return "T";
  if (isLightFixtureId(id)) return "+";
  if (isStairsId(id)) return "R";
  if (isSlabId(id)) return "=";
  if (isLogId(id)) return "L";
  if (id.includes("chest") || id.includes("barrel") || id.includes("crafting") || id.includes("furnace")) {
    return "C";
  }
  if (id.includes("bed") || id.includes("carpet") || id.includes("wool") || id.includes("banner")) {
    return "k";
  }
  if (
    id.includes("cobblestone") ||
    id.includes("stone") ||
    id.includes("deepslate") ||
    id.includes("brick") ||
    id.includes("andesite")
  ) {
    return "S";
  }
  if (id.includes("plank") || id.includes("terracotta") || id.includes("concrete")) {
    return "W";
  }
  if (isFluidId(id)) return "~";
  return "#";
}

export const SLICE_LEGEND =
  "Legend: . air | ^v<>UV arrows (signal flow for repeater/comparator, facing for observer/piston/hopper/dropper) | * wire | B redstone_block | O lamp | i r-torch | ~ water | S stone | W wood | L log | R stairs | = slab | G glass | D door | F fence | T trapdoor | C container | k cloth | + light";

function padNum(n: number, width = 3): string {
  return String(n).padStart(width, " ");
}

function summarizeTechnicalOnLayer(grid: VoxelGrid, y: number): string[] {
  const rows: string[] = [];
  const entries = grid
    .entries()
    .filter((e) => e.y === y && isRedstoneRelatedId(e.block.id))
    .sort((a, b) => a.z - b.z || a.x - b.x);
  if (entries.length === 0) return [];
  rows.push(`  Technical/Redstone blocks on y=${y}:`);
  for (const e of entries.slice(0, 24)) {
    const tag = e.block.path ? `  #${e.block.path}` : "";
    rows.push(`    (${e.x},${e.y},${e.z}) ${formatBlockString(e.block).replace(/^minecraft:/, "")}${tag}`);
  }
  if (entries.length > 24) {
    rows.push(`    ... +${entries.length - 24} more`);
  }
  return rows;
}

export function renderHorizontalSlice(grid: VoxelGrid, y: number, label?: string): string {
  const b = grid.bounds();
  if (!b) return "(empty build)";
  const lines: string[] = [];
  lines.push(
    `Layer y=${y}${label ? ` (${label})` : ""}  [X: ${b.minX}..${b.maxX}, Z: ${b.minZ}..${b.maxZ}] (North=up, South=down)`,
  );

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

  const tech = summarizeTechnicalOnLayer(grid, y);
  if (tech.length > 0) lines.push(...tech);

  return lines.join("\n");
}

export function renderVerticalSliceZ(grid: VoxelGrid, z: number, label?: string): string {
  const b = grid.bounds();
  if (!b) return "(empty build)";
  const lines: string[] = [];
  lines.push(
    `Cross-Section z=${z}${label ? ` (${label})` : ""}  [X: ${b.minX}..${b.maxX}, Y: ${b.minY}..${b.maxY}] (Front view)`,
  );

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
  lines.push(
    `Cross-Section x=${x}${label ? ` (${label})` : ""}  [Z: ${b.minZ}..${b.maxZ}, Y: ${b.minY}..${b.maxY}] (Side view, N=left S=right)`,
  );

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

export function renderKeySlices(grid: VoxelGrid): string {
  const b = grid.bounds();
  if (!b) return "(empty build)";

  const spanY = b.maxY - b.minY + 1;
  const midX = Math.floor((b.minX + b.maxX) / 2);
  const midZ = Math.floor((b.minZ + b.maxZ) / 2);

  const sections: string[] = [SLICE_LEGEND, ""];

  if (spanY <= 5) {
    // Compact build or focused circuit: print every horizontal layer directly
    for (let y = b.minY; y <= b.maxY; y++) {
      sections.push(renderHorizontalSlice(grid, y));
      sections.push("");
    }
  } else {
    // Larger build: print key floors + center cross-sections
    const y1 = Math.min(b.minY + 1, b.maxY);
    const yMid = Math.floor((b.minY + b.maxY) / 2);
    sections.push(renderHorizontalSlice(grid, y1, "lower level"));
    sections.push("");
    if (yMid !== y1) {
      sections.push(renderHorizontalSlice(grid, yMid, "mid level"));
      sections.push("");
    }
  }

  sections.push(renderVerticalSliceX(grid, midX, "center side section"));
  sections.push("");
  sections.push(renderVerticalSliceZ(grid, midZ, "center front section"));

  return sections.join("\n");
}
