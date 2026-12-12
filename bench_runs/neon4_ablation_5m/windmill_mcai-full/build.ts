import { part, type BlockInput, type PartBuilder } from "/Volumes/The Vault/mcai-bench/repo/src/index.ts";

// Global layout constants (all coordinates >= 0)
const CX = 30;
const CZ = 22;
const GROUND_Y = 2;
const TOWER_BASE_Y = 7;
const TOWER_TOP_Y = 40;
const NACELLE_Y = 42;
const HUB_Y = 45.5;
const HUB_Z = CZ + 8; // Z = 30 (rotor plane clear of tower)

function hash2(x: number, z: number): number {
  let n = Math.imul(x, 374761393) + Math.imul(z, 668265263);
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

// Sculpted ornamental courtyard tree for human scale & modern eco-park framing
function addModernTree(b: PartBuilder, tx: number, baseY: number, tz: number, height: number): void {
  b.set([tx, baseY - 1, tz], "dirt", undefined, { overwrite: true });
  for (let y = 0; y < height; y++) {
    b.set([tx, baseY + y, tz], "birch_log", { axis: "y" }, { overwrite: true });
  }
  const crownY = baseY + height - 1;
  for (let dy = -1; dy <= 2; dy++) {
    const r = dy === 2 ? 1.2 : dy === -1 ? 1.8 : 2.3;
    for (let dx = -2; dx <= 2; dx++) {
      for (let dz = -2; dz <= 2; dz++) {
        const d = Math.hypot(dx, dz);
        if (d <= r && !(dx === 0 && dz === 0 && dy < 1)) {
          const h = hash2(tx + dx * 7 + dy, tz + dz * 13);
          const leaf: BlockInput =
            h > 0.78 ? "flowering_azalea_leaves" : h > 0.35 ? "azalea_leaves" : "oak_leaves";
          b.set([tx + dx, crownY + dy, tz + dz], leaf, { persistent: "true" }, { overwrite: true });
        }
      }
    }
  }
}

// ---------------------------------------------------------------------------
// 1. Landscaped Site Mound, Modern Concrete Plaza, Paths, Trees & Lighting
// ---------------------------------------------------------------------------
export const sitePlaza = part("site_plaza", (b) => {
  const rxMax = 24;
  const rzMax = 18;

  for (let x = CX - rxMax; x <= CX + rxMax; x++) {
    for (let z = CZ - rzMax; z <= CZ + rzMax; z++) {
      const dx = x - CX;
      const dz = z - CZ;
      const ellip = (dx * dx) / (rxMax * rxMax) + (dz * dz) / (rzMax * rzMax);
      if (ellip > 1.0) continue;

      const dist = Math.hypot(dx, dz);
      const h = hash2(x, z);

      // Solid stone/deepslate plinth base
      b.set([x, 0, z], ellip > 0.85 ? "stone" : "deepslate");

      const topY = ellip > 0.88 ? 1 : GROUND_Y;
      for (let y = 1; y < topY; y++) {
        b.set([x, y, z], "dirt");
      }

      // Curved paved access walkway heading south-east
      const isRoad =
        z >= CZ + 8 &&
        z <= CZ + 17 &&
        Math.abs(x - (CX + (z - (CZ + 8)) * 0.42)) <= 2.3;

      // Architectural concrete pad under control station (east side)
      const isControlPad = x >= CX + 8 && x <= CX + 20 && z >= CZ - 9 && z <= CZ + 4;

      if (dist <= 11.8) {
        let block: BlockInput = "smooth_stone";
        if (dist > 11.0) {
          block = "polished_deepslate";
        } else if (Math.abs(dist - 9.0) < 0.55) {
          // Recessed perimeter LED ring
          b.set([x, topY - 1, z], "sea_lantern", undefined, { overwrite: true });
          block = "light_blue_stained_glass";
        } else if (dist > 7.2 && dist <= 8.4) {
          block = "light_gray_concrete";
        } else if (Math.abs(dx) < 0.7 || Math.abs(dz) < 0.7) {
          block = "polished_andesite";
        }
        b.set([x, topY, z], block, undefined, { overwrite: true });
      } else if (isControlPad) {
        const edge =
          x === CX + 8 || x === CX + 20 || z === CZ - 9 || z === CZ + 4;
        b.set([x, topY, z], edge ? "polished_deepslate" : "light_gray_concrete", undefined, {
          overwrite: true,
        });
      } else if (isRoad) {
        const centerOffset = Math.abs(x - (CX + (z - (CZ + 8)) * 0.42));
        const roadBlock: BlockInput =
          centerOffset > 1.75
            ? "polished_deepslate"
            : h < 0.35
              ? "andesite"
              : h < 0.65
                ? "gravel"
                : "stone";
        b.set([x, topY, z], roadBlock, undefined, { overwrite: true });
      } else {
        const surface: BlockInput = h < 0.24 ? "moss_block" : "grass_block";
        b.set([x, topY, z], surface, undefined, { overwrite: true });

        if (topY === GROUND_Y && dist > 13.5 && ellip < 0.76) {
          if (h > 0.96) {
            b.set([x, topY + 1, z], "azalea_leaves", { persistent: "true" });
          } else if (h > 0.94) {
            b.set([x, topY + 1, z], "flowering_azalea_leaves", { persistent: "true" });
          } else if (h > 0.87) {
            b.set([x, topY + 1, z], "short_grass");
          } else if (h > 0.84) {
            b.set([x, topY + 1, z], "fern");
          }
        }
      }
    }
  }

  // Curved modern low retaining wall & manicured hedge planter along west/north-west rim
  for (let deg = 135; deg <= 255; deg += 5) {
    const rad = (deg * Math.PI) / 180;
    const x = Math.round(CX + Math.cos(rad) * 12.6);
    const z = Math.round(CZ + Math.sin(rad) * 12.6);
    b.set([x, GROUND_Y + 1, z], "smooth_quartz_slab", { type: "bottom" }, { overwrite: true });
    const hx = Math.round(CX + Math.cos(rad) * 13.8);
    const hz = Math.round(CZ + Math.sin(rad) * 13.8);
    b.set([hx, GROUND_Y, hz], "moss_block", undefined, { overwrite: true });
    b.set(
      [hx, GROUND_Y + 1, hz],
      deg % 20 === 0 ? "flowering_azalea_leaves" : "azalea_leaves",
      { persistent: "true" },
      { overwrite: true },
    );
  }

  // Ornamental modern courtyard birch/azalea trees framing the west & north-west meadow
  addModernTree(b, CX - 16, GROUND_Y + 1, CZ - 6, 4);
  addModernTree(b, CX - 17, GROUND_Y + 1, CZ + 5, 3);
  addModernTree(b, CX - 8, GROUND_Y + 1, CZ - 13, 4);

  // Modern architectural light bollards flanking the entry road and plaza
  const bollards: Array<[number, number]> = [
    [CX - 3, CZ + 12],
    [CX + 3, CZ + 12],
    [CX - 1, CZ + 16],
    [CX + 5, CZ + 16],
    [CX - 11, CZ],
    [CX, CZ - 11],
    [CX + 8, CZ + 6],
  ];
  for (const [bx, bz] of bollards) {
    b.set([bx, GROUND_Y, bz], "polished_deepslate", undefined, { overwrite: true });
    b.set([bx, GROUND_Y + 1, bz], "polished_deepslate_wall", undefined, { overwrite: true });
    b.set([bx, GROUND_Y + 2, bz], "end_rod", { facing: "up" }, { overwrite: true });
  }

  // Minimalist concrete & dark timber plaza bench
  for (let i = 0; i < 4; i++) {
    b.set([CX - 8 + i, GROUND_Y + 1, CZ + 8], "dark_oak_slab", { type: "bottom" }, { overwrite: true });
  }
  b.set([CX - 9, GROUND_Y + 1, CZ + 8], "smooth_quartz_slab", { type: "bottom" }, { overwrite: true });
  b.set([CX - 4, GROUND_Y + 1, CZ + 8], "smooth_quartz_slab", { type: "bottom" }, { overwrite: true });

  // Architectural steel & glass informational monolith beside entry walkway
  b.set([CX - 5, GROUND_Y + 1, CZ + 11], "polished_deepslate", undefined, { overwrite: true });
  b.set([CX - 5, GROUND_Y + 2, CZ + 11], "polished_deepslate", undefined, { overwrite: true });
  b.set([CX - 5, GROUND_Y + 3, CZ + 11], "polished_deepslate_slab", { type: "bottom" }, { overwrite: true });
  b.set([CX - 4, GROUND_Y + 1, CZ + 11], "white_concrete", undefined, { overwrite: true });
  b.set([CX - 4, GROUND_Y + 2, CZ + 11], "light_blue_stained_glass", undefined, { overwrite: true });
  b.set([CX - 4, GROUND_Y + 3, CZ + 11], "smooth_quartz_slab", { type: "bottom" }, { overwrite: true });

  // Grated underground power conduit trench connecting tower base to substation
  for (let x = CX + 6; x <= CX + 11; x++) {
    b.set([x, GROUND_Y, CZ - 2], "polished_deepslate", undefined, { overwrite: true });
    b.set([x, GROUND_Y, CZ - 1], "iron_trapdoor", { half: "top", open: "false" }, { overwrite: true });
  }
});

// ---------------------------------------------------------------------------
// 2. Modern Glass & Concrete Control Pavilion + Step-Up Transformer Yard
// ---------------------------------------------------------------------------
export const controlStation = part("control_station", (b) => {
  // Pavilion floor & dark perimeter plinth
  b.fill([1, 0, 4], [9, 0, 10], "polished_deepslate");
  b.fill([2, 0, 5], [8, 0, 9], "smooth_quartz");

  // Solid architectural concrete walls (east & north)
  b.fill([9, 1, 4], [9, 3, 10], "white_concrete");
  b.fill([1, 1, 4], [9, 3, 4], "white_concrete");
  // Warm vertical timber architectural slats for modern material contrast
  for (let y = 1; y <= 3; y++) {
    b.set([1, y, 4], "stripped_spruce_log", { axis: "y" });
    b.set([1, y, 5], "stripped_spruce_log", { axis: "y" });
    b.set([9, y, 10], "stripped_spruce_log", { axis: "y" });
  }

  // Floor-to-ceiling cyan glass curtain walls facing tower & plaza
  for (let y = 1; y <= 3; y++) {
    for (let z = 6; z <= 9; z++) {
      b.set([1, y, z], "cyan_stained_glass");
    }
    for (let x = 2; x <= 8; x++) {
      b.set([x, y, 10], "cyan_stained_glass");
    }
  }
  for (let y = 1; y <= 3; y++) {
    b.set([1, y, 10], "gray_concrete");
    b.set([5, y, 10], "gray_concrete");
  }

  // Entry doorway on south facade
  b.carve([3, 1, 10]);
  b.carve([3, 2, 10]);
  b.set([3, 1, 10], "iron_door", { facing: "north", half: "lower", hinge: "left" });
  b.set([3, 2, 10], "iron_door", { facing: "north", half: "upper", hinge: "left" });
  b.set([4, 2, 11], "stone_button", { facing: "south", face: "wall" });

  // Cantilevered minimalist flat roof with overhanging eaves & solar array
  b.fill([0, 4, 3], [10, 4, 11], "white_concrete");
  b.fill([0, 4, 3], [10, 4, 11], "smooth_quartz_slab", {
    mode: "outline",
    states: { type: "top" },
    overwrite: true,
  });
  b.fill([1, 5, 4], [9, 5, 10], "smooth_quartz_slab", {
    mode: "outline",
    states: { type: "bottom" },
  });
  b.fill([3, 5, 5], [7, 5, 8], "daylight_detector");
  b.set([3, 4, 7], "sea_lantern", undefined, { overwrite: true });
  b.set([7, 4, 7], "sea_lantern", undefined, { overwrite: true });

  // Interior SCADA telemetry console & glowing monitors
  b.fill([6, 1, 5], [8, 1, 8], "polished_deepslate_slab", { type: "top" });
  b.set([8, 2, 6], "sea_lantern");
  b.set([8, 2, 7], "sea_lantern");
  b.set([7, 2, 6], "light_blue_stained_glass_pane");
  b.set([7, 2, 7], "light_blue_stained_glass_pane");
  b.set([5, 1, 7], "dark_oak_stairs", { facing: "west" });

  // Step-up high-voltage transformer yard (z = 0..3)
  b.fill([2, 0, 0], [8, 0, 3], "gravel");
  for (let x = 2; x <= 8; x++) {
    b.set([x, 1, 0], "iron_bars");
    b.set([x, 2, 0], "iron_bars");
  }
  for (let z = 0; z <= 3; z++) {
    b.set([2, 1, z], "iron_bars");
    b.set([2, 2, z], "iron_bars");
    b.set([8, 1, z], "iron_bars");
    b.set([8, 2, z], "iron_bars");
  }
  b.fill([4, 1, 1], [6, 2, 2], "gray_concrete");
  b.set([3, 1, 1], "deepslate_tile_wall");
  b.set([3, 2, 1], "deepslate_tile_wall");
  b.set([7, 1, 1], "deepslate_tile_wall");
  b.set([7, 2, 1], "deepslate_tile_wall");
  b.set([4, 3, 2], "copper_block");
  b.set([5, 3, 2], "copper_block");
  b.set([6, 3, 2], "copper_block");
  b.set([4, 4, 2], "lightning_rod", { facing: "up" });
  b.set([5, 4, 2], "lightning_rod", { facing: "up" });
  b.set([6, 4, 2], "lightning_rod", { facing: "up" });
});

// ---------------------------------------------------------------------------
// 3. Flared Concrete Base Pedestal & Modern Architectural Entry Vestibule
// ---------------------------------------------------------------------------
export const towerPedestal = part("tower_pedestal", (b) => {
  for (let y = 0; y <= 4; y++) {
    const outerR = 6.1 - y * 0.34; // 6.1 -> 4.74
    const innerR = 3.1;
    const bound = Math.ceil(outerR) + 1;
    for (let dx = -bound; dx <= bound; dx++) {
      for (let dz = -bound; dz <= bound; dz++) {
        const d = Math.hypot(dx, dz);
        if (d <= outerR && d >= innerR) {
          let blk: BlockInput = "white_concrete";
          if (y === 0) {
            blk = d > outerR - 0.9 ? "polished_deepslate" : "gray_concrete";
          } else if (y === 1) {
            blk = d > outerR - 0.8 ? "light_gray_concrete" : "white_concrete";
          } else if (y === 4) {
            blk = "smooth_quartz";
          }
          b.set([dx, y, dz], blk);
        } else if (d < innerR && y === 0) {
          b.set([dx, y, dz], "polished_andesite");
        }
      }
    }
  }

  // Structural bevel crown slabs around base plinth
  for (let deg = 0; deg < 360; deg += 12) {
    const rad = (deg * Math.PI) / 180;
    const sx = Math.round(Math.cos(rad) * 5.9);
    const sz = Math.round(Math.sin(rad) * 5.9);
    if (sz >= 4 && Math.abs(sx) <= 2) continue;
    b.set([sx, 1, sz], "polished_deepslate_slab", { type: "bottom" });
  }

  // Recessed steel-and-glass architectural entry portal on south face (+Z)
  for (let x = -2; x <= 2; x++) {
    for (let z = 3; z <= 7; z++) {
      for (let y = 0; y <= 3; y++) {
        b.carve([x, y, z]);
      }
    }
  }
  b.fill([-2, 0, 3], [2, 0, 6], "polished_deepslate");
  b.fill([-1, 0, 7], [1, 0, 7], "smooth_quartz_stairs", { states: { facing: "north" } });

  for (let y = 1; y <= 3; y++) {
    b.set([-2, y, 5], "polished_deepslate");
    b.set([2, y, 5], "polished_deepslate");
    b.set([-2, y, 6], "gray_concrete");
    b.set([2, y, 6], "gray_concrete");
    b.set([-1, y, 5], "cyan_stained_glass");
    b.set([1, y, 5], "cyan_stained_glass");
  }
  b.set([0, 1, 5], "iron_door", { facing: "north", half: "lower", hinge: "left" });
  b.set([0, 2, 5], "iron_door", { facing: "north", half: "upper", hinge: "left" });
  b.set([0, 3, 5], "cyan_stained_glass");
  b.set([1, 2, 6], "stone_button", { facing: "south", face: "wall" });

  // Cantilevered minimalist entry canopy with recessed downlight
  b.fill([-2, 4, 5], [2, 4, 8], "smooth_quartz_slab", { states: { type: "bottom" }, overwrite: true });
  b.set([-2, 4, 6], "polished_deepslate", undefined, { overwrite: true });
  b.set([2, 4, 6], "polished_deepslate", undefined, { overwrite: true });
  b.set([0, 3, 6], "end_rod", { facing: "down" });

  b.set([-2, 1, 7], "iron_bars");
  b.set([2, 1, 7], "iron_bars");
});

// ---------------------------------------------------------------------------
// 4. Tapered Tubular Steel Modern Windmill Tower (y = 7..41)
// ---------------------------------------------------------------------------
export const taperedTower = part("tapered_tower", (b) => {
  const height = TOWER_TOP_Y - TOWER_BASE_Y; // 33 blocks (y = 0..33) + yaw ring at y = 34

  // Smooth stepped cylindrical sections (avoids ugly 1-voxel cardinal pimples on circles!)
  const radiusAtY = (y: number): number => {
    if (y < 7) return 4.45;
    if (y < 14) return 4.18; // octagon-like smooth 9-wide circle
    if (y < 21) return 3.65;
    if (y < 28) return 3.25;
    return 2.72;
  };

  for (let y = 0; y <= height; y++) {
    const outerR = radiusAtY(y);
    const innerR = Math.max(1.35, outerR - 1.15);
    const bound = Math.ceil(outerR) + 1;

    // Subtle bolted steel tower section flanges right at taper transitions
    const isFlange = y === 7 || y === 14 || y === 21 || y === 28;
    const isSafetyBand = y === height;

    for (let dx = -bound; dx <= bound; dx++) {
      for (let dz = -bound; dz <= bound; dz++) {
        const d = Math.hypot(dx, dz);
        if (d <= outerR && d >= innerR) {
          let blk: BlockInput = "white_concrete";

          if (isSafetyBand) {
            blk = "gray_concrete";
          } else if (isFlange) {
            blk = "smooth_quartz";
          } else if (
            // Sleek vertical architectural glass light-slit on lower south face
            y >= 1 &&
            y <= 11 &&
            dz > 0 &&
            dx === 0 &&
            y !== 7
          ) {
            blk = "cyan_stained_glass";
          } else if (d > outerR - 0.55 && (Math.abs(dx) === Math.abs(dz))) {
            blk = "smooth_quartz";
          }
          b.set([dx, y, dz], blk);
        }
      }
    }

    // Internal maintenance platforms every 10 blocks
    if (y === 10 || y === 20 || y === 30) {
      for (let dx = -3; dx <= 3; dx++) {
        for (let dz = -3; dz <= 3; dz++) {
          const d = Math.hypot(dx, dz);
          if (d < innerR - 0.1) {
            if (dx === 0 && dz <= -1) continue;
            b.set([dx, y, dz], "smooth_stone_slab", { type: "top" });
          }
        }
      }
    }

    if (y % 6 === 3) {
      const lx = Math.floor(innerR);
      b.set([lx, y, 0], "sea_lantern", undefined, { overwrite: true });
      b.set([-lx, y, 0], "sea_lantern", undefined, { overwrite: true });
    }
  }

  // Continuous interior steel maintenance ladder on solid north inner column
  for (let y = -4; y <= height; y++) {
    b.set([0, y, -2], "light_gray_concrete", undefined, { overwrite: true });
    if (y >= -3 && y <= height) {
      b.set([0, y, -1], "ladder", { facing: "south" }, { overwrite: true });
    }
  }

  // Top Yaw Slewing Bearing Collar (y = 34 -> world y = 41)
  const yawY = height + 1;
  for (let dx = -3; dx <= 3; dx++) {
    for (let dz = -3; dz <= 3; dz++) {
      const d = Math.hypot(dx, dz);
      if (d <= 2.95 && d >= 1.2) {
        const blk: BlockInput = d > 2.2 ? "polished_deepslate" : "iron_block";
        b.set([dx, yawY, dz], blk);
      }
    }
  }
});

// ---------------------------------------------------------------------------
// 5. Sleek Aerodynamic Nacelle (Generator Housing, Deck, Anemometer & Beacons)
// ---------------------------------------------------------------------------
export const nacelle = part("nacelle", (b) => {
  // Local origin (0, 0, 0) placed at [CX, NACELLE_Y = 42, CZ]
  // Z runs from -9 (rear cooler) to +6 (front rotor shroud interface)
  for (let z = -9; z <= 6; z++) {
    const halfW = z >= 5 ? 2.75 : z <= -8 ? 2.75 : 3.45;
    const yCenter = 3.2;
    const halfH = z >= 5 ? 2.75 : 3.2;

    for (let x = -4; x <= 4; x++) {
      for (let y = 0; y <= 6; y++) {
        const nx = Math.abs(x) / halfW;
        const ny = Math.abs(y - yCenter) / halfH;
        const se = Math.pow(nx, 3.2) + Math.pow(ny, 3.2);

        if (se <= 1.0) {
          const isShell = se > 0.56 || z === -9 || z === 6 || y === 0 || y === 6;
          if (!isShell) continue;

          let blk: BlockInput = "white_concrete";

          if (y === 0) {
            blk = "light_gray_concrete";
          } else if (Math.abs(x) === 3 && z >= -7 && z <= 3) {
            if (y === 3) {
              blk = z % 2 === 0 ? "gray_concrete" : "polished_deepslate";
            } else if (y === 2) {
              blk = "cyan_concrete"; // sleek modern renewable-energy pinstripe
            } else if (y === 4 && z <= 0 && z >= -6) {
              blk = "tinted_glass";
            }
          } else if (z === 6) {
            blk = Math.hypot(x, y - 3.5) <= 2.9 ? "gray_concrete" : "white_concrete";
          } else if (z === -9 && Math.abs(x) <= 2 && y >= 2 && y <= 4) {
            blk = "polished_deepslate";
          }

          b.set([x, y, z], blk);
        }
      }
    }
  }

  // Smooth aerodynamic beveled roof & lower chine edges
  for (let z = -8; z <= 5; z++) {
    b.set([-3, 6, z], "smooth_quartz_stairs", { facing: "east", half: "bottom" }, { overwrite: true });
    b.set([3, 6, z], "smooth_quartz_stairs", { facing: "west", half: "bottom" }, { overwrite: true });
    b.set([-3, 0, z], "smooth_quartz_stairs", { facing: "east", half: "top" }, { overwrite: true });
    b.set([3, 0, z], "smooth_quartz_stairs", { facing: "west", half: "top" }, { overwrite: true });
  }

  // Rear cooling radiator shroud overhang & louver bars
  for (let x = -2; x <= 2; x++) {
    b.set([x, 5, -9], "smooth_quartz_stairs", { facing: "south", half: "bottom" }, { overwrite: true });
    b.set([x, 1, -9], "smooth_quartz_stairs", { facing: "south", half: "top" }, { overwrite: true });
    for (let y = 2; y <= 4; y++) {
      b.set([x, y, -10], "iron_bars");
    }
  }

  // Open floor hatch linking tower interior ladder into nacelle
  b.carve([0, 0, -1]);
  b.carve([0, 0, 0]);
  b.set([0, 0, -2], "light_gray_concrete", undefined, { overwrite: true });
  b.set([0, 0, -1], "ladder", { facing: "south" }, { overwrite: true });

  // Interior drivetrain: main shaft, gearbox & copper synchronous generator
  for (let z = -6; z <= 6; z++) {
    b.set([0, 3, z], "iron_block", undefined, { overwrite: true });
  }
  b.fill([-1, 2, -1], [1, 4, 2], "deepslate_bricks", { overwrite: true });
  for (let z = -6; z <= -3; z++) {
    for (let x = -1; x <= 1; x++) {
      for (let y = 2; y <= 4; y++) {
        if (x === 0 && y === 3) continue;
        b.set([x, y, z], (z + x + y) % 2 === 0 ? "copper_block" : "waxed_oxidized_copper", undefined, {
          overwrite: true,
        });
      }
    }
  }
  b.set([0, 5, -2], "sea_lantern", undefined, { overwrite: true });
  b.set([0, 5, 2], "sea_lantern", undefined, { overwrite: true });

  // Rooftop maintenance deck & safety railings
  for (let z = -8; z <= 4; z++) {
    for (let x = -2; x <= 2; x++) {
      b.set([x, 6, z], Math.abs(x) === 2 ? "smooth_quartz" : "white_concrete", undefined, {
        overwrite: true,
      });
    }
  }
  for (let z = -7; z <= 1; z++) {
    b.set([-2, 7, z], "iron_bars");
    b.set([2, 7, z], "iron_bars");
  }
  for (let x = -2; x <= 2; x++) {
    b.set([x, 7, -7], "iron_bars");
  }
  b.fill([-1, 7, -2], [1, 7, 0], "iron_trapdoor", { states: { half: "bottom", open: "false" } });

  // Rear weather mast, ultrasonic anemometer & lightning arrestor
  b.set([0, 7, -8], "polished_deepslate");
  b.set([0, 8, -8], "iron_bars");
  b.set([0, 9, -8], "iron_bars");
  b.set([0, 10, -8], "lightning_rod", { facing: "up" });
  b.set([-1, 9, -8], "end_rod", { facing: "west" });
  b.set([1, 9, -8], "end_rod", { facing: "east" });

  // Clean sleek twin red aviation obstruction beacons (no brown glowstone speckle)
  for (const bx of [-2, 2]) {
    b.set([bx, 7, -8], "polished_deepslate", undefined, { overwrite: true });
    b.set([bx, 8, -8], "red_concrete", undefined, { overwrite: true });
    b.set([bx, 9, -8], "red_stained_glass", undefined, { overwrite: true });
  }
});

// ---------------------------------------------------------------------------
// 6. Aerodynamic Ogive Spinner Hub & 3 Watertight Sculpted 3D Airfoil Blades
// ---------------------------------------------------------------------------
function addRotorHub(b: PartBuilder, cx: number, cy: number, cz: number): void {
  // Smooth aerodynamic bullet nose cone from dz = -2 (tight 1-block shadow seam to nacelle) to dz = +6
  for (let dz = -2; dz <= 6; dz++) {
    let r: number;
    if (dz <= 0) {
      r = 3.05 + (dz + 2) * 0.08;
    } else {
      const u = dz / 6.35;
      r = 3.25 * Math.sqrt(Math.max(0, 1 - u * u * 0.94));
    }
    const bound = Math.ceil(r) + 1;
    for (let dx = -bound; dx <= bound; dx++) {
      for (let dy = -bound; dy <= bound; dy++) {
        const d = Math.hypot(dx, dy);
        if (d <= r) {
          let blk: BlockInput = "white_concrete";
          if (dz === -2) {
            blk = "gray_concrete";
          } else if (dz >= 4) {
            blk = "smooth_quartz";
          } else if (d > r - 0.65 && dy < -0.8) {
            blk = "light_gray_concrete";
          }
          b.set([cx + dx, Math.round(cy + dy), cz + dz], blk, undefined, { overwrite: true });
        }
      }
    }
  }
  // Smooth rounded nose tip bevel slabs on the very front cap (dz = 6)
  b.set([cx, Math.round(cy), cz + 6], "smooth_quartz", undefined, { overwrite: true });
  b.set([cx, Math.round(cy) + 1, cz + 6], "smooth_quartz_slab", { type: "bottom" }, { overwrite: true });
  b.set([cx, Math.round(cy) - 1, cz + 6], "smooth_quartz_slab", { type: "top" }, { overwrite: true });
}

function addSculptedBlade(
  b: PartBuilder,
  cx: number,
  cy: number,
  cz: number,
  angleDeg: number,
  bladeLength: number,
): void {
  const theta = (angleDeg * Math.PI) / 180;
  const ux = Math.sin(theta);
  const uy = Math.cos(theta);
  const vx = Math.cos(theta);
  const vy = -Math.sin(theta);
  const coneTilt = 0.065;

  const tipX = cx + ux * (bladeLength + 2);
  const tipY = cy + uy * (bladeLength + 2);
  const minX = Math.floor(Math.min(cx, tipX)) - 5;
  const maxX = Math.ceil(Math.max(cx, tipX)) + 5;
  const minY = Math.floor(Math.min(cy, tipY)) - 5;
  const maxY = Math.ceil(Math.max(cy, tipY)) + 5;
  const minZ = Math.floor(cz) - 4;
  const maxZ = Math.ceil(cz + bladeLength * coneTilt) + 5;

  const blockForBlade = (r: number, s: number, isLeading: boolean, isTrailing: boolean): BlockInput => {
    if (r <= 3.2) return "gray_concrete";
    if (s >= 0.89 || (s >= 0.78 && s <= 0.83)) return "red_concrete";
    if (isLeading) return "smooth_quartz";
    if (isTrailing) return "light_gray_concrete";
    return "white_concrete";
  };

  // Pass 1: Volumetric 3D twisted NACA-like airfoil body
  for (let x = minX; x <= maxX; x++) {
    for (let y = minY; y <= maxY; y++) {
      const dx = x - cx;
      const dy = y - cy;

      const r = dx * ux + dy * uy;
      if (r < 2.0 || r > bladeLength) continue;

      const s = (r - 2.0) / (bladeLength - 2.0);
      const sweepFactor = Math.max(0, (s - 0.55) / 0.45);
      const sweepOffset = -1.25 * sweepFactor * sweepFactor;
      const cRaw = dx * vx + dy * vy - sweepOffset;

      if (Math.abs(cRaw) > 3.5) continue;

      const zCenter = cz + r * coneTilt;
      const twistDeg = 34 * Math.pow(1 - s, 1.35) + 7;
      const twist = (twistDeg * Math.PI) / 180;
      const cosT = Math.cos(twist);
      const sinT = Math.sin(twist);

      // Chord profile: smooth shoulder tapering cleanly to a solid sleek tip
      const rootBlend = smoothstep(0.0, 0.16, s);
      const shoulderChord = 4.0 * Math.pow(1 - s * 0.68, 0.82);
      const tipCap = s > 0.94 ? Math.sqrt(Math.max(0.2, 1 - Math.pow((s - 0.94) / 0.06, 2))) : 1.0;
      const chord = (2.25 * (1 - rootBlend) + shoulderChord * rootBlend) * tipCap;

      // Airfoil thickness kept generous enough to stay solid and sleek without voxel fragmentation
      const thick = (2.1 * (1 - rootBlend) + (1.65 * (1 - s * 0.42)) * rootBlend) * Math.max(0.85, tipCap);

      for (let z = minZ; z <= maxZ; z++) {
        const aRaw = z - zCenter;
        const cLocal = cRaw * cosT + aRaw * sinT;
        const aLocal = -cRaw * sinT + aRaw * cosT;

        let inside = false;
        let isLeadingEdge = false;
        let isTrailingEdge = false;

        if (r < 4.2) {
          const rootR = 1.38 - ((r - 2.0) / 2.2) * 0.12;
          if (cRaw * cRaw + aRaw * aRaw <= rootR * rootR) {
            inside = true;
          }
        } else {
          const le = 0.4 * chord;
          const te = -0.6 * chord;
          if (cLocal <= le && cLocal >= te) {
            const u = (le - cLocal) / Math.max(0.01, chord);
            const envelope = 1.48 * Math.sqrt(Math.max(0, u)) * (1 - 0.86 * u) + 0.22 * (1 - u);
            const halfThick = Math.max(0.72, 0.5 * thick * Math.min(1.15, envelope * 1.7));
            const camber = 0.2 * thick * Math.sin(Math.PI * u);
            if (Math.abs(aLocal - camber) <= halfThick) {
              inside = true;
              isLeadingEdge = u < 0.24;
              isTrailingEdge = u > 0.82 && s < 0.72;
            }
          }
        }

        if (!inside) continue;
        b.set([x, y, z], blockForBlade(r, s, isLeadingEdge, isTrailingEdge), undefined, {
          overwrite: true,
        });
      }
    }
  }

  // Pass 2: Guaranteed 6-connected structural spar centerline from root to tip (prevents any diagonal disconnection)
  let prev: [number, number, number] | null = null;
  for (let r = 1.5; r <= bladeLength; r += 0.2) {
    const s = clamp((r - 2.0) / (bladeLength - 2.0), 0, 1);
    const sweepFactor = Math.max(0, (s - 0.55) / 0.45);
    const sweepOffset = -1.25 * sweepFactor * sweepFactor;
    const wx = Math.round(cx + ux * r + vx * sweepOffset);
    const wy = Math.round(cy + uy * r + vy * sweepOffset);
    const wz = Math.round(cz + r * coneTilt);
    const blk = blockForBlade(r, s, false, false);

    if (prev) {
      let [px, py, pz] = prev;
      while (px !== wx || py !== wy || pz !== wz) {
        if (px !== wx) px += Math.sign(wx - px);
        else if (py !== wy) py += Math.sign(wy - py);
        else if (pz !== wz) pz += Math.sign(wz - pz);
        b.set([px, py, pz], blk, undefined, { overwrite: true });
      }
    } else {
      b.set([wx, wy, wz], blk, undefined, { overwrite: true });
    }
    prev = [wx, wy, wz];
  }
}

export const rotorAssembly = part("rotor_assembly", (b) => {
  addRotorHub(b, CX, HUB_Y, HUB_Z);
  const bladeAngles = [18, 138, 258];
  const bladeLength = 27.5;
  for (const ang of bladeAngles) {
    addSculptedBlade(b, CX, HUB_Y, HUB_Z, ang, bladeLength);
  }
});

// ---------------------------------------------------------------------------
// Main Modern Windmill Assembly
// ---------------------------------------------------------------------------
export default part("modern_windmill", (b) => {
  b.place("site", sitePlaza, { at: [0, 0, 0] });
  b.place("control_station", controlStation, { at: [CX + 9, GROUND_Y + 1, CZ - 8], overwrite: true });
  b.place("pedestal", towerPedestal, { at: [CX, GROUND_Y + 1, CZ], overwrite: true });
  b.place("tower", taperedTower, { at: [CX, TOWER_BASE_Y, CZ], overwrite: true });
  b.place("nacelle", nacelle, { at: [CX, NACELLE_Y, CZ], overwrite: true });
  b.place("rotor", rotorAssembly, { at: [0, 0, 0], overwrite: true });
});
