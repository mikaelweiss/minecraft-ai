import { part, type Builder } from "/Users/mikaelweiss/code/minecraft-ai/src/index.ts";

const CX = 34;
const CZ = 30;
const GROUND_Y = 4; // top solid block of flat engineered plateau; standing Y = 5
const TOWER_BASE_Y = 8;
const TOWER_TOP_Y = 52;
const HUB_Y = 56;
const HUB_Z = CZ + 6; // 36, generous clearance in front of tapered tower

function hash2(x: number, z: number): number {
  let n = Math.imul(x, 374761393) + Math.imul(z, 668265263);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function towerRadiusAt(y: number): number {
  const t = Math.max(0, Math.min(1, (y - TOWER_BASE_Y) / (TOWER_TOP_Y - TOWER_BASE_Y)));
  return 3.9 - 1.7 * Math.pow(t, 0.92);
}

function roadCenterX(z: number): number {
  const t = (z - 41) / 12;
  return 36 + t * 9 + Math.sin(t * Math.PI * 0.7) * 2.2;
}

// ============================================================================
// 1. TERRAIN, RETAINING WALL, APRON, ACCESS ROAD & LANDSCAPING
// ============================================================================
const terrainPart = part("terrain_and_site", (b) => {
  const minX = 8;
  const maxX = 60;
  const minZ = 6;
  const maxZ = 54;

  const heightAt = (x: number, z: number): number => {
    const dx = (x - CX) / 25.5;
    const dz = (z - CZ) / 23.5;
    const r = Math.hypot(dx, dz);
    if (r > 1.0) return -1;

    const wave =
      Math.sin(x * 0.14 + 0.5) * 0.6 +
      Math.cos(z * 0.16 - 0.3) * 0.6 +
      Math.sin((x + z) * 0.09) * 0.4;

    const nwRise = smoothstep(26, 15, z) * smoothstep(38, 20, x) * 2.4;
    const neRise = smoothstep(24, 14, z) * smoothstep(36, 48, x) * 1.4;

    const padDistX = Math.max(0, Math.abs(x - 32) - 11);
    const padDistZ = Math.max(0, Math.abs(z - 33) - 9);
    const padDist = Math.hypot(padDistX, padDistZ);
    const flatBlend = 1 - smoothstep(0, 7.5, padDist);

    const edgeDrop = smoothstep(0.74, 1.0, r) * 3.0;

    const raw = GROUND_Y + (wave * 0.65 + nwRise + neRise) * (1 - flatBlend) - edgeDrop;
    return Math.max(1, Math.round(raw));
  };

  const isRoad = (x: number, z: number): boolean => {
    if (z < 42 || z > 53) return false;
    return Math.abs(x - roadCenterX(z)) <= 2.3;
  };

  const isApron = (x: number, z: number): boolean => {
    const mainPad = x >= 26 && x <= 42 && z >= 34 && z <= 42;
    const eastWalk = x >= 38 && x <= 42 && z >= 28 && z <= 35;
    const subWalk = x >= 24 && x <= 27 && z >= 36 && z <= 40;
    const distCenter = Math.hypot(x - CX, z - CZ);
    const ringApron = distCenter <= 6.8 && z >= 28;
    return mainPad || eastWalk || subWalk || ringApron;
  };

  const isSubstationPad = (x: number, z: number): boolean =>
    x >= 17 && x <= 24 && z >= 34 && z <= 41;

  const isMetPad = (x: number, z: number): boolean =>
    x >= 47 && x <= 49 && z >= 27 && z <= 29;

  const isSignPad = (x: number, z: number): boolean =>
    x >= 28 && x <= 32 && z >= 42 && z <= 44;

  const surfaceY = new Map<string, number>();

  for (let x = minX; x <= maxX; x++) {
    for (let z = minZ; z <= maxZ; z++) {
      let topY = heightAt(x, z);
      if (topY < 0) continue;

      const road = isRoad(x, z);
      const apron = isApron(x, z);
      const subPad = isSubstationPad(x, z);
      const metPad = isMetPad(x, z);
      const signPad = isSignPad(x, z);

      if (apron || subPad || metPad || signPad) {
        topY = GROUND_Y;
      } else if (road) {
        topY = Math.min(GROUND_Y, Math.max(2, topY));
      }

      surfaceY.set(`${x},${z}`, topY);

      for (let y = 0; y < topY; y++) {
        if (y <= 1) {
          b.set([x, y, z], hash2(x * 3 + y, z * 5) < 0.25 ? "andesite" : "stone");
        } else if (y < topY - 1) {
          b.set([x, y, z], "dirt");
        } else {
          b.set([x, y, z], apron || subPad || metPad ? "stone" : "dirt");
        }
      }

      if (subPad || metPad) {
        const edge =
          subPad
            ? x === 17 || x === 24 || z === 34 || z === 41
            : x === 47 || x === 49 || z === 27 || z === 29;
        b.set([x, topY, z], edge ? "polished_andesite" : "smooth_stone");
      } else if (apron) {
        const border =
          !isApron(x + 1, z) ||
          !isApron(x - 1, z) ||
          !isApron(x, z + 1) ||
          !isApron(x, z - 1);
        const cableTrench = z === 37 && x >= 25 && x <= 31;
        const bayLine = (x === 34 || x === 39) && z >= 38 && z <= 41;
        if (cableTrench) {
          b.set([x, topY, z], "polished_deepslate");
        } else if (bayLine) {
          b.set([x, topY, z], "white_concrete");
        } else if (border) {
          b.set([x, topY, z], "polished_andesite");
        } else {
          const gridLine = x % 4 === 0 || z % 4 === 0;
          b.set([x, topY, z], gridLine ? "light_gray_concrete" : "smooth_stone");
        }
      } else if (road) {
        const r = hash2(x, z);
        const mat =
          r < 0.55
            ? "gravel"
            : r < 0.8
              ? "light_gray_concrete_powder"
              : r < 0.92
                ? "andesite"
                : "cobblestone";
        b.set([x, topY, z], mat);
      } else {
        const r = hash2(x + 11, z + 29);
        b.set([x, topY, z], r < 0.08 ? "moss_block" : "grass_block");
      }
    }
  }

  // Modern architectural retaining wall along North cut behind the turbine
  for (let x = 22; x <= 44; x++) {
    const z = 22;
    const behindY = surfaceY.get(`${x},${z - 1}`) ?? GROUND_Y;
    const frontY = surfaceY.get(`${x},${z + 1}`) ?? GROUND_Y;
    if (behindY > GROUND_Y || (x >= 25 && x <= 41)) {
      const wallTop = Math.max(GROUND_Y + 1, behindY);
      for (let y = Math.min(frontY, GROUND_Y); y <= wallTop; y++) {
        b.set([x, y, z], y === wallTop ? "polished_andesite" : "gray_concrete");
      }
      b.set([x, wallTop + 1, z], "smooth_stone_slab", { type: "bottom" });
    }
  }

  // Concrete wheel stops at maintenance parking bay
  for (let x = 35; x <= 38; x++) {
    b.set([x, GROUND_Y + 1, 38], "polished_andesite_slab", { type: "bottom" });
  }

  // Modern LED bollard lights lining the apron and both sides of the curved gravel drive
  const bollards: [number, number][] = [
    [26, 42],
    [33, 42],
    [42, 42],
    [42, 37],
    [42, 32],
  ];
  for (const rz of [45, 49]) {
    const rcx = Math.round(roadCenterX(rz));
    bollards.push([rcx - 3, rz], [rcx + 3, rz]);
  }
  for (const [bx, bz] of bollards) {
    const sy = surfaceY.get(`${bx},${bz}`);
    if (sy === undefined) continue;
    b.set([bx, sy + 1, bz], "polished_deepslate_wall");
    b.set([bx, sy + 2, bz], "sea_lantern");
    b.set([bx, sy + 3, bz], "heavy_weighted_pressure_plate");
  }

  // Natural weathered hillside boulders
  const boulders: [number, number, number][] = [
    [16, 26, 2],
    [49, 36, 2],
    [23, 15, 2],
    [46, 21, 1],
  ];
  for (const [rx, rz, rad] of boulders) {
    const baseY = surfaceY.get(`${rx},${rz}`);
    if (baseY === undefined) continue;
    for (let dx = -rad; dx <= rad; dx++) {
      for (let dz = -rad; dz <= rad; dz++) {
        for (let dy = 0; dy <= rad; dy++) {
          const d = Math.hypot(dx, dy * 1.25, dz);
          if (d <= rad + 0.25) {
            const h = hash2(rx + dx + dy * 7, rz + dz);
            const mat =
              h < 0.45 ? "andesite" : h < 0.75 ? "cobblestone" : h < 0.9 ? "stone" : "mossy_cobblestone";
            b.set([rx + dx, baseY + dy, rz + dz], mat);
          }
        }
      }
    }
  }

  // Two small windswept hillside trees behind the rotor plane (z <= 18) for natural scale
  const trees: [number, number, number][] = [
    [17, 17, 5],
    [49, 17, 4],
  ];
  for (const [tx, tz, trunkH] of trees) {
    const sy = surfaceY.get(`${tx},${tz}`);
    if (sy === undefined) continue;
    for (let dy = 1; dy <= trunkH; dy++) {
      const lean = dy >= trunkH - 1 ? 1 : 0;
      b.set([tx + lean, sy + dy, tz], "oak_log", { axis: "y" });
    }
    const cy = sy + trunkH + 1;
    const cxLeaf = tx + 1;
    for (let dx = -2; dx <= 3; dx++) {
      for (let dz = -2; dz <= 2; dz++) {
        for (let dy = -1; dy <= 2; dy++) {
          const dist = Math.hypot((dx - 0.5) * 0.9, dy * 1.25, dz * 0.95);
          if (dist <= 2.4 && hash2(tx + dx + dy * 13, tz + dz) > 0.14) {
            const mat = hash2(dx * 5 + tx, dz * 3 + dy) < 0.28 ? "azalea_leaves" : "oak_leaves";
            b.set([cxLeaf + dx, cy + dy, tz + dz], mat, { persistent: "true" }, { overwrite: false });
          }
        }
      }
    }
  }

  // Meadow grass, ferns & wildflowers across natural lawn
  const flowers = ["oxeye_daisy", "azure_bluet", "cornflower", "dandelion", "poppy"];
  for (let x = minX + 1; x < maxX; x++) {
    for (let z = minZ + 1; z < maxZ; z++) {
      const sy = surfaceY.get(`${x},${z}`);
      if (sy === undefined) continue;
      if (isApron(x, z) || isRoad(x, z) || isSubstationPad(x, z) || isMetPad(x, z) || isSignPad(x, z)) continue;
      if (Math.hypot(x - CX, z - CZ) < 7.5) continue;
      if (z >= 21 && z <= 23 && x >= 21 && x <= 45) continue;

      const r = hash2(x * 7 + 3, z * 11 + 19);
      if (r < 0.14) {
        b.set([x, sy + 1, z], "short_grass", undefined, { overwrite: false });
      } else if (r < 0.175) {
        b.set([x, sy + 1, z], "fern", undefined, { overwrite: false });
      } else if (r < 0.205) {
        const fl = flowers[Math.floor(hash2(x + 99, z + 41) * flowers.length)]!;
        b.set([x, sy + 1, z], fl, undefined, { overwrite: false });
      }
    }
  }
});

// ============================================================================
// 2. FOUNDATION PEDESTAL, EXTERIOR ACCESS STAIRS & ENTRYWAY
// ============================================================================
const foundationAndEntryPart = part("foundation_and_entry", (b) => {
  // Reinforced concrete tapered octagonal/circular pedestal (y = 5..7)
  const radii: [number, number][] = [
    [5, 5.4],
    [6, 4.9],
    [7, 4.4],
  ];
  for (const [y, rad] of radii) {
    for (let dx = -6; dx <= 6; dx++) {
      for (let dz = -6; dz <= 6; dz++) {
        const d = Math.hypot(dx, dz);
        if (d <= rad) {
          const isOuter = d >= rad - 1.05;
          let mat = "light_gray_concrete";
          if (y === 5 && isOuter) mat = "gray_concrete";
          else if (y === 7 && isOuter) mat = "polished_andesite";
          else if (!isOuter) mat = "smooth_stone";
          b.set([CX + dx, y, CZ + dz], mat);
        }
      }
    }
  }

  // Foundation concrete skirt bevels at y=5
  for (let dx = -6; dx <= 6; dx++) {
    for (let dz = -6; dz <= 6; dz++) {
      const d = Math.hypot(dx, dz);
      if (d > 5.4 && d <= 6.2) {
        b.set([CX + dx, 5, CZ + dz], "smooth_stone_slab", { type: "bottom" }, { overwrite: false });
      }
    }
  }

  // Anchor bolt flange plates around tower collar at y=8
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const bx = Math.round(CX + Math.cos(a) * 4.2);
    const bz = Math.round(CZ + Math.sin(a) * 4.2);
    if (bx >= CX + 3 && Math.abs(bz - CZ) <= 1) continue;
    b.set([bx, 8, bz], "heavy_weighted_pressure_plate", undefined, { overwrite: false });
  }

  // Exterior galvanized steel landing at East entrance (y = 7 surface -> standing at y = 8)
  for (let x = CX + 5; x <= CX + 7; x++) {
    for (let z = CZ - 1; z <= CZ + 1; z++) {
      b.set([x, 7, z], "polished_andesite");
    }
  }
  for (const [lx, lz] of [
    [CX + 7, CZ - 1],
    [CX + 7, CZ + 1],
    [CX + 5, CZ - 1],
  ]) {
    b.set([lx, 5, lz], "polished_deepslate_wall");
    b.set([lx, 6, lz], "polished_deepslate_wall");
  }

  // Landing safety railings (iron bars at y=8)
  for (let x = CX + 5; x <= CX + 7; x++) {
    b.set([x, 8, CZ - 1], "iron_bars");
  }
  b.set([CX + 7, 8, CZ], "iron_bars");
  b.set([CX + 7, 8, CZ + 1], "iron_bars");

  // Exterior steel stairs descending South (+Z) from landing down to concrete apron (y=4)
  const stairX = [CX + 5, CX + 6];
  for (const sx of stairX) {
    b.set([sx, 7, CZ + 2], "polished_andesite_stairs", { facing: "north", half: "bottom" });
    b.set([sx, 6, CZ + 2], "gray_concrete");
    b.set([sx, 5, CZ + 2], "polished_deepslate_wall");

    b.set([sx, 6, CZ + 3], "polished_andesite_stairs", { facing: "north", half: "bottom" });
    b.set([sx, 5, CZ + 3], "gray_concrete");

    b.set([sx, 5, CZ + 4], "polished_andesite_stairs", { facing: "north", half: "bottom" });
  }

  // Stair handrails on East edge (x = CX + 7)
  b.set([CX + 7, 7, CZ + 2], "iron_bars");
  b.set([CX + 7, 8, CZ + 2], "iron_bars");
  b.set([CX + 7, 6, CZ + 3], "iron_bars");
  b.set([CX + 7, 7, CZ + 3], "iron_bars");
  b.set([CX + 7, 5, CZ + 4], "iron_bars");
  b.set([CX + 7, 6, CZ + 4], "iron_bars");

  // Industrial recessed vestibule frame & flush-lit canopy on East tower face
  b.set([CX + 4, 8, CZ - 1], "gray_concrete");
  b.set([CX + 4, 9, CZ - 1], "gray_concrete");
  b.set([CX + 4, 8, CZ + 1], "gray_concrete");
  b.set([CX + 4, 9, CZ + 1], "gray_concrete");
  b.set([CX + 4, 10, CZ - 1], "gray_concrete");
  b.set([CX + 4, 10, CZ], "gray_concrete");
  b.set([CX + 4, 10, CZ + 1], "gray_concrete");

  // Door access button on doorframe
  b.set([CX + 5, 9, CZ + 1], "stone_button", { face: "wall", facing: "east" });

  // Sleek steel canopy with integrated flush LED downlight
  b.set([CX + 5, 10, CZ - 1], "smooth_stone_slab", { type: "top" });
  b.set([CX + 5, 10, CZ], "sea_lantern");
  b.set([CX + 5, 10, CZ + 1], "smooth_stone_slab", { type: "top" });
  b.set([CX + 5, 11, CZ], "heavy_weighted_pressure_plate");
});

// ============================================================================
// 3. TAPERED TUBULAR WHITE STEEL TOWER + FULL INTERIOR SHAFT
// ============================================================================
const towerPart = part("tubular_tower", (b) => {
  const flangeYs = new Set([19, 31, 43]);

  for (let y = TOWER_BASE_Y; y <= TOWER_TOP_Y; y++) {
    const outerR = towerRadiusAt(y);
    const innerR = Math.max(1.1, outerR - 1.15);
    const maxOffset = Math.ceil(outerR) + 1;

    for (let dx = -maxOffset; dx <= maxOffset; dx++) {
      for (let dz = -maxOffset; dz <= maxOffset; dz++) {
        const d = Math.hypot(dx, dz);
        if (d <= outerR && d > innerR) {
          let mat = "white_concrete";
          if (y === TOWER_BASE_Y) {
            mat = "light_gray_concrete";
          } else if (flangeYs.has(y)) {
            mat = "light_gray_concrete";
          } else if (y >= TOWER_TOP_Y - 1) {
            mat = y === TOWER_TOP_Y ? "gray_concrete" : "light_gray_concrete";
          } else if ((y + dx + dz) % 7 === 0) {
            mat = "smooth_quartz";
          }
          b.set([CX + dx, y, CZ + dz], mat);
        } else if (d <= innerR) {
          b.carve([CX + dx, y, CZ + dz]);
        }
      }
    }
  }

  // Carve doorway opening on East face and install airtight steel door
  b.carveBox([CX + 2, 8, CZ], [CX + 4, 9, CZ]);
  b.set([CX + 4, 8, CZ], "iron_door", { facing: "west", half: "lower", hinge: "left", open: "false" });
  b.set([CX + 4, 9, CZ], "iron_door", { facing: "west", half: "upper", hinge: "left", open: "false" });
  b.set([CX + 3, 7, CZ], "yellow_concrete");

  // Interior ground-floor control switchgear room (y = 8..10)
  b.set([CX - 2, 8, CZ - 1], "gray_concrete");
  b.set([CX - 2, 9, CZ - 1], "observer", { facing: "west" });
  b.set([CX - 2, 10, CZ - 1], "iron_block");

  b.set([CX - 2, 8, CZ + 1], "gray_concrete");
  b.set([CX - 2, 9, CZ + 1], "redstone_lamp");
  b.set([CX - 2, 10, CZ + 1], "iron_block");

  // Solid internal vertical steel ladder spine + ladder + rest platforms + shaft lighting
  for (let y = TOWER_BASE_Y; y <= TOWER_TOP_Y + 1; y++) {
    // Solid backing spine at (CX, y, CZ - 2) so ladder is always solidly supported
    b.set([CX, y, CZ - 2], "light_gray_concrete");
    b.set([CX, y, CZ - 1], "ladder", { facing: "south" });
    if (y % 8 === 0 && y < TOWER_TOP_Y) {
      b.set([CX, y, CZ + 1], "sea_lantern");
    }
    if (y === 20 || y === 32 || y === 44) {
      b.set([CX - 1, y, CZ], "smooth_stone_slab", { type: "top" });
      b.set([CX + 1, y, CZ], "smooth_stone_slab", { type: "top" });
      b.set([CX, y, CZ], "iron_trapdoor", { facing: "north", half: "top", open: "false" });
    }
  }

  // Yaw bearing gear ring at y = TOWER_TOP_Y (52), directly under nacelle
  for (let dx = -3; dx <= 3; dx++) {
    for (let dz = -3; dz <= 3; dz++) {
      const d = Math.hypot(dx, dz);
      if (d <= 2.7 && d >= 1.3) {
        b.set([CX + dx, TOWER_TOP_Y, CZ + dz], "polished_deepslate");
      }
    }
  }
});

// ============================================================================
// 4. AERODYNAMIC NACELLE (GENERATOR HOUSING) + ROOF EQUIPMENT & BEACONS
// ============================================================================
const nacellePart = part("nacelle", (b) => {
  const yBot = 53;
  const yTop = 59;
  const zBack = CZ - 8; // 22
  const zFront = CZ + 4; // 34

  for (let z = zBack; z <= zFront; z++) {
    const zNorm = (z - zBack) / (zFront - zBack);
    const halfW = z === zBack || z === zFront ? 2.5 : 3.2;

    for (let y = yBot; y <= yTop; y++) {
      const isBottomCorner = y === yBot;
      const isTopCorner = y === yTop;

      for (let dx = -3; dx <= 3; dx++) {
        const ax = Math.abs(dx);
        if (ax > halfW) continue;
        if ((isBottomCorner || isTopCorner) && ax >= 3) continue;
        if ((z === zBack || z === zFront) && (isBottomCorner || isTopCorner) && ax >= 2) continue;

        const isShell =
          ax >= Math.floor(halfW) ||
          y === yBot ||
          y === yTop ||
          z === zBack ||
          z === zFront;

        const x = CX + dx;
        if (isShell) {
          let mat = "white_concrete";

          // Side cooling louver vents along flanks
          if (ax === 3 && z >= CZ - 6 && z <= CZ - 2 && y >= 55 && y <= 57) {
            mat = y === 56 ? "gray_concrete" : "light_gray_concrete";
          }
          // Sleek modern clean-energy accent pinstripe along lower flank
          else if (ax === 3 && y === 54 && z >= CZ - 6 && z <= CZ + 2) {
            mat = z >= CZ - 4 && z <= CZ ? "cyan_concrete" : "light_gray_concrete";
          }
          // Rear heat-exchanger / radiator intake grille
          else if (z === zBack && ax <= 1 && y >= 55 && y <= 57) {
            mat = "gray_concrete";
          }
          else if (y === yTop && zNorm > 0.15 && zNorm < 0.85 && ax <= 1) {
            mat = "smooth_quartz";
          }

          b.set([x, y, z], mat);
        } else {
          b.carve([x, y, z]);
        }
      }
    }
  }

  // Smooth aerodynamic beveled roof & underbelly shoulders
  for (let z = zBack + 1; z <= zFront - 1; z++) {
    b.set([CX - 3, yTop, z], "smooth_quartz_stairs", { facing: "east", half: "bottom" });
    b.set([CX + 3, yTop, z], "smooth_quartz_stairs", { facing: "west", half: "bottom" });
    b.set([CX - 3, yBot, z], "smooth_quartz_stairs", { facing: "east", half: "top" });
    b.set([CX + 3, yBot, z], "smooth_quartz_stairs", { facing: "west", half: "top" });
  }
  // Smooth rear top and bottom aerodynamic bevels
  for (let dx = -1; dx <= 1; dx++) {
    b.set([CX + dx, yTop, zBack], "smooth_quartz_stairs", { facing: "south", half: "bottom" });
    b.set([CX + dx, yBot, zBack], "smooth_quartz_stairs", { facing: "south", half: "top" });
  }

  // Rear cooling radiator louver bars
  for (let dx = -1; dx <= 1; dx++) {
    for (let y = 55; y <= 57; y++) {
      b.set([CX + dx, y, zBack - 1], "iron_bars");
    }
  }
  // Side intake vent grilles
  for (let z = CZ - 5; z <= CZ - 3; z++) {
    b.set([CX - 4, 56, z], "iron_trapdoor", { facing: "west", open: "true" });
    b.set([CX + 4, 56, z], "iron_trapdoor", { facing: "east", open: "true" });
  }

  // Interior drivetrain machinery (main shaft, gearbox, copper-wound generator)
  for (let z = CZ - 1; z <= zFront; z++) {
    b.set([CX, HUB_Y, z], "iron_block");
  }
  b.fill([CX - 1, 55, CZ - 3], [CX + 1, 57, CZ - 1], "gray_concrete");
  b.fill([CX - 1, 55, CZ - 6], [CX + 1, 57, CZ - 4], "waxed_copper_block");
  b.set([CX, 58, CZ - 2], "sea_lantern");

  // Tower-to-nacelle ladder access
  b.carveBox([CX, yBot, CZ - 1], [CX, yBot + 1, CZ]);
  b.set([CX, yBot, CZ - 1], "ladder", { facing: "south" });

  // Roof technician winch pad & safety railings (y = 60)
  for (let z = CZ - 3; z <= CZ + 1; z++) {
    b.set([CX - 2, yTop + 1, z], "iron_bars");
    b.set([CX + 2, yTop + 1, z], "iron_bars");
  }
  b.set([CX - 1, yTop, CZ - 1], "yellow_concrete");
  b.set([CX + 1, yTop, CZ - 1], "yellow_concrete");
  b.set([CX, yTop, CZ - 2], "yellow_concrete");
  b.set([CX, yTop, CZ], "yellow_concrete");
  b.set([CX, yTop, CZ + 2], "iron_trapdoor", { facing: "south", half: "top", open: "false" });

  // Dual Red Aviation Obstruction Beacons at rear roof corners
  for (const bx of [CX - 2, CX + 2]) {
    const bz = zBack + 1;
    b.set([bx, yTop, bz], "polished_deepslate");
    b.set([bx, yTop + 1, bz], "polished_deepslate_wall");
    b.set([bx, yTop + 2, bz], "redstone_block");
    b.set([bx, yTop + 3, bz], "red_stained_glass");
  }

  // Rear Meteorological Anemometer & Wind Vane Mast on nacelle roof
  b.set([CX, yTop + 1, zBack + 1], "iron_bars");
  b.set([CX, yTop + 2, zBack + 1], "iron_bars");
  b.set([CX, yTop + 3, zBack + 1], "lightning_rod", { facing: "up" });
  b.set([CX - 1, yTop + 2, zBack + 1], "end_rod", { facing: "west" });
  b.set([CX + 1, yTop + 2, zBack + 1], "end_rod", { facing: "east" });
});

// ============================================================================
// 5. AERODYNAMIC SPINNER (NOSE CONE) & 3 TWISTED AIRFOIL ROTOR BLADES
// ============================================================================
const rotorPart = part("rotor_and_blades", (b) => {
  // Smooth paraboloid / bullet nose cone extending forward along +Z (CZ + 4 .. CZ + 10)
  const zHubStart = CZ + 4;
  const zHubTip = CZ + 10;
  for (let z = zHubStart; z <= zHubTip; z++) {
    const t = (z - zHubStart) / (zHubTip - zHubStart);
    const rad = 2.65 * Math.sqrt(Math.max(0, 1 - t * t * 0.96));
    const maxOff = Math.ceil(rad) + 1;

    for (let dx = -maxOff; dx <= maxOff; dx++) {
      for (let dy = -maxOff; dy <= maxOff; dy++) {
        const d = Math.hypot(dx, dy);
        if (d <= rad) {
          let mat = "white_concrete";
          if (z === zHubStart) {
            mat = d > rad - 0.8 ? "gray_concrete" : "light_gray_concrete";
          } else if (z === zHubTip) {
            mat = "smooth_quartz";
          }
          b.set([CX + dx, HUB_Y + dy, z], mat);
        }
      }
    }
  }

  // Three sleek, twisted, cambered, pre-bent airfoil blades spaced 120 degrees apart
  // Dynamic iconic pose: 22 deg, 142 deg, 262 deg clockwise from +Y
  const bladeAnglesDeg = [22, 142, 262];
  const bladeLen = 29.5;

  for (const deg of bladeAnglesDeg) {
    const theta = (deg * Math.PI) / 180;
    const ux = Math.sin(theta);
    const uy = Math.cos(theta);
    const vx = Math.cos(theta);
    const vy = -Math.sin(theta);

    const bladeVoxels = new Map<string, string>();

    const recordVoxel = (vxPos: number, vyPos: number, vzPos: number, mat: string) => {
      const ix = Math.round(vxPos);
      const iy = Math.round(vyPos);
      const iz = Math.round(vzPos);
      if (ix < 0 || iy < 0 || iz < 0) return;
      const key = `${ix},${iy},${iz}`;
      const prev = bladeVoxels.get(key);
      if (!prev) {
        bladeVoxels.set(key, mat);
      } else if (mat === "red_concrete") {
        bladeVoxels.set(key, mat);
      } else if (mat === "gray_concrete" && prev !== "red_concrete") {
        bladeVoxels.set(key, mat);
      } else if (mat === "white_concrete" && prev === "light_gray_concrete") {
        bladeVoxels.set(key, mat);
      }
    };

    let prevSpineX: number | null = null;
    let prevSpineY: number | null = null;
    let prevSpineZ: number | null = null;

    for (let r = 1.8; r <= bladeLen; r += 0.2) {
      const t = (r - 1.8) / (bladeLen - 1.8);
      const preBendZ = 1.55 * t * t;

      const isRedStripe = (t >= 0.88 && t <= 1.0) || (t >= 0.76 && t <= 0.82);
      const isRootCollar = r >= 2.1 && r <= 3.1;

      let chordLead: number;
      let chordTrail: number;
      let halfThick: number;

      if (t < 0.14) {
        const k = smoothstep(0, 0.14, t);
        chordLead = 0.78 + 0.36 * k;
        chordTrail = 0.78 + 1.62 * k;
        halfThick = 0.74 - 0.08 * k;
      } else {
        const k = (t - 0.14) / 0.86;
        chordLead = 1.14 * Math.pow(1 - k, 0.76) + 0.28 * (1 - k);
        chordTrail = 2.4 * Math.pow(1 - k, 1.04) + 0.25 * (1 - k);
        halfThick = 0.66 * (1 - 0.52 * k);
      }

      const pitchDeg = 28 * Math.pow(1 - t, 1.25) + 5;
      const pitch = (pitchDeg * Math.PI) / 180;
      const cosP = Math.cos(pitch);
      const sinP = Math.sin(pitch);

      // Guaranteed face-connected spine from root all the way to tip
      const sx = Math.round(CX + ux * r);
      const sy = Math.round(HUB_Y + uy * r);
      const sz = Math.round(HUB_Z + preBendZ);
      const spineMat = isRootCollar ? "gray_concrete" : isRedStripe ? "red_concrete" : "white_concrete";
      recordVoxel(sx, sy, sz, spineMat);
      if (prevSpineX !== null && prevSpineY !== null && prevSpineZ !== null) {
        if (sx !== prevSpineX && sy !== prevSpineY) {
          recordVoxel(prevSpineX, sy, prevSpineZ, spineMat);
        }
        if (sz !== prevSpineZ && (sx !== prevSpineX || sy !== prevSpineY)) {
          recordVoxel(sx, sy, prevSpineZ, spineMat);
        }
      }
      prevSpineX = sx;
      prevSpineY = sy;
      prevSpineZ = sz;

      const cStep = 0.22;
      for (let c = -chordTrail; c <= chordLead; c += cStep) {
        const spanC = chordLead + chordTrail;
        const s = Math.max(0, Math.min(1, (chordLead - c) / Math.max(0.01, spanC)));

        const env =
          t < 0.1
            ? Math.sqrt(Math.max(0, 1 - Math.pow(c / Math.max(0.1, chordLead), 2)))
            : Math.pow(Math.max(0, s), 0.38) * Math.pow(Math.max(0, 1 - s), 0.72) * 2.1;
        const localThick = Math.max(0.28, halfThick * Math.min(1.0, env));

        for (let w = -localThick; w <= localThick; w += 0.24) {
          const vOff = c * cosP - w * sinP;
          const zOff = c * sinP + w * cosP + preBendZ;

          const wx = CX + ux * r + vx * vOff;
          const wy = HUB_Y + uy * r + vy * vOff;
          const wz = HUB_Z + zOff;

          let mat = "white_concrete";
          if (isRootCollar) {
            mat = r < 2.65 ? "gray_concrete" : "light_gray_concrete";
          } else if (isRedStripe) {
            mat = "red_concrete";
          } else if (s > 0.68 && t > 0.14 && t < 0.76) {
            mat = "light_gray_concrete";
          }
          recordVoxel(wx, wy, wz, mat);
        }
      }
    }

    for (const [key, mat] of bladeVoxels) {
      const [xStr, yStr, zStr] = key.split(",");
      b.set([Number(xStr), Number(yStr), Number(zStr)], mat);
    }
  }
});

// ============================================================================
// 6. PAD-MOUNT TRANSFORMER SUBSTATION & PERIMETER FENCE
// ============================================================================
const substationPart = part("transformer_substation", (b) => {
  const y0 = GROUND_Y + 1;

  for (let x = 17; x <= 24; x++) {
    for (let z = 34; z <= 41; z++) {
      const onEdge = x === 17 || x === 24 || z === 34 || z === 41;
      if (!onEdge) continue;
      if (x === 24 && (z === 37 || z === 38)) continue;
      const isCorner = (x === 17 || x === 24) && (z === 34 || z === 41);
      if (isCorner) {
        b.set([x, y0, z], "polished_deepslate_wall");
        b.set([x, y0 + 1, z], "polished_deepslate_wall");
      } else {
        b.set([x, y0, z], "iron_bars");
        b.set([x, y0 + 1, z], "iron_bars");
      }
    }
  }
  b.set([24, y0, 36], "polished_deepslate_wall");
  b.set([24, y0 + 1, 36], "polished_deepslate_wall");
  b.set([24, y0, 39], "polished_deepslate_wall");
  b.set([24, y0 + 1, 39], "polished_deepslate_wall");

  // Main step-up transformer unit (x = 19..22, z = 36..39)
  b.fill([19, y0, 36], [22, y0 + 2, 39], "light_gray_concrete");
  b.fill([19, y0, 36], [22, y0, 39], "gray_concrete");
  for (let x = 19; x <= 22; x++) {
    for (let z = 36; z <= 39; z++) {
      b.set([x, y0 + 3, z], "smooth_stone_slab", { type: "bottom" });
    }
  }

  // Side cooling radiator fins
  for (let x = 19; x <= 22; x++) {
    b.set([x, y0 + 1, 35], "iron_bars");
    b.set([x, y0 + 2, 35], "iron_bars");
    b.set([x, y0 + 1, 40], "iron_bars");
    b.set([x, y0 + 2, 40], "iron_bars");
  }

  // Three high-voltage ceramic bushings on transformer roof
  for (const bz of [36, 37, 39]) {
    b.set([20, y0 + 3, bz], "polished_deepslate_wall");
    b.set([20, y0 + 4, bz], "lightning_rod", { facing: "up" });
  }
  b.set([22, y0 + 1, 37], "observer", { facing: "west" });
  b.set([22, y0 + 2, 38], "redstone_lamp");
  b.set([22, y0 + 1, 38], "yellow_concrete");
  b.set([23, y0 + 1, 37], "iron_trapdoor", { facing: "east", open: "true" });
});

// ============================================================================
// 7. METEOROLOGICAL SENSOR MAST, SOLAR PANEL & MODERN SITE SIGNAGE
// ============================================================================
const siteFixturesPart = part("site_fixtures", (b) => {
  const y0 = GROUND_Y + 1;

  // Meteorological Anemometer Mast on East leveled terrace at (48, 28)
  const mx = 48;
  const mz = 28;
  b.set([mx, y0, mz], "gray_concrete");
  for (let y = y0 + 1; y <= y0 + 11; y++) {
    b.set([mx, y, mz], "iron_bars");
  }
  b.set([mx, y0 + 12, mz], "lightning_rod", { facing: "up" });
  b.set([mx - 1, y0 + 9, mz], "end_rod", { facing: "west" });
  b.set([mx + 1, y0 + 9, mz], "end_rod", { facing: "east" });
  b.set([mx, y0 + 6, mz + 1], "end_rod", { facing: "south" });
  b.set([mx + 1, y0, mz + 1], "light_gray_concrete");
  b.set([mx + 1, y0 + 1, mz + 1], "daylight_detector");

  // Modern architectural wind-farm info kiosk at apron front edge (x = 29..31, z = 43)
  b.set([29, y0, 43], "polished_deepslate_wall");
  b.set([29, y0 + 1, 43], "polished_deepslate_wall");
  b.set([31, y0, 43], "polished_deepslate_wall");
  b.set([31, y0 + 1, 43], "polished_deepslate_wall");
  b.set([30, y0 + 1, 43], "black_concrete");
  b.set([29, y0 + 2, 43], "smooth_quartz_slab", { type: "bottom" });
  b.set([30, y0 + 2, 43], "smooth_quartz_slab", { type: "bottom" });
  b.set([31, y0 + 2, 43], "smooth_quartz_slab", { type: "bottom" });
});

// ============================================================================
// MAIN BUILD ASSEMBLY
// ============================================================================
export default part("modern_windmill", (b: Builder) => {
  b.place("terrain", terrainPart);
  b.place("foundation", foundationAndEntryPart);
  b.place("tower", towerPart);
  b.place("nacelle", nacellePart);
  b.place("rotor", rotorPart);
  b.place("substation", substationPart);
  b.place("fixtures", siteFixturesPart);
});
