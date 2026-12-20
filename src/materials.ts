import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { isSlabId, type BlockSpec } from "./voxel";

const NO_ITEM = new Set(["air", "cave_air", "void_air", "piston_head", "moving_piston", "fire", "soul_fire",
  "bubble_column", "nether_portal", "end_portal", "end_gateway", "frosted_ice"]);

const RENAMED: Record<string, string> = {
  redstone_wire: "redstone",
  tripwire: "string",
  water: "water_bucket",
  lava: "lava_bucket",
  powder_snow: "powder_snow_bucket",
  redstone_wall_torch: "redstone_torch",
  wall_torch: "torch",
  soul_wall_torch: "soul_torch",
  copper_wall_torch: "copper_torch",
  cocoa: "cocoa_beans",
  sweet_berry_bush: "sweet_berries",
  carrots: "carrot",
  potatoes: "potato",
  beetroots: "beetroot_seeds",
  wheat: "wheat_seeds",
  melon_stem: "melon_seeds",
  pumpkin_stem: "pumpkin_seeds",
  bamboo_sapling: "bamboo",
  cave_vines: "glow_berries",
  cave_vines_plant: "glow_berries",
  kelp_plant: "kelp",
  big_dripleaf_stem: "big_dripleaf",
  tall_seagrass: "seagrass",
  twisting_vines_plant: "twisting_vines",
  weeping_vines_plant: "weeping_vines",
};

/** The item a survival player spends to place one of these blocks, and how many. */
export function itemFor(block: BlockSpec): [string, number] | null {
  const id = block.id;
  if (NO_ITEM.has(id)) return null;
  const s = block.states ?? {};
  if ((id === "water" || id === "lava") && s.level !== undefined && s.level !== "0") return null;
  if (id.endsWith("_door") || id.endsWith("_bed") || id === "tall_grass" || id === "large_fern" || id.endsWith("_tall_flower")
    || ["sunflower", "lilac", "rose_bush", "peony", "pitcher_plant"].includes(id)) {
    if (s.half === "upper" || s.part === "head") return null;
  }
  if (id.startsWith("potted_")) return ["flower_pot", 1];
  if (id.endsWith("_wall_sign")) return [id.replace("_wall_sign", "_sign"), 1];
  if (id.endsWith("_wall_hanging_sign")) return [id.replace("_wall_hanging_sign", "_hanging_sign"), 1];
  if (id.endsWith("_wall_banner")) return [id.replace("_wall_banner", "_banner"), 1];
  if (id.endsWith("_wall_head") || id.endsWith("_wall_skull")) return [id.replace("_wall_", "_"), 1];
  if (id.endsWith("_wall_fan")) return [id.replace("_wall_fan", "_fan"), 1];
  if (isSlabId(id) && s.type === "double") return [id, 2];
  for (const key of ["candles", "pickles", "eggs", "flower_amount", "segment_amount"]) {
    if (s[key] !== undefined) return [id, Number(s[key]) || 1];
  }
  if (id === "snow" && s.layers) return ["snow", Number(s.layers) || 1];
  if (s.waterlogged === "true") return [RENAMED[id] ?? id, 1];
  return [RENAMED[id] ?? id, 1];
}

export function materialsOf(blocks: Iterable<BlockSpec>): Map<string, number> {
  const need = new Map<string, number>();
  for (const b of blocks) {
    const item = itemFor(b);
    if (!item) continue;
    need.set(item[0], (need.get(item[0]) ?? 0) + item[1]);
    if (b.states?.waterlogged === "true") need.set("water_bucket", (need.get("water_bucket") ?? 0) + 1);
    const items = (b.nbt as { Items?: Array<{ id?: string; count?: number; Count?: number }> } | undefined)?.Items;
    if (Array.isArray(items)) for (const it of items) {
      if (!it?.id) continue;
      const k = String(it.id).replace(/^minecraft:/, "");
      need.set(k, (need.get(k) ?? 0) + Number(it.count ?? it.Count ?? 1));
    }
  }
  return need;
}

interface Owned { totals: Map<string, number>; containers: number; server: string }

/** Items in chests the player has opened on the current server, from the mod's container memory. */
export function ownedNear(start: string): Owned | null {
  let dir = start;
  for (let i = 0; i < 6; i++) {
    const ctx = join(dir, "context.json");
    const mem = join(dirname(dir), "containers");
    if (existsSync(ctx) && existsSync(mem)) {
      let server = "";
      try { server = String(JSON.parse(readFileSync(ctx, "utf8"))?.server?.ip ?? ""); } catch { /* no context */ }
      if (!server) return null;
      const totals = new Map<string, number>();
      let containers = 0;
      for (const f of readdirSync(mem)) {
        if (!f.endsWith(".json")) continue;
        try {
          const data = JSON.parse(readFileSync(join(mem, f), "utf8"));
          if (String(data.server ?? "").toLowerCase() !== server.toLowerCase()) continue;
          for (const e of data.entries ?? []) {
            containers++;
            for (const [k, v] of Object.entries(e.items ?? {})) {
              const id = k.replace(/^minecraft:/, "");
              totals.set(id, (totals.get(id) ?? 0) + Number(v));
            }
          }
        } catch { /* skip unreadable file */ }
      }
      return { totals, containers, server };
    }
    const up = dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  return null;
}

export function formatMaterials(need: Map<string, number>, owned: Owned | null, limit = 25): string {
  const rows = [...need.entries()].sort((a, b) => b[1] - a[1]);
  if (rows.length === 0) return "Materials: none";
  const lines: string[] = [];
  if (owned) {
    const short = rows.filter(([k, n]) => (owned.totals.get(k) ?? 0) < n);
    lines.push(`Materials (${rows.length} kinds; "have" counts ${owned.containers} containers the player opened on ${owned.server}${short.length ? `; short on ${short.length}` : ""}):`);
    for (const [k, n] of rows.slice(0, limit)) {
      const have = owned.totals.get(k) ?? 0;
      lines.push(`  ${String(n).padStart(6)}  ${k.padEnd(28)} have ${have}${have < n ? `  (short ${n - have})` : ""}`);
    }
  } else {
    lines.push(`Materials (${rows.length} kinds):`);
    for (const [k, n] of rows.slice(0, limit)) lines.push(`  ${String(n).padStart(6)}  ${k}`);
  }
  if (rows.length > limit) lines.push(`  ... +${rows.length - limit} more kinds in out/manifest.json`);
  return lines.join("\n");
}
