import type { SymmetryDecl } from "./sdk";
import {
  type Direction,
  VoxelGrid,
  dirVector,
  isDirectionalRedstoneId,
  isDoorId,
  isFloorSupportedRedstoneId,
  isOpaqueBlockId,
  isStairsId,
  keyOf,
} from "./voxel";

export type LintSeverity = "error" | "warning";

export type LintCategory =
  | "floating"
  | "redstone_support"
  | "attachment"
  | "part_overlap"
  | "symmetry"
  | "orientation";

export interface LintIssue {
  severity: LintSeverity;
  category: LintCategory;
  message: string;
  path?: string;
  coords?: [number, number, number][];
}

export interface LintReport {
  ok: boolean;
  errorCount: number;
  warningCount: number;
  countsByCategory: Record<LintCategory, number>;
  issues: LintIssue[];
}

export interface LintOptions {
  symmetry?: SymmetryDecl;
}

const CARDINAL_DIRS = new Set<string>(["north", "south", "east", "west"]);
function isCardinal(d: string | undefined): d is Direction {
  return Boolean(d && CARDINAL_DIRS.has(d));
}

const NEIGHBORS_6: [number, number, number][] = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1],
];

export function lintGrid(grid: VoxelGrid, options?: LintOptions): LintReport {
  const issues: LintIssue[] = [];
  const bounds = grid.bounds();
  const emptyCounts: Record<LintCategory, number> = {
    floating: 0,
    redstone_support: 0,
    attachment: 0,
    part_overlap: 0,
    symmetry: 0,
    orientation: 0,
  };

  if (!bounds) {
    return {
      ok: true,
      errorCount: 0,
      warningCount: 0,
      countsByCategory: emptyCounts,
      issues: [],
    };
  }

  // 1. Disconnected cluster check (warning only, since floating structures can be intentional)
  {
    const grounded = new Set<string>();
    const queue: [number, number, number][] = [];
    for (const e of grid.entries()) {
      if (e.y === bounds.minY) {
        const k = keyOf(e.x, e.y, e.z);
        grounded.add(k);
        queue.push([e.x, e.y, e.z]);
      }
    }
    let head = 0;
    while (head < queue.length) {
      const [x, y, z] = queue[head++];
      for (const [dx, dy, dz] of NEIGHBORS_6) {
        const nx = x + dx;
        const ny = y + dy;
        const nz = z + dz;
        const nk = keyOf(nx, ny, nz);
        if (!grounded.has(nk) && grid.has(nx, ny, nz)) {
          grounded.add(nk);
          queue.push([nx, ny, nz]);
        }
      }
    }

    const visitedFloating = new Set<string>();
    for (const e of grid.entries()) {
      const k = keyOf(e.x, e.y, e.z);
      if (grounded.has(k) || visitedFloating.has(k)) continue;
      const cluster: [number, number, number][] = [];
      const paths = new Set<string>();
      const cq: [number, number, number][] = [[e.x, e.y, e.z]];
      visitedFloating.add(k);
      let ch = 0;
      while (ch < cq.length) {
        const [cx, cy, cz] = cq[ch++];
        cluster.push([cx, cy, cz]);
        const blk = grid.get(cx, cy, cz);
        if (blk?.path) paths.add(blk.path);
        for (const [dx, dy, dz] of NEIGHBORS_6) {
          const nx = cx + dx;
          const ny = cy + dy;
          const nz = cz + dz;
          const nk = keyOf(nx, ny, nz);
          if (!grounded.has(nk) && !visitedFloating.has(nk) && grid.has(nx, ny, nz)) {
            visitedFloating.add(nk);
            cq.push([nx, ny, nz]);
          }
        }
      }
      const sample = cluster[0];
      const pathLabel = paths.size === 1 ? [...paths][0] : undefined;
      issues.push({
        severity: "warning",
        category: "floating",
        path: pathLabel,
        coords: cluster.slice(0, 6),
        message: `Disconnected cluster of ${cluster.length} block(s) near (${sample[0]}, ${sample[1]}, ${sample[2]})${pathLabel ? ` in #${pathLabel}` : ""}.`,
      });
    }
  }

  // 2. Floor-mounted redstone support check (dust, repeaters, comparators, rails pop off over air)
  {
    const unsupported: [number, number, number][] = [];
    for (const e of grid.entries()) {
      if (!isFloorSupportedRedstoneId(e.block.id)) continue;
      if (e.y === bounds.minY) continue;
      const below = grid.get(e.x, e.y - 1, e.z);
      if (!below || !isOpaqueBlockId(below.id)) {
        unsupported.push([e.x, e.y, e.z]);
      }
    }
    if (unsupported.length > 0) {
      issues.push({
        severity: "error",
        category: "redstone_support",
        coords: unsupported.slice(0, 8),
        message: `${unsupported.length} floor-mounted redstone block(s) have no solid supporting block below (first at ${unsupported[0].join(", ")}).`,
      });
    }
  }

  // 3. Universal Minecraft attachment and two-part block validity (blocks that break/pop off in-game)
  {
    const badAttach: [number, number, number][] = [];
    const badTwoPart: [number, number, number][] = [];
    const checkedDoors = new Set<string>();

    for (const e of grid.entries()) {
      const id = e.block.id;
      const st = e.block.states ?? {};

      if (isDoorId(id)) {
        const key = keyOf(e.x, e.y, e.z);
        if (checkedDoors.has(key)) continue;
        const half = st.half;
        const facing = st.facing;

        if (!facing) {
          issues.push({
            severity: "warning",
            category: "orientation",
            path: e.block.path,
            coords: [[e.x, e.y, e.z]],
            message: `Door at (${e.x}, ${e.y}, ${e.z}) has no explicit facing state.`,
          });
        }

        if (half === "upper") {
          const below = grid.get(e.x, e.y - 1, e.z);
          if (!below || !isDoorId(below.id) || below.states?.half !== "lower") {
            badTwoPart.push([e.x, e.y, e.z]);
          }
          continue;
        }

        checkedDoors.add(key);
        const above = grid.get(e.x, e.y + 1, e.z);
        if (!above || above.id !== id || (above.states?.half && above.states.half !== "upper")) {
          badTwoPart.push([e.x, e.y, e.z]);
        } else {
          checkedDoors.add(keyOf(e.x, e.y + 1, e.z));
          if (
            (facing && above.states?.facing && above.states.facing !== facing) ||
            (st.hinge && above.states?.hinge && above.states.hinge !== st.hinge)
          ) {
            badTwoPart.push([e.x, e.y, e.z]);
          }
        }
        if (e.y > bounds.minY && !grid.has(e.x, e.y - 1, e.z)) {
          badAttach.push([e.x, e.y, e.z]);
        }
      } else if (id.includes("wall_torch") || id.includes("wall_banner") || id.includes("wall_sign") || id === "ladder") {
        const f = st.facing;
        if (isCardinal(f)) {
          const v = dirVector(f);
          if (!grid.has(e.x - v.x, e.y, e.z - v.z)) {
            badAttach.push([e.x, e.y, e.z]);
          }
        }
      } else if (id === "lantern" || id === "soul_lantern") {
        if (st.hanging === "true") {
          if (!grid.has(e.x, e.y + 1, e.z)) badAttach.push([e.x, e.y, e.z]);
        } else if (e.y > bounds.minY && !grid.has(e.x, e.y - 1, e.z)) {
          badAttach.push([e.x, e.y, e.z]);
        }
      } else if (
        id.endsWith("_carpet") ||
        id === "torch" ||
        id === "soul_torch" ||
        id.endsWith("_pressure_plate") ||
        id === "flower_pot"
      ) {
        if (e.y > bounds.minY && !grid.has(e.x, e.y - 1, e.z)) {
          badAttach.push([e.x, e.y, e.z]);
        }
      } else if (id.endsWith("_bed")) {
        const f = st.facing;
        const part = st.part ?? "foot";
        if (isCardinal(f)) {
          const v = dirVector(f);
          const sign = part === "foot" ? 1 : -1;
          const partner = grid.get(e.x + v.x * sign, e.y, e.z + v.z * sign);
          const wantPart = part === "foot" ? "head" : "foot";
          if (!partner || partner.id !== id || (partner.states?.part ?? "foot") !== wantPart) {
            badTwoPart.push([e.x, e.y, e.z]);
          }
        }
      }
    }

    if (badAttach.length > 0) {
      issues.push({
        severity: "error",
        category: "attachment",
        coords: badAttach.slice(0, 8),
        message: `${badAttach.length} supported/mounted block(s) lack required surface support and will pop off in Minecraft (first at ${badAttach[0].join(", ")}).`,
      });
    }
    if (badTwoPart.length > 0) {
      issues.push({
        severity: "error",
        category: "attachment",
        coords: badTwoPart.slice(0, 8),
        message: `${badTwoPart.length} two-part block(s) (door/bed) have a missing or mismatched partner half (first at ${badTwoPart[0].join(", ")}).`,
      });
    }
  }

  // 4. Sibling part overlap check
  {
    const grouped = new Map<string, [number, number, number][]>();
    for (const ov of grid.overlaps) {
      const k = `${ov.prevPath} <-> ${ov.nextPath}`;
      const list = grouped.get(k) ?? [];
      list.push([ov.x, ov.y, ov.z]);
      grouped.set(k, list);
    }
    for (const [pair, coords] of grouped) {
      issues.push({
        severity: "warning",
        category: "part_overlap",
        coords: coords.slice(0, 6),
        message: `Part overlap (${pair}): ${coords.length} block(s) overwritten (first at ${coords[0].join(", ")}).`,
      });
    }
  }

  // 5. Missing facing state on stairs or directional redstone blocks
  {
    const missingStairs: [number, number, number][] = [];
    const missingRedstone: [number, number, number][] = [];
    for (const e of grid.entries()) {
      if (isStairsId(e.block.id) && !e.block.states?.facing) {
        missingStairs.push([e.x, e.y, e.z]);
      } else if (isDirectionalRedstoneId(e.block.id) && !e.block.states?.facing) {
        missingRedstone.push([e.x, e.y, e.z]);
      }
    }
    if (missingStairs.length > 0) {
      issues.push({
        severity: "warning",
        category: "orientation",
        coords: missingStairs.slice(0, 6),
        message: `${missingStairs.length} stair block(s) have no explicit facing state (first at ${missingStairs[0].join(", ")}).`,
      });
    }
    if (missingRedstone.length > 0) {
      issues.push({
        severity: "error",
        category: "orientation",
        coords: missingRedstone.slice(0, 6),
        message: `${missingRedstone.length} directional redstone block(s) have no explicit facing state (first at ${missingRedstone[0].join(", ")}).`,
      });
    }
  }

  // 6. Opt-in symmetry check
  if (options?.symmetry) {
    const axis = options.symmetry.axis;
    const center =
      options.symmetry.center ??
      (axis === "x" ? (bounds.minX + bounds.maxX) / 2 : (bounds.minZ + bounds.maxZ) / 2);
    const mismatches: [number, number, number][] = [];
    const seen = new Set<string>();

    for (const e of grid.entries()) {
      const mx = axis === "x" ? Math.round(2 * center - e.x) : e.x;
      const mz = axis === "z" ? Math.round(2 * center - e.z) : e.z;
      const pairKey = [keyOf(e.x, e.y, e.z), keyOf(mx, e.y, mz)].sort().join("|");
      if (seen.has(pairKey)) continue;
      seen.add(pairKey);

      const mirrorBlk = grid.get(mx, e.y, mz);
      if (!mirrorBlk || mirrorBlk.id !== e.block.id) {
        mismatches.push([e.x, e.y, e.z]);
      }
    }

    if (mismatches.length > 0) {
      issues.push({
        severity: "warning",
        category: "symmetry",
        coords: mismatches.slice(0, 8),
        message: `Symmetry mismatch across ${axis}=${center}: ${mismatches.length} unpaired block(s) (first at ${mismatches[0].join(", ")}).`,
      });
    }
  }

  const countsByCategory: Record<LintCategory, number> = { ...emptyCounts };
  let errorCount = 0;
  let warningCount = 0;
  for (const issue of issues) {
    countsByCategory[issue.category]++;
    if (issue.severity === "error") errorCount++;
    else warningCount++;
  }

  return {
    ok: errorCount === 0,
    errorCount,
    warningCount,
    countsByCategory,
    issues,
  };
}

export function formatLintReport(report: LintReport): string {
  if (report.issues.length === 0) {
    return "Lint: PASS (0 errors, 0 warnings)";
  }
  const lines = [
    `Lint: ${report.ok ? "PASS WITH WARNINGS" : "FAIL"} (${report.errorCount} error(s), ${report.warningCount} warning(s))`,
  ];
  for (const issue of report.issues) {
    const tag = issue.severity === "error" ? "ERR" : "WARN";
    lines.push(`  [${tag}][${issue.category}] ${issue.message}`);
  }
  return lines.join("\n");
}
