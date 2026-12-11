// 5x7 crisp bitmap font + lightweight RGBA drawing primitives (zero native deps)

const GLYPHS: Record<string, string[]> = {
  A: ["01110", "10001", "10001", "11111", "10001", "10001", "10001"],
  B: ["11110", "10001", "10001", "11110", "10001", "10001", "11110"],
  C: ["01110", "10001", "10000", "10000", "10000", "10001", "01110"],
  D: ["11100", "10010", "10001", "10001", "10001", "10010", "11100"],
  E: ["11111", "10000", "10000", "11110", "10000", "10000", "11111"],
  F: ["11111", "10000", "10000", "11110", "10000", "10000", "10000"],
  G: ["01110", "10001", "10000", "10111", "10001", "10001", "01110"],
  H: ["10001", "10001", "10001", "11111", "10001", "10001", "10001"],
  I: ["01110", "00100", "00100", "00100", "00100", "00100", "01110"],
  J: ["00111", "00010", "00010", "00010", "10010", "10010", "01100"],
  K: ["10001", "10010", "10100", "11000", "10100", "10010", "10001"],
  L: ["10000", "10000", "10000", "10000", "10000", "10000", "11111"],
  M: ["10001", "11011", "10101", "10101", "10001", "10001", "10001"],
  N: ["10001", "11001", "10101", "10011", "10001", "10001", "10001"],
  O: ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
  P: ["11110", "10001", "10001", "11110", "10000", "10000", "10000"],
  Q: ["01110", "10001", "10001", "10001", "10101", "10010", "01101"],
  R: ["11110", "10001", "10001", "11110", "10100", "10010", "10001"],
  S: ["01111", "10000", "10000", "01110", "00001", "00001", "11110"],
  T: ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
  U: ["10001", "10001", "10001", "10001", "10001", "10001", "01110"],
  V: ["10001", "10001", "10001", "10001", "10001", "01010", "00100"],
  W: ["10001", "10001", "10001", "10101", "10101", "11011", "10001"],
  X: ["10001", "10001", "01010", "00100", "01010", "10001", "10001"],
  Y: ["10001", "10001", "01010", "00100", "00100", "00100", "00100"],
  Z: ["11111", "00001", "00010", "00100", "01000", "10000", "11111"],
  "0": ["01110", "10001", "10011", "10101", "11001", "10001", "01110"],
  "1": ["00100", "01100", "00100", "00100", "00100", "00100", "01110"],
  "2": ["01110", "10001", "00001", "00110", "01000", "10000", "11111"],
  "3": ["11110", "00001", "00001", "01110", "00001", "00001", "11110"],
  "4": ["00010", "00110", "01010", "10010", "11111", "00010", "00010"],
  "5": ["11111", "10000", "11110", "00001", "00001", "10001", "01110"],
  "6": ["01110", "10000", "11110", "10001", "10001", "10001", "01110"],
  "7": ["11111", "00001", "00010", "00100", "01000", "01000", "01000"],
  "8": ["01110", "10001", "10001", "01110", "10001", "10001", "01110"],
  "9": ["01110", "10001", "10001", "01111", "00001", "00001", "01110"],
  "#": ["01010", "11111", "01010", "01010", "11111", "01010", "00000"],
  "-": ["00000", "00000", "00000", "11111", "00000", "00000", "00000"],
  "_": ["00000", "00000", "00000", "00000", "00000", "00000", "11111"],
  ":": ["00000", "00100", "00100", "00000", "00100", "00100", "00000"],
  ".": ["00000", "00000", "00000", "00000", "00000", "00100", "00100"],
  ",": ["00000", "00000", "00000", "00000", "00000", "00100", "01000"],
  "/": ["00001", "00010", "00010", "00100", "01000", "01000", "10000"],
  "(": ["00010", "00100", "01000", "01000", "01000", "00100", "00010"],
  ")": ["01000", "00100", "00010", "00010", "00010", "00100", "01000"],
  "[": ["01110", "01000", "01000", "01000", "01000", "01000", "01110"],
  "]": ["01110", "00010", "00010", "00010", "00010", "00010", "01110"],
  "+": ["00000", "00100", "00100", "11111", "00100", "00100", "00000"],
  "=": ["00000", "00000", "11111", "00000", "11111", "00000", "00000"],
  ">": ["10000", "01000", "00100", "00010", "00100", "01000", "10000"],
  "<": ["00001", "00010", "00100", "01000", "00100", "00010", "00001"],
  "^": ["00100", "01010", "10001", "00000", "00000", "00000", "00000"],
  "|": ["00100", "00100", "00100", "00100", "00100", "00100", "00100"],
  " ": ["00000", "00000", "00000", "00000", "00000", "00000", "00000"],
};

export type RGBA = [number, number, number, number];

export class Canvas {
  public readonly data: Uint8Array;

  constructor(
    public readonly width: number,
    public readonly height: number,
    bg: RGBA = [20, 24, 32, 255],
  ) {
    this.data = new Uint8Array(width * height * 4);
    this.fillRect(0, 0, width, height, bg);
  }

  blendPixel(x: number, y: number, r: number, g: number, b: number, a: number): void {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix < 0 || iy < 0 || ix >= this.width || iy >= this.height || a <= 0) return;
    const idx = (iy * this.width + ix) * 4;
    if (a >= 255) {
      this.data[idx] = r;
      this.data[idx + 1] = g;
      this.data[idx + 2] = b;
      this.data[idx + 3] = 255;
      return;
    }
    const alpha = a / 255;
    const inv = 1 - alpha;
    this.data[idx] = Math.round(r * alpha + this.data[idx] * inv);
    this.data[idx + 1] = Math.round(g * alpha + this.data[idx + 1] * inv);
    this.data[idx + 2] = Math.round(b * alpha + this.data[idx + 2] * inv);
    this.data[idx + 3] = 255;
  }

  fillRect(x: number, y: number, w: number, h: number, color: RGBA): void {
    const x0 = Math.max(0, Math.floor(x));
    const y0 = Math.max(0, Math.floor(y));
    const x1 = Math.min(this.width, Math.floor(x + w));
    const y1 = Math.min(this.height, Math.floor(y + h));
    for (let py = y0; py < y1; py++) {
      for (let px = x0; px < x1; px++) {
        this.blendPixel(px, py, color[0], color[1], color[2], color[3]);
      }
    }
  }

  strokeRect(x: number, y: number, w: number, h: number, color: RGBA, thickness = 1): void {
    this.fillRect(x, y, w, thickness, color);
    this.fillRect(x, y + h - thickness, w, thickness, color);
    this.fillRect(x, y, thickness, h, color);
    this.fillRect(x + w - thickness, y, thickness, h, color);
  }

  drawLine(x0: number, y0: number, x1: number, y1: number, color: RGBA, dashed = false): void {
    let ix0 = Math.round(x0);
    let iy0 = Math.round(y0);
    const ix1 = Math.round(x1);
    const iy1 = Math.round(y1);
    const dx = Math.abs(ix1 - ix0);
    const dy = Math.abs(iy1 - iy0);
    const sx = ix0 < ix1 ? 1 : -1;
    const sy = iy0 < iy1 ? 1 : -1;
    let err = dx - dy;
    let step = 0;

    while (true) {
      if (!dashed || Math.floor(step / 3) % 2 === 0) {
        this.blendPixel(ix0, iy0, color[0], color[1], color[2], color[3]);
      }
      if (ix0 === ix1 && iy0 === iy1) break;
      const e2 = 2 * err;
      if (e2 > -dy) {
        err -= dy;
        ix0 += sx;
      }
      if (e2 < dx) {
        err += dx;
        iy0 += sy;
      }
      step++;
    }
  }

  measureText(text: string, scale = 1): { width: number; height: number } {
    return { width: Math.max(0, text.length * 6 * scale - scale), height: 7 * scale };
  }

  drawText(text: string, x: number, y: number, color: RGBA, scale = 1): void {
    const upper = text.toUpperCase();
    let cursorX = Math.round(x);
    const startY = Math.round(y);
    for (let i = 0; i < upper.length; i++) {
      const glyph = GLYPHS[upper[i]] ?? GLYPHS[" "];
      for (let row = 0; row < 7; row++) {
        const line = glyph[row];
        for (let col = 0; col < 5; col++) {
          if (line[col] === "1") {
            this.fillRect(cursorX + col * scale, startY + row * scale, scale, scale, color);
          }
        }
      }
      cursorX += 6 * scale;
    }
  }

  drawBadge(text: string, x: number, y: number, bg: RGBA, fg: RGBA, border?: RGBA, scale = 1): { width: number; height: number } {
    const m = this.measureText(text, scale);
    const padX = 4 * scale;
    const padY = 3 * scale;
    const bw = m.width + padX * 2;
    const bh = m.height + padY * 2;
    this.fillRect(x, y, bw, bh, bg);
    if (border) this.strokeRect(x, y, bw, bh, border, 1);
    this.drawText(text, x + padX, y + padY, fg, scale);
    return { width: bw, height: bh };
  }

  blit(src: Canvas, destX: number, destY: number): void {
    const ox = Math.round(destX);
    const oy = Math.round(destY);
    for (let y = 0; y < src.height; y++) {
      const dy = oy + y;
      if (dy < 0 || dy >= this.height) continue;
      for (let x = 0; x < src.width; x++) {
        const dx = ox + x;
        if (dx < 0 || dx >= this.width) continue;
        const si = (y * src.width + x) * 4;
        const di = (dy * this.width + dx) * 4;
        this.data[di] = src.data[si];
        this.data[di + 1] = src.data[si + 1];
        this.data[di + 2] = src.data[si + 2];
        this.data[di + 3] = src.data[si + 3];
      }
    }
  }
}
