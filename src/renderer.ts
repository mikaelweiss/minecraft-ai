import { PNG } from "pngjs";
import { Canvas, type RGBA } from "./font";
import type { LintReport } from "./linter";
import { TextureAtlas, type Texture16 } from "./textures";
import {
  type BlockSpec,
  type BoundingBox,
  type Direction,
  VoxelGrid,
  isDoorId,
  isFenceId,
  isGlassId,
  isLightFixtureId,
  isPaneId,
  isSlabId,
  isStairsId,
  isTrapdoorId,
} from "./voxel";

export interface RenderOptions {
  annotated: boolean;
  title?: string;
  lint?: LintReport;
  texturesDir?: string;
}

export interface RenderedPack {
  sheetPng: Buffer;
  views: Record<string, Buffer>;
}

interface SubBox {
  u0: number;
  u1: number;
  v0: number;
  v1: number;
  h0: number;
  h1: number;
}

interface ScreenAnchor {
  partId: string;
  sx: number;
  sy: number;
  color: RGBA;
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

function colorForPart(partId: string, indexMap: Map<string, number>): RGBA {
  let idx = indexMap.get(partId);
  if (idx === undefined) {
    idx = indexMap.size;
    indexMap.set(partId, idx);
  }
  return PART_COLORS[idx % PART_COLORS.length];
}

function encodePng(canvas: Canvas): Buffer {
  const png = new PNG({ width: canvas.width, height: canvas.height });
  png.data = Buffer.from(canvas.data);
  return PNG.sync.write(png);
}

function sampleTex(
  tex: Texture16,
  tu: number,
  tv: number,
  shade: number,
): [number, number, number, number] {
  const tx = Math.max(0, Math.min(15, Math.floor(tu * 16)));
  const ty = Math.max(0, Math.min(15, Math.floor(tv * 16)));
  const i = (ty * 16 + tx) * 4;
  return [
    Math.min(255, Math.round(tex.data[i] * shade)),
    Math.min(255, Math.round(tex.data[i + 1] * shade)),
    Math.min(255, Math.round(tex.data[i + 2] * shade)),
    tex.data[i + 3],
  ];
}

function blockSubBoxes(block: BlockSpec, flipUV: boolean): SubBox[] {
  const id = block.id;
  if (isSlabId(id)) {
    const type = block.states?.type ?? "bottom";
    if (type === "double") return [{ u0: 0, u1: 1, v0: 0, v1: 1, h0: 0, h1: 1 }];
    if (type === "top") return [{ u0: 0, u1: 1, v0: 0, v1: 1, h0: 0.5, h1: 1 }];
    return [{ u0: 0, u1: 1, v0: 0, v1: 1, h0: 0, h1: 0.5 }];
  }

  if (isStairsId(id)) {
    const half = block.states?.half ?? "bottom";
    const facing = (block.states?.facing as Direction | undefined) ?? "north";
    // Map world facing to camera-local (u, v) higher half
    // In iso_se (flipUV=false): +u = east, +v = south
    // In iso_nw (flipUV=true): +u = west, +v = north
    let stepBox: SubBox;
    const h0 = half === "bottom" ? 0.5 : 0;
    const h1 = half === "bottom" ? 1 : 0.5;
    const baseBox: SubBox =
      half === "bottom"
        ? { u0: 0, u1: 1, v0: 0, v1: 1, h0: 0, h1: 0.5 }
        : { u0: 0, u1: 1, v0: 0, v1: 1, h0: 0.5, h1: 1 };

    // Facing points toward the taller back side of the stair
    const localDir = (f: Direction): "u+" | "u-" | "v+" | "v-" => {
      if (!flipUV) {
        if (f === "east") return "u+";
        if (f === "west") return "u-";
        if (f === "south") return "v+";
        return "v-";
      }
      if (f === "west") return "u+";
      if (f === "east") return "u-";
      if (f === "north") return "v+";
      return "v-";
    };

    const d = localDir(facing);
    if (d === "u+") stepBox = { u0: 0.5, u1: 1, v0: 0, v1: 1, h0, h1 };
    else if (d === "u-") stepBox = { u0: 0, u1: 0.5, v0: 0, v1: 1, h0, h1 };
    else if (d === "v+") stepBox = { u0: 0, u1: 1, v0: 0.5, v1: 1, h0, h1 };
    else stepBox = { u0: 0, u1: 1, v0: 0, v1: 0.5, h0, h1 };

    // Order lower before upper for painter's algorithm
    return half === "bottom" ? [baseBox, stepBox] : [stepBox, baseBox];
  }

  if (isFenceId(id)) {
    const boxes: SubBox[] = [{ u0: 0.36, u1: 0.64, v0: 0.36, v1: 0.64, h0: 0, h1: 1 }];
    const s = block.states ?? {};
    const addRail = (u0: number, u1: number, v0: number, v1: number) => {
      boxes.push({ u0, u1, v0, v1, h0: 0.35, h1: 0.52 });
      boxes.push({ u0, u1, v0, v1, h0: 0.72, h1: 0.88 });
    };
    const eConn = s.east === "true";
    const wConn = s.west === "true";
    const sConn = s.south === "true";
    const nConn = s.north === "true";
    if (!flipUV) {
      if (eConn) addRail(0.5, 1, 0.42, 0.58);
      if (wConn) addRail(0, 0.5, 0.42, 0.58);
      if (sConn) addRail(0.42, 0.58, 0.5, 1);
      if (nConn) addRail(0.42, 0.58, 0, 0.5);
    } else {
      if (wConn) addRail(0.5, 1, 0.42, 0.58);
      if (eConn) addRail(0, 0.5, 0.42, 0.58);
      if (nConn) addRail(0.42, 0.58, 0.5, 1);
      if (sConn) addRail(0.42, 0.58, 0, 0.5);
    }
    return boxes;
  }

  if (isPaneId(id)) {
    const s = block.states ?? {};
    const ew = s.east === "true" || s.west === "true";
    const ns = s.north === "true" || s.south === "true";
    if (ew && !ns) return [{ u0: 0, u1: 1, v0: 0.42, v1: 0.58, h0: 0, h1: 1 }];
    if (ns && !ew) return [{ u0: 0.42, u1: 0.58, v0: 0, v1: 1, h0: 0, h1: 1 }];
    return [{ u0: 0.35, u1: 0.65, v0: 0.35, v1: 0.65, h0: 0, h1: 1 }];
  }

  if (isDoorId(id)) {
    const facing = (block.states?.facing as Direction | undefined) ?? "north";
    const isNS = facing === "north" || facing === "south";
    if (isNS) return [{ u0: 0, u1: 1, v0: 0.38, v1: 0.62, h0: 0, h1: 1 }];
    return [{ u0: 0.38, u1: 0.62, v0: 0, v1: 1, h0: 0, h1: 1 }];
  }

  if (isTrapdoorId(id)) {
    if (block.states?.open === "true") {
      const facing = (block.states?.facing as Direction | undefined) ?? "north";
      const isNS = facing === "north" || facing === "south";
      if (isNS) return [{ u0: 0, u1: 1, v0: 0.4, v1: 0.6, h0: 0, h1: 1 }];
      return [{ u0: 0.4, u1: 0.6, v0: 0, v1: 1, h0: 0, h1: 1 }];
    }
    return [{ u0: 0, u1: 1, v0: 0, v1: 1, h0: 0, h1: 0.2 }];
  }

  if (isLightFixtureId(id)) {
    return [{ u0: 0.3, u1: 0.7, v0: 0.3, v1: 0.7, h0: 0.1, h1: 0.7 }];
  }

  return [{ u0: 0, u1: 1, v0: 0, v1: 1, h0: 0, h1: 1 }];
}

function drawIsoParallelogram(
  canvas: Canvas,
  p0: [number, number], // (0, 0)
  pU: [number, number], // (1, 0)
  pV: [number, number], // (0, 1)
  tex: Texture16,
  shade: number,
  isGlass: boolean,
  partId?: string,
  ownerBuf?: (string | null)[],
): void {
  const ax = pU[0] - p0[0];
  const ay = pU[1] - p0[1];
  const bx = pV[0] - p0[0];
  const by = pV[1] - p0[1];
  const det = ax * by - ay * bx;
  if (Math.abs(det) < 1e-4) return;

  const pUV: [number, number] = [p0[0] + ax + bx, p0[1] + ay + by];
  const minX = Math.max(0, Math.floor(Math.min(p0[0], pU[0], pV[0], pUV[0])));
  const maxX = Math.min(canvas.width - 1, Math.ceil(Math.max(p0[0], pU[0], pV[0], pUV[0])));
  const minY = Math.max(0, Math.floor(Math.min(p0[1], pU[1], pV[1], pUV[1])));
  const maxY = Math.min(canvas.height - 1, Math.ceil(Math.max(p0[1], pU[1], pV[1], pUV[1])));

  const invDet = 1 / det;
  for (let py = minY; py <= maxY; py++) {
    const ry = py + 0.5 - p0[1];
    for (let px = minX; px <= maxX; px++) {
      const rx = px + 0.5 - p0[0];
      const tu = (rx * by - ry * bx) * invDet;
      const tv = (ax * ry - ay * rx) * invDet;
      if (tu < 0 || tu >= 1 || tv < 0 || tv >= 1) continue;
      const [r, g, b, a] = sampleTex(tex, tu, tv, shade);
      if (a < 16) continue;
      const finalA = isGlass ? Math.min(a, 135) : a;
      canvas.blendPixel(px, py, r, g, b, finalA);
      if (ownerBuf && partId) {
        ownerBuf[py * canvas.width + px] = partId;
      }
    }
  }
}

function drawCallouts(canvas: Canvas, anchors: ScreenAnchor[], marginTop = 28): void {
  if (anchors.length === 0) return;

  // Deduplicate and limit clutter while keeping every major named part visible
  const sorted = [...anchors].sort((a, b) => a.sy - b.sy);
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
      const label = `#${item.partId}`;
      const size = canvas.measureText(label, 1);
      const bw = size.width + 8;
      const bh = size.height + 6;
      const desiredY = Math.max(lastY, Math.min(canvas.height - bh - 6, Math.round(item.sy - bh / 2)));
      const bx = isLeft ? 8 : canvas.width - bw - 8;
      const lineStartX = isLeft ? bx + bw : bx;
      const lineStartY = desiredY + Math.floor(bh / 2);

      // Leader line + dot at part centroid
      canvas.drawLine(lineStartX, lineStartY, item.sx, item.sy, [item.color[0], item.color[1], item.color[2], 210]);
      canvas.fillRect(item.sx - 2, item.sy - 2, 5, 5, item.color);
      canvas.strokeRect(item.sx - 2, item.sy - 2, 5, 5, [15, 20, 28, 255]);

      canvas.drawBadge(label, bx, desiredY, [15, 20, 28, 235], [240, 246, 252, 255], item.color, 1);
      lastY = desiredY + bh + 4;
    }
  };

  placeColumn(leftSide, true);
  placeColumn(rightSide, false);
}

function renderIsometricPanel(
  grid: VoxelGrid,
  bounds: BoundingBox,
  atlas: TextureAtlas,
  flipUV: boolean,
  width: number,
  height: number,
  annotated: boolean,
  panelTitle: string,
  partColorIndex: Map<string, number>,
): Canvas {
  const canvas = new Canvas(width, height, [22, 27, 36, 255]);
  // Subtle sky gradient
  for (let y = 0; y < height; y++) {
    const t = y / height;
    const r = Math.round(28 + t * 18);
    const g = Math.round(36 + t * 22);
    const b = Math.round(52 + t * 24);
    canvas.fillRect(0, y, width, 1, [r, g, b, 255]);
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
  const tileHalfW = Math.max(5, Math.min(20, Math.floor(Math.min(usableW / isoSpanW, usableH / isoSpanH))));
  const tileHalfH = Math.max(3, Math.round(tileHalfW * 0.52));
  const tileVert = Math.max(6, Math.round(tileHalfW * 1.12));

  // Center the projected bounding box inside the panel
  const projRaw = (u: number, v: number, h: number): [number, number] => [
    (u - v) * tileHalfW,
    (u + v) * tileHalfH - h * tileVert,
  ];
  const corners = [
    projRaw(0, 0, 0),
    projRaw(spanX, 0, 0),
    projRaw(0, spanZ, 0),
    projRaw(spanX, spanZ, 0),
    projRaw(0, 0, spanY),
    projRaw(spanX, spanZ, spanY),
  ];
  const minPX = Math.min(...corners.map((c) => c[0]));
  const maxPX = Math.max(...corners.map((c) => c[0]));
  const minPY = Math.min(...corners.map((c) => c[1]));
  const maxPY = Math.max(...corners.map((c) => c[1]));

  const originX = width / 2 - (minPX + maxPX) / 2;
  const originY = padTop + usableH / 2 - (minPY + maxPY) / 2;

  const project = (u: number, v: number, h: number): [number, number] => [
    originX + (u - v) * tileHalfW,
    originY + (u + v) * tileHalfH - h * tileVert,
  ];

  // Draw subtle ground plane footprint
  const g0 = project(0, 0, 0);
  const gU = project(spanX, 0, 0);
  const gV = project(0, spanZ, 0);
  const gUV = project(spanX, spanZ, 0);
  const gridCol: RGBA = [70, 84, 108, 120];
  canvas.drawLine(g0[0], g0[1], gU[0], gU[1], gridCol);
  canvas.drawLine(g0[0], g0[1], gV[0], gV[1], gridCol);
  canvas.drawLine(gU[0], gU[1], gUV[0], gUV[1], gridCol);
  canvas.drawLine(gV[0], gV[1], gUV[0], gUV[1], gridCol);

  if (annotated) {
    // Ground compass labels: v=spanZ edge is South (+Z) in SE view, North (-Z) in NW view
    const leftEdgePos = project(spanX * 0.5, spanZ + 1.1, 0);
    const rightEdgePos = project(spanX + 1.1, spanZ * 0.5, 0);
    canvas.drawText(flipUV ? "NORTH (-Z)" : "SOUTH (+Z)", leftEdgePos[0] - 28, leftEdgePos[1], [148, 163, 184, 255], 1);
    canvas.drawText(flipUV ? "WEST (-X)" : "EAST (+X)", rightEdgePos[0] - 22, rightEdgePos[1], [148, 163, 184, 255], 1);
  }

  // Sort voxels back-to-front in painter's order
  const items = grid.entries().map((e) => {
    const u = flipUV ? bounds.maxX - e.x : e.x - bounds.minX;
    const v = flipUV ? bounds.maxZ - e.z : e.z - bounds.minZ;
    const h = e.y - bounds.minY;
    return { ...e, u, v, h };
  });
  items.sort((a, b) => a.u + a.v - (b.u + b.v) || a.h - b.h || a.u - b.u);

  const ownerBuf: (string | null)[] | undefined = annotated
    ? new Array<string | null>(width * height).fill(null)
    : undefined;

  for (const item of items) {
    const topTex = atlas.getTexture(item.block, "top");
    const sideTex = atlas.getTexture(item.block, "side");
    const glass = isGlassId(item.block.id);
    const subBoxes = blockSubBoxes(item.block, flipUV);

    const hasTopCover = grid.has(item.x, item.y + 1, item.z);
    const ao = hasTopCover ? 0.92 : 1.0;

    for (const sb of subBoxes) {
      const u0 = item.u + sb.u0;
      const u1 = item.u + sb.u1;
      const v0 = item.v + sb.v0;
      const v1 = item.v + sb.v1;
      const h0 = item.h + sb.h0;
      const h1 = item.h + sb.h1;

      drawIsoParallelogram(
        canvas,
        project(u0, v1, h1),
        project(u1, v1, h1),
        project(u0, v1, h0),
        sideTex,
        0.82 * ao,
        glass,
        item.block.partId,
        ownerBuf,
      );

      drawIsoParallelogram(
        canvas,
        project(u1, v1, h1),
        project(u1, v0, h1),
        project(u1, v1, h0),
        sideTex,
        0.66 * ao,
        glass,
        item.block.partId,
        ownerBuf,
      );

      drawIsoParallelogram(
        canvas,
        project(u0, v0, h1),
        project(u1, v0, h1),
        project(u0, v1, h1),
        topTex,
        1.0,
        glass,
        item.block.partId,
        ownerBuf,
      );
    }
  }

  if (annotated && ownerBuf) {
    // Only label parts actually visible in this camera view, anchored to their visible pixel centroid
    const visibleSums = new Map<string, { sx: number; sy: number; n: number }>();
    for (let py = 0; py < height; py++) {
      for (let px = 0; px < width; px++) {
        const pid = ownerBuf[py * width + px];
        if (!pid) continue;
        const acc = visibleSums.get(pid) ?? { sx: 0, sy: 0, n: 0 };
        acc.sx += px;
        acc.sy += py;
        acc.n += 1;
        visibleSums.set(pid, acc);
      }
    }
    const anchors: ScreenAnchor[] = [];
    for (const [partId, acc] of visibleSums) {
      if (acc.n < 24) continue;
      anchors.push({
        partId,
        sx: Math.round(acc.sx / acc.n),
        sy: Math.round(acc.sy / acc.n),
        color: colorForPart(partId, partColorIndex),
      });
    }
    drawCallouts(canvas, anchors, 28);
  }

  // Panel title
  canvas.drawBadge(panelTitle, 8, 6, [15, 20, 28, 210], [226, 232, 240, 255], [71, 85, 105, 255], 1);
  return canvas;
}

type OrthoMode = "front" | "right" | "top";

function renderOrthoPanel(
  grid: VoxelGrid,
  bounds: BoundingBox,
  atlas: TextureAtlas,
  mode: OrthoMode,
  width: number,
  height: number,
  annotated: boolean,
  panelTitle: string,
  partColorIndex: Map<string, number>,
): Canvas {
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
    6,
    Math.min(20, Math.floor(Math.min((width - leftPad - rightPad) / cols, (height - topPad - bottomPad) / rows))),
  );
  const gridW = cols * cell;
  const gridH = rows * cell;
  const ox = leftPad + Math.floor((width - leftPad - rightPad - gridW) / 2);
  const oy = topPad + Math.floor((height - topPad - bottomPad - gridH) / 2);

  // Subtle backdrop plate
  canvas.fillRect(ox - 1, oy - 1, gridW + 2, gridH + 2, [28, 35, 48, 255]);

  const partHits = new Map<string, { sx: number; sy: number; n: number }>();

  const drawOrthoBlock = (
    px: number,
    py: number,
    block: BlockSpec,
    face: "top" | "side",
    depthShade: number,
  ) => {
    const tex = atlas.getTexture(block, face);
    const glass = isGlassId(block.id);
    const slabBottom = isSlabId(block.id) && (block.states?.type ?? "bottom") === "bottom" && mode !== "top";
    const slabTop = isSlabId(block.id) && block.states?.type === "top" && mode !== "top";
    const fence = isFenceId(block.id) && mode !== "top";

    for (let dy = 0; dy < cell; dy++) {
      const fy = dy / cell;
      if (slabBottom && fy < 0.5) continue;
      if (slabTop && fy >= 0.5) continue;
      for (let dx = 0; dx < cell; dx++) {
        const fx = dx / cell;
        if (fence && (fx < 0.25 || fx > 0.75) && !(fy > 0.35 && fy < 0.55) && !(fy > 0.7 && fy < 0.88)) {
          continue;
        }
        const [r, g, b, a] = sampleTex(tex, fx, fy, depthShade);
        if (a < 16) continue;
        canvas.blendPixel(px + dx, py + dy, r, g, b, glass ? Math.min(a, 145) : a);
      }
    }
  };

  if (mode === "front") {
    // Looking North from +Z (South). Depth runs minZ (back) -> maxZ (front)
    for (let z = bounds.minZ; z <= bounds.maxZ; z++) {
      const depthT = spanZ <= 1 ? 1 : (z - bounds.minZ) / (spanZ - 1);
      const shade = 0.62 + depthT * 0.38;
      for (let y = bounds.minY; y <= bounds.maxY; y++) {
        for (let x = bounds.minX; x <= bounds.maxX; x++) {
          const blk = grid.get(x, y, z);
          if (!blk) continue;
          const col = x - bounds.minX;
          const row = bounds.maxY - y;
          const px = ox + col * cell;
          const py = oy + row * cell;
          drawOrthoBlock(px, py, blk, "side", shade);
          if (blk.partId && depthT >= 0.5) {
            const p = partHits.get(blk.partId) ?? { sx: 0, sy: 0, n: 0 };
            p.sx += px + cell / 2;
            p.sy += py + cell / 2;
            p.n++;
            partHits.set(blk.partId, p);
          }
        }
      }
    }
  } else if (mode === "right") {
    // Looking West from +X (East). Left=South (+Z), Right=North (-Z)
    for (let x = bounds.minX; x <= bounds.maxX; x++) {
      const depthT = spanX <= 1 ? 1 : (x - bounds.minX) / (spanX - 1);
      const shade = 0.62 + depthT * 0.38;
      for (let y = bounds.minY; y <= bounds.maxY; y++) {
        for (let z = bounds.minZ; z <= bounds.maxZ; z++) {
          const blk = grid.get(x, y, z);
          if (!blk) continue;
          const col = bounds.maxZ - z;
          const row = bounds.maxY - y;
          const px = ox + col * cell;
          const py = oy + row * cell;
          drawOrthoBlock(px, py, blk, "side", shade);
          if (blk.partId && depthT >= 0.5) {
            const p = partHits.get(blk.partId) ?? { sx: 0, sy: 0, n: 0 };
            p.sx += px + cell / 2;
            p.sy += py + cell / 2;
            p.n++;
            partHits.set(blk.partId, p);
          }
        }
      }
    }
  } else {
    // Top-down plan view (North at top, South at bottom). Depth runs minY -> maxY
    for (let y = bounds.minY; y <= bounds.maxY; y++) {
      const heightT = spanY <= 1 ? 1 : (y - bounds.minY) / (spanY - 1);
      const shade = 0.65 + heightT * 0.35;
      for (let z = bounds.minZ; z <= bounds.maxZ; z++) {
        for (let x = bounds.minX; x <= bounds.maxX; x++) {
          const blk = grid.get(x, y, z);
          if (!blk) continue;
          const col = x - bounds.minX;
          const row = z - bounds.minZ;
          const px = ox + col * cell;
          const py = oy + row * cell;
          drawOrthoBlock(px, py, blk, "top", shade);
          if (blk.partId) {
            const p = partHits.get(blk.partId) ?? { sx: 0, sy: 0, n: 0 };
            p.sx += px + cell / 2;
            p.sy += py + cell / 2;
            p.n++;
            partHits.set(blk.partId, p);
          }
        }
      }
    }
  }

  if (annotated) {
    // Coordinate gridlines & axis rulers
    const tickCol: RGBA = [148, 163, 184, 255];
    const lineCol: RGBA = [148, 163, 184, 52];
    const step = cols > 16 || rows > 16 ? 4 : 2;

    for (let c = 0; c <= cols; c += step) {
      const gx = ox + c * cell;
      canvas.drawLine(gx, oy, gx, oy + gridH, lineCol, true);
      if (c < cols) {
        const val =
          mode === "right" ? bounds.maxZ - c : bounds.minX + c;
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
    canvas.drawText(hAxis, ox + gridW - 36, oy + gridH + 15, [100, 116, 139, 255], 1);
    canvas.drawText(vAxis, 6, oy - 10, [100, 116, 139, 255], 1);

    // Compact center markers for named parts on orthographic view
    for (const [partId, acc] of partHits) {
      const col = colorForPart(partId, partColorIndex);
      const sx = Math.round(acc.sx / acc.n);
      const sy = Math.round(acc.sy / acc.n);
      canvas.fillRect(sx - 2, sy - 2, 5, 5, col);
      canvas.strokeRect(sx - 2, sy - 2, 5, 5, [15, 20, 28, 255]);
    }
  }

  canvas.drawBadge(panelTitle, 8, 6, [15, 20, 28, 210], [226, 232, 240, 255], [71, 85, 105, 255], 1);
  return canvas;
}

export function renderBuildSheet(grid: VoxelGrid, options: RenderOptions): RenderedPack {
  const atlas = new TextureAtlas(options.texturesDir);
  const bounds = grid.bounds() ?? { minX: 0, minY: 0, minZ: 0, maxX: 0, maxY: 0, maxZ: 0 };
  const partColorIndex = new Map<string, number>();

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
    grid,
    bounds,
    atlas,
    false,
    isoW,
    isoH,
    options.annotated,
    options.annotated ? "ISO SE (FRONT + RIGHT)" : "VIEW 1",
    partColorIndex,
  );
  const isoNW = renderIsometricPanel(
    grid,
    bounds,
    atlas,
    true,
    isoW,
    isoH,
    options.annotated,
    options.annotated ? "ISO NW (BACK + LEFT)" : "VIEW 2",
    partColorIndex,
  );
  const front = renderOrthoPanel(
    grid,
    bounds,
    atlas,
    "front",
    orthoW,
    orthoH,
    options.annotated,
    options.annotated ? "FRONT ELEVATION (SOUTH)" : "VIEW 3",
    partColorIndex,
  );
  const right = renderOrthoPanel(
    grid,
    bounds,
    atlas,
    "right",
    orthoW,
    orthoH,
    options.annotated,
    options.annotated ? "RIGHT ELEVATION (EAST)" : "VIEW 4",
    partColorIndex,
  );
  const top = renderOrthoPanel(
    grid,
    bounds,
    atlas,
    "top",
    orthoW,
    orthoH,
    options.annotated,
    options.annotated ? "TOP PLAN (NORTH UP)" : "VIEW 5",
    partColorIndex,
  );

  if (options.annotated) {
    sheet.fillRect(0, 0, sheetW, headerH, [15, 23, 42, 255]);
    sheet.fillRect(0, headerH - 1, sheetW, 1, [51, 65, 85, 255]);
    const w = bounds.maxX - bounds.minX + 1;
    const h = bounds.maxY - bounds.minY + 1;
    const d = bounds.maxZ - bounds.minZ + 1;
    const title = options.title ?? "STRUCTURED BUILD";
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
  texturesDir?: string,
): Buffer {
  const atlas = new TextureAtlas(texturesDir);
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

  const lb = leftGrid.bounds() ?? { minX: 0, minY: 0, minZ: 0, maxX: 0, maxY: 0, maxZ: 0 };
  const rb = rightGrid.bounds() ?? { minX: 0, minY: 0, minZ: 0, maxX: 0, maxY: 0, maxZ: 0 };

  const leftSE = renderIsometricPanel(leftGrid, lb, atlas, false, w, h, false, `${leftMeta.title} (FRONT-RIGHT)`, new Map());
  const rightSE = renderIsometricPanel(rightGrid, rb, atlas, false, w, h, false, `${rightMeta.title} (FRONT-RIGHT)`, new Map());
  const leftNW = renderIsometricPanel(leftGrid, lb, atlas, true, w, h, false, `${leftMeta.title} (BACK-LEFT)`, new Map());
  const rightNW = renderIsometricPanel(rightGrid, rb, atlas, true, w, h, false, `${rightMeta.title} (BACK-LEFT)`, new Map());

  canvas.blit(leftSE, gap, headerH + gap);
  canvas.blit(rightSE, gap * 2 + w, headerH + gap);
  canvas.blit(leftNW, gap, headerH + gap * 2 + h);
  canvas.blit(rightNW, gap * 2 + w, headerH + gap * 2 + h);

  return encodePng(canvas);
}
