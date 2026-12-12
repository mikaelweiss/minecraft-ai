"""Generate a modern wind turbine and landscaped renewable-energy site as result.litematic."""

from __future__ import annotations

import math
from collections import deque
from pathlib import Path

from litemapy import BlockState, Region, Schematic

# Workspace output
OUT_DIR = Path("/Volumes/The Vault/mcai-bench/runs/neon4_ablation_5m/windmill_litemapy")
OUT_FILE = OUT_DIR / "result.litematic"

# Dimensions (x >= 0, y >= 0, z >= 0)
W, H, L = 77, 97, 67
CX, CZ = 38, 30
PLATEAU_Y = 8
HUB_Y = 58
ROTOR_Z = 37.5
BLADE_LEN = 32.0

# Block palette (100% vanilla blocks consistent across 1.18.2 through 26.4)
AIR = BlockState("minecraft:air")

# Structural whites / grays / industrial metals
WHITE_CONCRETE = BlockState("minecraft:white_concrete")
SMOOTH_QUARTZ = BlockState("minecraft:smooth_quartz")
QUARTZ_BLOCK = BlockState("minecraft:quartz_block")
QUARTZ_PILLAR = BlockState("minecraft:quartz_pillar", axis="y")
LIGHT_GRAY_CONCRETE = BlockState("minecraft:light_gray_concrete")
GRAY_CONCRETE = BlockState("minecraft:gray_concrete")
BLACK_CONCRETE = BlockState("minecraft:black_concrete")
CYAN_CONCRETE = BlockState("minecraft:cyan_concrete")
RED_CONCRETE = BlockState("minecraft:red_concrete")
RED_STAINED_GLASS = BlockState("minecraft:red_stained_glass")
TINTED_GLASS = BlockState("minecraft:tinted_glass")
LIGHT_BLUE_GLASS = BlockState("minecraft:light_blue_stained_glass")
GRAY_GLASS_PANE = BlockState("minecraft:gray_stained_glass_pane")
WHITE_GLASS_PANE = BlockState("minecraft:white_stained_glass_pane")

SMOOTH_STONE = BlockState("minecraft:smooth_stone")
SMOOTH_STONE_SLAB = BlockState("minecraft:smooth_stone_slab", type="bottom")
SMOOTH_STONE_SLAB_TOP = BlockState("minecraft:smooth_stone_slab", type="top")
POLISHED_ANDESITE = BlockState("minecraft:polished_andesite")
POLISHED_ANDESITE_SLAB = BlockState("minecraft:polished_andesite_slab", type="bottom")
POLISHED_DEEPSLATE = BlockState("minecraft:polished_deepslate")
POLISHED_DEEPSLATE_SLAB = BlockState("minecraft:polished_deepslate_slab", type="bottom")
POLISHED_DEEPSLATE_SLAB_TOP = BlockState("minecraft:polished_deepslate_slab", type="top")
POLISHED_DEEPSLATE_WALL = BlockState("minecraft:polished_deepslate_wall")
DEEPSLATE_TILES = BlockState("minecraft:deepslate_tiles")
SMOOTH_QUARTZ_SLAB = BlockState("minecraft:smooth_quartz_slab", type="bottom")
SMOOTH_QUARTZ_SLAB_TOP = BlockState("minecraft:smooth_quartz_slab", type="top")

IRON_BLOCK = BlockState("minecraft:iron_block")
IRON_BARS = BlockState("minecraft:iron_bars")
IRON_TRAPDOOR = BlockState("minecraft:iron_trapdoor", half="bottom", open="false")
IRON_TRAPDOOR_TOP = BlockState("minecraft:iron_trapdoor", half="top", open="false")
WAXED_COPPER = BlockState("minecraft:waxed_copper_block")
WAXED_OXIDIZED_COPPER = BlockState("minecraft:waxed_oxidized_copper")
LIGHTNING_ROD_UP = BlockState("minecraft:lightning_rod", facing="up")
END_ROD_UP = BlockState("minecraft:end_rod", facing="up")
END_ROD_SOUTH = BlockState("minecraft:end_rod", facing="south")
END_ROD_NORTH = BlockState("minecraft:end_rod", facing="north")
END_ROD_EAST = BlockState("minecraft:end_rod", facing="east")
END_ROD_WEST = BlockState("minecraft:end_rod", facing="west")
SEA_LANTERN = BlockState("minecraft:sea_lantern")
GLOWSTONE = BlockState("minecraft:glowstone")
REDSTONE_LAMP = BlockState("minecraft:redstone_lamp", lit="true")
LANTERN = BlockState("minecraft:lantern", hanging="false")
SOLAR_PANEL = BlockState("minecraft:daylight_detector", inverted="true")
HEAVY_PLATE = BlockState("minecraft:heavy_weighted_pressure_plate")
STONE_BUTTON = BlockState("minecraft:stone_button", face="floor", facing="south")
LADDER_NORTH = BlockState("minecraft:ladder", facing="north")
LADDER_SOUTH = BlockState("minecraft:ladder", facing="south")

# Terrain & landscaping
GRASS_BLOCK = BlockState("minecraft:grass_block", snowy="false")
MOSS_BLOCK = BlockState("minecraft:moss_block")
MOSS_CARPET = BlockState("minecraft:moss_carpet")
DIRT = BlockState("minecraft:dirt")
COARSE_DIRT = BlockState("minecraft:coarse_dirt")
GRAVEL = BlockState("minecraft:gravel")
STONE = BlockState("minecraft:stone")
ANDESITE = BlockState("minecraft:andesite")
COBBLESTONE = BlockState("minecraft:cobblestone")

OAK_LOG = BlockState("minecraft:oak_log", axis="y")
BIRCH_LOG = BlockState("minecraft:birch_log", axis="y")
OAK_LEAVES = BlockState("minecraft:oak_leaves", persistent="true")
BIRCH_LEAVES = BlockState("minecraft:birch_leaves", persistent="true")

FERN = BlockState("minecraft:fern")
TALL_GRASS_LOWER = BlockState("minecraft:tall_grass", half="lower")
TALL_GRASS_UPPER = BlockState("minecraft:tall_grass", half="upper")
FLOWERS = [
    BlockState("minecraft:oxeye_daisy"),
    BlockState("minecraft:dandelion"),
    BlockState("minecraft:cornflower"),
    BlockState("minecraft:azure_bluet"),
    BlockState("minecraft:white_tulip"),
]


def stair(block_id: str, facing: str, half: str = "bottom") -> BlockState:
    return BlockState(block_id, facing=facing, half=half, shape="straight")


def hash2d(x: int, z: int, seed: int = 0) -> float:
    """Deterministic pseudo-random float in [0, 1)."""
    n = (x * 374761393 + z * 668265263 + seed * 1442695041) & 0xFFFFFFFF
    n = ((n ^ (n >> 13)) * 1274126177) & 0xFFFFFFFF
    n = n ^ (n >> 16)
    return (n & 0xFFFFFF) / float(0x1000000)


def smoothstep(edge0: float, edge1: float, x: float) -> float:
    t = max(0.0, min(1.0, (x - edge0) / (edge1 - edge0)))
    return t * t * (3.0 - 2.0 * t)


def value_noise(x: float, z: float, scale: float, seed: int = 0) -> float:
    gx = x / scale
    gz = z / scale
    ix = math.floor(gx)
    iz = math.floor(gz)
    fx = gx - ix
    fz = gz - iz
    ux = fx * fx * (3.0 - 2.0 * fx)
    uz = fz * fz * (3.0 - 2.0 * fz)
    a = hash2d(ix, iz, seed)
    b = hash2d(ix + 1, iz, seed)
    c = hash2d(ix, iz + 1, seed)
    d = hash2d(ix + 1, iz + 1, seed)
    return (a * (1 - ux) + b * ux) * (1 - uz) + (c * (1 - ux) + d * ux) * uz


class Builder:
    def __init__(self, width: int, height: int, length: int) -> None:
        self.w = width
        self.h = height
        self.l = length
        self.reg = Region(0, 0, 0, width, height, length)
        self.heightmap = [[-1] * length for _ in range(width)]

    def in_bounds(self, x: int, y: int, z: int) -> bool:
        return 0 <= x < self.w and 0 <= y < self.h and 0 <= z < self.l

    def set(self, x: int, y: int, z: int, block: BlockState) -> None:
        if self.in_bounds(x, y, z):
            self.reg[x, y, z] = block

    def get(self, x: int, y: int, z: int) -> BlockState:
        if not self.in_bounds(x, y, z):
            return AIR
        return self.reg[x, y, z]

    def fill(
        self,
        x0: int,
        y0: int,
        z0: int,
        x1: int,
        y1: int,
        z1: int,
        block: BlockState,
    ) -> None:
        for x in range(min(x0, x1), max(x0, x1) + 1):
            for y in range(min(y0, y1), max(y0, y1) + 1):
                for z in range(min(z0, z1), max(z0, z1) + 1):
                    self.set(x, y, z, block)


def road_center_x(z: float) -> float:
    """Curving service road center X as a function of Z for z >= 42."""
    t = max(0.0, min(1.0, (z - 42.0) / 22.0))
    return 38.0 - 18.0 * math.sin(t * math.pi * 0.55)


def is_road(x: float, z: float) -> tuple[bool, bool]:
    """Return (on_road_surface, on_road_curb)."""
    # Service apron in front of turbine entrance and substation
    if 27 <= x <= 49 and 37 <= z <= 46:
        dx = max(0.0, abs(x - 38.0) - 9.0)
        dz = max(0.0, abs(z - 41.5) - 3.0)
        if dx * dx + dz * dz <= 4.0:
            return True, False
    # Connecting gravel path to control pavilion door (x=23..28, z=36..41)
    if 21 <= x <= 29 and 36 <= z <= 42:
        return True, False
    # Connecting path to transformer pad (x=47..53, z=35..41)
    if 46 <= x <= 53 and 35 <= z <= 41:
        return True, False
    # Approach road curving toward front-left edge
    if z >= 42.0:
        rcx = road_center_x(z)
        dist = abs(x - rcx)
        if dist <= 2.3:
            return True, False
        if dist <= 3.1:
            return False, True
    return False, False


def build_terrain(b: Builder) -> None:
    """Sculpt a rolling green hillside with a flat architectural plateau and approach road."""
    for x in range(b.w):
        for z in range(b.l):
            # Rounded rectangular footprint with organic noise border
            nx = (x - CX) / 35.5
            nz = (z - (b.l / 2.0)) / 30.5
            edge_noise = (value_noise(x, z, 11.0, 1) - 0.5) * 0.14
            radial = math.sqrt(nx * nx + nz * nz) + edge_noise
            if radial > 1.02:
                continue

            # Distance from the central engineered plateau (covers tower + pavilion + transformer)
            # Plateau ellipse centered at (38, 31) with rx=19, rz=14
            px = (x - CX) / 20.5
            pz = (z - 32.0) / 14.5
            pr = math.sqrt(px * px + pz * pz)

            # Natural hillside undulation
            n1 = value_noise(x, z, 18.0, 2)
            n2 = value_noise(x, z, 7.0, 3)
            hill = 2.0 + 5.8 * (1.0 - smoothstep(0.15, 1.0, radial))
            hill += (n1 - 0.5) * 2.2 + (n2 - 0.5) * 0.8

            # Blend smoothly to flat plateau height around the turbine complex
            flat_blend = 1.0 - smoothstep(0.75, 1.15, pr)
            h_float = hill * (1.0 - flat_blend) + PLATEAU_Y * flat_blend

            # Smooth road grade descending from plateau (z=42, y=8) to edge (z=63, y=3)
            on_road, on_curb = is_road(x, z)
            if z >= 42 and (on_road or on_curb):
                t = max(0.0, min(1.0, (z - 42.0) / 22.0))
                road_y = PLATEAU_Y - 4.8 * t
                h_float = road_y
            elif z >= 42:
                rcx = road_center_x(z)
                d_road = abs(x - rcx)
                if d_road < 7.0:
                    t = max(0.0, min(1.0, (z - 42.0) / 22.0))
                    road_y = PLATEAU_Y - 4.8 * t
                    rb = 1.0 - smoothstep(2.8, 7.0, d_road)
                    h_float = h_float * (1.0 - rb) + road_y * rb

            top_y = max(1, min(PLATEAU_Y + 2, int(round(h_float))))
            b.heightmap[x][z] = top_y

            # Fill vertical column down to y = 0 (solid bedrock/stone base)
            for y in range(top_y + 1):
                if y == top_y:
                    if on_road:
                        # Paved concrete apron near base, compacted gravel on approach road
                        if z <= 45 and 27 <= x <= 49:
                            blk = POLISHED_ANDESITE if (x + z) % 4 != 0 else SMOOTH_STONE
                        else:
                            r = hash2d(x, z, 10)
                            blk = GRAVEL if r < 0.65 else (ANDESITE if r < 0.88 else COBBLESTONE)
                    elif on_curb:
                        blk = COARSE_DIRT if hash2d(x, z, 11) < 0.65 else GRAVEL
                    else:
                        m = value_noise(x, z, 6.5, 4)
                        if m > 0.72 and top_y >= 5:
                            blk = MOSS_BLOCK
                        else:
                            blk = GRASS_BLOCK
                elif y >= top_y - 2:
                    blk = DIRT
                else:
                    blk = STONE if hash2d(x + y, z, 5) < 0.8 else ANDESITE
                b.set(x, y, z, blk)


def build_foundation_and_tower(b: Builder) -> None:
    """Build the reinforced foundation pad, entrance portico, hollow tower, and interior."""
    base_y = PLATEAU_Y

    # 1. Reinforced circular-octagonal concrete foundation pad (y = base_y .. base_y + 2)
    for x in range(CX - 8, CX + 9):
        for z in range(CZ - 8, CZ + 9):
            dx = x - CX
            dz = z - CZ
            dist = math.hypot(dx, dz)
            if dist <= 7.2:
                # Deep structural footing into ground
                for y in range(base_y - 2, base_y + 1):
                    b.set(x, y, z, SMOOTH_STONE if dist > 5.8 else POLISHED_ANDESITE)
                if dist <= 6.2:
                    b.set(x, base_y + 1, z, POLISHED_ANDESITE if dist > 5.3 else SMOOTH_STONE)
                if dist <= 5.2:
                    b.set(x, base_y + 2, z, SMOOTH_STONE)
                # Edge border slabs on outer apron
                if 6.2 < dist <= 7.1:
                    b.set(x, base_y + 1, z, SMOOTH_STONE_SLAB)

    # Subtle anchor-bolt ring around tower flange at y = base_y + 3
    for deg in range(0, 360, 30):
        rad = math.radians(deg)
        bx = int(round(CX + 4.7 * math.cos(rad)))
        bz = int(round(CZ + 4.7 * math.sin(rad)))
        if not (abs(bx - CX) <= 1 and bz > CZ):
            b.set(bx, base_y + 3, bz, HEAVY_PLATE)

    # 2. Tapered tubular steel tower (y = base_y + 2 to HUB_Y - 3 = 55)
    y_start = base_y + 2
    y_end = HUB_Y - 3  # 55
    for y in range(y_start, y_end + 1):
        t = (y - y_start) / float(y_end - y_start)
        # Smooth modern wind turbine taper: slight concave curve near base
        outer_r = 4.25 * (1.0 - t) + 2.35 * t - 0.18 * math.sin(t * math.pi)
        inner_r = max(1.15, outer_r - 1.15)

        is_seam = y in (base_y + 6, 26, 38, 50)
        is_base_collar = y <= base_y + 4
        is_yaw_ring = y >= y_end - 1

        r_bound = int(math.ceil(outer_r)) + 1
        for dx in range(-r_bound, r_bound + 1):
            for dz in range(-r_bound, r_bound + 1):
                dist = math.hypot(dx, dz)
                x, z = CX + dx, CZ + dz
                if dist <= outer_r:
                    if dist >= inner_r or y == y_start:
                        if is_yaw_ring:
                            blk = POLISHED_DEEPSLATE if y == y_end else GRAY_CONCRETE
                        elif is_base_collar:
                            blk = LIGHT_GRAY_CONCRETE if y < base_y + 4 else SMOOTH_QUARTZ
                        elif is_seam:
                            blk = SMOOTH_QUARTZ
                        else:
                            blk = WHITE_CONCRETE
                        b.set(x, y, z, blk)
                    else:
                        b.set(x, y, z, AIR)

    # 3. Interior engineering: ground control room floor, maintenance platforms, ladder, lighting
    for dx in range(-3, 4):
        for dz in range(-3, 4):
            if math.hypot(dx, dz) <= 3.1:
                b.set(CX + dx, base_y + 2, CZ + dz, POLISHED_ANDESITE)
    # Interior inverter cabinets along rear wall
    for dx in (-1, 0, 1):
        b.set(CX + dx, base_y + 3, CZ - 2, POLISHED_DEEPSLATE)
        b.set(CX + dx, base_y + 4, CZ - 2, SEA_LANTERN if dx == 0 else POLISHED_DEEPSLATE)
        b.set(CX + dx, base_y + 5, CZ - 2, IRON_TRAPDOOR)

    # Vertical service ladder along inner north wall + intermediate decks
    for y in range(base_y + 3, y_end + 1):
        t = (y - y_start) / float(y_end - y_start)
        outer_r = 4.25 * (1.0 - t) + 2.35 * t - 0.18 * math.sin(t * math.pi)
        inner_r = max(1.15, outer_r - 1.15)
        # Find northmost air block inside shaft
        ladder_z = CZ - int(math.floor(inner_r - 0.1))
        if b.get(CX, y, ladder_z) == AIR and b.get(CX, y, ladder_z - 1) != AIR:
            b.set(CX, y, ladder_z, LADDER_SOUTH)
        # Rest decks every 11 blocks
        if y in (20, 31, 42, 52):
            for dx in range(-2, 3):
                for dz in range(-2, 3):
                    if math.hypot(dx, dz) < inner_r - 0.1 and not (dx == 0 and dz <= 0):
                        b.set(CX + dx, y, CZ + dz, IRON_TRAPDOOR_TOP)
            b.set(CX, y + 1, CZ + int(math.floor(inner_r - 0.4)), END_ROD_UP)

    # 4. Sleek modern steel entrance portico facing +Z (front)
    door_z = CZ + 4
    # Concrete stairs leading up from apron (z=38 -> z=36)
    for dx in (-1, 0, 1):
        b.set(CX + dx, base_y + 1, CZ + 7, stair("minecraft:polished_andesite_stairs", "north"))
        b.set(CX + dx, base_y + 1, CZ + 6, POLISHED_ANDESITE)
        b.set(CX + dx, base_y + 2, CZ + 6, stair("minecraft:polished_andesite_stairs", "north"))
        b.set(CX + dx, base_y + 2, CZ + 5, POLISHED_ANDESITE)
        # Clear entrance hallway into tower interior
        for y in range(base_y + 3, base_y + 6):
            for z in range(CZ + 2, CZ + 6):
                b.set(CX + dx, y, z, AIR)

    # Dark steel portal frame & recessed glass-and-steel doorway
    for y in range(base_y + 3, base_y + 6):
        b.set(CX - 2, y, door_z, POLISHED_DEEPSLATE)
        b.set(CX + 2, y, door_z, POLISHED_DEEPSLATE)
        b.set(CX - 1, y, door_z, LIGHT_GRAY_CONCRETE)
        b.set(CX + 1, y, door_z, LIGHT_GRAY_CONCRETE)
    # Iron door in center
    b.set(CX, base_y + 3, door_z, BlockState("minecraft:iron_door", facing="south", half="lower", hinge="left", open="false"))
    b.set(CX, base_y + 4, door_z, BlockState("minecraft:iron_door", facing="south", half="upper", hinge="left", open="false"))
    b.set(CX, base_y + 5, door_z, TINTED_GLASS)

    # Cantilevered flat modern awning canopy over entrance
    for dx in range(-2, 3):
        b.set(CX + dx, base_y + 6, door_z, POLISHED_DEEPSLATE)
        b.set(CX + dx, base_y + 6, door_z + 1, POLISHED_DEEPSLATE_SLAB_TOP)
        b.set(CX + dx, base_y + 6, door_z + 2, POLISHED_DEEPSLATE_SLAB_TOP)
    # Recessed LED soffit light under canopy
    b.set(CX, base_y + 6, door_z + 1, SEA_LANTERN)
    # Sleek handrails along stairs
    for side in (-2, 2):
        b.set(CX + side, base_y + 3, CZ + 5, IRON_BARS)
        b.set(CX + side, base_y + 2, CZ + 6, IRON_BARS)
        b.set(CX + side, base_y + 2, CZ + 7, POLISHED_DEEPSLATE_WALL)


def build_nacelle_and_hub(b: Builder) -> None:
    """Build the streamlined sculpted nacelle, rooftop gear, beacon, and ogive nose cone."""
    # Nacelle extends along Z from z = 20 (rear) to z = 36 (front), centered at (CX, HUB_Y)
    # Cross-section is a sleek rounded-rectangle capsule (superellipse) with tapered rear & nose transition
    z_rear = CZ - 10  # 20
    z_front = CZ + 6  # 36

    for z in range(z_rear, z_front + 1):
        # Smooth profile envelope along Z
        if z < z_rear + 3:
            # Tapered rear housing
            t = (z - z_rear) / 3.0
            rx = 2.4 + 0.85 * math.sqrt(max(0.0, t))
            ry_top = 2.1 + 1.05 * math.sqrt(max(0.0, t))
            ry_bot = 1.9 + 0.75 * math.sqrt(max(0.0, t))
        elif z > z_front - 3:
            # Smooth transition collar toward spinner
            t = (z_front - z) / 3.0
            rx = 2.65 + 0.6 * math.sqrt(max(0.0, t))
            ry_top = 2.65 + 0.5 * math.sqrt(max(0.0, t))
            ry_bot = 2.55 + 0.1 * math.sqrt(max(0.0, t))
        else:
            rx = 3.25
            ry_top = 3.15
            ry_bot = 2.65

        for dx in range(-4, 5):
            for dy in range(-4, 5):
                ry = ry_top if dy >= 0 else ry_bot
                # Superellipse (n = 2.6) gives crisp modern beveled-box nacelle look!
                val = (abs(dx) / rx) ** 2.6 + (abs(dy) / ry) ** 2.6
                if val <= 1.0:
                    x = CX + dx
                    y = HUB_Y + dy
                    is_shell = val >= 0.52 or z in (z_rear, z_front)
                    if not is_shell:
                        # Hollow mechanical interior
                        b.set(x, y, z, AIR)
                        continue

                    # Choose architectural detailing on shell
                    if z == z_front:
                        # Dark mechanical pitch/spinner gap ring
                        blk = POLISHED_DEEPSLATE
                    elif z == z_rear and abs(dx) <= 1 and -1 <= dy <= 1:
                        # Rear heat exchanger radiator grille
                        blk = DEEPSLATE_TILES if (dx + dy) % 2 == 0 else GRAY_CONCRETE
                    elif dy == 0 and abs(dx) >= 3 and (z_rear + 3 <= z <= z_front - 4):
                        # Sleek horizontal cooling intake accent stripe along sides
                        blk = LIGHT_GRAY_CONCRETE if z % 2 == 0 else GRAY_CONCRETE
                    elif dy == -2 and abs(dx) <= 1 and abs(z - CZ) <= 2:
                        # Connection into yaw ring
                        blk = AIR
                    elif dy >= 3 and abs(dx) <= 1 and (CZ - 5 <= z <= CZ - 2):
                        # Recessed roof skylight / maintenance hatch
                        blk = LIGHT_BLUE_GLASS
                    elif dy >= 3:
                        blk = SMOOTH_QUARTZ
                    else:
                        blk = WHITE_CONCRETE
                    b.set(x, y, z, blk)

    # Interior drivetrain inside nacelle (main shaft, gearbox, copper generator)
    for z in range(CZ - 6, CZ + 6):
        b.set(CX, HUB_Y, z, IRON_BLOCK)
    for dx in (-1, 0, 1):
        for dy in (-1, 0, 1):
            for z in range(CZ - 6, CZ - 2):
                if dx == 0 or dy == 0:
                    b.set(CX + dx, HUB_Y + dy, z, WAXED_COPPER)
            for z in range(CZ - 1, CZ + 2):
                b.set(CX + dx, HUB_Y + dy, z, GRAY_CONCRETE)

    # Smooth rooftop aerodynamic fairing & safety railings
    roof_y = HUB_Y + 4
    for z in range(z_rear + 2, z_front - 3):
        b.set(CX - 2, roof_y, z, IRON_BARS)
        b.set(CX + 2, roof_y, z, IRON_BARS)
    for dx in (-1, 0, 1):
        b.set(CX + dx, roof_y, z_rear + 2, IRON_BARS)

    # Aviation obstruction beacon (glowing red light on mast) + anemometer & wind vane
    # Beacon mast centered toward rear
    b.set(CX, roof_y, z_rear + 4, POLISHED_DEEPSLATE)
    b.set(CX, roof_y + 1, z_rear + 4, IRON_BARS)
    b.set(CX, roof_y + 2, z_rear + 4, GLOWSTONE)
    # Surround beacon with red stained glass cap / panes for crisp red glow
    b.set(CX, roof_y + 3, z_rear + 4, RED_STAINED_GLASS)
    b.set(CX - 1, roof_y + 2, z_rear + 4, RED_STAINED_GLASS)
    b.set(CX + 1, roof_y + 2, z_rear + 4, RED_STAINED_GLASS)
    b.set(CX, roof_y + 2, z_rear + 3, RED_STAINED_GLASS)
    b.set(CX, roof_y + 2, z_rear + 5, RED_STAINED_GLASS)

    # Twin meteorological anemometer / ultrasonic wind sensors at rear corners
    for side in (-2, 2):
        b.set(CX + side, roof_y + 1, z_rear + 2, END_ROD_UP)
        b.set(CX + side, roof_y + 2, z_rear + 2, LIGHTNING_ROD_UP)

    # Streamlined bullet / ogive Spinner (Nose Cone) extending forward along +Z (z = 36 .. 43)
    spinner_z0 = z_front  # 36
    spinner_len = 7.2
    for z in range(spinner_z0 + 1, spinner_z0 + 9):
        t = (z - spinner_z0) / spinner_len
        if t > 1.0:
            continue
        # Smooth aerodynamic bullet curve
        rad = 2.65 * math.sqrt(max(0.0, 1.0 - (t ** 1.75)))
        if rad < 0.45:
            continue
        r_int = int(math.ceil(rad))
        for dx in range(-r_int, r_int + 1):
            for dy in range(-r_int, r_int + 1):
                d = math.hypot(dx, dy)
                if d <= rad:
                    blk = SMOOTH_QUARTZ if t > 0.72 else WHITE_CONCRETE
                    # Crisp mechanical seam ring at z = spinner_z0 + 1
                    if z == spinner_z0 + 1 and d >= rad - 0.8:
                        blk = LIGHT_GRAY_CONCRETE
                    b.set(CX + dx, HUB_Y + dy, z, blk)


def blade_chord_and_thickness(r: float) -> tuple[float, float, float, float]:
    """Return (chord_width, half_thickness, twist_rad, sweep_u) for span radius r in [1.8, BLADE_LEN]."""
    if r < 4.5:
        # Circular root transitioning into airfoil shoulder
        t = smoothstep(1.8, 4.5, r)
        chord = 2.4 + 1.6 * t
        half_thick = 1.25 - 0.15 * t
        twist = math.radians(28.0)
        sweep = 0.0
        return chord, half_thick, twist, sweep

    # Spanwise normalized parameter s in [0, 1]
    s = max(0.0, min(1.0, (r - 4.5) / (BLADE_LEN - 4.5)))
    # Classic modern blade planform: swells to shoulder around s=0.14, then graceful taper to tip
    if s < 0.15:
        shoulder = smoothstep(0.0, 0.15, s)
        chord = 4.0 + 0.55 * shoulder
    else:
        taper = (s - 0.15) / 0.85
        chord = 4.55 * ((1.0 - taper) ** 0.72) + 0.95 * taper
        if s > 0.94:
            # Rounded swept winglet tip
            tip_t = (s - 0.94) / 0.06
            chord *= math.sqrt(max(0.05, 1.0 - tip_t * tip_t))

    # Thickness stays >= 0.62 half-thickness so voxel blade is always crisp & gap-free
    half_thick = 1.15 * (1.0 - 0.45 * (s ** 0.8))
    twist = math.radians(28.0 * (1.0 - s) + 5.0 * s)
    # Subtle backward aerodynamic tip sweep for sleek modern elegance
    sweep = -1.6 * (s ** 2.6)
    return chord, half_thick, twist, sweep


def build_blades(b: Builder) -> None:
    """Voxel-sculpt 3 aerodynamic pitched airfoil blades with red aviation tip markings."""
    # Dynamic asymmetric modern pose (degrees clockwise from vertical +Y)
    angles_deg = [18.0, 138.0, 258.0]

    # Bounding box around rotor plane
    z_min = int(ROTOR_Z) - 4
    z_max = int(ROTOR_Z) + 6

    blade_voxels: list[tuple[int, int, int, BlockState]] = []

    for deg in angles_deg:
        phi = math.radians(deg)
        # Span unit vector in XY plane
        sx = math.sin(phi)
        sy = math.cos(phi)
        # Chord unit vector (perpendicular in XY plane, leading edge toward +u)
        ux = math.cos(phi)
        uy = -math.sin(phi)

        # Scan bounding box around this blade
        for r_step in range(0, 1):
            pass

        # Compute tight XY bounding box for this blade
        end_x = CX + sx * (BLADE_LEN + 2.0)
        end_y = HUB_Y + sy * (BLADE_LEN + 2.0)
        x0 = max(1, int(math.floor(min(CX, end_x) - 6)))
        x1 = min(b.w - 2, int(math.ceil(max(CX, end_x) + 6)))
        y0 = max(PLATEAU_Y + 4, int(math.floor(min(HUB_Y, end_y) - 6)))
        y1 = min(b.h - 2, int(math.ceil(max(HUB_Y, end_y) + 6)))

        for x in range(x0, x1 + 1):
            dx = x - CX
            for y in range(y0, y1 + 1):
                dy = y - HUB_Y
                # Project onto blade span (r) and in-plane chord (u)
                r = dx * sx + dy * sy
                if r < 1.5 or r > BLADE_LEN + 0.5:
                    continue
                u = dx * ux + dy * uy
                chord, half_thick, twist, sweep = blade_chord_and_thickness(r)
                if abs(u) > chord + 2.5:
                    continue

                # Forward pre-cone tilt (3.2 degrees) for realistic tower clearance
                cone_z = ROTOR_Z + 0.056 * r

                for z in range(z_min, z_max + 1):
                    w = z - cone_z

                    if r < 4.2:
                        # Circular root shaft + pitch bearing flange
                        rad = 1.35 if r < 3.0 else 1.25
                        if u * u + w * w <= rad * rad:
                            blk = LIGHT_GRAY_CONCRETE if r < 2.8 else WHITE_CONCRETE
                            blade_voxels.append((x, y, z, blk))
                        continue

                    # Rotate (u - sweep, w) by local pitch twist into airfoil frame (cu, cw)
                    u_rel = u - sweep
                    ct = math.cos(twist)
                    st = math.sin(twist)
                    cu = u_rel * ct + w * st
                    cw = -u_rel * st + w * ct

                    # Asymmetric teardrop / NACA-like airfoil profile:
                    # Leading edge at cu = +0.34 * chord, trailing edge at cu = -0.66 * chord
                    le = 0.34 * chord
                    te = -0.66 * chord
                    if cu > le or cu < te:
                        continue
                    # Normalized position xi from 0 (leading edge) to 1 (trailing edge)
                    xi = (le - cu) / max(0.2, chord)
                    # Classic airfoil half-thickness distribution (thickest near xi=0.28, sharp trailing edge)
                    profile = 1.95 * (math.sqrt(max(0.0, xi)) * (1.0 - 0.72 * xi) * (1.0 - 0.18 * xi * xi))
                    # Enforce minimum local thickness near trailing edge to prevent voxel gaps
                    local_ht = max(0.56, half_thick * min(1.05, profile))

                    if abs(cw) <= local_ht:
                        # Aviation warning tip stripes near outer 5.5 blocks
                        if (BLADE_LEN - 5.8 <= r <= BLADE_LEN - 3.3) or (r >= BLADE_LEN - 1.9):
                            blk = RED_CONCRETE
                        elif xi > 0.72:
                            # Crisp smooth_quartz trailing edge subtle shading
                            blk = SMOOTH_QUARTZ
                        else:
                            blk = WHITE_CONCRETE
                        blade_voxels.append((x, y, z, blk))

    for x, y, z, blk in blade_voxels:
        b.set(x, y, z, blk)


def build_control_pavilion(b: Builder) -> None:
    """Modern glass-and-concrete control kiosk with rooftop solar panels and cable trench."""
    y0 = PLATEAU_Y
    # Footprint: x in 17..26, z in 26..35 (10x10 clean architectural cube)
    x0, x1 = 17, 26
    z0, z1 = 26, 35

    # Concrete plinth
    b.fill(x0, y0, z0, x1, y0, z1, SMOOTH_STONE)
    b.fill(x0 + 1, y0, z0 + 1, x1 - 1, y0, z1 - 1, POLISHED_ANDESITE)

    # Clear interior
    b.fill(x0 + 1, y0 + 1, z0 + 1, x1 - 1, y0 + 4, z1 - 1, AIR)

    # Architectural corner piers & structural frame
    for px in (x0, x1):
        for pz in (z0, z1):
            b.fill(px, y0 + 1, pz, px, y0 + 4, pz, POLISHED_DEEPSLATE)

    # Clean white concrete back/west walls + panoramic tinted glass front/east walls
    for y in range(y0 + 1, y0 + 5):
        for x in range(x0 + 1, x1):
            # North wall (solid modern concrete with clerestory glass strip)
            b.set(x, y, z0, TINTED_GLASS if y == y0 + 3 else WHITE_CONCRETE)
            # South wall (glass storefront + entrance door on right side)
            if x in (x1 - 3, x1 - 2) and y <= y0 + 2:
                b.set(x, y, z1, AIR)
            elif y == y0 + 4:
                b.set(x, y, z1, POLISHED_DEEPSLATE)
            else:
                b.set(x, y, z1, LIGHT_BLUE_GLASS if y == y0 + 2 else TINTED_GLASS)

        for z in range(z0 + 1, z1):
            # West wall (solid white concrete with vertical narrow window)
            if z in (z0 + 4, z0 + 5) and y in (y0 + 2, y0 + 3):
                b.set(x0, y, z, TINTED_GLASS)
            else:
                b.set(x0, y, z, WHITE_CONCRETE)
            # East wall (facing turbine: panoramic window looking at the tower!)
            if y == y0 + 4:
                b.set(x1, y, z, POLISHED_DEEPSLATE)
            elif y == y0 + 1:
                b.set(x1, y, z, LIGHT_GRAY_CONCRETE)
            else:
                b.set(x1, y, z, LIGHT_BLUE_GLASS)

    # Entrance iron door on south face
    b.set(x1 - 2, y0 + 1, z1, BlockState("minecraft:iron_door", facing="south", half="lower", hinge="right", open="false"))
    b.set(x1 - 2, y0 + 2, z1, BlockState("minecraft:iron_door", facing="south", half="upper", hinge="right", open="false"))

    # Cantilevered flat modern roof overhanging by 1 block on all sides
    b.fill(x0 - 1, y0 + 5, z0 - 1, x1 + 1, y0 + 5, z1 + 1, SMOOTH_QUARTZ_SLAB)
    b.fill(x0, y0 + 5, z0, x1, y0 + 5, z1, WHITE_CONCRETE)
    # Recessed interior ceiling light panels
    b.set(x0 + 3, y0 + 5, z0 + 3, SEA_LANTERN)
    b.set(x1 - 3, y0 + 5, z0 + 3, SEA_LANTERN)
    b.set(x0 + 3, y0 + 5, z1 - 3, SEA_LANTERN)
    b.set(x1 - 3, y0 + 5, z1 - 3, SEA_LANTERN)

    # Rooftop photovoltaic solar panel array (inverted daylight detectors!)
    for x in range(x0 + 1, x1):
        for z in (z0 + 2, z0 + 3, z0 + 5, z0 + 6):
            b.set(x, y0 + 6, z, SOLAR_PANEL)
    # Thin rooftop parapet edge on north & west
    for x in range(x0, x1 + 1):
        b.set(x, y0 + 6, z0, POLISHED_DEEPSLATE_SLAB)
    for z in range(z0, z1 + 1):
        b.set(x0, y0 + 6, z, POLISHED_DEEPSLATE_SLAB)

    # Interior SCADA control console & telemetry screens
    for x in range(x0 + 2, x1 - 2):
        b.set(x, y0 + 1, z0 + 2, POLISHED_DEEPSLATE)
        b.set(x, y0 + 2, z0 + 1, CYAN_CONCRETE if x % 2 == 0 else BLACK_CONCRETE)
        b.set(x, y0 + 3, z0 + 1, SEA_LANTERN if x == x0 + 4 else BLACK_CONCRETE)
        b.set(x, y0 + 2, z0 + 2, HEAVY_PLATE)

    # Recessed power cable trench connecting pavilion (x=27) to turbine foundation (x=31)
    for x in range(x1 + 1, CX - 5):
        b.set(x, y0 - 1, CZ, WAXED_COPPER)
        b.set(x, y0, CZ, IRON_TRAPDOOR_TOP)
        b.set(x, y0, CZ - 1, SMOOTH_STONE)
        b.set(x, y0, CZ + 1, SMOOTH_STONE)


def build_transformer_substation(b: Builder) -> None:
    """Compact step-up transformer yard on the east side of the plateau."""
    y0 = PLATEAU_Y
    x0, x1 = 48, 56
    z0, z1 = 26, 34

    # Gravel & concrete equipment pad
    b.fill(x0, y0, z0, x1, y0, z1, GRAVEL)
    b.fill(x0 + 2, y0, z0 + 2, x1 - 2, y0, z1 - 2, SMOOTH_STONE)

    # Perimeter security fence with gate facing south
    for x in range(x0, x1 + 1):
        for z in (z0, z1):
            if z == z1 and x in (x0 + 3, x0 + 4):
                continue
            is_corner = x in (x0, x1)
            b.set(x, y0 + 1, z, POLISHED_DEEPSLATE_WALL if is_corner else IRON_BARS)
            b.set(x, y0 + 2, z, POLISHED_DEEPSLATE_WALL if is_corner else IRON_BARS)
    for z in range(z0 + 1, z1):
        for x in (x0, x1):
            b.set(x, y0 + 1, z, IRON_BARS)
            b.set(x, y0 + 2, z, IRON_BARS)

    # Main high-voltage transformer unit (center)
    tx, tz = x0 + 4, z0 + 4
    b.fill(tx - 1, y0 + 1, tz - 1, tx + 1, y0 + 3, tz + 1, GRAY_CONCRETE)
    # Cooling radiator fins on east & west sides
    for dz in (-1, 0, 1):
        b.set(tx - 2, y0 + 1, tz + dz, IRON_BARS)
        b.set(tx - 2, y0 + 2, tz + dz, IRON_BARS)
        b.set(tx + 2, y0 + 1, tz + dz, IRON_BARS)
        b.set(tx + 2, y0 + 2, tz + dz, IRON_BARS)
    # Copper winding cores visible on front/back
    b.set(tx, y0 + 2, tz + 1, WAXED_COPPER)
    b.set(tx, y0 + 2, tz - 1, WAXED_OXIDIZED_COPPER)
    # High-voltage ceramic bushings & lightning arrestors on top
    for dx in (-1, 0, 1):
        b.set(tx + dx, y0 + 4, tz, END_ROD_UP)
        b.set(tx + dx, y0 + 5, tz, LIGHTNING_ROD_UP)

    # Conduit trench connecting transformer pad to turbine base
    for x in range(CX + 6, x0):
        b.set(x, y0 - 1, CZ, WAXED_COPPER)
        b.set(x, y0, CZ, IRON_TRAPDOOR_TOP)
        b.set(x, y0, CZ - 1, SMOOTH_STONE)
        b.set(x, y0, CZ + 1, SMOOTH_STONE)


def build_road_details_and_landscaping(b: Builder) -> None:
    """Add modern bollard lights, architectural signage, custom trees, boulders, and meadow flora."""
    # 1. Modern illuminated bollards along curving service road
    for z in range(44, 62, 5):
        rcx = road_center_x(z)
        for side in (-1, 1):
            bx = int(round(rcx + side * 3.3))
            if not (2 <= bx < b.w - 2 and 2 <= z < b.l - 2):
                continue
            ty = b.heightmap[bx][z]
            if ty > 0:
                b.set(bx, ty + 1, z, POLISHED_DEEPSLATE_WALL)
                b.set(bx, ty + 2, z, LANTERN)

    # Apron corner bollards
    for bx, bz in ((28, 44), (48, 44), (29, 38), (47, 38)):
        ty = b.heightmap[bx][bz]
        if ty > 0:
            b.set(bx, ty + 1, bz, POLISHED_DEEPSLATE_WALL)
            b.set(bx, ty + 2, bz, LANTERN)

    # 2. Modern visitor info monolith / wind output display totem by apron
    ix, iz = 29, 41
    ty = b.heightmap[ix][iz]
    if ty > 0:
        b.set(ix, ty + 1, iz, POLISHED_DEEPSLATE)
        b.set(ix, ty + 2, iz, POLISHED_DEEPSLATE)
        b.set(ix, ty + 3, iz, POLISHED_DEEPSLATE)
        b.set(ix + 1, ty + 1, iz, POLISHED_DEEPSLATE)
        b.set(ix + 1, ty + 2, iz, CYAN_CONCRETE)
        b.set(ix + 1, ty + 3, iz, SEA_LANTERN)
        b.set(ix, ty + 4, iz, POLISHED_DEEPSLATE_SLAB)
        b.set(ix + 1, ty + 4, iz, POLISHED_DEEPSLATE_SLAB)

    # 3. Sculpted modern birch & oak trees framing the outer hillside corners
    trees = [
        (10, 14, 7, True),   # Back-left birch
        (14, 46, 6, False),  # Front-left oak
        (64, 15, 7, False),  # Back-right oak
        (63, 44, 6, True),   # Front-right birch
        (55, 11, 6, True),   # Back-right secondary birch
    ]
    for tx, tz, height, is_birch in trees:
        ty = b.heightmap[tx][tz]
        if ty < 2:
            continue
        log_blk = BIRCH_LOG if is_birch else OAK_LOG
        leaf_blk = BIRCH_LEAVES if is_birch else OAK_LEAVES
        # Trunk
        for dy in range(1, height + 1):
            b.set(tx, ty + dy, tz, log_blk)
        # Organic rounded canopy
        cy = ty + height
        for dx in range(-3, 4):
            for dy in range(-2, 3):
                for dz in range(-3, 4):
                    dist = math.sqrt((dx / 2.4) ** 2 + (dy / 2.0) ** 2 + (dz / 2.4) ** 2)
                    jitter = (hash2d(tx + dx * 3, tz + dz * 5, dy + 20) - 0.5) * 0.25
                    if dist + jitter <= 1.0:
                        if b.get(tx + dx, cy + dy, tz + dz) == AIR:
                            b.set(tx + dx, cy + dy, tz + dz, leaf_blk)

    # 4. Natural mossy boulder outcrops on hillside slopes
    boulders = [(15, 22, 1.8), (60, 26, 2.0), (50, 52, 1.9), (26, 12, 1.7)]
    for bx, bz, rad in boulders:
        ty = b.heightmap[bx][bz]
        if ty < 2:
            continue
        ri = int(math.ceil(rad))
        for dx in range(-ri, ri + 1):
            for dy in range(-1, ri + 1):
                for dz in range(-ri, ri + 1):
                    d = math.sqrt((dx / rad) ** 2 + (dy / (rad * 0.75)) ** 2 + (dz / rad) ** 2)
                    if d <= 1.0:
                        r = hash2d(bx + dx, bz + dz, dy + 40)
                        blk = ANDESITE if r < 0.5 else (STONE if r < 0.85 else COBBLESTONE)
                        b.set(bx + dx, ty + dy, bz + dz, blk)
                        if dy >= 1 and r > 0.65 and b.get(bx + dx, ty + dy + 1, bz + dz) == AIR:
                            b.set(bx + dx, ty + dy + 1, bz + dz, MOSS_CARPET)

    # 5. Meadow wildflowers, ferns, tall grass, and moss carpets
    for x in range(2, b.w - 2):
        for z in range(2, b.l - 2):
            ty = b.heightmap[x][z]
            if ty < 2:
                continue
            ground = b.get(x, ty, z)
            if ground not in (GRASS_BLOCK, MOSS_BLOCK):
                continue
            if b.get(x, ty + 1, z) != AIR:
                continue
            # Keep immediate architectural apron clean
            if math.hypot(x - CX, z - CZ) < 8.5:
                continue
            if 15 <= x <= 28 and 24 <= z <= 37:
                continue
            if 46 <= x <= 58 and 24 <= z <= 36:
                continue
            on_road, on_curb = is_road(x, z)
            if on_road or on_curb:
                continue

            r = hash2d(x, z, 99)
            if r < 0.045:
                f_idx = int(hash2d(x, z, 101) * len(FLOWERS)) % len(FLOWERS)
                b.set(x, ty + 1, z, FLOWERS[f_idx])
            elif r < 0.095:
                b.set(x, ty + 1, z, FERN)
            elif r < 0.135 and b.get(x, ty + 2, z) == AIR:
                b.set(x, ty + 1, z, TALL_GRASS_LOWER)
                b.set(x, ty + 2, z, TALL_GRASS_UPPER)
            elif r < 0.165 and ground == MOSS_BLOCK:
                b.set(x, ty + 1, z, MOSS_CARPET)


def prune_floating_structure(b: Builder) -> int:
    """Remove any accidentally disconnected floating non-air blocks above terrain."""
    visited = set()
    queue: deque[tuple[int, int, int]] = deque()

    # Seed BFS from all solid blocks on y = 0..2
    for x in range(b.w):
        for z in range(b.l):
            for y in range(3):
                if b.get(x, y, z) != AIR:
                    visited.add((x, y, z))
                    queue.append((x, y, z))

    dirs = ((1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0), (0, 0, 1), (0, 0, -1))
    while queue:
        x, y, z = queue.popleft()
        for dx, dy, dz in dirs:
            nx, ny, nz = x + dx, y + dy, z + dz
            if (nx, ny, nz) not in visited and b.in_bounds(nx, ny, nz):
                if b.get(nx, ny, nz) != AIR:
                    visited.add((nx, ny, nz))
                    queue.append((nx, ny, nz))

    removed = 0
    for x in range(b.w):
        for y in range(b.h):
            for z in range(b.l):
                if b.get(x, y, z) != AIR and (x, y, z) not in visited:
                    b.set(x, y, z, AIR)
                    removed += 1
    return removed


def main() -> None:
    b = Builder(W, H, L)
    build_terrain(b)
    build_foundation_and_tower(b)
    build_nacelle_and_hub(b)
    build_blades(b)
    build_control_pavilion(b)
    build_transformer_substation(b)
    build_road_details_and_landscaping(b)
    removed = prune_floating_structure(b)

    schem = Schematic(
        name="Modern Windmill",
        author="Antigravity",
        description="Modern aerodynamic wind turbine with landscaped hillside, control pavilion, and transformer substation.",
        regions={"ModernWindmill": b.reg},
    )
    schem.save(str(OUT_FILE))

    # Print quick stats
    non_air = 0
    for x in range(W):
        for y in range(H):
            for z in range(L):
                if b.get(x, y, z) != AIR:
                    non_air += 1
    print(f"Saved {OUT_FILE} ({W}x{H}x{L}), non-air blocks: {non_air}, pruned floating: {removed}")


if __name__ == "__main__":
    main()
