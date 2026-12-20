import { MINECRAFT_VERSION } from "./mojang";
import { type BlockSpec, isPaneId, isSlabId, isStairsId, isTrapdoorId } from "./voxel";

const fullTopFamilies = new Set([
  "andesite", "azalea", "basalt", "blackstone", "block", "bookshelf", "box", "bricks", "bulb", "calcite",
  "cinnabar", "cobblestone", "concrete", "copper", "deepslate", "diorite", "dirt", "froglight", "furnace",
  "glass", "granite", "grate", "gravel", "hyphae", "ice", "log", "mud", "nylium", "obsidian", "ore", "pillar",
  "planks", "powder", "prismarine", "pumpkin", "sand", "sandstone", "spawner", "sponge", "stone", "sulfur",
  "terracotta", "tiles", "tuff", "wood", "wool",
]);

const fullTops = new Set([
  "ancient_debris", "bamboo_mosaic", "barrel", "barrier", "beacon", "bedrock", "bee_nest", "beehive",
  "budding_amethyst", "cartography_table", "chiseled_soulshale", "clay", "crafter", "crafting_table",
  "creaking_heart", "crimson_stem", "dispenser", "dropper", "fletching_table", "glowstone", "jack_o_lantern",
  "jigsaw", "jukebox", "lodestone", "loom", "mangrove_roots", "melon", "muddy_mangrove_roots", "mushroom_stem",
  "mycelium", "netherrack", "observer", "podzol", "redstone_lamp", "respawn_anchor", "scaffolding", "sculk",
  "sculk_catalyst", "sea_lantern", "shroomlight", "smithing_table", "smoker", "smooth_quartz", "soul_soil",
  "stripped_crimson_stem", "stripped_warped_stem", "target", "tnt", "vault", "warped_stem",
]);

function topSupport({ id, states: s = {} }: BlockSpec): "full" | "rigid" | "center" | "none" {
  if (id === "piston" || id === "sticky_piston") {
    if (s.extended !== "true" || s.facing === "down") return "full";
    return s.facing === "up" ? "none" : "center";
  }
  if (id === "piston_head") return s.facing === "up" ? "full" : s.facing === "down" ? "center" : "none";
  if (isSlabId(id)) return s.type === "top" || s.type === "double" ? "full" : "none";
  if (isStairsId(id)) return s.half === "top" ? "full" : "none";
  if (isTrapdoorId(id)) return s.half === "top" && s.open !== "true" ? "full" : "none";
  if (id === "snow") return s.layers === "8" ? "full" : "none";
  if (id === "honey_block") return MINECRAFT_VERSION === "26.4" ? "full" : "none";
  if (fullTops.has(id) || fullTopFamilies.has(id.slice(id.lastIndexOf("_") + 1))) return "full";
  if (id === "hopper" || id === "composter" || id === "cauldron" || id.endsWith("_cauldron")) return "rigid";
  if (isPaneId(id) || id.endsWith("_bars") || id.endsWith("_fence") || id.endsWith("_wall_hanging_sign")) return "center";
  if (id.endsWith("anvil") || id === "decorated_pot" || id === "dragon_egg" || id === "sniffer_egg") return "center";
  if (id.endsWith("_fence_gate")) return s.open === "true" ? "none" : "center";
  if (id.endsWith("_wall")) {
    const hasSide = ["north", "south", "east", "west"].some(d => (s[d] ?? "none") !== "none");
    return s.up !== "false" || hasSide ? "center" : "none";
  }
  if (id.endsWith("_hanging_sign")) return Number(s.rotation ?? 8) % 4 ? "center" : "none";
  if (id.endsWith("_chain")) return (s.axis ?? "y") === "y" ? "center" : "none";
  if (id.endsWith("_rod")) return !s.facing || s.facing === "up" || s.facing === "down" ? "center" : "none";
  if (id === "end_portal_frame") return s.eye === "true" ? "center" : "none";
  if (id === "chorus_plant") return s.up === "true" ? "center" : "none";
  if (id === "grindstone") return s.face === "floor" ? "center" : "none";
  if (id === "bell") return s.attachment?.endsWith("_wall") ? "none" : "center";
  if (id === "amethyst_cluster" || id.endsWith("_amethyst_bud") || id === "ice_crystal")
    return s.facing === "down" ? "center" : "none";
  if (id === "pointed_dripstone" || id === "sulfur_spike" || id === "icicle")
    return s.vertical_direction === "down" || (s.thickness ?? "tip") !== "tip" ? "center" : "none";
  return "none";
}

export function supportsRedstone(id: string, below: BlockSpec): boolean {
  const support = topSupport(below);
  if (support === "full") return true;
  if (id === "redstone_wire") return below.id === "hopper";
  if (id === "redstone_torch") return support === "center";
  if (id.endsWith("_pressure_plate")) return support === "center" || support === "rigid";
  if (id === "lever" || id.endsWith("_button")) return false;
  return support === "rigid";
}

const WIRE_SIDES = ["north", "east", "south", "west"] as const;
type Side = (typeof WIRE_SIDES)[number];
const STEP: Record<Side, [number, number]> = { north: [0, -1], east: [1, 0], south: [0, 1], west: [-1, 0] };
const OPPOSITE: Record<Side, Side> = { north: "south", east: "west", south: "north", west: "east" };

const neverConductor = new Set([
  "glass", "tinted_glass", "ice", "frosted_ice", "brittle_ice", "glowstone", "beacon", "redstone_block",
  "sea_lantern", "observer", "tnt", "scaffolding", "powder_snow", "chorus_flower", "bamboo", "moving_piston",
]);

const signalSources = new Set([
  "redstone_wire", "redstone_block", "redstone_torch", "redstone_wall_torch", "lever", "comparator",
  "daylight_detector", "detector_rail", "jukebox", "lectern", "lightning_rod", "sculk_sensor",
  "calibrated_sculk_sensor", "target", "trapped_chest", "tripwire_hook",
]);

interface WireGrid {
  get(x: number, y: number, z: number): BlockSpec | undefined;
  entries(): Array<{ x: number; y: number; z: number; block: BlockSpec }>;
}

export function fullCube(b: BlockSpec | undefined): boolean {
  if (!b) return false;
  const { id } = b;
  if (isSlabId(id)) return b.states?.type === "double";
  if (isStairsId(id) || isTrapdoorId(id) || id === "snow" || id === "piston_head") return false;
  if ((id === "piston" || id === "sticky_piston") && b.states?.extended === "true") return false;
  return topSupport(b) === "full";
}

export function isConductor(b: BlockSpec | undefined): boolean {
  if (!b || neverConductor.has(b.id) || b.id.endsWith("_glass") || b.id.endsWith("_leaves")) return false;
  return fullCube(b);
}

function wireConnects(b: BlockSpec | undefined, dir: Side | null): boolean {
  if (!b) return false;
  const facing = b.states?.facing;
  if (b.id === "redstone_wire") return true;
  if (b.id === "repeater") return dir !== null && (facing === dir || facing === OPPOSITE[dir]);
  if (b.id === "observer") return dir !== null && facing === dir;
  const source = signalSources.has(b.id) || b.id.endsWith("_button") || b.id.endsWith("_pressure_plate");
  return source && dir !== null;
}

/** Computes Minecraft wire connection sides for a wire at (x, y, z) without mutating the grid. */
export function computeWireSides(grid: WireGrid, x: number, y: number, z: number): Record<Side, "up" | "side" | "none"> {
  const canUp = !isConductor(grid.get(x, y + 1, z));
  const side = {} as Record<Side, "up" | "side" | "none">;
  for (const s of WIRE_SIDES) {
    const [dx, dz] = STEP[s];
    const rel = grid.get(x + dx, y, z + dz);
    side[s] = "none";
    if (canUp && rel && (isTrapdoorId(rel.id) || supportsRedstone("redstone_wire", rel))
      && grid.get(x + dx, y + 1, z + dz)?.id === "redstone_wire") {
      side[s] = fullCube(rel) ? "up" : "side";
      continue;
    }
    if (wireConnects(rel, s) || (!isConductor(rel) && grid.get(x + dx, y - 1, z + dz)?.id === "redstone_wire")) side[s] = "side";
  }
  const ns = side.north === "none" && side.south === "none";
  const ew = side.east === "none" && side.west === "none";
  if (ns) { if (side.west === "none") side.west = "side"; if (side.east === "none") side.east = "side"; }
  if (ew) { if (side.north === "none") side.north = "side"; if (side.south === "none") side.south = "side"; }
  return side;
}

/** Fills in north/east/south/west on wires that set none, the way the game does when a player places them. */
export function connectWires(grid: WireGrid): void {
  for (const { x, y, z, block } of grid.entries()) {
    if (block.id !== "redstone_wire") continue;
    const states = block.states ?? {};
    if (WIRE_SIDES.some(s => states[s] !== undefined)) continue;
    const side = computeWireSides(grid, x, y, z);
    block.states = { ...states, ...side, power: states.power ?? "0" };
  }
}
