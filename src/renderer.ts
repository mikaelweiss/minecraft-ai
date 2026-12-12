import { PNG } from "pngjs";
import { Canvas, type RGBA } from "./font";
import type { LintReport } from "./linter";
import {
  DEFAULT_ASSETS_DIR,
  MinecraftModelResolver,
  type ResolvedModel,
  type ResolvedQuad,
  type Vec3Tuple,
} from "./mcmodels";
import { TextureAtlas, type Texture16 } from "./textures";
import {
  type BlockSpec,
  type BoundingBox,
  VoxelGrid,
  isDirectionalRedstoneId,
  topSegment,
  visualArrowDirection,
} from "./voxel";

export interface RenderOptions {
  annotated: boolean;
  title?: string;
  focusPrefix?: string;
  lint?: LintReport;
  assetsDir?: string;
}

export interface PerspectiveRenderOptions {
  eye: [number, number, number];
  look: [number, number, number];
  fov?: number;
  width?: number;
  height?: number;
  title?: string;
  assetsDir?: string;
}

export interface RenderedPack {
  sheetPng: Buffer;
  views: Record<string, Buffer>;
}

interface SurfaceEntry {
  x: number;
  y: number;
  z: number;
  block: BlockSpec;
  model: ResolvedModel;
  cullMask: number;
  hasAbove: boolean;
}

interface RenderScene {
  bounds: BoundingBox;
  surface: SurfaceEntry[];
}

const CULL_OFFSETS: ReadonlyArray<[number, number, number]> = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1],
];

function buildRenderScene(rawGrid: VoxelGrid, resolver: MinecraftModelResolver): RenderScene {
  const grid = rawGrid.cloneWithVisualAutoConnections();
  const bounds = grid.bounds() ?? { minX: 0, minY: 0, minZ: 0, maxX: 0, maxY: 0, maxZ: 0 };
  const sx = bounds.maxX - bounds.minX + 1;
  const sy = bounds.maxY - bounds.minY + 1;
  const sz = bounds.maxZ - bounds.minZ + 1;
  const totalVol = sx * sy * sz;

  const useDense = totalVol <= 16_000_000;
  const opaque = useDense ? new Uint8Array(totalVol) : null;
  const present = useDense ? new Uint8Array(totalVol) : null;
  const opaqueSet = useDense ? null : new Set<string>();
  const translucentIds = new Map<string, string>();

  const raw: Array<{ x: number; y: number; z: number; block: BlockSpec; model: ResolvedModel }> = [];
  for (const item of grid.entries()) {
    const model = resolver.resolve(item.block);
    raw.push({ x: item.x, y: item.y, z: item.z, block: item.block, model });
    if (useDense && opaque && present) {
      const idx = (item.y - bounds.minY) * sx * sz + (item.z - bounds.minZ) * sx + (item.x - bounds.minX);
      present[idx] = 1;
      if (model.fullOpaque) opaque[idx] = 1;
    } else if (opaqueSet && model.fullOpaque) {
      opaqueSet.add(`${item.x},${item.y},${item.z}`);
    }
    if (item.block.id === "water" || item.block.id.includes("glass")) {
      translucentIds.set(`${item.x},${item.y},${item.z}`, item.block.id);
    }
  }

  const isOpaqueAt = (x: number, y: number, z: number): boolean => {
    if (x < bounds.minX || x > bounds.maxX || y < bounds.minY || y > bounds.maxY || z < bounds.minZ || z > bounds.maxZ) {
      return false;
    }
    if (useDense && opaque) {
      return opaque[(y - bounds.minY) * sx * sz + (z - bounds.minZ) * sx + (x - bounds.minX)] === 1;
    }
    return opaqueSet!.has(`${x},${y},${z}`);
  };

  const hasAt = (x: number, y: number, z: number): boolean => {
    if (x < bounds.minX || x > bounds.maxX || y < bounds.minY || y > bounds.maxY || z < bounds.minZ || z > bounds.maxZ) {
      return false;
    }
    if (useDense && present) {
      return present[(y - bounds.minY) * sx * sz + (z - bounds.minZ) * sx + (x - bounds.minX)] === 1;
    }
    return grid.has(x, y, z);
  };

  const surface: SurfaceEntry[] = [];
  for (const item of raw) {
    const isSameCullable = item.block.id === "water" || item.block.id.includes("glass");
    let cullMask = 0;
    for (let d = 0; d < 6; d++) {
      const [dx, dy, dz] = CULL_OFFSETS[d];
      const nx = item.x + dx;
      const ny = item.y + dy;
      const nz = item.z + dz;
      if (isOpaqueAt(nx, ny, nz)) {
        cullMask |= 1 << d;
      } else if (isSameCullable && translucentIds.get(`${nx},${ny},${nz}`) === item.block.id) {
        cullMask |= 1 << d;
      }
    }
    if (cullMask === 0b111111 && (item.model.fullOpaque || isSameCullable)) {
      continue;
    }
    surface.push({
      x: item.x,
      y: item.y,
      z: item.z,
      block: item.block,
      model: item.model,
      cullMask,
      hasAbove: hasAt(item.x, item.y + 1, item.z),
    });
  }

  return { bounds, surface };
}

interface ScreenAnchor {
  label: string;
  sx: number;
  sy: number;
  color: RGBA;
}

interface ProjectedVertex {
  x: number;
  y: number;
  z: number;
  u: number;
  v: number;
}

interface PreparedQuad {
  verts: [ProjectedVertex, ProjectedVertex, ProjectedVertex, ProjectedVertex];
  avgZ: number;
  tex: Texture16;
  shade: number;
  tint: [number, number, number];
  translucent: boolean;
  label?: string;
}

const PART_COLORS: RGBA[] = [
  [56, 189, 248, 255],
  [251, 146, 60, 255],
  [52, 211, 153, 255],
  [244, 114, 182, 255],
  [167, 139, 250, 255],
  [250, 204, 21, 255],
  [248, 113, 113, 255],
  [45, 212, 191, 255],
];

function colorForLabel(label: string, indexMap: Map<string, number>): RGBA {
  let idx = indexMap.get(label);
  if (idx === undefined) {
    idx = indexMap.size;
    indexMap.set(label, idx);
  }
  return PART_COLORS[idx % PART_COLORS.length];
}

function encodePng(canvas: Canvas): Buffer {
  const png = new PNG({ width: canvas.width, height: canvas.height });
  png.data = Buffer.from(canvas.data);
  return PNG.sync.write(png);
}

function shadeForNormal(n: Vec3Tuple, useShade: boolean): number {
  if (!useShade) return 0.96;
  const [nx, ny, nz] = n;
  if (ny > 0.7) return 1.0;
  if (ny < -0.7) return 0.54;
  return Math.min(1.0, Math.max(0.62, 0.68 + Math.abs(nz) * 0.16 + Math.max(0, ny) * 0.25 + Math.abs(nx) * 0.04));
}

function drawTexturedTriangle(
  canvas: Canvas,
  zbuf: Float32Array,
  ownerBuf: (string | null)[] | undefined,
  a: ProjectedVertex,
  b: ProjectedVertex,
  c: ProjectedVertex,
  tex: Texture16,
  shade: number,
  tint: [number, number, number],
  translucent: boolean,
  label?: string,
): void {
  const minX = Math.max(0, Math.floor(Math.min(a.x, b.x, c.x)));
  const maxX = Math.min(canvas.width - 1, Math.ceil(Math.max(a.x, b.x, c.x)));
  const minY = Math.max(0, Math.floor(Math.min(a.y, b.y, c.y)));
  const maxY = Math.min(canvas.height - 1, Math.ceil(Math.max(a.y, b.y, c.y)));
  if (minX > maxX || minY > maxY) return;

  const denom = (b.y - c.y) * (a.x - c.x) + (c.x - b.x) * (a.y - c.y);
  if (Math.abs(denom) < 1e-4) return;
  const invDenom = 1 / denom;

  const rMul = shade * tint[0];
  const gMul = shade * tint[1];
  const bMul = shade * tint[2];

  for (let py = minY; py <= maxY; py++) {
    const sy = py + 0.5;
    for (let px = minX; px <= maxX; px++) {
      const sx = px + 0.5;
      const w0 = ((b.y - c.y) * (sx - c.x) + (c.x - b.x) * (sy - c.y)) * invDenom;
      const w1 = ((c.y - a.y) * (sx - c.x) + (a.x - c.x) * (sy - c.y)) * invDenom;
      const w2 = 1 - w0 - w1;
      if (w0 < -1e-4 || w1 < -1e-4 || w2 < -1e-4) continue;

      const z = w0 * a.z + w1 * b.z + w2 * c.z;
      const idx = py * canvas.width + px;
      if (z < zbuf[idx] - 1e-4) continue;

      const tu = w0 * a.u + w1 * b.u + w2 * c.u;
      const tv = w0 * a.v + w1 * b.v + w2 * c.v;
      const tx = Math.max(0, Math.min(15, Math.floor((((tu % 1) + 1) % 1) * 16)));
      const ty = Math.max(0, Math.min(15, Math.floor((((tv % 1) + 1) % 1) * 16)));
      const ti = (ty * 16 + tx) * 4;
      const alpha = tex.data[ti + 3];
      if (alpha < 18) continue;

      const r = Math.min(255, Math.round(tex.data[ti] * rMul));
      const g = Math.min(255, Math.round(tex.data[ti + 1] * gMul));
      const bl = Math.min(255, Math.round(tex.data[ti + 2] * bMul));

      if (translucent) {
        const finalA = Math.min(alpha, 165);
        canvas.blendPixel(px, py, r, g, bl, finalA);
      } else {
        zbuf[idx] = z;
        canvas.blendPixel(px, py, r, g, bl, alpha);
        if (ownerBuf && label) ownerBuf[idx] = label;
      }
    }
  }
}

function rasterizeQuads(
  canvas: Canvas,
  zbuf: Float32Array,
  ownerBuf: (string | null)[] | undefined,
  opaque: PreparedQuad[],
  translucent: PreparedQuad[],
): void {
  for (const q of opaque) {
    const [v0, v1, v2, v3] = q.verts;
    drawTexturedTriangle(canvas, zbuf, ownerBuf, v0, v1, v2, q.tex, q.shade, q.tint, false, q.label);
    drawTexturedTriangle(canvas, zbuf, ownerBuf, v0, v2, v3, q.tex, q.shade, q.tint, false, q.label);
  }
  translucent.sort((a, b) => a.avgZ - b.avgZ);
  for (const q of translucent) {
    const [v0, v1, v2, v3] = q.verts;
    drawTexturedTriangle(canvas, zbuf, ownerBuf, v0, v1, v2, q.tex, q.shade, q.tint, true, q.label);
    drawTexturedTriangle(canvas, zbuf, ownerBuf, v0, v2, v3, q.tex, q.shade, q.tint, true, q.label);
  }
}

function drawCallouts(canvas: Canvas, anchors: ScreenAnchor[], marginTop = 28): void {
  if (anchors.length === 0) return;

  const sorted = [...anchors].sort((a, b) => a.sy - b.sy).slice(0, 14);
  const leftSide: ScreenAnchor[] = [];
  const rightSide: ScreenAnchor[] = [];
  const midX = canvas.width / 2;

  for (const a of sorted) {
    if (a.sx < midX) leftSide.push(a);
    else rightSide.push(a);
  }

  const placeColumn = (items: ScreenAnchor[], isLeft: boolean) => {
    let lastY = marginTop;
    for (const item of items) {
      const text = `#${item.label}`;
      const size = canvas.measureText(text, 1);
      const bw = size.width + 8;
      const bh = size.height + 6;
      const desiredY = Math.max(lastY, Math.min(canvas.height - bh - 6, Math.round(item.sy - bh / 2)));
      const bx = isLeft ? 8 : canvas.width - bw - 8;
      const lineStartX = isLeft ? bx + bw : bx;
      const lineStartY = desiredY + Math.floor(bh / 2);

      canvas.drawLine(lineStartX, lineStartY, item.sx, item.sy, [item.color[0], item.color[1], item.color[2], 210]);
      canvas.fillRect(item.sx - 2, item.sy - 2, 5, 5, item.color);
      canvas.strokeRect(item.sx - 2, item.sy - 2, 5, 5, [15, 20, 28, 255]);

      canvas.drawBadge(text, bx, desiredY, [15, 20, 28, 235], [240, 246, 252, 255], item.color, 1);
      lastY = desiredY + bh + 4;
    }
  };

  placeColumn(leftSide, true);
  placeColumn(rightSide, false);
}

function drawDirectionGlyphOnTopCell(
  canvas: Canvas,
  px: number,
  py: number,
  cell: number,
  block: BlockSpec,
): void {
  if (cell < 9 || !isDirectionalRedstoneId(block.id)) return;
  const facing = visualArrowDirection(block);
  if (!facing) return;
  let glyph = "";
  if (facing === "north") glyph = "^";
  else if (facing === "south") glyph = "V";
  else if (facing === "east") glyph = ">";
  else if (facing === "west") glyph = "<";
  else if (facing === "up") glyph = "U";
  else if (facing === "down") glyph = "D";
  if (!glyph) return;

  const cx = px + Math.floor((cell - 5) / 2);
  const cy = py + Math.floor((cell - 7) / 2);
  canvas.fillRect(cx - 1, cy - 1, 7, 9, [12, 16, 24, 195]);
  canvas.drawText(glyph, cx, cy, [250, 204, 21, 255], 1);

  if (block.id === "repeater" && block.states?.delay && cell >= 16) {
    canvas.drawText(block.states.delay, px + cell - 6, py + 1, [248, 113, 113, 255], 1);
  }
}

function collectQuads(
  scene: RenderScene,
  atlas: TextureAtlas,
  project: (wx: number, wy: number, wz: number) => [number, number, number],
  viewDir: Vec3Tuple,
  depthShadeFn: ((depth: number) => number) | null,
  focusPrefix?: string,
): { opaque: PreparedQuad[]; translucent: PreparedQuad[] } {
  const opaque: PreparedQuad[] = [];
  const translucent: PreparedQuad[] = [];

  for (const item of scene.surface) {
    const label = topSegment(item.block.path, focusPrefix);
    const cullMask = item.cullMask;

    for (const q of item.model.quads) {
      if (q.cullDir !== undefined && (cullMask & (1 << q.cullDir)) !== 0) continue;

      const dot =
        q.normal[0] * viewDir[0] + q.normal[1] * viewDir[1] + q.normal[2] * viewDir[2];
      if (!q.doubleSided && dot <= 0.001) continue;

      const p0 = project(item.x + q.v[0][0], item.y + q.v[0][1], item.z + q.v[0][2]);
      const p1 = project(item.x + q.v[1][0], item.y + q.v[1][1], item.z + q.v[1][2]);
      const p2 = project(item.x + q.v[2][0], item.y + q.v[2][1], item.z + q.v[2][2]);
      const p3 = project(item.x + q.v[3][0], item.y + q.v[3][1], item.z + q.v[3][2]);

      const avgZ = (p0[2] + p1[2] + p2[2] + p3[2]) * 0.25;
      const ao = item.hasAbove && Math.abs(q.normal[1]) < 0.5 ? 0.93 : 1.0;
      const baseShade = shadeForNormal(q.normal, q.shade !== false) * ao;
      const shade = depthShadeFn ? baseShade * depthShadeFn(avgZ) : baseShade;

      const prepared: PreparedQuad = {
        verts: [
          { x: p0[0], y: p0[1], z: p0[2], u: q.uv[0][0], v: q.uv[0][1] },
          { x: p1[0], y: p1[1], z: p1[2], u: q.uv[1][0], v: q.uv[1][1] },
          { x: p2[0], y: p2[1], z: p2[2], u: q.uv[2][0], v: q.uv[2][1] },
          { x: p3[0], y: p3[1], z: p3[2], u: q.uv[3][0], v: q.uv[3][1] },
        ],
        avgZ,
        tex: atlas.getSprite(q.texture),
        shade,
        tint: q.tint ?? [1, 1, 1],
        translucent: Boolean(q.translucent),
        label,
      };

      if (prepared.translucent) translucent.push(prepared);
      else opaque.push(prepared);
    }
  }

  return { opaque, translucent };
}

function renderIsometricPanel(
  scene: RenderScene,
  atlas: TextureAtlas,
  flipUV: boolean,
  width: number,
  height: number,
  annotated: boolean,
  panelTitle: string,
  labelColorIndex: Map<string, number>,
  focusPrefix?: string,
): Canvas {
  const bounds = scene.bounds;
  const canvas = new Canvas(width, height, [22, 27, 36, 255]);
  for (let y = 0; y < height; y++) {
    const t = y / height;
    canvas.fillRect(0, y, width, 1, [
      Math.round(28 + t * 18),
      Math.round(36 + t * 22),
      Math.round(52 + t * 24),
      255,
    ]);
  }

  const spanX = bounds.maxX - bounds.minX + 1;
  const spanY = bounds.maxY - bounds.minY + 1;
  const spanZ = bounds.maxZ - bounds.minZ + 1;

  const padX = annotated ? 112 : 28;
  const padTop = annotated ? 34 : 24;
  const padBottom = 24;
  const usableW = Math.max(80, width - padX * 2);
  const usableH = Math.max(80, height - padTop - padBottom);

  const isoSpanW = spanX + spanZ;
  const isoSpanH = (spanX + spanZ) * 0.5 + spanY * 1.08;
  const tileHalfW = Math.max(4, Math.min(34, Math.floor(Math.min(usableW / isoSpanW, usableH / isoSpanH))));
  const tileHalfH = Math.max(2, Math.round(tileHalfW * 0.52));
  const tileVert = Math.max(5, Math.round(tileHalfW * 1.12));

  const projLocal = (u: number, v: number, h: number): [number, number] => [
    (u - v) * tileHalfW,
    (u + v) * tileHalfH - h * tileVert,
  ];
  const corners = [
    projLocal(0, 0, 0),
    projLocal(spanX, 0, 0),
    projLocal(0, spanZ, 0),
    projLocal(spanX, spanZ, 0),
    projLocal(0, 0, spanY),
    projLocal(spanX, spanZ, spanY),
  ];
  const minPX = Math.min(...corners.map((c) => c[0]));
  const maxPX = Math.max(...corners.map((c) => c[0]));
  const minPY = Math.min(...corners.map((c) => c[1]));
  const maxPY = Math.max(...corners.map((c) => c[1]));

  const originX = width / 2 - (minPX + maxPX) / 2;
  const originY = padTop + usableH / 2 - (minPY + maxPY) / 2;

  const project = (wx: number, wy: number, wz: number): [number, number, number] => {
    const u = flipUV ? bounds.maxX + 1 - wx : wx - bounds.minX;
    const v = flipUV ? bounds.maxZ + 1 - wz : wz - bounds.minZ;
    const h = wy - bounds.minY;
    return [
      originX + (u - v) * tileHalfW,
      originY + (u + v) * tileHalfH - h * tileVert,
      u + v + h,
    ];
  };

  // Subtle ground footprint border
  const g0 = project(bounds.minX, bounds.minY, bounds.minZ);
  const gX = project(bounds.maxX + 1, bounds.minY, bounds.minZ);
  const gZ = project(bounds.minX, bounds.minY, bounds.maxZ + 1);
  const gXZ = project(bounds.maxX + 1, bounds.minY, bounds.maxZ + 1);
  const gridCol: RGBA = [70, 84, 108, 120];
  canvas.drawLine(g0[0], g0[1], gX[0], gX[1], gridCol);
  canvas.drawLine(g0[0], g0[1], gZ[0], gZ[1], gridCol);
  canvas.drawLine(gX[0], gX[1], gXZ[0], gXZ[1], gridCol);
  canvas.drawLine(gZ[0], gZ[1], gXZ[0], gXZ[1], gridCol);

  if (annotated) {
    const leftEdgePos = flipUV
      ? project(bounds.minX + spanX * 0.5, bounds.minY, bounds.minZ - 1.1)
      : project(bounds.minX + spanX * 0.5, bounds.minY, bounds.maxZ + 2.1);
    const rightEdgePos = flipUV
      ? project(bounds.minX - 1.1, bounds.minY, bounds.minZ + spanZ * 0.5)
      : project(bounds.maxX + 2.1, bounds.minY, bounds.minZ + spanZ * 0.5);
    canvas.drawText(flipUV ? "NORTH (-Z)" : "SOUTH (+Z)", leftEdgePos[0] - 28, leftEdgePos[1], [148, 163, 184, 255], 1);
    canvas.drawText(flipUV ? "WEST (-X)" : "EAST (+X)", rightEdgePos[0] - 22, rightEdgePos[1], [148, 163, 184, 255], 1);
  }

  const viewDir: Vec3Tuple = flipUV ? [-0.577, 0.577, -0.577] : [0.577, 0.577, 0.577];
  const zbuf = new Float32Array(width * height).fill(-Infinity);
  const ownerBuf: (string | null)[] | undefined = annotated
    ? new Array<string | null>(width * height).fill(null)
    : undefined;

  const { opaque, translucent } = collectQuads(
    scene,
    atlas,
    project,
    viewDir,
    null,
    focusPrefix,
  );
  rasterizeQuads(canvas, zbuf, ownerBuf, opaque, translucent);

  if (annotated && ownerBuf) {
    const visibleSums = new Map<string, { sx: number; sy: number; n: number }>();
    for (let py = 0; py < height; py++) {
      for (let px = 0; px < width; px++) {
        const lbl = ownerBuf[py * width + px];
        if (!lbl) continue;
        const acc = visibleSums.get(lbl) ?? { sx: 0, sy: 0, n: 0 };
        acc.sx += px;
        acc.sy += py;
        acc.n += 1;
        visibleSums.set(lbl, acc);
      }
    }
    const anchors: ScreenAnchor[] = [];
    for (const [label, acc] of visibleSums) {
      if (acc.n < 20) continue;
      anchors.push({
        label,
        sx: Math.round(acc.sx / acc.n),
        sy: Math.round(acc.sy / acc.n),
        color: colorForLabel(label, labelColorIndex),
      });
    }
    drawCallouts(canvas, anchors, 28);
  }

  canvas.drawBadge(panelTitle, 8, 6, [15, 20, 28, 210], [226, 232, 240, 255], [71, 85, 105, 255], 1);
  return canvas;
}

type OrthoMode = "front" | "right" | "top";

function renderOrthoPanel(
  grid: VoxelGrid,
  scene: RenderScene,
  atlas: TextureAtlas,
  mode: OrthoMode,
  width: number,
  height: number,
  annotated: boolean,
  panelTitle: string,
  labelColorIndex: Map<string, number>,
  focusPrefix?: string,
): Canvas {
  const bounds = scene.bounds;
  const canvas = new Canvas(width, height, [20, 25, 34, 255]);

  const spanX = bounds.maxX - bounds.minX + 1;
  const spanY = bounds.maxY - bounds.minY + 1;
  const spanZ = bounds.maxZ - bounds.minZ + 1;

  const cols = mode === "front" || mode === "top" ? spanX : spanZ;
  const rows = mode === "top" ? spanZ : spanY;

  const leftPad = annotated ? 36 : 16;
  const rightPad = annotated ? 18 : 16;
  const topPad = annotated ? 34 : 24;
  const bottomPad = annotated ? 28 : 16;

  const cell = Math.max(
    5,
    Math.min(34, Math.floor(Math.min((width - leftPad - rightPad) / cols, (height - topPad - bottomPad) / rows))),
  );
  const gridW = cols * cell;
  const gridH = rows * cell;
  const ox = leftPad + Math.floor((width - leftPad - rightPad - gridW) / 2);
  const oy = topPad + Math.floor((height - topPad - bottomPad - gridH) / 2);

  canvas.fillRect(ox - 1, oy - 1, gridW + 2, gridH + 2, [28, 35, 48, 255]);

  let project: (wx: number, wy: number, wz: number) => [number, number, number];
  let viewDir: Vec3Tuple;
  let minDepth: number;
  let maxDepth: number;

  if (mode === "front") {
    project = (wx, wy, wz) => [ox + (wx - bounds.minX) * cell, oy + (bounds.maxY + 1 - wy) * cell, wz];
    viewDir = [0, 0, 1];
    minDepth = bounds.minZ;
    maxDepth = bounds.maxZ + 1;
  } else if (mode === "right") {
    project = (wx, wy, wz) => [ox + (bounds.maxZ + 1 - wz) * cell, oy + (bounds.maxY + 1 - wy) * cell, wx];
    viewDir = [1, 0, 0];
    minDepth = bounds.minX;
    maxDepth = bounds.maxX + 1;
  } else {
    project = (wx, wy, wz) => [ox + (wx - bounds.minX) * cell, oy + (wz - bounds.minZ) * cell, wy];
    viewDir = [0, 1, 0];
    minDepth = bounds.minY;
    maxDepth = bounds.maxY + 1;
  }

  const depthSpan = Math.max(1, maxDepth - minDepth);
  const depthShadeFn = (d: number) => {
    const t = Math.max(0, Math.min(1, (d - minDepth) / depthSpan));
    return 0.72 + t * 0.28;
  };

  const zbuf = new Float32Array(width * height).fill(-Infinity);
  const ownerBuf: (string | null)[] | undefined = annotated
    ? new Array<string | null>(width * height).fill(null)
    : undefined;

  const { opaque, translucent } = collectQuads(
    scene,
    atlas,
    project,
    viewDir,
    depthShadeFn,
    focusPrefix,
  );
  rasterizeQuads(canvas, zbuf, ownerBuf, opaque, translucent);

  if (mode === "top" && annotated) {
    const topMost = new Map<string, { y: number; px: number; py: number; blk: BlockSpec }>();
    for (const e of grid.entries()) {
      const k = `${e.x},${e.z}`;
      const prev = topMost.get(k);
      if (!prev || e.y > prev.y) {
        topMost.set(k, {
          y: e.y,
          px: ox + (e.x - bounds.minX) * cell,
          py: oy + (e.z - bounds.minZ) * cell,
          blk: e.block,
        });
      }
    }
    for (const { px, py, blk } of topMost.values()) {
      drawDirectionGlyphOnTopCell(canvas, px, py, cell, blk);
    }
  }

  if (annotated) {
    const tickCol: RGBA = [148, 163, 184, 255];
    const lineCol: RGBA = [148, 163, 184, 52];
    const step = cols > 20 || rows > 20 ? 4 : cols > 10 || rows > 10 ? 2 : 1;

    for (let c = 0; c <= cols; c += step) {
      const gx = ox + c * cell;
      canvas.drawLine(gx, oy, gx, oy + gridH, lineCol, true);
      if (c < cols) {
        const val = mode === "right" ? bounds.maxZ - c : bounds.minX + c;
        canvas.drawText(String(val), gx + 1, oy + gridH + 5, tickCol, 1);
      }
    }
    for (let r = 0; r <= rows; r += step) {
      const gy = oy + r * cell;
      canvas.drawLine(ox, gy, ox + gridW, gy, lineCol, true);
      if (r < rows) {
        const val = mode === "top" ? bounds.minZ + r : bounds.maxY - r;
        canvas.drawText(String(val), Math.max(4, ox - 22), gy + 2, tickCol, 1);
      }
    }

    const hAxis = mode === "right" ? "Z (S->N)" : "X";
    const vAxis = mode === "top" ? "Z" : "Y";
    canvas.drawText(hAxis, ox + gridW - 44, oy + gridH + 15, [100, 116, 139, 255], 1);
    canvas.drawText(vAxis, 6, oy - 10, [100, 116, 139, 255], 1);

    if (ownerBuf) {
      const hits = new Map<string, { sx: number; sy: number; n: number }>();
      for (let py = oy; py < oy + gridH; py++) {
        for (let px = ox; px < ox + gridW; px++) {
          const lbl = ownerBuf[py * width + px];
          if (!lbl) continue;
          const acc = hits.get(lbl) ?? { sx: 0, sy: 0, n: 0 };
          acc.sx += px;
          acc.sy += py;
          acc.n++;
          hits.set(lbl, acc);
        }
      }
      for (const [label, acc] of hits) {
        const col = colorForLabel(label, labelColorIndex);
        const sx = Math.round(acc.sx / acc.n);
        const sy = Math.round(acc.sy / acc.n);
        canvas.fillRect(sx - 2, sy - 2, 5, 5, col);
        canvas.strokeRect(sx - 2, sy - 2, 5, 5, [15, 20, 28, 255]);
      }
    }
  }

  canvas.drawBadge(panelTitle, 8, 6, [15, 20, 28, 210], [226, 232, 240, 255], [71, 85, 105, 255], 1);
  return canvas;
}

export function renderBuildSheet(grid: VoxelGrid, options: RenderOptions): RenderedPack {
  const assetsDir = options.assetsDir ?? DEFAULT_ASSETS_DIR;
  const resolver = new MinecraftModelResolver(assetsDir);
  const atlas = new TextureAtlas(assetsDir);
  const scene = buildRenderScene(grid, resolver);
  const bounds = scene.bounds;
  const labelColorIndex = new Map<string, number>();

  const isoW = 600;
  const isoH = 420;
  const orthoW = 400;
  const orthoH = 310;
  const headerH = options.annotated ? 42 : 0;
  const gap = 8;

  const sheetW = isoW * 2 + gap * 3;
  const sheetH = headerH + isoH + orthoH + gap * 3;
  const sheet = new Canvas(sheetW, sheetH, [12, 16, 24, 255]);

  const isoSE = renderIsometricPanel(
    scene,
    atlas,
    false,
    isoW,
    isoH,
    options.annotated,
    options.annotated ? "ISO SE (FRONT + RIGHT)" : "VIEW 1",
    labelColorIndex,
    options.focusPrefix,
  );
  const isoNW = renderIsometricPanel(
    scene,
    atlas,
    true,
    isoW,
    isoH,
    options.annotated,
    options.annotated ? "ISO NW (BACK + LEFT)" : "VIEW 2",
    labelColorIndex,
    options.focusPrefix,
  );
  const front = renderOrthoPanel(
    grid,
    scene,
    atlas,
    "front",
    orthoW,
    orthoH,
    options.annotated,
    options.annotated ? "FRONT ELEVATION (SOUTH)" : "VIEW 3",
    labelColorIndex,
    options.focusPrefix,
  );
  const right = renderOrthoPanel(
    grid,
    scene,
    atlas,
    "right",
    orthoW,
    orthoH,
    options.annotated,
    options.annotated ? "RIGHT ELEVATION (EAST)" : "VIEW 4",
    labelColorIndex,
    options.focusPrefix,
  );
  const top = renderOrthoPanel(
    grid,
    scene,
    atlas,
    "top",
    orthoW,
    orthoH,
    options.annotated,
    options.annotated ? "TOP PLAN (NORTH UP)" : "VIEW 5",
    labelColorIndex,
    options.focusPrefix,
  );

  if (options.annotated) {
    sheet.fillRect(0, 0, sheetW, headerH, [15, 23, 42, 255]);
    sheet.fillRect(0, headerH - 1, sheetW, 1, [51, 65, 85, 255]);
    const w = bounds.maxX - bounds.minX + 1;
    const h = bounds.maxY - bounds.minY + 1;
    const d = bounds.maxZ - bounds.minZ + 1;
    const title = options.title ?? "BUILD";
    sheet.drawText(
      `${title}   |   SIZE ${w}X${h}X${d}   |   ${grid.size} BLOCKS`,
      14,
      14,
      [241, 245, 249, 255],
      2,
    );
    if (options.lint) {
      const lintText = options.lint.ok
        ? `LINT PASS (${options.lint.warningCount} WARN)`
        : `LINT FAIL: ${options.lint.errorCount} ERR`;
      const bg: RGBA = options.lint.ok ? [22, 101, 52, 255] : [153, 27, 27, 255];
      const border: RGBA = options.lint.ok ? [74, 222, 128, 255] : [248, 113, 113, 255];
      const badgeW = sheet.measureText(lintText, 1).width + 10;
      sheet.drawBadge(lintText, sheetW - badgeW - 14, 13, bg, [255, 255, 255, 255], border, 1);
    }
  }

  sheet.blit(isoSE, gap, headerH + gap);
  sheet.blit(isoNW, gap * 2 + isoW, headerH + gap);

  const row2Y = headerH + gap * 2 + isoH;
  const orthoGap = Math.floor((sheetW - orthoW * 3) / 4);
  sheet.blit(front, orthoGap, row2Y);
  sheet.blit(right, orthoGap * 2 + orthoW, row2Y);
  sheet.blit(top, orthoGap * 3 + orthoW * 2, row2Y);

  return {
    sheetPng: encodePng(sheet),
    views: {
      iso_se: encodePng(isoSE),
      iso_nw: encodePng(isoNW),
      front: encodePng(front),
      right: encodePng(right),
      top: encodePng(top),
    },
  };
}

export function renderComparisonImage(
  leftGrid: VoxelGrid,
  rightGrid: VoxelGrid,
  leftMeta: { title: string; lint: LintReport },
  rightMeta: { title: string; lint: LintReport },
  assetsDir = DEFAULT_ASSETS_DIR,
): Buffer {
  const resolver = new MinecraftModelResolver(assetsDir);
  const atlas = new TextureAtlas(assetsDir);
  const w = 560;
  const h = 400;
  const headerH = 54;
  const gap = 12;
  const totalW = w * 2 + gap * 3;
  const totalH = headerH + h * 2 + gap * 3;
  const canvas = new Canvas(totalW, totalH, [12, 16, 24, 255]);

  canvas.fillRect(0, 0, totalW, headerH, [15, 23, 42, 255]);
  canvas.drawText("MINECRAFT AI A/B COMPARISON", 16, 10, [248, 250, 252, 255], 2);

  const leftSummary = `${leftMeta.title}: ${leftGrid.size} BLOCKS | ${leftMeta.lint.errorCount} ERR, ${leftMeta.lint.warningCount} WARN`;
  const rightSummary = `${rightMeta.title}: ${rightGrid.size} BLOCKS | ${rightMeta.lint.errorCount} ERR, ${rightMeta.lint.warningCount} WARN`;
  canvas.drawText(leftSummary, 16, 36, leftMeta.lint.ok ? [74, 222, 128, 255] : [248, 113, 113, 255], 1);
  canvas.drawText(rightSummary, w + gap * 2, 36, rightMeta.lint.ok ? [74, 222, 128, 255] : [248, 113, 113, 255], 1);

  const leftScene = buildRenderScene(leftGrid, resolver);
  const rightScene = buildRenderScene(rightGrid, resolver);

  const leftSE = renderIsometricPanel(leftScene, atlas, false, w, h, false, `${leftMeta.title} (FRONT-RIGHT)`, new Map());
  const rightSE = renderIsometricPanel(rightScene, atlas, false, w, h, false, `${rightMeta.title} (FRONT-RIGHT)`, new Map());
  const leftNW = renderIsometricPanel(leftScene, atlas, true, w, h, false, `${leftMeta.title} (BACK-LEFT)`, new Map());
  const rightNW = renderIsometricPanel(rightScene, atlas, true, w, h, false, `${rightMeta.title} (BACK-LEFT)`, new Map());

  canvas.blit(leftSE, gap, headerH + gap);
  canvas.blit(rightSE, gap * 2 + w, headerH + gap);
  canvas.blit(leftNW, gap, headerH + gap * 2 + h);
  canvas.blit(rightNW, gap * 2 + w, headerH + gap * 2 + h);

  return encodePng(canvas);
}

interface CamVert {
  cx: number;
  cy: number;
  cz: number;
  u: number;
  v: number;
}

interface PerspVert {
  sx: number;
  sy: number;
  invZ: number;
  uOverZ: number;
  vOverZ: number;
}

function clipPolygonNear(poly: CamVert[], near: number): CamVert[] {
  if (poly.length === 0) return [];
  const out: CamVert[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const aIn = a.cz >= near;
    const bIn = b.cz >= near;
    if (aIn) out.push(a);
    if (aIn !== bIn) {
      const t = (near - a.cz) / (b.cz - a.cz);
      out.push({
        cx: a.cx + (b.cx - a.cx) * t,
        cy: a.cy + (b.cy - a.cy) * t,
        cz: near,
        u: a.u + (b.u - a.u) * t,
        v: a.v + (b.v - a.v) * t,
      });
    }
  }
  return out;
}

function drawPerspTriangle(
  canvas: Canvas,
  zbuf: Float32Array,
  a: PerspVert,
  b: PerspVert,
  c: PerspVert,
  tex: Texture16,
  shade: number,
  tint: [number, number, number],
  translucent: boolean,
): void {
  const minX = Math.max(0, Math.floor(Math.min(a.sx, b.sx, c.sx)));
  const maxX = Math.min(canvas.width - 1, Math.ceil(Math.max(a.sx, b.sx, c.sx)));
  const minY = Math.max(0, Math.floor(Math.min(a.sy, b.sy, c.sy)));
  const maxY = Math.min(canvas.height - 1, Math.ceil(Math.max(a.sy, b.sy, c.sy)));
  if (minX > maxX || minY > maxY) return;

  const denom = (b.sy - c.sy) * (a.sx - c.sx) + (c.sx - b.sx) * (a.sy - c.sy);
  if (Math.abs(denom) < 1e-4) return;
  const invDenom = 1 / denom;

  const rMul = shade * tint[0];
  const gMul = shade * tint[1];
  const bMul = shade * tint[2];

  for (let py = minY; py <= maxY; py++) {
    const sy = py + 0.5;
    for (let px = minX; px <= maxX; px++) {
      const sx = px + 0.5;
      const w0 = ((b.sy - c.sy) * (sx - c.sx) + (c.sx - b.sx) * (sy - c.sy)) * invDenom;
      const w1 = ((c.sy - a.sy) * (sx - c.sx) + (a.sx - c.sx) * (sy - c.sy)) * invDenom;
      const w2 = 1 - w0 - w1;
      if (w0 < -1e-4 || w1 < -1e-4 || w2 < -1e-4) continue;

      const invZ = w0 * a.invZ + w1 * b.invZ + w2 * c.invZ;
      const idx = py * canvas.width + px;
      if (invZ <= zbuf[idx] - 1e-6) continue;

      const z = 1 / invZ;
      const tu = (w0 * a.uOverZ + w1 * b.uOverZ + w2 * c.uOverZ) * z;
      const tv = (w0 * a.vOverZ + w1 * b.vOverZ + w2 * c.vOverZ) * z;
      const tx = Math.max(0, Math.min(15, Math.floor((((tu % 1) + 1) % 1) * 16)));
      const ty = Math.max(0, Math.min(15, Math.floor((((tv % 1) + 1) % 1) * 16)));
      const ti = (ty * 16 + tx) * 4;
      const alpha = tex.data[ti + 3];
      if (alpha < 18) continue;

      const fog = Math.max(0.65, 1 - Math.max(0, z - 16) * 0.008);
      const r = Math.min(255, Math.round(tex.data[ti] * rMul * fog));
      const g = Math.min(255, Math.round(tex.data[ti + 1] * gMul * fog));
      const bl = Math.min(255, Math.round(tex.data[ti + 2] * bMul * fog));

      if (translucent) {
        canvas.blendPixel(px, py, r, g, bl, Math.min(alpha, 165));
      } else {
        zbuf[idx] = invZ;
        canvas.blendPixel(px, py, r, g, bl, alpha);
      }
    }
  }
}

export function renderPerspectiveView(grid: VoxelGrid, options: PerspectiveRenderOptions): Buffer {
  const assetsDir = options.assetsDir ?? DEFAULT_ASSETS_DIR;
  const resolver = new MinecraftModelResolver(assetsDir);
  const atlas = new TextureAtlas(assetsDir);
  const scene = buildRenderScene(grid, resolver);

  const width = options.width ?? 960;
  const height = options.height ?? 600;
  const fovDeg = Math.max(30, Math.min(115, options.fov ?? 72));
  const focal = (height * 0.5) / Math.tan((fovDeg * Math.PI) / 360);
  const cxMid = width * 0.5;
  const cyMid = height * 0.5;
  const near = 0.15;

  const [ex, ey, ez] = options.eye;
  const [lx, ly, lz] = options.look;
  let fx = lx - ex;
  let fy = ly - ey;
  let fz = lz - ez;
  const flen = Math.hypot(fx, fy, fz) || 1;
  fx /= flen;
  fy /= flen;
  fz /= flen;

  // right = normalize(cross(forward, worldUp))
  let rx = -fz;
  let ry = 0;
  let rz = fx;
  const rlen = Math.hypot(rx, ry, rz);
  if (rlen < 1e-4) {
    rx = 1;
    ry = 0;
    rz = 0;
  } else {
    rx /= rlen;
    rz /= rlen;
  }
  // up = cross(right, forward)
  const ux = ry * fz - rz * fy;
  const uy = rz * fx - rx * fz;
  const uz = rx * fy - ry * fx;

  const canvas = new Canvas(width, height, [22, 28, 40, 255]);
  for (let y = 0; y < height; y++) {
    const t = y / height;
    canvas.fillRect(0, y, width, 1, [
      Math.round(30 + (1 - t) * 40),
      Math.round(42 + (1 - t) * 52),
      Math.round(62 + (1 - t) * 68),
      255,
    ]);
  }

  const zbuf = new Float32Array(width * height).fill(0);

  interface PerspPoly {
    verts: PerspVert[];
    avgDist: number;
    tex: Texture16;
    shade: number;
    tint: [number, number, number];
    translucent: boolean;
  }

  const opaquePolys: PerspPoly[] = [];
  const translucentPolys: PerspPoly[] = [];

  for (const item of scene.surface) {
    const cullMask = item.cullMask;
    // Quick behind-camera reject on block center
    const bcx = item.x + 0.5 - ex;
    const bcy = item.y + 0.5 - ey;
    const bcz = item.z + 0.5 - ez;
    const centerDepth = bcx * fx + bcy * fy + bcz * fz;
    if (centerDepth < -1.5) continue;

    for (const q of item.model.quads) {
      if (q.cullDir !== undefined && (cullMask & (1 << q.cullDir)) !== 0) continue;

      if (!q.doubleSided) {
        const qx = item.x + (q.v[0][0] + q.v[2][0]) * 0.5;
        const qy = item.y + (q.v[0][1] + q.v[2][1]) * 0.5;
        const qz = item.z + (q.v[0][2] + q.v[2][2]) * 0.5;
        const viewDot = q.normal[0] * (ex - qx) + q.normal[1] * (ey - qy) + q.normal[2] * (ez - qz);
        if (viewDot <= 0.001) continue;
      }

      const camVerts: CamVert[] = new Array(4);
      let anyInFront = false;
      for (let i = 0; i < 4; i++) {
        const wx = item.x + q.v[i][0] - ex;
        const wy = item.y + q.v[i][1] - ey;
        const wz = item.z + q.v[i][2] - ez;
        const cz = wx * fx + wy * fy + wz * fz;
        if (cz >= near) anyInFront = true;
        camVerts[i] = {
          cx: wx * rx + wy * ry + wz * rz,
          cy: wx * ux + wy * uy + wz * uz,
          cz,
          u: q.uv[i][0],
          v: q.uv[i][1],
        };
      }
      if (!anyInFront) continue;

      const clipped = clipPolygonNear(camVerts, near);
      if (clipped.length < 3) continue;

      let minSX = Infinity, maxSX = -Infinity, minSY = Infinity, maxSY = -Infinity, sumZ = 0;
      const pverts: PerspVert[] = new Array(clipped.length);
      for (let i = 0; i < clipped.length; i++) {
        const cv = clipped[i];
        const invZ = 1 / cv.cz;
        const sx = cxMid + cv.cx * focal * invZ;
        const sy = cyMid - cv.cy * focal * invZ;
        if (sx < minSX) minSX = sx;
        if (sx > maxSX) maxSX = sx;
        if (sy < minSY) minSY = sy;
        if (sy > maxSY) maxSY = sy;
        sumZ += cv.cz;
        pverts[i] = { sx, sy, invZ, uOverZ: cv.u * invZ, vOverZ: cv.v * invZ };
      }
      if (maxSX < 0 || minSX >= width || maxSY < 0 || minSY >= height) continue;

      const ao = item.hasAbove && Math.abs(q.normal[1]) < 0.5 ? 0.93 : 1.0;
      const shade = shadeForNormal(q.normal, q.shade !== false) * ao;
      const poly: PerspPoly = {
        verts: pverts,
        avgDist: sumZ / clipped.length,
        tex: atlas.getSprite(q.texture),
        shade,
        tint: q.tint ?? [1, 1, 1],
        translucent: Boolean(q.translucent),
      };
      if (poly.translucent) translucentPolys.push(poly);
      else opaquePolys.push(poly);
    }
  }

  for (const p of opaquePolys) {
    const v0 = p.verts[0];
    for (let i = 1; i < p.verts.length - 1; i++) {
      drawPerspTriangle(canvas, zbuf, v0, p.verts[i], p.verts[i + 1], p.tex, p.shade, p.tint, false);
    }
  }
  translucentPolys.sort((a, b) => b.avgDist - a.avgDist);
  for (const p of translucentPolys) {
    const v0 = p.verts[0];
    for (let i = 1; i < p.verts.length - 1; i++) {
      drawPerspTriangle(canvas, zbuf, v0, p.verts[i], p.verts[i + 1], p.tex, p.shade, p.tint, true);
    }
  }

  const compass =
    Math.abs(fx) > Math.abs(fz)
      ? fx > 0 ? "EAST (+X)" : "WEST (-X)"
      : fz > 0 ? "SOUTH (+Z)" : "NORTH (-Z)";
  const hud = `${options.title ? `${options.title}  |  ` : ""}EYE (${ex.toFixed(1)},${ey.toFixed(1)},${ez.toFixed(1)}) -> (${lx.toFixed(1)},${ly.toFixed(1)},${lz.toFixed(1)})  |  ${compass}`;
  canvas.drawBadge(hud, 10, 10, [15, 20, 28, 220], [241, 245, 249, 255], [71, 85, 105, 255], 1);

  return encodePng(canvas);
}
