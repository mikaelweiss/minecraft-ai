import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PNG } from "pngjs";
import type { BlockSpec } from "./voxel";

export const DEFAULT_TEXTURES_DIR =
  process.env.MINECRAFT_TEXTURES_DIR ??
  "/Users/mikaelweiss/code/minecraft/src/assets/minecraft/textures/block";

export interface Texture16 {
  width: number;
  height: number;
  data: Uint8Array; // RGBA, 16*16*4
}

const WOOD_TYPES = [
  "oak",
  "spruce",
  "birch",
  "jungle",
  "acacia",
  "dark_oak",
  "mangrove",
  "cherry",
  "bamboo",
  "crimson",
  "warped",
  "pale_oak",
];

const FALLBACK_COLORS: Record<string, [number, number, number, number]> = {
  oak: [162, 130, 78, 255],
  spruce: [114, 84, 48, 255],
  birch: [192, 175, 121, 255],
  dark_oak: [66, 43, 20, 255],
  cobblestone: [127, 127, 127, 255],
  stone: [135, 135, 135, 255],
  deepslate: [75, 75, 82, 255],
  brick: [150, 97, 83, 255],
  glass: [185, 225, 240, 145],
  lantern: [235, 178, 72, 255],
  wool: [232, 232, 228, 255],
  terracotta: [165, 108, 86, 255],
  grass: [108, 158, 72, 255],
  dirt: [134, 96, 67, 255],
  flower: [180, 90, 90, 255],
};

function makeSolidTexture(rgba: [number, number, number, number]): Texture16 {
  const data = new Uint8Array(16 * 16 * 4);
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      const idx = (y * 16 + x) * 4;
      const border = x === 0 || y === 0 || x === 15 || y === 15 ? -10 : 0;
      const grain = ((x * 13 + y * 7) % 5) * 3 - 6;
      data[idx] = Math.max(0, Math.min(255, rgba[0] + border + grain));
      data[idx + 1] = Math.max(0, Math.min(255, rgba[1] + border + grain));
      data[idx + 2] = Math.max(0, Math.min(255, rgba[2] + border + grain));
      data[idx + 3] = rgba[3];
    }
  }
  return { width: 16, height: 16, data };
}

function candidateTextureNames(block: BlockSpec, face: "top" | "side" | "bottom"): string[] {
  const id = block.id;
  const names: string[] = [];

  if (id.endsWith("_door")) {
    const half = block.states?.half === "upper" ? "top" : "bottom";
    names.push(`${id}_${half}`);
  }

  if (id.endsWith("_log")) {
    const axis = block.states?.axis ?? "y";
    const isEndFace =
      (axis === "y" && (face === "top" || face === "bottom")) ||
      (axis !== "y" && face === "side");
    if (face === "top" || face === "bottom") {
      if (axis === "y") names.push(`${id}_top`);
      else names.push(id);
    } else {
      names.push(id);
      if (isEndFace) names.push(`${id}_top`);
    }
  }

  if (id === "grass_block") {
    if (face === "top") names.push("grass_block_top");
    else if (face === "bottom") names.push("dirt");
    else names.push("grass_block_side");
  }

  if (id.endsWith("_pane")) {
    const base = id.replace(/_pane$/, "");
    names.push(base);
    names.push("glass");
  }

  // Stairs, slabs, fences, walls, buttons, pressure plates -> base material texture
  const stripped = id
    .replace(/_(stairs|slab|fence_gate|fence|wall|pressure_plate|button)$/, "");
  if (stripped !== id) {
    if (WOOD_TYPES.includes(stripped)) {
      names.push(`${stripped}_planks`);
    } else if (stripped === "brick") {
      names.push("bricks");
    } else if (stripped === "stone_brick") {
      names.push("stone_bricks");
    } else if (stripped === "deepslate_brick") {
      names.push("deepslate_bricks");
    } else if (stripped === "deepslate_tile") {
      names.push("deepslate_tiles");
    } else if (stripped === "mossy_stone_brick") {
      names.push("mossy_stone_bricks");
    } else if (stripped === "mud_brick") {
      names.push("mud_bricks");
    } else if (stripped === "quartz") {
      names.push("quartz_block_side");
    } else if (stripped === "smooth_stone") {
      names.push("smooth_stone");
    } else {
      names.push(stripped);
      names.push(`${stripped}s`);
    }
  }

  if (face === "top") names.push(`${id}_top`);
  if (face === "bottom") names.push(`${id}_bottom`, `${id}_top`);
  if (face === "side") names.push(`${id}_side`);
  names.push(id);

  return names;
}

export class TextureAtlas {
  private cache = new Map<string, Texture16 | null>();
  private blockCache = new Map<string, Texture16>();

  constructor(private texturesDir: string = DEFAULT_TEXTURES_DIR) {}

  private loadRaw(name: string): Texture16 | null {
    if (this.cache.has(name)) return this.cache.get(name)!;
    const filePath = join(this.texturesDir, `${name}.png`);
    if (!existsSync(filePath)) {
      this.cache.set(name, null);
      return null;
    }
    try {
      const buf = readFileSync(filePath);
      const png = PNG.sync.read(buf);
      const data = new Uint8Array(16 * 16 * 4);
      const srcW = png.width;
      const srcH = Math.min(png.height, srcW); // top frame for animated textures
      for (let y = 0; y < 16; y++) {
        const sy = Math.floor((y * srcH) / 16);
        for (let x = 0; x < 16; x++) {
          const sx = Math.floor((x * srcW) / 16);
          const si = (sy * png.width + sx) * 4;
          const di = (y * 16 + x) * 4;
          let r = png.data[si];
          let g = png.data[si + 1];
          let b = png.data[si + 2];
          const a = png.data[si + 3];
          // Tint grayscale foliage/grass textures green
          if (name.includes("grass_block_top") || name.includes("leaves")) {
            r = Math.round(r * 0.56);
            g = Math.round(g * 0.78);
            b = Math.round(b * 0.42);
          }
          data[di] = r;
          data[di + 1] = g;
          data[di + 2] = b;
          data[di + 3] = a;
        }
      }
      const tex: Texture16 = { width: 16, height: 16, data };
      this.cache.set(name, tex);
      return tex;
    } catch {
      this.cache.set(name, null);
      return null;
    }
  }

  getTexture(block: BlockSpec, face: "top" | "side" | "bottom"): Texture16 {
    const cacheKey = `${block.id}|${block.states?.half ?? ""}|${block.states?.axis ?? ""}|${face}`;
    const hit = this.blockCache.get(cacheKey);
    if (hit) return hit;

    for (const candidate of candidateTextureNames(block, face)) {
      const tex = this.loadRaw(candidate);
      if (tex) {
        this.blockCache.set(cacheKey, tex);
        return tex;
      }
    }

    let fallback: [number, number, number, number] = [148, 148, 156, 255];
    for (const [kw, col] of Object.entries(FALLBACK_COLORS)) {
      if (block.id.includes(kw)) {
        fallback = col;
        break;
      }
    }
    const generated = makeSolidTexture(fallback);
    this.blockCache.set(cacheKey, generated);
    return generated;
  }
}
