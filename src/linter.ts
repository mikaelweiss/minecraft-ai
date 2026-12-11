import type { RoomMeta, SymmetrySpec } from "./scene";
import {
  type Direction,
  VoxelGrid,
  dirVector,
  isAirId,
  isDoorId,
  isStairsId,
  isWalkThroughId,
  keyOf,
  oppositeDir,
  parseKey,
} from "./voxel";

export type LintSeverity = "error" | "warning";

export type LintCategory =
  | "floating"
  | "roof_leak"
  | "door_malformed"
  | "door_blocked"
  | "part_overlap"
  | "symmetry"
  | "orientation";

export interface LintIssue {
  severity: LintSeverity;
  category: LintCategory;
  message: string;
  partId?: string;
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
  rooms?: RoomMeta[];
  symmetry?: SymmetrySpec;
}

const NEIGHBORS_6: [number, number, number][] = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1],
];

const NEIGHBORS_4_XZ: [number, number][] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

export function lintGrid(grid: VoxelGrid, options?: LintOptions): LintReport {
  const issues: LintIssue[] = [];
  const bounds = grid.bounds();
  const emptyCounts: Record<LintCategory, number> = {
    floating: 0,
    roof_leak: 0,
    door_malformed: 0,
    door_blocked: 0,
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

  // 1. Floating block check (6-connected flood fill from ground y === bounds.minY)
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
      // Collect connected cluster
      const cluster: [number, number, number][] = [];
      const partIds = new Set<string>();
      const cq: [number, number, number][] = [[e.x, e.y, e.z]];
      visitedFloating.add(k);
      let ch = 0;
      while (ch < cq.length) {
        const [cx, cy, cz] = cq[ch++];
        cluster.push([cx, cy, cz]);
        const blk = grid.get(cx, cy, cz);
        if (blk?.partId) partIds.add(blk.partId);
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
      const partLabel = partIds.size === 1 ? [...partIds][0] : undefined;
      issues.push({
        severity: "error",
        category: "floating",
        partId: partLabel,
        coords: cluster.slice(0, 6),
        message: `Floating cluster of ${cluster.length} block(s) near (${sample[0]}, ${sample[1]}, ${sample[2]})${partLabel ? ` in #${partLabel}` : ""}.`,
      });
    }
  }

  // 2. Door structure and walkability checks
  {
    const checkedDoors = new Set<string>();
    for (const e of grid.entries()) {
      if (!isDoorId(e.block.id)) continue;
      const half = e.block.states?.half;
      const facing = e.block.states?.facing as Direction | undefined;
      const key = keyOf(e.x, e.y, e.z);
      if (checkedDoors.has(key)) continue;

      if (!facing) {
        issues.push({
          severity: "warning",
          category: "orientation",
          partId: e.block.partId,
          coords: [[e.x, e.y, e.z]],
          message: `Door at (${e.x}, ${e.y}, ${e.z}) is missing a facing state.`,
        });
      }

      if (half === "upper") {
        const below = grid.get(e.x, e.y - 1, e.z);
        if (!below || !isDoorId(below.id) || below.states?.half !== "lower") {
          issues.push({
            severity: "error",
            category: "door_malformed",
            partId: e.block.partId,
            coords: [[e.x, e.y, e.z]],
            message: `Upper door half at (${e.x}, ${e.y}, ${e.z}) has no matching lower half below it.`,
          });
        }
        continue;
      }

      // Treat lower (or unstated) door block as bottom of doorway
      const above = grid.get(e.x, e.y + 1, e.z);
      checkedDoors.add(key);
      if (!above || !isDoorId(above.id)) {
        issues.push({
          severity: "error",
          category: "door_malformed",
          partId: e.block.partId,
          coords: [[e.x, e.y, e.z]],
          message: `Door at (${e.x}, ${e.y}, ${e.z}) is missing its upper half at y=${e.y + 1}.`,
        });
      } else {
        checkedDoors.add(keyOf(e.x, e.y + 1, e.z));
        if (above.states?.half && above.states.half !== "upper") {
          issues.push({
            severity: "error",
            category: "door_malformed",
            partId: e.block.partId,
            coords: [[e.x, e.y + 1, e.z]],
            message: `Top half of door at (${e.x}, ${e.y + 1}, ${e.z}) has half=${above.states.half} instead of upper.`,
          });
        }
      }

      // Check solid floor beneath doorway
      if (!grid.has(e.x, e.y - 1, e.z)) {
        issues.push({
          severity: "error",
          category: "door_blocked",
          partId: e.block.partId,
          coords: [[e.x, e.y - 1, e.z]],
          message: `Door at (${e.x}, ${e.y}, ${e.z}) has no supporting block directly underneath.`,
        });
      }

      // Check 2-high walkability on both sides of doorway along facing axis (or both axes if no facing)
      const checkAxis = (dir: Direction): boolean => {
        const a = dirVector(dir);
        const b = dirVector(oppositeDir(dir));
        const clearAt = (tx: number, ty: number, tz: number) => {
          const b0 = grid.get(tx, ty, tz);
          const b1 = grid.get(tx, ty + 1, tz);
          const ok0 = !b0 || isWalkThroughId(b0.id);
          const ok1 = !b1 || isWalkThroughId(b1.id);
          return ok0 && ok1;
        };
        return (
          clearAt(e.x + a.x, e.y, e.z + a.z) &&
          clearAt(e.x + b.x, e.y, e.z + b.z)
        );
      };

      const passable = facing
        ? checkAxis(facing)
        : checkAxis("north") || checkAxis("east");

      if (!passable) {
        issues.push({
          severity: "error",
          category: "door_blocked",
          partId: e.block.partId,
          coords: [[e.x, e.y, e.z]],
          message: `Doorway at (${e.x}, ${e.y}, ${e.z})${e.block.partId ? ` (#${e.block.partId})` : ""} is obstructed on at least one side.`,
        });
      }
    }
  }

  // 3. Roof / sky leak check
  {
    const hasRoofAbove = (x: number, fromY: number, z: number): boolean => {
      for (let y = fromY; y <= bounds.maxY; y++) {
        const blk = grid.get(x, y, z);
        if (blk && !isAirId(blk.id)) return true;
      }
      return false;
    };

    if (options?.rooms && options.rooms.length > 0) {
      for (const room of options.rooms) {
        const leaks: [number, number, number][] = [];
        for (let z = room.interior.minZ; z <= room.interior.maxZ; z++) {
          for (let x = room.interior.minX; x <= room.interior.maxX; x++) {
            if (!hasRoofAbove(x, room.interior.maxY, z)) {
              leaks.push([x, room.interior.maxY, z]);
            }
          }
        }
        if (leaks.length > 0) {
          issues.push({
            severity: "error",
            category: "roof_leak",
            partId: room.partId,
            coords: leaks.slice(0, 8),
            message: `Room #${room.partId} has ${leaks.length} interior tile(s) exposed directly to the sky (first at x=${leaks[0][0]}, z=${leaks[0][2]}).`,
          });
        }
      }
    } else {
      // Heuristic interior detection for raw baseline builds (2D flood fill outside walls)
      const minX = bounds.minX - 1;
      const maxX = bounds.maxX + 1;
      const minZ = bounds.minZ - 1;
      const maxZ = bounds.maxZ + 1;
      const maxScanY = Math.min(bounds.maxY - 1, bounds.minY + 4);
      const leakSet = new Set<string>();
      const leaks: [number, number, number][] = [];

      for (let scanY = bounds.minY + 1; scanY <= maxScanY; scanY++) {
        const outside = new Set<string>();
        const queue: [number, number][] = [[minX, minZ]];
        outside.add(`${minX},${minZ}`);
        let head = 0;
        while (head < queue.length) {
          const [cx, cz] = queue[head++];
          for (const [dx, dz] of NEIGHBORS_4_XZ) {
            const nx = cx + dx;
            const nz = cz + dz;
            if (nx < minX || nx > maxX || nz < minZ || nz > maxZ) continue;
            const k = `${nx},${nz}`;
            if (outside.has(k)) continue;
            if (grid.has(nx, scanY, nz)) continue;
            outside.add(k);
            queue.push([nx, nz]);
          }
        }

        for (let z = bounds.minZ; z <= bounds.maxZ; z++) {
          for (let x = bounds.minX; x <= bounds.maxX; x++) {
            if (outside.has(`${x},${z}`)) continue;
            if (grid.has(x, scanY, z)) continue;
            if (!hasRoofAbove(x, scanY + 1, z) && !leakSet.has(`${x},${z}`)) {
              leakSet.add(`${x},${z}`);
              leaks.push([x, scanY, z]);
            }
          }
        }
      }
      if (leaks.length > 0) {
        issues.push({
          severity: "error",
          category: "roof_leak",
          coords: leaks.slice(0, 8),
          message: `Enclosed interior has ${leaks.length} tile(s) exposed directly to the sky (first at x=${leaks[0][0]}, z=${leaks[0][2]}).`,
        });
      }
    }
  }

  // 4. Part overlap checks (grouped by pair of parts)
  {
    const grouped = new Map<string, [number, number, number][]>();
    for (const ov of grid.overlaps) {
      const k = `${ov.prevPartId} <-> ${ov.nextPartId}`;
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

  // 5. Stair orientation sanity check (missing facing on stairs in raw builds)
  {
    const missingFacing: [number, number, number][] = [];
    for (const e of grid.entries()) {
      if (isStairsId(e.block.id) && !e.block.states?.facing) {
        missingFacing.push([e.x, e.y, e.z]);
      }
    }
    if (missingFacing.length > 0) {
      issues.push({
        severity: "warning",
        category: "orientation",
        coords: missingFacing.slice(0, 6),
        message: `${missingFacing.length} stair block(s) have no explicit facing state (first at ${missingFacing[0].join(", ")}).`,
      });
    }
  }

  // 6. Optional symmetry check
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

  void parseKey;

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
