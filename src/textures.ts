import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PNG } from "pngjs";
import { resolveAssetsDir } from "./mcmodels";

export interface Texture16 {
  width: number;
  height: number;
  data: Uint8Array;
}

const FALLBACK_COLORS: Record<string, [number, number, number, number]> = {
  redstone: [215, 36, 28, 255],
  water: [52, 118, 224, 185],
  lava: [232, 108, 30, 235],
  sugar_cane: [120, 188, 72, 255],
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

export class TextureAtlas {
  private spriteCache = new Map<string, Texture16>();
  private croppedPngCache = new Map<string, Buffer | null>();

  private readonly assetsDir: string;

  constructor(assetsDir?: string) {
    this.assetsDir = resolveAssetsDir(assetsDir);
  }

  private resolveSpriteFile(sprite: string): string | null {
    const clean = sprite.replace(/^minecraft:/, "").replace(/^\/+/, "");
    const direct = join(this.assetsDir, "textures", `${clean}.png`);
    if (existsSync(direct)) return direct;
    if (!clean.includes("/")) {
      const inBlock = join(this.assetsDir, "textures", "block", `${clean}.png`);
      if (existsSync(inBlock)) return inBlock;
    }
    return null;
  }

  getSprite(sprite: string): Texture16 {
    const hit = this.spriteCache.get(sprite);
    if (hit) return hit;

    const filePath = this.resolveSpriteFile(sprite);
    if (filePath) {
      try {
        const png = PNG.sync.read(readFileSync(filePath));
        const srcW = png.width;
        const srcH = Math.min(png.height, srcW); // top frame of animated texture strips
        const data = new Uint8Array(16 * 16 * 4);
        for (let y = 0; y < 16; y++) {
          const sy = Math.floor((y * srcH) / 16);
          for (let x = 0; x < 16; x++) {
            const sx = Math.floor((x * srcW) / 16);
            const si = (sy * png.width + sx) * 4;
            const di = (y * 16 + x) * 4;
            data[di] = png.data[si];
            data[di + 1] = png.data[si + 1];
            data[di + 2] = png.data[si + 2];
            data[di + 3] = png.data[si + 3];
          }
        }
        const tex: Texture16 = { width: 16, height: 16, data };
        this.spriteCache.set(sprite, tex);
        return tex;
      } catch {
        // Fall through to solid fallback
      }
    }

    let fallback: [number, number, number, number] = [148, 148, 156, 255];
    for (const [kw, col] of Object.entries(FALLBACK_COLORS)) {
      if (sprite.includes(kw)) {
        fallback = col;
        break;
      }
    }
    const gen = makeSolidTexture(fallback);
    this.spriteCache.set(sprite, gen);
    return gen;
  }

  // Returns a single square frame PNG buffer (crops tall animated strips like water_still.png)
  getSpritePng(sprite: string): Buffer | null {
    if (this.croppedPngCache.has(sprite)) return this.croppedPngCache.get(sprite)!;
    const filePath = this.resolveSpriteFile(sprite);
    if (!filePath) {
      this.croppedPngCache.set(sprite, null);
      return null;
    }
    try {
      const raw = readFileSync(filePath);
      const png = PNG.sync.read(raw);
      if (png.height <= png.width) {
        this.croppedPngCache.set(sprite, raw);
        return raw;
      }
      const frame = new PNG({ width: png.width, height: png.width });
      png.data.copy(frame.data, 0, 0, png.width * png.width * 4);
      const out = PNG.sync.write(frame);
      this.croppedPngCache.set(sprite, out);
      return out;
    } catch {
      this.croppedPngCache.set(sprite, null);
      return null;
    }
  }
}
