import type { InteriorZone, SymmetryDecl } from "./sdk";
import {
  type Direction,
  VoxelGrid,
  dirVector,
  isAirId,
  isDirectionalRedstoneId,
  isDoorId,
  isFloorSupportedRedstoneId,
  isOpaqueBlockId,
  isStairsId,
  isWalkThroughId,
  keyOf,
  oppositeDir,
} from "./voxel";

export type LintSeverity = "error" | "warning";

export type LintCategory =
  | "floating"
  | "redstone_support"
  | "roof_leak"
  | "door_malformed"
  | "door_blocked"
  | "attachment"
  | "interior"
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
  interiors?: InteriorZone[];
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
    roof_leak: 0,
    door_malformed: 0,
    door_blocked: 0,
    attachment: 0,
    interior: 0,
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

  // 1. Floating block check (6-connected flood fill from y === bounds.minY)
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
        severity: "error",
        category: "floating",
        path: pathLabel,
        coords: cluster.slice(0, 6),
        message: `Floating cluster of ${cluster.length} block(s) near (${sample[0]}, ${sample[1]}, ${sample[2]})${pathLabel ? ` in #${pathLabel}` : ""}.`,
      });
    }
  }

  // 2. Floor-mounted redstone support check (dust, repeaters, comparators, rails pop off over air)
  {
    const unsupported: [number, number, number][] = [];
    for (const e of grid.entries()) {
      if (!isFloorSupportedRedstoneId(e.block.id)) continue;
      // Allow y === bounds.minY (assumed resting on world ground)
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

  // 3. Door structure and walkability checks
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
          path: e.block.path,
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
            path: e.block.path,
            coords: [[e.x, e.y, e.z]],
            message: `Upper door half at (${e.x}, ${e.y}, ${e.z}) has no matching lower half below it.`,
          });
        }
        continue;
      }

      const above = grid.get(e.x, e.y + 1, e.z);
      checkedDoors.add(key);
      if (!above || !isDoorId(above.id)) {
        issues.push({
          severity: "error",
          category: "door_malformed",
          path: e.block.path,
          coords: [[e.x, e.y, e.z]],
          message: `Door at (${e.x}, ${e.y}, ${e.z}) is missing its upper half at y=${e.y + 1}.`,
        });
      } else {
        checkedDoors.add(keyOf(e.x, e.y + 1, e.z));
        if (above.states?.half && above.states.half !== "upper") {
          issues.push({
            severity: "error",
            category: "door_malformed",
            path: e.block.path,
            coords: [[e.x, e.y + 1, e.z]],
            message: `Top half of door at (${e.x}, ${e.y + 1}, ${e.z}) has half=${above.states.half} instead of upper.`,
          });
        }
        if (
          above.id !== e.block.id ||
          (facing && above.states?.facing && above.states.facing !== facing) ||
          (e.block.states?.hinge && above.states?.hinge && above.states.hinge !== e.block.states.hinge)
        ) {
          issues.push({
            severity: "error",
            category: "door_malformed",
            path: e.block.path,
            coords: [[e.x, e.y, e.z], [e.x, e.y + 1, e.z]],
            message: `Door halves mismatch at (${e.x}, ${e.y}, ${e.z}): lower=${e.block.id}[${facing ?? "?"},${e.block.states?.hinge ?? "?"}] vs upper=${above.id}[${above.states?.facing ?? "?"},${above.states?.hinge ?? "?"}].`,
          });
        }
      }

      if (e.y > bounds.minY && !grid.has(e.x, e.y - 1, e.z)) {
        issues.push({
          severity: "error",
          category: "door_blocked",
          path: e.block.path,
          coords: [[e.x, e.y - 1, e.z]],
          message: `Door at (${e.x}, ${e.y}, ${e.z}) has no supporting block underneath.`,
        });
      }

      if (isCardinal(facing)) {
        const fv = dirVector(facing);
        // Looking along facing (dx, dz), left is (dz, -dx) and right is (-dz, dx).
        const lx = fv.z;
        const lz = -fv.x;
        const leftBlk = grid.get(e.x + lx, e.y, e.z + lz);
        const rightBlk = grid.get(e.x - lx, e.y, e.z - lz);
        const hinge = (e.block.states?.hinge ?? "left") as "left" | "right";
        const leftIsDoor = Boolean(leftBlk && isDoorId(leftBlk.id));
        const rightIsDoor = Boolean(rightBlk && isDoorId(rightBlk.id));

        if ((leftIsDoor && hinge === "left") || (rightIsDoor && hinge === "right")) {
          issues.push({
            severity: "error",
            category: "door_malformed",
            path: e.block.path,
            coords: [[e.x, e.y, e.z]],
            message: `Double door at (${e.x}, ${e.y}, ${e.z}) facing=${facing} has hinge=${hinge} against the adjacent door instead of the outer frame. Use b.doubleDoor() or flip hinge.`,
          });
        } else if (!leftIsDoor && !rightIsDoor) {
          if (!leftBlk && !rightBlk) {
            issues.push({
              severity: "warning",
              category: "door_malformed",
              path: e.block.path,
              coords: [[e.x, e.y, e.z]],
              message: `Door at (${e.x}, ${e.y}, ${e.z}) facing=${facing} has no wall frame on either side.`,
            });
          } else if ((hinge === "left" && !leftBlk && rightBlk) || (hinge === "right" && !rightBlk && leftBlk)) {
            issues.push({
              severity: "warning",
              category: "door_malformed",
              path: e.block.path,
              coords: [[e.x, e.y, e.z]],
              message: `Door at (${e.x}, ${e.y}, ${e.z}) facing=${facing} has hinge=${hinge} on open air instead of the adjacent wall.`,
            });
          }
        }
      }

      if (e.block.id === "iron_door") {
        let hasTrigger = false;
        for (let dx = -2; dx <= 2 && !hasTrigger; dx++) {
          for (let dy = -1; dy <= 2 && !hasTrigger; dy++) {
            for (let dz = -2; dz <= 2 && !hasTrigger; dz++) {
              const nb = grid.get(e.x + dx, e.y + dy, e.z + dz);
              if (nb && (nb.id.includes("button") || nb.id.includes("lever") || nb.id.includes("pressure_plate"))) {
                hasTrigger = true;
              }
            }
          }
        }
        if (!hasTrigger) {
          issues.push({
            severity: "warning",
            category: "door_blocked",
            path: e.block.path,
            coords: [[e.x, e.y, e.z]],
            message: `Iron door at (${e.x}, ${e.y}, ${e.z}) has no button, lever, or pressure plate within 2 blocks.`,
          });
        }
      }

      const checkAxis = (dir: Direction): boolean => {
        const a = dirVector(dir);
        const b = dirVector(oppositeDir(dir));
        const clearAt = (tx: number, ty: number, tz: number) => {
          const b0 = grid.get(tx, ty, tz);
          const b1 = grid.get(tx, ty + 1, tz);
          return (!b0 || isWalkThroughId(b0.id)) && (!b1 || isWalkThroughId(b1.id));
        };
        return clearAt(e.x + a.x, e.y, e.z + a.z) && clearAt(e.x + b.x, e.y, e.z + b.z);
      };

      const passable = isCardinal(facing) ? checkAxis(facing) : checkAxis("north") || checkAxis("east");
      if (!passable) {
        issues.push({
          severity: "error",
          category: "door_blocked",
          path: e.block.path,
          coords: [[e.x, e.y, e.z]],
          message: `Doorway at (${e.x}, ${e.y}, ${e.z})${e.block.path ? ` (#${e.block.path})` : ""} is obstructed on at least one side.`,
        });
      }
    }
  }

  // 4. Opt-in enclosed interior sky-leak check
  if (options?.interiors && options.interiors.length > 0) {
    const hasCoverAbove = (x: number, fromY: number, z: number): boolean => {
      for (let y = fromY; y <= bounds.maxY; y++) {
        const blk = grid.get(x, y, z);
        if (blk && !isAirId(blk.id)) return true;
      }
      return false;
    };

    for (const zone of options.interiors) {
      const leaks: [number, number, number][] = [];
      for (let z = zone.box.minZ; z <= zone.box.maxZ; z++) {
        for (let x = zone.box.minX; x <= zone.box.maxX; x++) {
          if (!hasCoverAbove(x, zone.box.maxY + 1, z)) {
            leaks.push([x, zone.box.maxY, z]);
          }
        }
      }
      if (leaks.length > 0) {
        issues.push({
          severity: "error",
          category: "roof_leak",
          path: zone.path,
          coords: leaks.slice(0, 8),
          message: `Interior #${zone.path} has ${leaks.length} tile(s) exposed directly to the sky (first at x=${leaks[0][0]}, z=${leaks[0][2]}).`,
        });
      }
    }
  }

  // 5. Sibling part overlap check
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

  // 6. Missing facing state on stairs or directional redstone blocks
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

  // 7. Opt-in symmetry check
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

  // 8. Wall/ceiling/floor attachments and two-part beds
  {
    const badAttach: [number, number, number][] = [];
    const badBeds: [number, number, number][] = [];
    for (const e of grid.entries()) {
      const id = e.block.id;
      const st = e.block.states ?? {};

      if (id.includes("wall_torch") || id.includes("wall_banner") || id.includes("wall_sign") || id === "ladder") {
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
            badBeds.push([e.x, e.y, e.z]);
          }
        }
      }
    }
    if (badAttach.length > 0) {
      issues.push({
        severity: "error",
        category: "attachment",
        coords: badAttach.slice(0, 8),
        message: `${badAttach.length} mounted/supported block(s) (wall torch/banner/sign, ladder, lantern, carpet, or pressure plate) lack support (first at ${badAttach[0].join(", ")}).`,
      });
    }
    if (badBeds.length > 0) {
      issues.push({
        severity: "error",
        category: "attachment",
        coords: badBeds.slice(0, 6),
        message: `${badBeds.length} bed block(s) are missing their matching foot/head half (first at ${badBeds[0].join(", ")}).`,
      });
    }
  }

  // 9. Interior usability: blocked climbable stairs and workstations facing into walls
  {
    const blockedStairs: [number, number, number][] = [];
    const facingWall: [number, number, number][] = [];
    const interactiveIds = new Set(["chest", "furnace", "smoker", "blast_furnace", "lectern", "barrel"]);
    for (const e of grid.entries()) {
      const id = e.block.id;
      const st = e.block.states ?? {};
      if (isStairsId(id) && (st.half ?? "bottom") === "bottom") {
        const a1 = grid.get(e.x, e.y + 1, e.z);
        if (a1 && !isWalkThroughId(a1.id) && !isStairsId(a1.id) && !a1.id.endsWith("_slab")) {
          let isStaircase = false;
          for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const up = grid.get(e.x + dx, e.y + 1, e.z + dz);
            const dn = grid.get(e.x + dx, e.y - 1, e.z + dz);
            if ((up && isStairsId(up.id)) || (dn && isStairsId(dn.id))) {
              isStaircase = true;
              break;
            }
          }
          if (isStaircase) blockedStairs.push([e.x, e.y, e.z]);
        }
      } else if (interactiveIds.has(id) && st.facing) {
        const f = st.facing as Direction;
        if (f === "north" || f === "south" || f === "east" || f === "west") {
          const v = dirVector(f);
          const front = grid.get(e.x + v.x, e.y, e.z + v.z);
          if (front && isOpaqueBlockId(front.id)) {
            facingWall.push([e.x, e.y, e.z]);
          }
        }
      }
    }
    if (blockedStairs.length > 0) {
      issues.push({
        severity: "warning",
        category: "interior",
        coords: blockedStairs.slice(0, 8),
        message: `${blockedStairs.length} staircase step(s) have a solid block immediately above at y+1, blocking headroom (first at ${blockedStairs[0].join(", ")}).`,
      });
    }
    if (facingWall.length > 0) {
      issues.push({
        severity: "warning",
        category: "interior",
        coords: facingWall.slice(0, 8),
        message: `${facingWall.length} chest/furnace/lectern/barrel block(s) face directly into a solid wall (first at ${facingWall[0].join(", ")}).`,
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
