import { computeWireSides, isConductor } from "./redstone";
import {
  type BlockSpec,
  type Direction,
  type Facing6,
  type VoxelGrid,
  dirVector,
  keyOf,
  leftOf,
  oppositeDir,
  rightOf,
} from "./voxel";

export type Pos3 = [number, number, number];

export interface BlockRef {
  pos: Pos3;
  block: string;
}

export interface HopperWiring {
  pos: Pos3;
  facing: Facing6;
  outputsTo: (BlockRef & { container: boolean }) | null;
  fedBy: Array<BlockRef & { via: "push" | "above" }>;
}

export type WireTouchRole = "powers" | "powered_by" | "side_input" | "watched_by";

export interface WireTouch extends BlockRef {
  role: WireTouchRole;
}

export interface WireNetworkWiring {
  id: number;
  wireCount: number;
  bounds: { min: Pos3; max: Pos3 };
  wires: Pos3[];
  components: WireTouch[];
  poweredBlocks: BlockRef[];
}

export interface ComponentWiring {
  pos: Pos3;
  block: string;
  facing?: Facing6;
  mode?: string;
  delay?: number;
  attachedTo?: BlockRef | null;
  readsFrom?: (BlockRef & { through?: BlockRef }) | null;
  sideInputs?: BlockRef[];
  powers: BlockRef[];
}

export interface WiringReport {
  hoppers: HopperWiring[];
  networks: WireNetworkWiring[];
  components: ComponentWiring[];
}

const WIRE_SIDES = ["north", "east", "south", "west"] as const;
type Side = (typeof WIRE_SIDES)[number];
const SIDE_STEP: Record<Side, [number, number]> = {
  north: [0, -1],
  east: [1, 0],
  south: [0, 1],
  west: [-1, 0],
};
const SIDE_OPP: Record<Side, Side> = {
  north: "south",
  east: "west",
  south: "north",
  west: "east",
};
const ALL_DIRS: Facing6[] = ["north", "south", "east", "west", "up", "down"];

const CONTAINER_IDS = new Set([
  "chest",
  "trapped_chest",
  "barrel",
  "hopper",
  "dropper",
  "dispenser",
  "crafter",
  "furnace",
  "blast_furnace",
  "smoker",
  "brewing_stand",
  "composter",
  "chiseled_bookshelf",
  "jukebox",
  "decorated_pot",
  "shulker_box",
  "copper_chest",
]);

const ANALOG_EXTRA_IDS = new Set([
  "cauldron",
  "water_cauldron",
  "lava_cauldron",
  "powder_snow_cauldron",
  "lectern",
  "cake",
  "beehive",
  "bee_nest",
  "respawn_anchor",
  "end_portal_frame",
  "sculk_sensor",
  "calibrated_sculk_sensor",
]);

const REDSTONE_ACTIVE_COMPONENTS = new Set([
  "piston",
  "sticky_piston",
  "dispenser",
  "dropper",
  "crafter",
  "redstone_lamp",
  "hopper",
  "note_block",
  "tnt",
  "bell",
  "powered_rail",
  "activator_rail",
  "target",
  "command_block",
  "repeating_command_block",
  "chain_command_block",
]);

const REDSTONE_SOURCES = new Set([
  "redstone_block",
  "redstone_torch",
  "redstone_wall_torch",
  "lever",
  "daylight_detector",
  "detector_rail",
  "lectern",
  "lightning_rod",
  "sculk_sensor",
  "calibrated_sculk_sensor",
  "trapped_chest",
  "tripwire_hook",
  "target",
]);

export function isContainerBlock(id: string): boolean {
  return (
    CONTAINER_IDS.has(id) ||
    id.endsWith("_shulker_box") ||
    id.endsWith("_copper_chest")
  );
}

function isCopperBulb(id: string): boolean {
  return id === "copper_bulb" || id.endsWith("_copper_bulb");
}

function isAnalogSource(id: string): boolean {
  return isContainerBlock(id) || isCopperBulb(id) || ANALOG_EXTRA_IDS.has(id);
}

function isRedstonePowerable(id: string): boolean {
  return (
    REDSTONE_ACTIVE_COMPONENTS.has(id) ||
    isCopperBulb(id) ||
    id.endsWith("_door") ||
    id.endsWith("_trapdoor") ||
    id.endsWith("_fence_gate")
  );
}

function isRedstoneSource(id: string): boolean {
  return REDSTONE_SOURCES.has(id) || id.endsWith("_button") || id.endsWith("_pressure_plate");
}

function isCardinal(d: string | undefined): d is Direction {
  return d === "north" || d === "south" || d === "east" || d === "west";
}

function isFacing6(d: string | undefined): d is Facing6 {
  return isCardinal(d) || d === "up" || d === "down";
}

function oppositeFacing6(d: Facing6): Facing6 {
  if (d === "up") return "down";
  if (d === "down") return "up";
  return oppositeDir(d);
}

function wireSidesFor(grid: VoxelGrid, x: number, y: number, z: number, block: BlockSpec): Record<Side, "up" | "side" | "none"> {
  const st = block.states ?? {};
  if (WIRE_SIDES.some((s) => st[s] !== undefined)) {
    return {
      north: (st.north as "up" | "side" | "none") ?? "none",
      east: (st.east as "up" | "side" | "none") ?? "none",
      south: (st.south as "up" | "side" | "none") ?? "none",
      west: (st.west as "up" | "side" | "none") ?? "none",
    };
  }
  return computeWireSides(grid, x, y, z);
}

function sortPos(a: Pos3, b: Pos3): number {
  return a[1] - b[1] || a[2] - b[2] || a[0] - b[0];
}

function fmtPos(p: Pos3): string {
  return `(${p[0]},${p[1]},${p[2]})`;
}

function fmtRef(r: BlockRef): string {
  return `${r.block}@${fmtPos(r.pos)}`;
}

export function analyzeWiring(grid: VoxelGrid): WiringReport {
  const entries = grid.entries();

  // 1. Hoppers
  const hopperPushTargets = new Map<string, Array<BlockRef & { via: "push" | "above" }>>();
  const hopperEntries: Array<{ pos: Pos3; facing: Facing6 }> = [];

  for (const e of entries) {
    if (e.block.id !== "hopper") continue;
    const facing: Facing6 = isFacing6(e.block.states?.facing) ? e.block.states!.facing : "down";
    const pos: Pos3 = [e.x, e.y, e.z];
    hopperEntries.push({ pos, facing });
    const v = dirVector(facing);
    const targetKey = keyOf(e.x + v.x, e.y + v.y, e.z + v.z);
    let list = hopperPushTargets.get(targetKey);
    if (!list) {
      list = [];
      hopperPushTargets.set(targetKey, list);
    }
    list.push({ pos, block: "hopper", via: "push" });
  }

  const hoppers: HopperWiring[] = [];
  for (const { pos, facing } of hopperEntries) {
    const [x, y, z] = pos;
    const v = dirVector(facing);
    const outPos: Pos3 = [x + v.x, y + v.y, z + v.z];
    const outBlock = grid.get(outPos[0], outPos[1], outPos[2]);
    const outputsTo = outBlock
      ? { pos: outPos, block: outBlock.id, container: isContainerBlock(outBlock.id) }
      : null;

    const fedBy: Array<BlockRef & { via: "push" | "above" }> = [];
    const seenFeed = new Set<string>();
    const pushers = hopperPushTargets.get(keyOf(x, y, z)) ?? [];
    for (const p of pushers) {
      const k = keyOf(p.pos[0], p.pos[1], p.pos[2]);
      seenFeed.add(k);
      fedBy.push(p);
    }
    const above = grid.get(x, y + 1, z);
    if (above && isContainerBlock(above.id)) {
      const ak = keyOf(x, y + 1, z);
      if (!seenFeed.has(ak)) {
        fedBy.push({ pos: [x, y + 1, z], block: above.id, via: "above" });
      }
    }
    fedBy.sort((a, b) => sortPos(a.pos, b.pos));
    hoppers.push({ pos, facing, outputsTo, fedBy });
  }
  hoppers.sort((a, b) => sortPos(a.pos, b.pos));

  // 2. Redstone wire networks
  const wireMap = new Map<string, { pos: Pos3; sides: Record<Side, "up" | "side" | "none"> }>();
  for (const e of entries) {
    if (e.block.id !== "redstone_wire") continue;
    const pos: Pos3 = [e.x, e.y, e.z];
    wireMap.set(keyOf(e.x, e.y, e.z), { pos, sides: wireSidesFor(grid, e.x, e.y, e.z, e.block) });
  }

  const visitedWires = new Set<string>();
  const networks: WireNetworkWiring[] = [];

  for (const [startKey, startWire] of wireMap) {
    if (visitedWires.has(startKey)) continue;
    const queue: string[] = [startKey];
    visitedWires.add(startKey);
    const groupKeys: string[] = [];

    let head = 0;
    while (head < queue.length) {
      const ck = queue[head++];
      groupKeys.push(ck);
      const cur = wireMap.get(ck)!;
      const [x, y, z] = cur.pos;
      const canStepUp = !isConductor(grid.get(x, y + 1, z));

      for (const s of WIRE_SIDES) {
        if (cur.sides[s] === "none") continue;
        const [dx, dz] = SIDE_STEP[s];
        const opp = SIDE_OPP[s];

        // Same Y neighbor
        const sameKey = keyOf(x + dx, y, z + dz);
        const sameWire = wireMap.get(sameKey);
        if (sameWire && sameWire.sides[opp] !== "none" && !visitedWires.has(sameKey)) {
          visitedWires.add(sameKey);
          queue.push(sameKey);
        }

        // Step up (y + 1)
        if (canStepUp) {
          const upKey = keyOf(x + dx, y + 1, z + dz);
          const upWire = wireMap.get(upKey);
          if (upWire && upWire.sides[opp] !== "none" && !visitedWires.has(upKey)) {
            visitedWires.add(upKey);
            queue.push(upKey);
          }
        }

        // Step down (y - 1)
        if (!isConductor(grid.get(x + dx, y, z + dz))) {
          const downKey = keyOf(x + dx, y - 1, z + dz);
          const downWire = wireMap.get(downKey);
          if (downWire && downWire.sides[opp] !== "none" && !visitedWires.has(downKey)) {
            visitedWires.add(downKey);
            queue.push(downKey);
          }
        }
      }
    }

    const wirePositions: Pos3[] = [];
    const compTouches = new Map<string, WireTouch>();
    const solidBlocks = new Map<string, BlockRef>();

    const addTouch = (pos: Pos3, block: string, role: WireTouchRole) => {
      const k = `${keyOf(pos[0], pos[1], pos[2])}:${role}`;
      if (!compTouches.has(k)) {
        compTouches.set(k, { pos, block, role });
      }
    };
    const addSolid = (pos: Pos3, block: string) => {
      const k = keyOf(pos[0], pos[1], pos[2]);
      if (!solidBlocks.has(k)) {
        solidBlocks.set(k, { pos, block });
      }
    };

    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;

    for (const wk of groupKeys) {
      const w = wireMap.get(wk)!;
      const [x, y, z] = w.pos;
      wirePositions.push(w.pos);
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (z < minZ) minZ = z;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
      if (z > maxZ) maxZ = z;

      // Block directly below wire (wire always powers block below)
      const below = grid.get(x, y - 1, z);
      if (below && below.id !== "redstone_wire") {
        const bPos: Pos3 = [x, y - 1, z];
        if (below.id === "observer") {
          const f = isFacing6(below.states?.facing) ? below.states!.facing : "south";
          if (f === "up") addTouch(bPos, below.id, "watched_by");
          else if (f === "down") addTouch(bPos, below.id, "powered_by");
        } else if (isRedstonePowerable(below.id)) {
          addTouch(bPos, below.id, "powers");
        } else if (isRedstoneSource(below.id)) {
          addTouch(bPos, below.id, "powered_by");
        } else if (isConductor(below)) {
          addSolid(bPos, below.id);
        }
      }

      // Block directly above wire (check sources above or observer watching down)
      const above = grid.get(x, y + 1, z);
      if (above && above.id !== "redstone_wire") {
        const aPos: Pos3 = [x, y + 1, z];
        if (above.id === "observer") {
          const f = isFacing6(above.states?.facing) ? above.states!.facing : "south";
          if (f === "down") addTouch(aPos, above.id, "watched_by");
          else if (f === "up") addTouch(aPos, above.id, "powered_by");
        } else if (above.id === "redstone_torch" || above.id === "redstone_wall_torch" || above.id === "redstone_block") {
          addTouch(aPos, above.id, "powered_by");
        }
      }

      // Horizontal sides
      for (const s of WIRE_SIDES) {
        const [dx, dz] = SIDE_STEP[s];
        const nx = x + dx;
        const nz = z + dz;
        const rel = grid.get(nx, y, nz);
        if (!rel || rel.id === "redstone_wire") continue;
        const nPos: Pos3 = [nx, y, nz];

        // Observer watching the wire doesn't cause wire connection, so check regardless of w.sides[s]
        if (rel.id === "observer") {
          const f = isFacing6(rel.states?.facing) ? rel.states!.facing : "south";
          if (f === SIDE_OPP[s]) {
            addTouch(nPos, rel.id, "watched_by");
          } else if (f === s) {
            addTouch(nPos, rel.id, "powered_by");
          }
          continue;
        }

        // Only consider other horizontal neighbors if wire connects/points toward side s
        if (w.sides[s] === "none") continue;

        if (rel.id === "repeater") {
          const f = isCardinal(rel.states?.facing) ? rel.states!.facing : "north";
          if (f === SIDE_OPP[s]) addTouch(nPos, rel.id, "powers");
          else if (f === s) addTouch(nPos, rel.id, "powered_by");
        } else if (rel.id === "comparator") {
          const f = isCardinal(rel.states?.facing) ? rel.states!.facing : "north";
          if (f === SIDE_OPP[s]) addTouch(nPos, rel.id, "powers");
          else if (f === s) addTouch(nPos, rel.id, "powered_by");
          else addTouch(nPos, rel.id, "side_input");
        } else if (rel.id === "redstone_torch" || rel.id === "redstone_wall_torch") {
          addTouch(nPos, rel.id, "powered_by");
        } else if (isRedstonePowerable(rel.id)) {
          addTouch(nPos, rel.id, "powers");
          if (isRedstoneSource(rel.id)) addTouch(nPos, rel.id, "powered_by");
        } else if (isRedstoneSource(rel.id)) {
          addTouch(nPos, rel.id, "powered_by");
        } else if (isConductor(rel)) {
          addSolid(nPos, rel.id);
        }
      }
    }

    wirePositions.sort(sortPos);
    const components = [...compTouches.values()].sort(
      (a, b) => sortPos(a.pos, b.pos) || a.role.localeCompare(b.role),
    );
    const poweredBlocks = [...solidBlocks.values()].sort((a, b) => sortPos(a.pos, b.pos));

    networks.push({
      id: 0,
      wireCount: wirePositions.length,
      bounds: { min: [minX, minY, minZ], max: [maxX, maxY, maxZ] },
      wires: wirePositions,
      components,
      poweredBlocks,
    });
  }

  networks.sort((a, b) => b.wireCount - a.wireCount || sortPos(a.bounds.min, b.bounds.min));
  networks.forEach((n, i) => {
    n.id = i + 1;
  });

  // 3. Torches, repeaters, comparators, observers
  const components: ComponentWiring[] = [];

  for (const e of entries) {
    const id = e.block.id;
    const pos: Pos3 = [e.x, e.y, e.z];
    const st = e.block.states ?? {};

    if (id === "redstone_torch" || id === "redstone_wall_torch") {
      let attachPos: Pos3;
      let facing: Facing6 | undefined;
      if (id === "redstone_wall_torch") {
        const f: Direction = isCardinal(st.facing) ? st.facing : "north";
        facing = f;
        const v = dirVector(f);
        attachPos = [e.x - v.x, e.y, e.z - v.z];
      } else {
        attachPos = [e.x, e.y - 1, e.z];
      }
      const attachBlock = grid.get(attachPos[0], attachPos[1], attachPos[2]);
      const attachedTo: BlockRef | null = attachBlock ? { pos: attachPos, block: attachBlock.id } : null;

      const powers: BlockRef[] = [];
      for (const dir of ALL_DIRS) {
        const v = dirVector(dir);
        const np: Pos3 = [e.x + v.x, e.y + v.y, e.z + v.z];
        if (np[0] === attachPos[0] && np[1] === attachPos[1] && np[2] === attachPos[2]) continue;
        const nb = grid.get(np[0], np[1], np[2]);
        if (!nb) continue;
        if (dir === "up") {
          // Strongly powers block directly above (conductor or redstone component)
          if (isConductor(nb) || nb.id === "redstone_wire" || isRedstonePowerable(nb.id)) {
            powers.push({ pos: np, block: nb.id });
          }
        } else {
          // Sideways / below: powers wire, powerable components, or diodes reading from torch
          if (nb.id === "redstone_wire" || isRedstonePowerable(nb.id)) {
            powers.push({ pos: np, block: nb.id });
          } else if ((nb.id === "repeater" || nb.id === "comparator") && isCardinal(dir)) {
            const df = isCardinal(nb.states?.facing) ? nb.states!.facing : "north";
            if (df === oppositeDir(dir) || (nb.id === "comparator" && df !== dir)) {
              powers.push({ pos: np, block: nb.id });
            }
          }
        }
      }
      powers.sort((a, b) => sortPos(a.pos, b.pos));
      components.push({ pos, block: id, ...(facing ? { facing } : {}), attachedTo, powers });
    } else if (id === "repeater") {
      const f: Direction = isCardinal(st.facing) ? st.facing : "north";
      const delay = st.delay ? Number(st.delay) : 1;
      const inVec = dirVector(f);
      const outVec = dirVector(oppositeDir(f));
      const inPos: Pos3 = [e.x + inVec.x, e.y, e.z + inVec.z];
      const outPos: Pos3 = [e.x + outVec.x, e.y, e.z + outVec.z];
      const inBlock = grid.get(inPos[0], inPos[1], inPos[2]);
      const outBlock = grid.get(outPos[0], outPos[1], outPos[2]);

      const sideInputs: BlockRef[] = [];
      for (const sd of [leftOf(f), rightOf(f)]) {
        const sv = dirVector(sd);
        const sp: Pos3 = [e.x + sv.x, e.y, e.z + sv.z];
        const sb = grid.get(sp[0], sp[1], sp[2]);
        if (sb && (sb.id === "repeater" || sb.id === "comparator")) {
          const sf = isCardinal(sb.states?.facing) ? sb.states!.facing : "north";
          if (sf === sd) sideInputs.push({ pos: sp, block: sb.id });
        }
      }

      components.push({
        pos,
        block: "repeater",
        facing: f,
        delay,
        readsFrom: inBlock ? { pos: inPos, block: inBlock.id } : null,
        ...(sideInputs.length > 0 ? { sideInputs } : {}),
        powers: outBlock ? [{ pos: outPos, block: outBlock.id }] : [],
      });
    } else if (id === "comparator") {
      const f: Direction = isCardinal(st.facing) ? st.facing : "north";
      const mode = st.mode ?? "compare";
      const inVec = dirVector(f);
      const outVec = dirVector(oppositeDir(f));
      const rear1Pos: Pos3 = [e.x + inVec.x, e.y, e.z + inVec.z];
      const rear1 = grid.get(rear1Pos[0], rear1Pos[1], rear1Pos[2]);
      const outPos: Pos3 = [e.x + outVec.x, e.y, e.z + outVec.z];
      const outBlock = grid.get(outPos[0], outPos[1], outPos[2]);

      let readsFrom: (BlockRef & { through?: BlockRef }) | null = null;
      if (rear1) {
        if (isAnalogSource(rear1.id)) {
          readsFrom = { pos: rear1Pos, block: rear1.id };
        } else if (isConductor(rear1)) {
          const rear2Pos: Pos3 = [rear1Pos[0] + inVec.x, e.y, rear1Pos[2] + inVec.z];
          const rear2 = grid.get(rear2Pos[0], rear2Pos[1], rear2Pos[2]);
          if (rear2 && isAnalogSource(rear2.id)) {
            readsFrom = { pos: rear2Pos, block: rear2.id, through: { pos: rear1Pos, block: rear1.id } };
          } else {
            readsFrom = { pos: rear1Pos, block: rear1.id };
          }
        } else {
          readsFrom = { pos: rear1Pos, block: rear1.id };
        }
      }

      const sideInputs: BlockRef[] = [];
      for (const sd of [leftOf(f), rightOf(f)]) {
        const sv = dirVector(sd);
        const sp: Pos3 = [e.x + sv.x, e.y, e.z + sv.z];
        const sb = grid.get(sp[0], sp[1], sp[2]);
        if (!sb) continue;
        if (sb.id === "redstone_wire") {
          const sides = wireSidesFor(grid, sp[0], sp[1], sp[2], sb);
          if (sides[oppositeDir(sd)] !== "none") sideInputs.push({ pos: sp, block: sb.id });
        } else if (sb.id === "repeater" || sb.id === "comparator") {
          const sf = isCardinal(sb.states?.facing) ? sb.states!.facing : "north";
          if (sf === sd) sideInputs.push({ pos: sp, block: sb.id });
        } else if (sb.id === "redstone_block") {
          sideInputs.push({ pos: sp, block: sb.id });
        }
      }

      components.push({
        pos,
        block: "comparator",
        facing: f,
        mode,
        readsFrom,
        ...(sideInputs.length > 0 ? { sideInputs } : {}),
        powers: outBlock ? [{ pos: outPos, block: outBlock.id }] : [],
      });
    } else if (id === "observer") {
      const f: Facing6 = isFacing6(st.facing) ? st.facing : "south";
      const watchVec = dirVector(f);
      const outVec = dirVector(oppositeFacing6(f));
      const watchPos: Pos3 = [e.x + watchVec.x, e.y + watchVec.y, e.z + watchVec.z];
      const outPos: Pos3 = [e.x + outVec.x, e.y + outVec.y, e.z + outVec.z];
      const watchBlock = grid.get(watchPos[0], watchPos[1], watchPos[2]);
      const outBlock = grid.get(outPos[0], outPos[1], outPos[2]);

      components.push({
        pos,
        block: "observer",
        facing: f,
        readsFrom: watchBlock ? { pos: watchPos, block: watchBlock.id } : null,
        powers: outBlock ? [{ pos: outPos, block: outBlock.id }] : [],
      });
    }
  }
  components.sort((a, b) => sortPos(a.pos, b.pos) || a.block.localeCompare(b.block));

  return { hoppers, networks, components };
}

function groupBlocksSummary(blocks: BlockRef[], maxItems = 6): string {
  const counts = new Map<string, number>();
  for (const b of blocks) counts.set(b.block, (counts.get(b.block) ?? 0) + 1);
  const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const shown = sorted.slice(0, maxItems).map(([id, n]) => (n > 1 ? `${id} x${n}` : id));
  if (sorted.length > maxItems) shown.push(`+${sorted.length - maxItems} more`);
  return shown.join(", ");
}

function formatHopperLine(h: HopperWiring): string {
  const outStr = h.outputsTo
    ? `${fmtRef(h.outputsTo)}${h.outputsTo.container ? "" : " [non-container]"}`
    : "nothing";
  const fedStr =
    h.fedBy.length === 0
      ? ""
      : ` | fed by: ${h.fedBy.slice(0, 4).map((f) => `${fmtRef(f)}${f.via === "above" ? " (above)" : ""}`).join(", ")}${h.fedBy.length > 4 ? ` +${h.fedBy.length - 4} more` : ""}`;
  return `${fmtPos(h.pos)} [${h.facing}] -> ${outStr}${fedStr}`;
}

function formatComponentLine(c: ComponentWiring): string {
  const metaParts: string[] = [];
  if (c.facing) metaParts.push(c.facing);
  if (c.delay !== undefined) metaParts.push(`d=${c.delay}`);
  if (c.mode && c.mode !== "compare") metaParts.push(c.mode);
  const meta = metaParts.length > 0 ? ` [${metaParts.join(", ")}]` : "";

  let src: string;
  if (c.block === "redstone_torch" || c.block === "redstone_wall_torch") {
    src = `on ${c.attachedTo ? fmtRef(c.attachedTo) : "nothing"}`;
  } else if (c.block === "observer") {
    src = `watches ${c.readsFrom ? fmtRef(c.readsFrom) : "nothing"}`;
  } else {
    const r = c.readsFrom;
    src = r
      ? r.through
        ? `reads ${fmtRef(r)} via ${fmtRef(r.through)}`
        : `reads ${fmtRef(r)}`
      : "reads nothing";
    if (c.sideInputs && c.sideInputs.length > 0) {
      src += ` (side: ${c.sideInputs.map(fmtRef).join(", ")})`;
    }
  }

  const pwr =
    c.powers.length === 0
      ? "nothing"
      : c.powers.slice(0, 4).map(fmtRef).join(", ") +
        (c.powers.length > 4 ? ` +${c.powers.length - 4} more` : "");
  return `${c.block}@${fmtPos(c.pos)}${meta}: ${src} -> powers ${pwr}`;
}

export function formatWiringReport(report: WiringReport): string {
  const { hoppers, networks, components } = report;
  if (hoppers.length === 0 && networks.length === 0 && components.length === 0) {
    return "";
  }

  const lines: string[] = ["Wiring:"];

  // Hoppers
  if (hoppers.length > 0) {
    lines.push(`  Hoppers (${hoppers.length}):`);
    // Group hoppers with identical (facing, output-block-type, fedBy-block-types) when >= 3 match
    const hopperGroups = new Map<string, HopperWiring[]>();
    for (const h of hoppers) {
      const outSig = h.outputsTo ? `${h.outputsTo.block}${h.outputsTo.container ? "" : "!"}` : "nothing";
      const fedSig = h.fedBy.map((f) => `${f.block}:${f.via}`).sort().join(",");
      const key = `${h.facing}|${outSig}|${fedSig}`;
      let arr = hopperGroups.get(key);
      if (!arr) {
        arr = [];
        hopperGroups.set(key, arr);
      }
      arr.push(h);
    }

    const hopperLines: string[] = [];
    for (const group of hopperGroups.values()) {
      if (group.length >= 3) {
        const sample = group[0];
        const outStr = sample.outputsTo
          ? `${sample.outputsTo.block}${sample.outputsTo.container ? "" : " [non-container]"}`
          : "nothing";
        const fedStr =
          sample.fedBy.length === 0
            ? ""
            : ` | fed by: ${sample.fedBy.map((f) => `${f.block}${f.via === "above" ? " (above)" : ""}`).join(", ")}`;
        const samples = group.slice(0, 3).map((h) => fmtPos(h.pos)).join(", ");
        const more = group.length > 3 ? ` +${group.length - 3} more` : "";
        hopperLines.push(`${group.length}x [${sample.facing}] -> ${outStr}${fedStr} (${samples}${more})`);
      } else {
        for (const h of group) hopperLines.push(formatHopperLine(h));
      }
    }

    for (const l of hopperLines.slice(0, 16)) lines.push(`    ${l}`);
    if (hopperLines.length > 16) {
      lines.push(`    ... +${hopperLines.length - 16} more (see manifest.json)`);
    }
  }

  // Wire networks
  if (networks.length > 0) {
    lines.push(`  Wire networks (${networks.length}):`);
    for (const net of networks.slice(0, 16)) {
      const span =
        net.wireCount === 1
          ? fmtPos(net.bounds.min)
          : `${fmtPos(net.bounds.min)}..${fmtPos(net.bounds.max)}`;
      const parts: string[] = [];
      if (net.components.length > 0) {
        const roleTag = (r: WireTouchRole) =>
          r === "powers" ? "" : r === "powered_by" ? " [in]" : r === "side_input" ? " [side]" : " [watched]";
        const shown = net.components.slice(0, 8).map((c) => `${fmtRef(c)}${roleTag(c.role)}`);
        if (net.components.length > 8) shown.push(`+${net.components.length - 8} more`);
        parts.push(`touches ${shown.join(", ")}`);
      }
      if (net.poweredBlocks.length > 0) {
        parts.push(`powers ${groupBlocksSummary(net.poweredBlocks, 5)}`);
      }
      if (parts.length === 0) parts.push("touches nothing");
      lines.push(`    #${net.id} (${net.wireCount} wire${net.wireCount === 1 ? "" : "s"}, ${span}): ${parts.join("; ")}`);
    }
    if (networks.length > 16) {
      lines.push(`    ... +${networks.length - 16} more (see manifest.json)`);
    }
  }

  // Components (torches, repeaters, comparators, observers)
  if (components.length > 0) {
    lines.push(`  Components (${components.length}):`);
    const compGroups = new Map<string, ComponentWiring[]>();
    for (const c of components) {
      const srcSig =
        c.block === "redstone_torch" || c.block === "redstone_wall_torch"
          ? c.attachedTo?.block ?? "nothing"
          : c.readsFrom
            ? c.readsFrom.through
              ? `${c.readsFrom.block}@via:${c.readsFrom.through.block}`
              : c.readsFrom.block
            : "nothing";
      const sideSig = (c.sideInputs ?? []).map((s) => s.block).sort().join(",");
      const pwrSig = c.powers.map((p) => p.block).sort().join(",") || "nothing";
      const key = `${c.block}|${c.facing ?? ""}|${c.delay ?? ""}|${c.mode ?? ""}|${srcSig}|${sideSig}|${pwrSig}`;
      let arr = compGroups.get(key);
      if (!arr) {
        arr = [];
        compGroups.set(key, arr);
      }
      arr.push(c);
    }

    const compLines: string[] = [];
    for (const group of compGroups.values()) {
      if (group.length >= 3) {
        const s = group[0];
        const metaParts: string[] = [];
        if (s.facing) metaParts.push(s.facing);
        if (s.delay !== undefined) metaParts.push(`d=${s.delay}`);
        if (s.mode && s.mode !== "compare") metaParts.push(s.mode);
        const meta = metaParts.length > 0 ? ` [${metaParts.join(", ")}]` : "";

        let src: string;
        if (s.block === "redstone_torch" || s.block === "redstone_wall_torch") {
          src = `on ${s.attachedTo ? s.attachedTo.block : "nothing"}`;
        } else if (s.block === "observer") {
          src = `watches ${s.readsFrom ? s.readsFrom.block : "nothing"}`;
        } else {
          src = s.readsFrom
            ? s.readsFrom.through
              ? `reads ${s.readsFrom.block} via ${s.readsFrom.through.block}`
              : `reads ${s.readsFrom.block}`
            : "reads nothing";
        }
        const pwr = s.powers.length === 0 ? "nothing" : groupBlocksSummary(s.powers, 4);
        const samples = group.slice(0, 3).map((c) => fmtPos(c.pos)).join(", ");
        const more = group.length > 3 ? ` +${group.length - 3} more` : "";
        compLines.push(`${group.length}x ${s.block}${meta}: ${src} -> powers ${pwr} (${samples}${more})`);
      } else {
        for (const c of group) compLines.push(formatComponentLine(c));
      }
    }

    for (const l of compLines.slice(0, 24)) lines.push(`    ${l}`);
    if (compLines.length > 24) {
      lines.push(`    ... +${compLines.length - 24} more (see manifest.json)`);
    }
  }

  return lines.join("\n");
}
