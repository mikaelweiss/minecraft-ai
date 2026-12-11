import {
  type Axis,
  type BlockSpec,
  type BlockStates,
  type BoundingBox,
  type Direction,
  VoxelGrid,
  dirVector,
  isLogId,
  isSlabId,
  isStairsId,
  oppositeDir,
  parseBlockString,
} from "./voxel";

export type AlignMode = "start" | "center" | "end";
export type VerticalAlign = "bottom" | "center" | "top";

export type AnchorMode =
  | "on_top_of"
  | "below"
  | "flush_north"
  | "flush_south"
  | "flush_east"
  | "flush_west"
  | "centered_on"
  | "inside";

export interface AnchorSpec {
  ref: string;
  mode: AnchorMode;
  alignX?: AlignMode;
  alignZ?: AlignMode;
  alignY?: VerticalAlign;
  offset?: [number, number, number];
}

export interface SymmetrySpec {
  axis: "x" | "z";
  center?: number;
}

export interface PartBase {
  id: string;
  at?: [number, number, number];
  anchor?: AnchorSpec;
  mirror?: "x" | "z";
  mirrorCenter?: number;
}

export interface BoxPart extends PartBase {
  type: "box";
  size: [number, number, number];
  role: string;
  hollow?: boolean;
  floorRole?: string;
  ceilingRole?: string;
  cornerRole?: string;
}

export interface RoomPart extends PartBase {
  type: "room";
  size: [number, number, number];
  wallRole: string;
  floorRole?: string;
  ceilingRole?: string;
  cornerRole?: string;
  baseRole?: string;
  beamRole?: string;
}

export interface GableRoofPart extends PartBase {
  type: "gable_roof";
  size?: [number, number]; // [widthX, depthZ], defaults to anchor ref X/Z
  ridgeAxis: "x" | "z";
  roofRole: string;
  trimRole?: string;
  ridgeRole?: string;
  gableWallRole?: string;
  gableFrameRole?: string;
  overhang?: number;
  gableOverhang?: number;
}

export interface PorchPart extends PartBase {
  type: "porch";
  size: [number, number, number]; // [widthX, heightY (deck to roof), depthZ]
  floorRole: string;
  pillarRole?: string;
  railingRole?: string;
  roofRole?: string;
  roofTrimRole?: string;
  stepsRole?: string;
  stepsSide?: Direction;
  stepsWidth?: number;
  attachSide?: Direction; // side connected to main house (left open, no railing)
  deckHeight?: number;
}

export interface DoorPart extends PartBase {
  type: "door";
  on: string;
  side: Direction;
  align?: AlignMode;
  offset?: number;
  floorOffset?: number;
  width?: 1 | 2;
  role: string;
  frameRole?: string;
}

export interface WindowPart extends PartBase {
  type: "window";
  on: string;
  side: Direction;
  align?: AlignMode;
  offset?: number;
  elevation?: number; // Y offset from part minY (default 2)
  width?: number;
  height?: number;
  role: string;
  sillRole?: string;
  shutterRole?: string;
  headerRole?: string;
}

export interface DormerPart extends PartBase {
  type: "dormer";
  on: string; // id of a gable_roof part
  side: Direction;
  align?: AlignMode;
  offset?: number;
  width?: number; // odd number recommended (3 or 5)
  height?: number;
  wallRole: string;
  roofRole: string;
  trimRole?: string;
  ridgeRole?: string;
  windowRole: string;
  sillRole?: string;
}

export interface ChimneyPart extends PartBase {
  type: "chimney";
  size?: [number, number]; // [widthX, depthZ], default [2, 2]
  height?: number;
  aboveRoof?: number;
  role: string;
  capRole?: string;
  accentRole?: string;
}

export interface PillarPart extends PartBase {
  type: "pillar";
  height: number;
  role: string;
  baseRole?: string;
  capRole?: string;
}

export interface StairsPart extends PartBase {
  type: "stairs";
  facing: Direction;
  width: number;
  height: number;
  role: string;
  solidBaseRole?: string;
  railingRole?: string;
}

export interface WallPart extends PartBase {
  type: "wall";
  from: [number, number, number];
  to: [number, number, number];
  height: number;
  role: string;
  capRole?: string;
  postRole?: string;
  postEvery?: number;
}

export interface CustomBlockPlacement {
  pos: [number, number, number];
  role: string;
  states?: BlockStates;
}

export interface BlocksPart extends PartBase {
  type: "blocks";
  blocks: CustomBlockPlacement[];
}

export type ScenePart =
  | BoxPart
  | RoomPart
  | GableRoofPart
  | PorchPart
  | DoorPart
  | WindowPart
  | DormerPart
  | ChimneyPart
  | PillarPart
  | StairsPart
  | WallPart
  | BlocksPart;

export interface SceneDoc {
  name: string;
  description?: string;
  palette: Record<string, string>;
  symmetry?: SymmetrySpec;
  parts: ScenePart[];
}

export interface RoomMeta {
  partId: string;
  interior: BoundingBox;
  outer: BoundingBox;
}

export interface RoofMeta {
  partId: string;
  ridgeAxis: "x" | "z";
  baseY: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  innerMinX: number;
  innerMaxX: number;
  innerMinZ: number;
  innerMaxZ: number;
  steps: number;
  overhang: number;
  gableOverhang: number;
}

export interface CompiledScene {
  scene: SceneDoc;
  grid: VoxelGrid;
  rooms: RoomMeta[];
  roofs: Map<string, RoofMeta>;
  errors: string[];
}

function alignCoord(refMin: number, refMax: number, size: number, mode: AlignMode): number {
  if (mode === "start") return refMin;
  if (mode === "end") return refMax - size + 1;
  return Math.floor((refMin + refMax + 1 - size) / 2);
}

function alignVertical(refMin: number, refMax: number, size: number, mode: VerticalAlign): number {
  if (mode === "bottom") return refMin;
  if (mode === "top") return refMax - size + 1;
  return Math.floor((refMin + refMax + 1 - size) / 2);
}

function resolveBlock(
  palette: Record<string, string>,
  roleOrBlock: string,
  extraStates?: BlockStates,
  partId?: string,
): BlockSpec {
  const mapped = palette[roleOrBlock] ?? roleOrBlock;
  const parsed = parseBlockString(mapped);
  const states: BlockStates = { ...parsed.states, ...(extraStates ?? {}) };
  return {
    id: parsed.id,
    states: Object.keys(states).length > 0 ? states : undefined,
    partId,
    role: palette[roleOrBlock] ? roleOrBlock : undefined,
  };
}

function withAutoOrientation(block: BlockSpec, opts: { facing?: Direction; half?: "top" | "bottom"; axis?: Axis }): BlockSpec {
  const states: BlockStates = { ...(block.states ?? {}) };
  if (isStairsId(block.id)) {
    if (opts.facing && !states.facing) states.facing = opts.facing;
    if (opts.half && !states.half) states.half = opts.half;
  } else if (isSlabId(block.id)) {
    if (opts.half && !states.type) states.type = opts.half;
  } else if (isLogId(block.id)) {
    if (opts.axis && !states.axis) states.axis = opts.axis;
  }
  return {
    ...block,
    states: Object.keys(states).length > 0 ? states : undefined,
  };
}

function resolveOrigin(
  part: PartBase,
  size: [number, number, number],
  boxes: Map<string, BoundingBox>,
  errors: string[],
): [number, number, number] {
  if (part.at && !part.anchor) {
    return [...part.at];
  }
  if (!part.anchor) {
    return [0, 0, 0];
  }
  const ref = boxes.get(part.anchor.ref);
  if (!ref) {
    errors.push(`Part "${part.id}" references unknown anchor "${part.anchor.ref}".`);
    return part.at ? [...part.at] : [0, 0, 0];
  }

  const [sx, sy, sz] = size;
  const ax = part.anchor.alignX ?? "center";
  const az = part.anchor.alignZ ?? "center";
  const ay = part.anchor.alignY ?? "bottom";
  const [ox, oy, oz] = part.anchor.offset ?? [0, 0, 0];

  let x = alignCoord(ref.minX, ref.maxX, sx, ax);
  let y = alignVertical(ref.minY, ref.maxY, sy, ay);
  let z = alignCoord(ref.minZ, ref.maxZ, sz, az);

  switch (part.anchor.mode) {
    case "on_top_of":
    case "centered_on":
      y = ref.maxY + 1;
      break;
    case "below":
      y = ref.minY - sy;
      break;
    case "flush_north":
      z = ref.minZ - sz;
      break;
    case "flush_south":
      z = ref.maxZ + 1;
      break;
    case "flush_east":
      x = ref.maxX + 1;
      break;
    case "flush_west":
      x = ref.minX - sx;
      break;
    case "inside":
      x = ref.minX + 1;
      y = ref.minY + 1;
      z = ref.minZ + 1;
      break;
  }

  return [x + ox, y + oy, z + oz];
}

function mirrorDirection(dir: Direction, axis: "x" | "z"): Direction {
  if (axis === "x") {
    if (dir === "east") return "west";
    if (dir === "west") return "east";
  } else {
    if (dir === "north") return "south";
    if (dir === "south") return "north";
  }
  return dir;
}

export function compileScene(scene: SceneDoc): CompiledScene {
  const grid = new VoxelGrid();
  const boxes = new Map<string, BoundingBox>();
  const rooms: RoomMeta[] = [];
  const roofs = new Map<string, RoofMeta>();
  const errors: string[] = [];

  const place = (
    x: number,
    y: number,
    z: number,
    block: BlockSpec,
    allowOverwrite = false,
  ) => {
    grid.set(x, y, z, block, { allowOverwrite });
  };

  for (const part of scene.parts) {
    if (boxes.has(part.id)) {
      errors.push(`Duplicate part id "${part.id}".`);
    }

    const placedBefore = new Set<string>();
    const trackAndMirror = (fn: () => BoundingBox | null) => {
      const box = fn();
      if (box) {
        boxes.set(part.id, box);
        grid.registerPartBox(part.id, box);
      }
      if (part.mirror && box) {
        const axis = part.mirror;
        const center =
          part.mirrorCenter ??
          (scene.symmetry?.axis === axis && scene.symmetry.center !== undefined
            ? scene.symmetry.center
            : axis === "x"
              ? (box.minX + box.maxX) / 2
              : (box.minZ + box.maxZ) / 2);
        const mirroredEntries = grid
          .entries()
          .filter((e) => e.block.partId === part.id && !placedBefore.has(`${e.x},${e.y},${e.z}`));
        for (const e of mirroredEntries) {
          const mx = axis === "x" ? Math.round(2 * center - e.x) : e.x;
          const mz = axis === "z" ? Math.round(2 * center - e.z) : e.z;
          const states = e.block.states ? { ...e.block.states } : undefined;
          if (states?.facing) {
            states.facing = mirrorDirection(states.facing as Direction, axis);
          }
          place(mx, e.y, mz, { ...e.block, states, partId: `${part.id}_mirror` }, true);
        }
      }
    };

    switch (part.type) {
      case "box": {
        trackAndMirror(() => {
          const [sx, sy, sz] = part.size;
          const [x0, y0, z0] = resolveOrigin(part, part.size, boxes, errors);
          const x1 = x0 + sx - 1;
          const y1 = y0 + sy - 1;
          const z1 = z0 + sz - 1;
          for (let y = y0; y <= y1; y++) {
            for (let z = z0; z <= z1; z++) {
              for (let x = x0; x <= x1; x++) {
                const isCorner = (x === x0 || x === x1) && (z === z0 || z === z1);
                const isWall = x === x0 || x === x1 || z === z0 || z === z1;
                const isFloor = y === y0;
                const isCeil = y === y1;
                if (part.hollow && !isWall && !isFloor && !isCeil) continue;
                let role = part.role;
                if (isFloor && part.floorRole) role = part.floorRole;
                else if (isCeil && part.ceilingRole) role = part.ceilingRole;
                else if (isCorner && part.cornerRole) role = part.cornerRole;
                const b = withAutoOrientation(resolveBlock(scene.palette, role, undefined, part.id), {
                  axis: isCorner ? "y" : undefined,
                });
                place(x, y, z, b);
              }
            }
          }
          return { minX: x0, minY: y0, minZ: z0, maxX: x1, maxY: y1, maxZ: z1 };
        });
        break;
      }

      case "room": {
        trackAndMirror(() => {
          const [sx, sy, sz] = part.size;
          const [x0, y0, z0] = resolveOrigin(part, part.size, boxes, errors);
          const x1 = x0 + sx - 1;
          const y1 = y0 + sy - 1;
          const z1 = z0 + sz - 1;

          for (let y = y0; y <= y1; y++) {
            for (let z = z0; z <= z1; z++) {
              for (let x = x0; x <= x1; x++) {
                const onX = x === x0 || x === x1;
                const onZ = z === z0 || z === z1;
                const isCorner = onX && onZ;
                const isPerimeter = onX || onZ;
                const isFloor = y === y0 && Boolean(part.floorRole);
                const isCeiling = y === y1 && Boolean(part.ceilingRole);

                if (!isPerimeter) {
                  if (isFloor && part.floorRole) {
                    place(x, y, z, resolveBlock(scene.palette, part.floorRole, undefined, part.id));
                  } else if (isCeiling && part.ceilingRole) {
                    place(x, y, z, resolveBlock(scene.palette, part.ceilingRole, undefined, part.id));
                  }
                  continue;
                }

                let role = part.wallRole;
                let axis: Axis | undefined;
                if (isCorner && part.cornerRole) {
                  role = part.cornerRole;
                  axis = "y";
                } else if (y === y0 && part.baseRole) {
                  role = part.baseRole;
                } else if (y === y1 && part.beamRole) {
                  role = part.beamRole;
                  axis = onX && !onZ ? "z" : "x";
                }

                const block = withAutoOrientation(
                  resolveBlock(scene.palette, role, undefined, part.id),
                  { axis },
                );
                place(x, y, z, block);
              }
            }
          }

          const outer: BoundingBox = { minX: x0, minY: y0, minZ: z0, maxX: x1, maxY: y1, maxZ: z1 };
          if (sx >= 3 && sz >= 3 && sy >= 2) {
            rooms.push({
              partId: part.id,
              outer,
              interior: {
                minX: x0 + 1,
                minY: part.floorRole ? y0 + 1 : y0,
                minZ: z0 + 1,
                maxX: x1 - 1,
                maxY: part.ceilingRole ? y1 - 1 : y1,
                maxZ: z1 - 1,
              },
            });
          }
          return outer;
        });
        break;
      }

      case "gable_roof": {
        trackAndMirror(() => {
          const ref = part.anchor ? boxes.get(part.anchor.ref) : undefined;
          const baseWidth = part.size?.[0] ?? (ref ? ref.maxX - ref.minX + 1 : 9);
          const baseDepth = part.size?.[1] ?? (ref ? ref.maxZ - ref.minZ + 1 : 9);
          const overhang = part.overhang ?? 1;
          const gableOverhang = part.gableOverhang ?? overhang;

          const span = part.ridgeAxis === "x" ? baseDepth : baseWidth;
          const steps = Math.floor((span + 1) / 2) + overhang;
          const [x0, y0, z0] = resolveOrigin(part, [baseWidth, steps, baseDepth], boxes, errors);
          const innerMinX = x0;
          const innerMaxX = x0 + baseWidth - 1;
          const innerMinZ = z0;
          const innerMaxZ = z0 + baseDepth - 1;

          const minX = part.ridgeAxis === "x" ? innerMinX - gableOverhang : innerMinX - overhang;
          const maxX = part.ridgeAxis === "x" ? innerMaxX + gableOverhang : innerMaxX + overhang;
          const minZ = part.ridgeAxis === "x" ? innerMinZ - overhang : innerMinZ - gableOverhang;
          const maxZ = part.ridgeAxis === "x" ? innerMaxZ + overhang : innerMaxZ + gableOverhang;

          const fullSpan = part.ridgeAxis === "x" ? maxZ - minZ + 1 : maxX - minX + 1;
          const halfSpan = Math.floor(fullSpan / 2);
          const hasOddRidge = fullSpan % 2 === 1;
          const baseY = y0 - overhang;
          let peakY = baseY;

          const roofRoleAt = (isGableEdge: boolean) =>
            isGableEdge && part.trimRole ? part.trimRole : part.roofRole;

          if (part.ridgeAxis === "x") {
            for (let i = 0; i < halfSpan; i++) {
              const y = baseY + i;
              if (y > peakY) peakY = y;
              const zNorth = minZ + i;
              const zSouth = maxZ - i;
              for (let x = minX; x <= maxX; x++) {
                const isGableEdge = x === minX || x === maxX;
                const role = roofRoleAt(isGableEdge);
                place(
                  x,
                  y,
                  zNorth,
                  withAutoOrientation(resolveBlock(scene.palette, role, undefined, part.id), {
                    facing: "south",
                    half: "bottom",
                  }),
                  true,
                );
                place(
                  x,
                  y,
                  zSouth,
                  withAutoOrientation(resolveBlock(scene.palette, role, undefined, part.id), {
                    facing: "north",
                    half: "bottom",
                  }),
                  true,
                );
                // Add underside trim stairs on overhang eaves for crisp silhouette
                if (isGableEdge && i > 0) {
                  place(
                    x,
                    y - 1,
                    zNorth,
                    withAutoOrientation(resolveBlock(scene.palette, role, undefined, part.id), {
                      facing: "north",
                      half: "top",
                    }),
                    true,
                  );
                  place(
                    x,
                    y - 1,
                    zSouth,
                    withAutoOrientation(resolveBlock(scene.palette, role, undefined, part.id), {
                      facing: "south",
                      half: "top",
                    }),
                    true,
                  );
                }
              }

              // Fill triangular gable walls at innerMinX and innerMaxX
              if (part.gableWallRole && y >= y0 && zNorth + 1 <= zSouth - 1) {
                for (let z = Math.max(innerMinZ, zNorth + 1); z <= Math.min(innerMaxZ, zSouth - 1); z++) {
                  const isEdge = z === zNorth + 1 || z === zSouth - 1;
                  const gRole = isEdge && part.gableFrameRole ? part.gableFrameRole : part.gableWallRole;
                  place(innerMinX, y, z, resolveBlock(scene.palette, gRole, undefined, part.id), true);
                  place(innerMaxX, y, z, resolveBlock(scene.palette, gRole, undefined, part.id), true);
                }
              }
            }

            if (hasOddRidge) {
              const ridgeZ = minZ + halfSpan;
              const ridgeY = baseY + halfSpan;
              peakY = ridgeY;
              const ridgeRole = part.ridgeRole ?? part.trimRole ?? part.roofRole;
              for (let x = minX; x <= maxX; x++) {
                place(
                  x,
                  ridgeY,
                  ridgeZ,
                  withAutoOrientation(resolveBlock(scene.palette, ridgeRole, undefined, part.id), {
                    half: "bottom",
                  }),
                  true,
                );
              }
              if (part.gableWallRole && ridgeY - 1 >= y0) {
                place(
                  innerMinX,
                  ridgeY - 1,
                  ridgeZ,
                  resolveBlock(scene.palette, part.gableWallRole, undefined, part.id),
                  true,
                );
                place(
                  innerMaxX,
                  ridgeY - 1,
                  ridgeZ,
                  resolveBlock(scene.palette, part.gableWallRole, undefined, part.id),
                  true,
                );
              }
            }
          } else {
            // ridgeAxis === "z"
            for (let i = 0; i < halfSpan; i++) {
              const y = baseY + i;
              if (y > peakY) peakY = y;
              const xWest = minX + i;
              const xEast = maxX - i;
              for (let z = minZ; z <= maxZ; z++) {
                const isGableEdge = z === minZ || z === maxZ;
                const role = roofRoleAt(isGableEdge);
                place(
                  xWest,
                  y,
                  z,
                  withAutoOrientation(resolveBlock(scene.palette, role, undefined, part.id), {
                    facing: "east",
                    half: "bottom",
                  }),
                  true,
                );
                place(
                  xEast,
                  y,
                  z,
                  withAutoOrientation(resolveBlock(scene.palette, role, undefined, part.id), {
                    facing: "west",
                    half: "bottom",
                  }),
                  true,
                );
                if (isGableEdge && i > 0) {
                  place(
                    xWest,
                    y - 1,
                    z,
                    withAutoOrientation(resolveBlock(scene.palette, role, undefined, part.id), {
                      facing: "west",
                      half: "top",
                    }),
                    true,
                  );
                  place(
                    xEast,
                    y - 1,
                    z,
                    withAutoOrientation(resolveBlock(scene.palette, role, undefined, part.id), {
                      facing: "east",
                      half: "top",
                    }),
                    true,
                  );
                }
              }

              if (part.gableWallRole && y >= y0 && xWest + 1 <= xEast - 1) {
                for (let x = Math.max(innerMinX, xWest + 1); x <= Math.min(innerMaxX, xEast - 1); x++) {
                  const isEdge = x === xWest + 1 || x === xEast - 1;
                  const gRole = isEdge && part.gableFrameRole ? part.gableFrameRole : part.gableWallRole;
                  place(x, y, innerMinZ, resolveBlock(scene.palette, gRole, undefined, part.id), true);
                  place(x, y, innerMaxZ, resolveBlock(scene.palette, gRole, undefined, part.id), true);
                }
              }
            }

            if (hasOddRidge) {
              const ridgeX = minX + halfSpan;
              const ridgeY = baseY + halfSpan;
              peakY = ridgeY;
              const ridgeRole = part.ridgeRole ?? part.trimRole ?? part.roofRole;
              for (let z = minZ; z <= maxZ; z++) {
                place(
                  ridgeX,
                  ridgeY,
                  z,
                  withAutoOrientation(resolveBlock(scene.palette, ridgeRole, undefined, part.id), {
                    half: "bottom",
                  }),
                  true,
                );
              }
              if (part.gableWallRole && ridgeY - 1 >= y0) {
                place(
                  ridgeX,
                  ridgeY - 1,
                  innerMinZ,
                  resolveBlock(scene.palette, part.gableWallRole, undefined, part.id),
                  true,
                );
                place(
                  ridgeX,
                  ridgeY - 1,
                  innerMaxZ,
                  resolveBlock(scene.palette, part.gableWallRole, undefined, part.id),
                  true,
                );
              }
            }
          }

          roofs.set(part.id, {
            partId: part.id,
            ridgeAxis: part.ridgeAxis,
            baseY,
            minX,
            maxX,
            minZ,
            maxZ,
            innerMinX,
            innerMaxX,
            innerMinZ,
            innerMaxZ,
            steps: halfSpan,
            overhang,
            gableOverhang,
          });

          return { minX, minY: baseY, minZ, maxX, maxY: peakY, maxZ };
        });
        break;
      }

      case "porch": {
        trackAndMirror(() => {
          const [sx, sy, sz] = part.size;
          const [x0, y0, z0] = resolveOrigin(part, part.size, boxes, errors);
          const x1 = x0 + sx - 1;
          const y1 = y0 + sy - 1;
          const z1 = z0 + sz - 1;
          const deckH = part.deckHeight ?? 1;
          const deckTopY = y0 + deckH - 1;

          // Infer which side attaches to the house from anchor mode
          let attachSide = part.attachSide;
          if (!attachSide && part.anchor) {
            if (part.anchor.mode === "flush_south") attachSide = "north";
            else if (part.anchor.mode === "flush_north") attachSide = "south";
            else if (part.anchor.mode === "flush_east") attachSide = "west";
            else if (part.anchor.mode === "flush_west") attachSide = "east";
          }
          const stepsSide = part.stepsSide ?? (attachSide ? oppositeDir(attachSide) : "south");
          const stepsWidth = Math.min(part.stepsWidth ?? 3, stepsSide === "north" || stepsSide === "south" ? sx - 2 : sz - 2);

          // Deck platform
          for (let y = y0; y <= deckTopY; y++) {
            for (let z = z0; z <= z1; z++) {
              for (let x = x0; x <= x1; x++) {
                place(x, y, z, resolveBlock(scene.palette, part.floorRole, undefined, part.id));
              }
            }
          }

          // Compute steps gap range so railings leave the entrance clear
          const midX = Math.floor((x0 + x1) / 2);
          const midZ = Math.floor((z0 + z1) / 2);
          const halfGap = Math.floor(stepsWidth / 2);
          const inStepGap = (x: number, z: number): boolean => {
            if (stepsSide === "south" && z === z1) return x >= midX - halfGap && x <= midX - halfGap + stepsWidth - 1;
            if (stepsSide === "north" && z === z0) return x >= midX - halfGap && x <= midX - halfGap + stepsWidth - 1;
            if (stepsSide === "east" && x === x1) return z >= midZ - halfGap && z <= midZ - halfGap + stepsWidth - 1;
            if (stepsSide === "west" && x === x0) return z >= midZ - halfGap && z <= midZ - halfGap + stepsWidth - 1;
            return false;
          };

          // Corner pillars on outer edges
          const pillarCoords: [number, number][] = [];
          const corners: [number, number][] = [
            [x0, z0],
            [x1, z0],
            [x0, z1],
            [x1, z1],
          ];
          for (const [cx, cz] of corners) {
            const onAttach =
              (attachSide === "north" && cz === z0) ||
              (attachSide === "south" && cz === z1) ||
              (attachSide === "west" && cx === x0) ||
              (attachSide === "east" && cx === x1);
            if (!onAttach) pillarCoords.push([cx, cz]);
          }

          const roofBaseY = y1;
          if (part.pillarRole) {
            for (const [px, pz] of pillarCoords) {
              for (let y = deckTopY + 1; y <= roofBaseY; y++) {
                place(
                  px,
                  y,
                  pz,
                  withAutoOrientation(resolveBlock(scene.palette, part.pillarRole, undefined, part.id), {
                    axis: "y",
                  }),
                );
              }
            }
          }

          // Railings around non-attached edges (excluding pillar posts & entry steps)
          if (part.railingRole) {
            const railY = deckTopY + 1;
            for (let z = z0; z <= z1; z++) {
              for (let x = x0; x <= x1; x++) {
                const onNorth = z === z0;
                const onSouth = z === z1;
                const onWest = x === x0;
                const onEast = x === x1;
                if (!onNorth && !onSouth && !onWest && !onEast) continue;
                if (attachSide === "north" && onNorth) continue;
                if (attachSide === "south" && onSouth) continue;
                if (attachSide === "west" && onWest) continue;
                if (attachSide === "east" && onEast) continue;
                if (pillarCoords.some(([px, pz]) => px === x && pz === z)) continue;
                if (inStepGap(x, z)) continue;
                place(x, railY, z, resolveBlock(scene.palette, part.railingRole, undefined, part.id));
              }
            }
          }

          // Entry stairs leading up onto deck
          let boxMinX = x0;
          let boxMaxX = x1;
          let boxMinZ = z0;
          let boxMaxZ = z1;
          if (part.stepsRole) {
            const v = dirVector(stepsSide);
            const stairFacing = oppositeDir(stepsSide);
            for (let i = 0; i < stepsWidth; i++) {
              const sxPos =
                stepsSide === "north" || stepsSide === "south"
                  ? midX - halfGap + i
                  : stepsSide === "east"
                    ? x1 + 1
                    : x0 - 1;
              const szPos =
                stepsSide === "east" || stepsSide === "west"
                  ? midZ - halfGap + i
                  : stepsSide === "south"
                    ? z1 + 1
                    : z0 - 1;
              place(
                sxPos,
                deckTopY,
                szPos,
                withAutoOrientation(resolveBlock(scene.palette, part.stepsRole, undefined, part.id), {
                  facing: stairFacing,
                  half: "bottom",
                }),
              );
              boxMinX = Math.min(boxMinX, sxPos);
              boxMaxX = Math.max(boxMaxX, sxPos);
              boxMinZ = Math.min(boxMinZ, szPos);
              boxMaxZ = Math.max(boxMaxZ, szPos);
              void v;
            }
          }

          // Sloped lean-to porch roof
          let boxMaxY = roofBaseY;
          if (part.roofRole) {
            const slopeFacing = attachSide ?? oppositeDir(stepsSide);
            const depthSteps = slopeFacing === "north" || slopeFacing === "south" ? sz : sx;
            for (let d = 0; d < depthSteps; d++) {
              // Higher next to the house, sloping down toward the outer edge
              const dy = Math.floor((depthSteps - 1 - d) / 2);
              const ry = roofBaseY + dy;
              const half: "bottom" | "top" = (depthSteps - 1 - d) % 2 === 0 ? "bottom" : "top";
              boxMaxY = Math.max(boxMaxY, ry);

              if (slopeFacing === "north" || slopeFacing === "south") {
                const rz = slopeFacing === "north" ? z0 + d : z1 - d;
                for (let x = x0; x <= x1; x++) {
                  const isTrim = (x === x0 || x === x1) && part.roofTrimRole;
                  const role = isTrim ? part.roofTrimRole! : part.roofRole;
                  const block = resolveBlock(scene.palette, role, undefined, part.id);
                  const oriented = isSlabId(block.id)
                    ? withAutoOrientation(block, { half })
                    : withAutoOrientation(block, { facing: slopeFacing, half: "bottom" });
                  place(x, ry, rz, oriented, true);
                }
              } else {
                const rx = slopeFacing === "west" ? x0 + d : x1 - d;
                for (let z = z0; z <= z1; z++) {
                  const isTrim = (z === z0 || z === z1) && part.roofTrimRole;
                  const role = isTrim ? part.roofTrimRole! : part.roofRole;
                  const block = resolveBlock(scene.palette, role, undefined, part.id);
                  const oriented = isSlabId(block.id)
                    ? withAutoOrientation(block, { half })
                    : withAutoOrientation(block, { facing: slopeFacing, half: "bottom" });
                  place(rx, ry, z, oriented, true);
                }
              }
            }
          }

          return { minX: boxMinX, minY: y0, minZ: boxMinZ, maxX: boxMaxX, maxY: boxMaxY, maxZ: boxMaxZ };
        });
        break;
      }

      case "door": {
        trackAndMirror(() => {
          const ref = boxes.get(part.on);
          if (!ref) {
            errors.push(`Door "${part.id}" references unknown part "${part.on}".`);
            return null;
          }
          const width = part.width ?? 1;
          const align = part.align ?? "center";
          const offset = part.offset ?? 0;
          const baseY = ref.minY + (part.floorOffset ?? 1);
          const facing = oppositeDir(part.side);

          const coords: [number, number][] = [];
          if (part.side === "south" || part.side === "north") {
            const z = part.side === "south" ? ref.maxZ : ref.minZ;
            const startX = alignCoord(ref.minX + 1, ref.maxX - 1, width, align) + offset;
            for (let i = 0; i < width; i++) coords.push([startX + i, z]);
          } else {
            const x = part.side === "east" ? ref.maxX : ref.minX;
            const startZ = alignCoord(ref.minZ + 1, ref.maxZ - 1, width, align) + offset;
            for (let i = 0; i < width; i++) coords.push([x, startZ + i]);
          }

          let minX = Infinity;
          let maxX = -Infinity;
          let minZ = Infinity;
          let maxZ = -Infinity;

          coords.forEach(([cx, cz], idx) => {
            const hinge = idx === 0 ? "left" : "right";
            grid.carve(cx, baseY, cz);
            grid.carve(cx, baseY + 1, cz);
            place(
              cx,
              baseY,
              cz,
              resolveBlock(
                scene.palette,
                part.role,
                { facing, half: "lower", hinge, open: "false" },
                part.id,
              ),
              true,
            );
            place(
              cx,
              baseY + 1,
              cz,
              resolveBlock(
                scene.palette,
                part.role,
                { facing, half: "upper", hinge, open: "false" },
                part.id,
              ),
              true,
            );
            minX = Math.min(minX, cx);
            maxX = Math.max(maxX, cx);
            minZ = Math.min(minZ, cz);
            maxZ = Math.max(maxZ, cz);
          });

          if (part.frameRole) {
            const frameBlock = resolveBlock(scene.palette, part.frameRole, undefined, part.id);
            if (part.side === "south" || part.side === "north") {
              const z = coords[0][1];
              for (let x = minX - 1; x <= maxX + 1; x++) {
                place(x, baseY + 2, z, frameBlock, true);
              }
              place(minX - 1, baseY, z, frameBlock, true);
              place(minX - 1, baseY + 1, z, frameBlock, true);
              place(maxX + 1, baseY, z, frameBlock, true);
              place(maxX + 1, baseY + 1, z, frameBlock, true);
            } else {
              const x = coords[0][0];
              for (let z = minZ - 1; z <= maxZ + 1; z++) {
                place(x, baseY + 2, z, frameBlock, true);
              }
              place(x, baseY, minZ - 1, frameBlock, true);
              place(x, baseY + 1, minZ - 1, frameBlock, true);
              place(x, baseY, maxZ + 1, frameBlock, true);
              place(x, baseY + 1, maxZ + 1, frameBlock, true);
            }
          }

          return { minX, minY: baseY, minZ, maxX, maxY: baseY + 1, maxZ };
        });
        break;
      }

      case "window": {
        trackAndMirror(() => {
          const ref = boxes.get(part.on);
          if (!ref) {
            errors.push(`Window "${part.id}" references unknown part "${part.on}".`);
            return null;
          }
          const w = part.width ?? 2;
          const h = part.height ?? 2;
          const align = part.align ?? "center";
          const offset = part.offset ?? 0;
          const baseY = ref.minY + (part.elevation ?? 2);
          const out = dirVector(part.side);

          const coords: [number, number][] = [];
          if (part.side === "south" || part.side === "north") {
            const z = part.side === "south" ? ref.maxZ : ref.minZ;
            const startX = alignCoord(ref.minX + 1, ref.maxX - 1, w, align) + offset;
            for (let i = 0; i < w; i++) coords.push([startX + i, z]);
          } else {
            const x = part.side === "east" ? ref.maxX : ref.minX;
            const startZ = alignCoord(ref.minZ + 1, ref.maxZ - 1, w, align) + offset;
            for (let i = 0; i < w; i++) coords.push([x, startZ + i]);
          }

          let minX = Infinity;
          let maxX = -Infinity;
          let minZ = Infinity;
          let maxZ = -Infinity;

          for (const [cx, cz] of coords) {
            for (let dy = 0; dy < h; dy++) {
              grid.carve(cx, baseY + dy, cz);
              place(cx, baseY + dy, cz, resolveBlock(scene.palette, part.role, undefined, part.id), true);
            }
            if (part.sillRole) {
              place(
                cx + out.x,
                baseY - 1,
                cz + out.z,
                withAutoOrientation(resolveBlock(scene.palette, part.sillRole, undefined, part.id), {
                  facing: oppositeDir(part.side),
                  half: "top",
                }),
                true,
              );
            }
            if (part.headerRole) {
              place(
                cx + out.x,
                baseY + h,
                cz + out.z,
                withAutoOrientation(resolveBlock(scene.palette, part.headerRole, undefined, part.id), {
                  facing: oppositeDir(part.side),
                  half: "bottom",
                }),
                true,
              );
            }
            minX = Math.min(minX, cx);
            maxX = Math.max(maxX, cx);
            minZ = Math.min(minZ, cz);
            maxZ = Math.max(maxZ, cz);
          }

          if (part.shutterRole) {
            const [firstX, firstZ] = coords[0];
            const [lastX, lastZ] = coords[coords.length - 1];
            const tangentX = part.side === "north" || part.side === "south" ? 1 : 0;
            const tangentZ = part.side === "east" || part.side === "west" ? 1 : 0;
            for (let dy = 0; dy < h; dy++) {
              place(
                firstX - tangentX + out.x,
                baseY + dy,
                firstZ - tangentZ + out.z,
                resolveBlock(
                  scene.palette,
                  part.shutterRole,
                  { facing: part.side, open: "true", half: "bottom" },
                  part.id,
                ),
                true,
              );
              place(
                lastX + tangentX + out.x,
                baseY + dy,
                lastZ + tangentZ + out.z,
                resolveBlock(
                  scene.palette,
                  part.shutterRole,
                  { facing: part.side, open: "true", half: "bottom" },
                  part.id,
                ),
                true,
              );
            }
          }

          return { minX, minY: baseY, minZ, maxX, maxY: baseY + h - 1, maxZ };
        });
        break;
      }

      case "dormer": {
        trackAndMirror(() => {
          const roof = roofs.get(part.on);
          if (!roof) {
            errors.push(`Dormer "${part.id}" must reference a gable_roof part ("${part.on}" not found).`);
            return null;
          }
          const validSide =
            (roof.ridgeAxis === "x" && (part.side === "south" || part.side === "north")) ||
            (roof.ridgeAxis === "z" && (part.side === "east" || part.side === "west"));
          if (!validSide) {
            errors.push(
              `Dormer "${part.id}" side "${part.side}" does not match slope of roof "${part.on}" (ridgeAxis=${roof.ridgeAxis}).`,
            );
            return null;
          }

          const width = Math.max(3, part.width ?? 3);
          const height = Math.max(2, part.height ?? 2);
          const align = part.align ?? "center";
          const offset = part.offset ?? 0;

          if (roof.ridgeAxis === "x") {
            const startX = alignCoord(roof.innerMinX + 1, roof.innerMaxX - 1, width, align) + offset;
            const endX = startX + width - 1;
            const stepOffset = Math.max(1, roof.overhang + 1);
            const frontZ = part.side === "south" ? roof.maxZ - stepOffset : roof.minZ + stepOffset;
            const inward = part.side === "south" ? -1 : 1;
            const baseY = roof.baseY + stepOffset;
            const depth = height + 1;
            const backZ = frontZ + inward * depth;
            const minZ = Math.min(frontZ, backZ);
            const maxZ = Math.max(frontZ, backZ);

            // Dormer interior carve + side walls + front wall
            for (let d = 0; d <= depth; d++) {
              const z = frontZ + inward * d;
              const roofYAtZ = roof.baseY + stepOffset + d;
              for (let x = startX; x <= endX; x++) {
                const isSide = x === startX || x === endX;
                const isFront = d === 0;
                for (let y = baseY; y < baseY + height; y++) {
                  if (y < roofYAtZ && d > 0 && !isSide) continue;
                  if (isFront) {
                    const isWindow = !isSide && y >= baseY && y < baseY + height;
                    if (isWindow) {
                      place(x, y, z, resolveBlock(scene.palette, part.windowRole, undefined, part.id), true);
                    } else {
                      place(x, y, z, resolveBlock(scene.palette, part.wallRole, undefined, part.id), true);
                    }
                  } else if (isSide) {
                    if (y >= roofYAtZ) {
                      place(x, y, z, resolveBlock(scene.palette, part.wallRole, undefined, part.id), true);
                    }
                  } else {
                    // Carve attic opening behind window
                    grid.carve(x, y, z);
                  }
                }
              }
            }

            // Optional sill under dormer window
            if (part.sillRole) {
              const outZ = frontZ - inward;
              for (let x = startX + 1; x <= endX - 1; x++) {
                place(
                  x,
                  baseY - 1,
                  outZ,
                  withAutoOrientation(resolveBlock(scene.palette, part.sillRole, undefined, part.id), {
                    facing: oppositeDir(part.side),
                    half: "top",
                  }),
                  true,
                );
              }
            }

            // Mini pitched roof over dormer (ridge perpendicular to main roof, running along Z)
            const roofOverhangX = 1;
            const rMinX = startX - roofOverhangX;
            const rMaxX = endX + roofOverhangX;
            const halfW = Math.floor((rMaxX - rMinX + 1) / 2);
            const odd = (rMaxX - rMinX + 1) % 2 === 1;
            const roofFrontZ = frontZ - inward;
            const roofBackZ = backZ;
            const rMinZ = Math.min(roofFrontZ, roofBackZ);
            const rMaxZ = Math.max(roofFrontZ, roofBackZ);
            let peakY = baseY + height;

            for (let i = 0; i < halfW; i++) {
              const ry = baseY + height - 1 + i;
              peakY = Math.max(peakY, ry);
              const xW = rMinX + i;
              const xE = rMaxX - i;
              for (let z = rMinZ; z <= rMaxZ; z++) {
                const isFrontTrim = z === roofFrontZ && part.trimRole;
                const role = isFrontTrim ? part.trimRole! : part.roofRole;
                place(
                  xW,
                  ry,
                  z,
                  withAutoOrientation(resolveBlock(scene.palette, role, undefined, part.id), {
                    facing: "east",
                    half: "bottom",
                  }),
                  true,
                );
                place(
                  xE,
                  ry,
                  z,
                  withAutoOrientation(resolveBlock(scene.palette, role, undefined, part.id), {
                    facing: "west",
                    half: "bottom",
                  }),
                  true,
                );
              }
              // Fill dormer front gable triangle
              for (let x = Math.max(startX, xW + 1); x <= Math.min(endX, xE - 1); x++) {
                place(x, ry, frontZ, resolveBlock(scene.palette, part.wallRole, undefined, part.id), true);
              }
            }
            if (odd) {
              const ridgeX = rMinX + halfW;
              const ridgeY = baseY + height - 1 + halfW;
              peakY = Math.max(peakY, ridgeY);
              const ridgeRole = part.ridgeRole ?? part.trimRole ?? part.roofRole;
              for (let z = rMinZ; z <= rMaxZ; z++) {
                place(
                  ridgeX,
                  ridgeY,
                  z,
                  withAutoOrientation(resolveBlock(scene.palette, ridgeRole, undefined, part.id), {
                    facing: oppositeDir(part.side),
                    half: "bottom",
                  }),
                  true,
                );
              }
            }

            return { minX: rMinX, minY: baseY, minZ: Math.min(minZ, rMinZ), maxX: rMaxX, maxY: peakY, maxZ: Math.max(maxZ, rMaxZ) };
          } else {
            // roof.ridgeAxis === "z", side is east or west
            const startZ = alignCoord(roof.innerMinZ + 1, roof.innerMaxZ - 1, width, align) + offset;
            const endZ = startZ + width - 1;
            const stepOffset = Math.max(1, roof.overhang + 1);
            const frontX = part.side === "east" ? roof.maxX - stepOffset : roof.minX + stepOffset;
            const inward = part.side === "east" ? -1 : 1;
            const baseY = roof.baseY + stepOffset;
            const depth = height + 1;
            const backX = frontX + inward * depth;
            const minX = Math.min(frontX, backX);
            const maxX = Math.max(frontX, backX);

            for (let d = 0; d <= depth; d++) {
              const x = frontX + inward * d;
              const roofYAtX = roof.baseY + stepOffset + d;
              for (let z = startZ; z <= endZ; z++) {
                const isSide = z === startZ || z === endZ;
                const isFront = d === 0;
                for (let y = baseY; y < baseY + height; y++) {
                  if (y < roofYAtX && d > 0 && !isSide) continue;
                  if (isFront) {
                    const isWindow = !isSide;
                    place(
                      x,
                      y,
                      z,
                      resolveBlock(scene.palette, isWindow ? part.windowRole : part.wallRole, undefined, part.id),
                      true,
                    );
                  } else if (isSide) {
                    if (y >= roofYAtX) {
                      place(x, y, z, resolveBlock(scene.palette, part.wallRole, undefined, part.id), true);
                    }
                  } else {
                    grid.carve(x, y, z);
                  }
                }
              }
            }

            const rMinZ = startZ - 1;
            const rMaxZ = endZ + 1;
            const halfW = Math.floor((rMaxZ - rMinZ + 1) / 2);
            const odd = (rMaxZ - rMinZ + 1) % 2 === 1;
            const roofFrontX = frontX - inward;
            const rMinX = Math.min(roofFrontX, backX);
            const rMaxX = Math.max(roofFrontX, backX);
            let peakY = baseY + height;

            for (let i = 0; i < halfW; i++) {
              const ry = baseY + height - 1 + i;
              peakY = Math.max(peakY, ry);
              const zN = rMinZ + i;
              const zS = rMaxZ - i;
              for (let x = rMinX; x <= rMaxX; x++) {
                const role = x === roofFrontX && part.trimRole ? part.trimRole : part.roofRole;
                place(
                  x,
                  ry,
                  zN,
                  withAutoOrientation(resolveBlock(scene.palette, role, undefined, part.id), {
                    facing: "south",
                    half: "bottom",
                  }),
                  true,
                );
                place(
                  x,
                  ry,
                  zS,
                  withAutoOrientation(resolveBlock(scene.palette, role, undefined, part.id), {
                    facing: "north",
                    half: "bottom",
                  }),
                  true,
                );
              }
              for (let z = Math.max(startZ, zN + 1); z <= Math.min(endZ, zS - 1); z++) {
                place(frontX, ry, z, resolveBlock(scene.palette, part.wallRole, undefined, part.id), true);
              }
            }
            if (odd) {
              const ridgeZ = rMinZ + halfW;
              const ridgeY = baseY + height - 1 + halfW;
              peakY = Math.max(peakY, ridgeY);
              const ridgeRole = part.ridgeRole ?? part.trimRole ?? part.roofRole;
              for (let x = rMinX; x <= rMaxX; x++) {
                place(
                  x,
                  ridgeY,
                  ridgeZ,
                  withAutoOrientation(resolveBlock(scene.palette, ridgeRole, undefined, part.id), {
                    facing: oppositeDir(part.side),
                    half: "bottom",
                  }),
                  true,
                );
              }
            }
            return { minX: Math.min(minX, rMinX), minY: baseY, minZ: rMinZ, maxX: Math.max(maxX, rMaxX), maxY: peakY, maxZ: rMaxZ };
          }
        });
        break;
      }

      case "chimney": {
        trackAndMirror(() => {
          const [sx, sz] = part.size ?? [2, 2];
          const curBounds = grid.bounds();
          const defaultHeight = curBounds ? Math.max(6, curBounds.maxY + 1 + (part.aboveRoof ?? 2)) : 8;
          const [x0, y0, z0] = resolveOrigin(part, [sx, part.height ?? defaultHeight, sz], boxes, errors);
          const x1 = x0 + sx - 1;
          const z1 = z0 + sz - 1;

          let topY = y0 + (part.height ?? defaultHeight) - 1;
          if (!part.height && curBounds) {
            // Rise above the highest roof or existing block in the build
            let localHighest = y0 + 4;
            for (const entry of grid.entries()) {
              if (
                entry.x >= x0 - 2 &&
                entry.x <= x1 + 2 &&
                entry.z >= z0 - 2 &&
                entry.z <= z1 + 2
              ) {
                localHighest = Math.max(localHighest, entry.y);
              }
            }
            topY = localHighest + (part.aboveRoof ?? 2);
          }

          for (let y = y0; y <= topY; y++) {
            for (let z = z0; z <= z1; z++) {
              for (let x = x0; x <= x1; x++) {
                const useAccent = part.accentRole && (y === y0 || y === topY - 1);
                place(
                  x,
                  y,
                  z,
                  resolveBlock(scene.palette, useAccent ? part.accentRole! : part.role, undefined, part.id),
                  true,
                );
              }
            }
          }

          if (part.capRole) {
            for (let z = z0; z <= z1; z++) {
              for (let x = x0; x <= x1; x++) {
                place(
                  x,
                  topY + 1,
                  z,
                  withAutoOrientation(resolveBlock(scene.palette, part.capRole, undefined, part.id), {
                    half: "bottom",
                  }),
                  true,
                );
              }
            }
            topY += 1;
          }

          return { minX: x0, minY: y0, minZ: z0, maxX: x1, maxY: topY, maxZ: z1 };
        });
        break;
      }

      case "pillar": {
        trackAndMirror(() => {
          const [x0, y0, z0] = resolveOrigin(part, [1, part.height, 1], boxes, errors);
          for (let dy = 0; dy < part.height; dy++) {
            const role =
              dy === 0 && part.baseRole
                ? part.baseRole
                : dy === part.height - 1 && part.capRole
                  ? part.capRole
                  : part.role;
            place(
              x0,
              y0 + dy,
              z0,
              withAutoOrientation(resolveBlock(scene.palette, role, undefined, part.id), { axis: "y" }),
            );
          }
          return { minX: x0, minY: y0, minZ: z0, maxX: x0, maxY: y0 + part.height - 1, maxZ: z0 };
        });
        break;
      }

      case "stairs": {
        trackAndMirror(() => {
          const runX = part.facing === "east" || part.facing === "west" ? part.height : part.width;
          const runZ = part.facing === "north" || part.facing === "south" ? part.height : part.width;
          const [x0, y0, z0] = resolveOrigin(part, [runX, part.height, runZ], boxes, errors);

          for (let step = 0; step < part.height; step++) {
            for (let w = 0; w < part.width; w++) {
              let x = x0;
              let z = z0;
              if (part.facing === "north") {
                x = x0 + w;
                z = z0 + (part.height - 1 - step);
              } else if (part.facing === "south") {
                x = x0 + w;
                z = z0 + step;
              } else if (part.facing === "east") {
                x = x0 + step;
                z = z0 + w;
              } else {
                x = x0 + (part.height - 1 - step);
                z = z0 + w;
              }
              place(
                x,
                y0 + step,
                z,
                withAutoOrientation(resolveBlock(scene.palette, part.role, undefined, part.id), {
                  facing: part.facing,
                  half: "bottom",
                }),
              );
              if (part.solidBaseRole) {
                for (let by = y0; by < y0 + step; by++) {
                  place(x, by, z, resolveBlock(scene.palette, part.solidBaseRole, undefined, part.id));
                }
              }
              if (part.railingRole && (w === 0 || w === part.width - 1)) {
                place(x, y0 + step + 1, z, resolveBlock(scene.palette, part.railingRole, undefined, part.id));
              }
            }
          }
          return {
            minX: x0,
            minY: y0,
            minZ: z0,
            maxX: x0 + runX - 1,
            maxY: y0 + part.height - 1,
            maxZ: z0 + runZ - 1,
          };
        });
        break;
      }

      case "wall": {
        trackAndMirror(() => {
          const [x0, y0, z0] = part.from;
          const [x1, _y1, z1] = part.to;
          const dx = Math.sign(x1 - x0);
          const dz = Math.sign(z1 - z0);
          const steps = Math.max(Math.abs(x1 - x0), Math.abs(z1 - z0));
          for (let i = 0; i <= steps; i++) {
            const x = x0 + dx * i;
            const z = z0 + dz * i;
            const isPost =
              part.postRole &&
              (i === 0 || i === steps || (part.postEvery && i % part.postEvery === 0));
            for (let dy = 0; dy < part.height; dy++) {
              place(
                x,
                y0 + dy,
                z,
                withAutoOrientation(
                  resolveBlock(scene.palette, isPost ? part.postRole! : part.role, undefined, part.id),
                  { axis: isPost ? "y" : undefined },
                ),
              );
            }
            if (part.capRole) {
              place(
                x,
                y0 + part.height,
                z,
                withAutoOrientation(resolveBlock(scene.palette, part.capRole, undefined, part.id), {
                  half: "bottom",
                }),
              );
            }
          }
          return {
            minX: Math.min(x0, x1),
            minY: y0,
            minZ: Math.min(z0, z1),
            maxX: Math.max(x0, x1),
            maxY: y0 + part.height - (part.capRole ? 0 : 1),
            maxZ: Math.max(z0, z1),
          };
        });
        break;
      }

      case "blocks": {
        trackAndMirror(() => {
          const [ox, oy, oz] = resolveOrigin(part, [1, 1, 1], boxes, errors);
          let minX = Infinity;
          let minY = Infinity;
          let minZ = Infinity;
          let maxX = -Infinity;
          let maxY = -Infinity;
          let maxZ = -Infinity;
          for (const item of part.blocks) {
            const x = ox + item.pos[0];
            const y = oy + item.pos[1];
            const z = oz + item.pos[2];
            place(x, y, z, resolveBlock(scene.palette, item.role, item.states, part.id), true);
            minX = Math.min(minX, x);
            minY = Math.min(minY, y);
            minZ = Math.min(minZ, z);
            maxX = Math.max(maxX, x);
            maxY = Math.max(maxY, y);
            maxZ = Math.max(maxZ, z);
          }
          if (!Number.isFinite(minX)) return null;
          return { minX, minY, minZ, maxX, maxY, maxZ };
        });
        break;
      }
    }
  }

  grid.applyAutoConnections();
  return { scene, grid, rooms, roofs, errors };
}
