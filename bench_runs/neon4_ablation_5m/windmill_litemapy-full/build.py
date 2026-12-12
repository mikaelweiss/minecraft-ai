import math
import random
from litemapy import Schematic, Region, BlockState

W, H, L = 47, 70, 47
CX, CZ = 23, 22
HUB_Y = 44
HUB_Z = 29

# Reusable BlockStates
AIR = BlockState("minecraft:air")
DIRT = BlockState("minecraft:dirt")
GRASS_BLOCK = BlockState("minecraft:grass_block", snowy="false")
MOSS_BLOCK = BlockState("minecraft:moss_block")
MOSS_CARPET = BlockState("minecraft:moss_carpet")
STONE = BlockState("minecraft:stone")
COBBLESTONE = BlockState("minecraft:cobblestone")
ANDESITE = BlockState("minecraft:andesite")
POLISHED_ANDESITE = BlockState("minecraft:polished_andesite")
POLISHED_ANDESITE_SLAB = BlockState("minecraft:polished_andesite_slab", type="bottom")
SMOOTH_STONE = BlockState("minecraft:smooth_stone")
SMOOTH_STONE_SLAB = BlockState("minecraft:smooth_stone_slab", type="bottom")
SMOOTH_STONE_SLAB_TOP = BlockState("minecraft:smooth_stone_slab", type="top")
GRAVEL = BlockState("minecraft:gravel")

WHITE_CONCRETE = BlockState("minecraft:white_concrete")
LIGHT_GRAY_CONCRETE = BlockState("minecraft:light_gray_concrete")
GRAY_CONCRETE = BlockState("minecraft:gray_concrete")
BLACK_CONCRETE = BlockState("minecraft:black_concrete")
RED_CONCRETE = BlockState("minecraft:red_concrete")
YELLOW_CONCRETE = BlockState("minecraft:yellow_concrete")
CYAN_CONCRETE = BlockState("minecraft:cyan_concrete")
LIGHT_BLUE_CONCRETE = BlockState("minecraft:light_blue_concrete")

SMOOTH_QUARTZ = BlockState("minecraft:smooth_quartz")
SMOOTH_QUARTZ_SLAB = BlockState("minecraft:smooth_quartz_slab", type="bottom")
SMOOTH_QUARTZ_SLAB_TOP = BlockState("minecraft:smooth_quartz_slab", type="top")
POLISHED_DIORITE = BlockState("minecraft:polished_diorite")

POLISHED_DEEPSLATE = BlockState("minecraft:polished_deepslate")
POLISHED_DEEPSLATE_SLAB = BlockState("minecraft:polished_deepslate_slab", type="bottom")
POLISHED_DEEPSLATE_SLAB_TOP = BlockState("minecraft:polished_deepslate_slab", type="top")
DEEPSLATE_TILES = BlockState("minecraft:deepslate_tiles")
DEEPSLATE_TILE_SLAB = BlockState("minecraft:deepslate_tile_slab", type="bottom")
DEEPSLATE_BRICK_WALL = BlockState("minecraft:deepslate_brick_wall")

SPRUCE_PLANKS = BlockState("minecraft:spruce_planks")
STRIPPED_SPRUCE_LOG_X = BlockState("minecraft:stripped_spruce_log", axis="x")
BIRCH_LOG = BlockState("minecraft:birch_log", axis="y")
BIRCH_LEAVES = BlockState("minecraft:birch_leaves", persistent="true")
SPRUCE_LOG = BlockState("minecraft:spruce_log", axis="y")
SPRUCE_LEAVES = BlockState("minecraft:spruce_leaves", persistent="true")
FLOWERING_AZALEA = BlockState("minecraft:flowering_azalea")
AZALEA = BlockState("minecraft:azalea")

CYAN_GLASS = BlockState("minecraft:cyan_stained_glass")
LIGHT_BLUE_GLASS = BlockState("minecraft:light_blue_stained_glass")
LIGHT_GRAY_GLASS_PANE = BlockState("minecraft:light_gray_stained_glass_pane")
BLACK_GLASS = BlockState("minecraft:black_stained_glass")
RED_GLASS = BlockState("minecraft:red_stained_glass")
BLUE_GLASS = BlockState("minecraft:blue_stained_glass")

IRON_BLOCK = BlockState("minecraft:iron_block")
IRON_BARS = BlockState("minecraft:iron_bars")
IRON_TRAPDOOR_BOT = BlockState("minecraft:iron_trapdoor", facing="north", half="bottom", open="false")
IRON_TRAPDOOR_TOP = BlockState("minecraft:iron_trapdoor", facing="north", half="top", open="false")
COPPER_BLOCK = BlockState("minecraft:waxed_copper_block")
LIGHTNING_ROD_UP = BlockState("minecraft:lightning_rod", facing="up")
ANVIL = BlockState("minecraft:anvil", facing="east")
OBSERVER_N = BlockState("minecraft:observer", facing="north")

SEA_LANTERN = BlockState("minecraft:sea_lantern")
REDSTONE_BLOCK = BlockState("minecraft:redstone_block")
REDSTONE_LAMP_LIT = BlockState("minecraft:redstone_lamp", lit="true")
DAYLIGHT_DETECTOR = BlockState("minecraft:daylight_detector", inverted="true")

SHORT_GRASS = BlockState("minecraft:short_grass")
FERN = BlockState("minecraft:fern")
OXEYE_DAISY = BlockState("minecraft:oxeye_daisy")
CORNFLOWER = BlockState("minecraft:cornflower")
POPPY = BlockState("minecraft:poppy")
AZURE_BLUET = BlockState("minecraft:azure_bluet")
WHITE_TULIP = BlockState("minecraft:white_tulip")


def in_bounds(x: int, y: int, z: int) -> bool:
    return 0 <= x < W and 0 <= y < H and 0 <= z < L


def set_b(reg: Region, x: int, y: int, z: int, block: BlockState):
    if in_bounds(x, y, z):
        reg[x, y, z] = block


def get_b(reg: Region, x: int, y: int, z: int) -> BlockState:
    if in_bounds(x, y, z):
        return reg[x, y, z]
    return AIR


def fill_box(reg: Region, x0: int, y0: int, z0: int, x1: int, y1: int, z1: int, block: BlockState):
    for x in range(min(x0, x1), max(x0, x1) + 1):
        for y in range(min(y0, y1), max(y0, y1) + 1):
            for z in range(min(z0, z1), max(z0, z1) + 1):
                set_b(reg, x, y, z, block)


def build_terrain_and_site(reg: Region):
    rng = random.Random(42)

    # 1. Sculpted organic hillside/meadow base (y=0..3) with solid stone/dirt foundation
    for x in range(W):
        for z in range(L):
            dx = (x - CX) / 22.5
            dz = (z - (CZ + 1)) / 22.5
            dist = math.sqrt(dx * dx + dz * dz)

            angle = math.atan2(dz, dx)
            edge_mod = 0.06 * math.sin(angle * 3 + 0.5) + 0.04 * math.cos(angle * 5 - 0.8)
            if dist > 1.02 + edge_mod:
                continue

            if dist < 0.72:
                top_y = 3
            elif dist < 0.86:
                top_y = 2
            else:
                top_y = 1

            knoll1 = math.exp(-((x - 39) ** 2 + (z - 9) ** 2) / 18.0)
            knoll2 = math.exp(-((x - 7) ** 2 + (z - 36) ** 2) / 20.0)
            if top_y >= 2 and (knoll1 > 0.45 or knoll2 > 0.45):
                top_y = 3

            for y in range(0, top_y):
                set_b(reg, x, y, z, STONE if y == 0 else DIRT)

            r_val = rng.random()
            if top_y == 1 and dist > 0.94:
                set_b(reg, x, top_y, z, STONE if r_val < 0.35 else (ANDESITE if r_val < 0.6 else GRASS_BLOCK))
            else:
                set_b(reg, x, top_y, z, MOSS_BLOCK if r_val < 0.22 else GRASS_BLOCK)

    # 2. Modern curved gravel/stone service driveway from south edge (+Z) to the turbine plaza
    for z in range(28, 45):
        center_x = CX + int(round(3.2 * math.sin((z - 28) / 6.5)))
        half_w = 2 if z > 34 else 3
        for x in range(center_x - half_w - 1, center_x + half_w + 2):
            if not in_bounds(x, 3, z):
                continue
            base_top = 3 if z <= 39 else (2 if z <= 42 else 1)
            for y in range(0, base_top):
                set_b(reg, x, y, z, STONE if y == 0 else DIRT)
            if abs(x - center_x) == half_w + 1:
                set_b(reg, x, base_top, z, POLISHED_ANDESITE)
            else:
                rv = rng.random()
                paver = GRAVEL if rv < 0.45 else (ANDESITE if rv < 0.78 else COBBLESTONE)
                set_b(reg, x, base_top, z, paver)

    # 3. Architectural concrete plaza & raised circular reinforced turbine plinth
    for x in range(11, 36):
        for z in range(8, 33):
            dx = x - CX
            dz = z - CZ
            if abs(dx) + abs(dz - 1) <= 19:
                for y in range(0, 3):
                    set_b(reg, x, y, z, STONE if y == 0 else DIRT)
                if (x - 11) % 4 == 0 or (z - 8) % 4 == 0:
                    set_b(reg, x, 3, z, POLISHED_ANDESITE)
                else:
                    set_b(reg, x, 3, z, SMOOTH_STONE)

    # Raised circular concrete pedestal directly under the turbine tower (y=4, r=6.6)
    for x in range(CX - 7, CX + 8):
        for z in range(CZ - 7, CZ + 8):
            r = math.hypot(x - CX, z - CZ)
            if r <= 6.6:
                set_b(reg, x, 4, z, SMOOTH_STONE if r <= 5.7 else POLISHED_ANDESITE)
            elif r <= 7.4:
                if z >= CZ + 1 or abs(x - CX) > 5:
                    set_b(reg, x, 4, z, SMOOTH_STONE_SLAB)

    # Hazard safety strip at the front loading bay of the pedestal (z = CZ + 6)
    for x in range(CX - 2, CX + 3):
        set_b(reg, x, 4, CZ + 6, YELLOW_CONCRETE if (x % 2 == 0) else BLACK_CONCRETE)

    # Recessed high-voltage cable trench running from tower base west to transformer substation
    for x in range(11, CX - 4):
        set_b(reg, x, 2, CZ, COPPER_BLOCK)
        set_b(reg, x, 3, CZ, IRON_BARS)


def build_control_pavilion(reg: Region):
    """Ultra-modern glass, crisp white fascia, dark slate, warm timber & eco green-roof control pavilion."""
    x0, x1 = 12, 34
    z0, z1 = 9, 20
    floor_y = 4
    roof_y = 9

    # Raised plinth floor
    for x in range(x0, x1 + 1):
        for z in range(z0, z1 + 1):
            set_b(reg, x, 3, z, POLISHED_DEEPSLATE)
            if x == x0 or x == x1 or z == z0 or z == z1:
                set_b(reg, x, floor_y, z, POLISHED_DEEPSLATE)
            else:
                set_b(reg, x, floor_y, z, POLISHED_DIORITE if (x + z) % 2 == 0 else SMOOTH_QUARTZ)

    # Clear interior volume
    fill_box(reg, x0 + 1, floor_y + 1, z0 + 1, x1 - 1, roof_y - 1, z1 - 1, AIR)

    # Floor-to-ceiling glazing framed by crisp white architectural wing walls and dark mullions
    for y in range(floor_y + 1, roof_y):
        for x in range(x0, x1 + 1):
            if x in (x0, x0 + 1, x1 - 1, x1):
                set_b(reg, x, y, z0, WHITE_CONCRETE)
            elif x in (x0 + 5, x0 + 11, x1 - 5):
                set_b(reg, x, y, z0, POLISHED_DEEPSLATE)
            else:
                set_b(reg, x, y, z0, CYAN_GLASS if y == roof_y - 1 else LIGHT_BLUE_GLASS)

        for z in range(z0 + 1, z1 + 1):
            for wx in (x0, x1):
                if z in (z0 + 1, z1):
                    set_b(reg, wx, y, z, WHITE_CONCRETE)
                elif z == (z0 + z1) // 2:
                    set_b(reg, wx, y, z, POLISHED_DEEPSLATE)
                else:
                    set_b(reg, wx, y, z, LIGHT_BLUE_GLASS)

        for x in range(x0 + 1, x1):
            if abs(x - CX) <= 4:
                continue
            if x in (x0 + 4, 28, 31):
                set_b(reg, x, y, z1, POLISHED_DEEPSLATE)
            else:
                set_b(reg, x, y, z1, CYAN_GLASS if y == roof_y - 1 else LIGHT_BLUE_GLASS)

    # Modern double glass/steel entrance on East wing of South facade (x = 29..30, z = z1)
    for dx in (29, 30):
        set_b(reg, dx, floor_y + 1, z1, AIR)
        set_b(reg, dx, floor_y + 2, z1, AIR)
        set_b(reg, dx, floor_y + 3, z1, CYAN_GLASS)
        set_b(reg, dx, floor_y + 4, z1, CYAN_GLASS)
    set_b(reg, 29, floor_y + 1, z1, BlockState("minecraft:iron_door", facing="south", half="lower", hinge="left", open="false"))
    set_b(reg, 29, floor_y + 2, z1, BlockState("minecraft:iron_door", facing="south", half="upper", hinge="left", open="false"))
    set_b(reg, 30, floor_y + 1, z1, BlockState("minecraft:iron_door", facing="south", half="lower", hinge="right", open="false"))
    set_b(reg, 30, floor_y + 2, z1, BlockState("minecraft:iron_door", facing="south", half="upper", hinge="right", open="false"))
    # Access keypad buttons flanking the doors on solid deepslate mullions
    set_b(reg, 28, floor_y + 2, z1 + 1, BlockState("minecraft:stone_button", face="wall", facing="south", powered="false"))
    set_b(reg, 31, floor_y + 2, z1 + 1, BlockState("minecraft:stone_button", face="wall", facing="south", powered="false"))

    # Entry steps & glass terrace guardrail
    for dx in range(28, 32):
        set_b(reg, dx, floor_y, z1 + 1, SMOOTH_QUARTZ)
        set_b(reg, dx, floor_y, z1 + 2, SMOOTH_QUARTZ_SLAB)

    # Cantilevered flat architectural roof with crisp WHITE cantilevered fascia & warm slatted timber soffit
    for x in range(x0 - 2, x1 + 3):
        for z in range(z0 - 2, z1 + 2):
            is_outer = (x in (x0 - 2, x1 + 2) or z in (z0 - 2, z1 + 1))
            is_inner_trim = (x in (x0 - 1, x1 + 1) or z in (z0 - 1, z1))
            if is_outer:
                # Sleek overhanging white architectural fascia band
                set_b(reg, x, roof_y, z, SMOOTH_QUARTZ)
                set_b(reg, x, roof_y + 1, z, SMOOTH_QUARTZ_SLAB)
            else:
                # Warm timber soffit underside with recessed sea-lantern downlights
                if (x in (x0 + 3, x1 - 3) and z in (z0 + 3, z1 - 3)) or (z == z1 and x in (28, 31)):
                    set_b(reg, x, roof_y, z, SEA_LANTERN)
                else:
                    set_b(reg, x, roof_y, z, STRIPPED_SPRUCE_LOG_X if x % 2 == 0 else SPRUCE_PLANKS)

                # Roof deck surface at y=roof_y+1: dark ballast border + eco green sedum beds + sleek skylights
                if is_inner_trim:
                    set_b(reg, x, roof_y + 1, z, POLISHED_DEEPSLATE)
                else:
                    set_b(reg, x, roof_y + 1, z, DEEPSLATE_TILES)

    # Eco Green Roof planted sedum beds on East and West roof wings (breaks up the flat roof beautifully!)
    # West green roof bed: x=13..18, z=10..15
    for x in range(13, 19):
        for z in range(10, 16):
            set_b(reg, x, roof_y + 1, z, MOSS_BLOCK)
            if (x + z) % 4 == 0:
                set_b(reg, x, roof_y + 2, z, SHORT_GRASS)
            elif x == 14 and z == 11:
                set_b(reg, x, roof_y + 2, z, FLOWERING_AZALEA)
            elif x == 17 and z == 14:
                set_b(reg, x, roof_y + 2, z, AZALEA)
            elif (x + z) % 5 == 1:
                set_b(reg, x, roof_y + 2, z, MOSS_CARPET)

    # East green roof bed: x=28..33, z=10..14
    for x in range(28, 34):
        for z in range(10, 15):
            set_b(reg, x, roof_y + 1, z, MOSS_BLOCK)
            if (x + z) % 4 == 0:
                set_b(reg, x, roof_y + 2, z, SHORT_GRASS)
            elif x == 32 and z == 11:
                set_b(reg, x, roof_y + 2, z, FLOWERING_AZALEA)
            elif x == 29 and z == 13:
                set_b(reg, x, roof_y + 2, z, AZALEA)

    # Framed architectural skylights over interior wings
    for (sx0, sx1, sz0, sz1) in [(21, 25, 10, 13), (28, 32, 16, 18)]:
        for x in range(sx0, sx1 + 1):
            for z in range(sz0, sz1 + 1):
                set_b(reg, x, roof_y, z, LIGHT_BLUE_GLASS)
                set_b(reg, x, roof_y + 1, z, LIGHT_BLUE_GLASS)

    # Compact rooftop HVAC condenser unit on far west roof
    for x in range(13, 16):
        set_b(reg, x, roof_y + 2, 17, LIGHT_GRAY_CONCRETE)
        set_b(reg, x, roof_y + 2, 18, IRON_BARS)

    # Pavilion interior furnishing: SCADA monitoring console, chairs, lectern, briefing table, plants
    for x in range(14, 20):
        set_b(reg, x, floor_y + 1, 12, POLISHED_DEEPSLATE_SLAB_TOP)
        if x in (15, 17, 18):
            set_b(reg, x, floor_y + 2, 12, BLACK_CONCRETE)
        elif x == 16:
            set_b(reg, x, floor_y + 2, 12, SEA_LANTERN)
    for x in (15, 18):
        set_b(reg, x, floor_y + 1, 14, BlockState("minecraft:smooth_quartz_stairs", facing="north", half="bottom"))
    set_b(reg, 15, floor_y + 1, 17, BlockState("minecraft:lectern", facing="east"))
    for x in range(28, 32):
        set_b(reg, x, floor_y + 1, 13, IRON_BARS if x in (28, 31) else POLISHED_DEEPSLATE_SLAB_TOP)
    set_b(reg, 32, floor_y + 1, 11, MOSS_BLOCK)
    set_b(reg, 32, floor_y + 2, 11, FERN)
    set_b(reg, 14, floor_y + 1, 18, MOSS_BLOCK)
    set_b(reg, 14, floor_y + 2, 18, OXEYE_DAISY)
    for x in (16, 20, 26, 30):
        set_b(reg, x, floor_y, 15, SEA_LANTERN)


def tower_radius(y: int) -> float:
    """Smooth tapered tubular steel tower profile from base (y=4, r=4.55) to yaw ring (y=40, r=2.35)."""
    t = max(0.0, min(1.0, (y - 4) / 36.0))
    return 4.55 * (1.0 - t) + 2.35 * t - 0.10 * math.sin(math.pi * t)


def build_turbine_tower(reg: Region):
    """Tapered white cylindrical steel tower with beveled section joints, access door, and full interior shaft."""
    prev_outer = set()
    for y in range(4, 41):
        r_out = tower_radius(y)
        r_in = max(1.1, r_out - 1.15)

        is_base_collar = (y == 4)
        is_seam = (y in (13, 22, 31, 38))
        is_yaw_collar = (y in (39, 40))

        cur_outer = set()
        bound = int(math.ceil(r_out)) + 1
        for dx in range(-bound, bound + 1):
            for dz in range(-bound, bound + 1):
                d = math.hypot(dx, dz)
                x, z = CX + dx, CZ + dz
                if d <= r_out:
                    cur_outer.add((dx, dz))
                    if d < r_in and 5 <= y <= 39:
                        set_b(reg, x, y, z, AIR)
                    else:
                        if is_yaw_collar:
                            blk = GRAY_CONCRETE if y == 40 else LIGHT_GRAY_CONCRETE
                        elif is_base_collar:
                            blk = LIGHT_GRAY_CONCRETE if d > r_out - 0.9 else WHITE_CONCRETE
                        elif is_seam:
                            blk = SMOOTH_QUARTZ
                        else:
                            blk = WHITE_CONCRETE
                        set_b(reg, x, y, z, blk)

        # Soften every discrete radius-step ledge with a sleek smooth quartz slab bevel!
        if y >= 6 and prev_outer:
            stepped_out = prev_outer - cur_outer
            for (dx, dz) in stepped_out:
                x, z = CX + dx, CZ + dz
                # Avoid overwriting inside the pavilion roof zone if too low, or front door canopy
                if y >= 11 or z >= CZ:
                    if not (abs(dx) <= 1 and dz >= 4 and y <= 8):
                        set_b(reg, x, y, z, SMOOTH_QUARTZ_SLAB)

        # Base structural flange ring around y=5
        if y == 4:
            for dx in range(-6, 7):
                for dz in range(-6, 7):
                    d = math.hypot(dx, dz)
                    if 4.55 < d <= 5.25:
                        set_b(reg, CX + dx, 5, CZ + dz, SMOOTH_QUARTZ_SLAB)

        prev_outer = cur_outer

    # Interior floor of the tower at y=4
    for dx in range(-4, 5):
        for dz in range(-4, 5):
            if math.hypot(dx, dz) <= 3.6:
                set_b(reg, CX + dx, 4, CZ + dz, SMOOTH_STONE)

    # Interior maintenance shaft: continuous steel ladder, platforms, copper power riser, and shaft lighting
    for y in range(5, 41):
        r_in = max(1.1, tower_radius(y) - 1.15)
        set_b(reg, CX, y, CZ - 2, LIGHT_GRAY_CONCRETE)
        set_b(reg, CX, y, CZ - 1, BlockState("minecraft:ladder", facing="south"))

        # High-voltage copper power cable conduit at (CX - 1, y, CZ - 1)
        set_b(reg, CX - 1, y, CZ - 1, COPPER_BLOCK if y % 4 == 0 else LIGHTNING_ROD_UP)

        # Shaft illumination every 6 blocks (mounted solidly against the inner wall / spine)
        if y % 6 == 0:
            set_b(reg, CX + 1, y, CZ - 2, LIGHT_GRAY_CONCRETE)
            set_b(reg, CX + 1, y, CZ - 1, SEA_LANTERN)

        # Intermediate grated maintenance landings every 9 blocks
        if y in (13, 22, 31, 38):
            for dx in range(-3, 4):
                for dz in range(-3, 4):
                    d = math.hypot(dx, dz)
                    if d < r_in - 0.15:
                        if (dx == 0 and dz == -1) or (dx == -1 and dz == -1):
                            continue
                        set_b(reg, CX + dx, y, CZ + dz, IRON_TRAPDOOR_TOP)

    # Front steel maintenance access door on South face of tower (z = CZ + 4..5, y = 5..7)
    for z in range(CZ + 3, CZ + 6):
        set_b(reg, CX, 5, z, AIR)
        set_b(reg, CX, 6, z, AIR)
    set_b(reg, CX - 1, 5, CZ + 5, POLISHED_DEEPSLATE)
    set_b(reg, CX - 1, 6, CZ + 5, POLISHED_DEEPSLATE)
    set_b(reg, CX + 1, 5, CZ + 5, POLISHED_DEEPSLATE)
    set_b(reg, CX + 1, 6, CZ + 5, POLISHED_DEEPSLATE)
    for dx in (-1, 0, 1):
        set_b(reg, CX + dx, 7, CZ + 5, POLISHED_DEEPSLATE)
        set_b(reg, CX + dx, 7, CZ + 6, POLISHED_DEEPSLATE_SLAB_TOP)
    set_b(reg, CX, 7, CZ + 6, SEA_LANTERN)
    set_b(reg, CX, 5, CZ + 4, BlockState("minecraft:iron_door", facing="south", half="lower", hinge="left", open="false"))
    set_b(reg, CX, 6, CZ + 4, BlockState("minecraft:iron_door", facing="south", half="upper", hinge="left", open="false"))
    set_b(reg, CX + 1, 6, CZ + 6, BlockState("minecraft:stone_button", face="wall", facing="south", powered="false"))

    # Interior doorway connecting tower shaft north into the control pavilion
    for z in range(CZ - 5, CZ - 2):
        set_b(reg, CX + 2, 5, z, AIR)
        set_b(reg, CX + 2, 6, z, AIR)


def build_nacelle_and_hub(reg: Region):
    """Aerodynamic sculpted nacelle (y=41..47, z=12..28), generator interior, weather mast, and smooth spinner."""
    for z in range(12, 29):
        if z < 17:
            t = (z - 12) / 5.0
            rx = 2.1 + 1.15 * math.sin(t * math.pi / 2)
            ry = 1.9 + 1.15 * math.sin(t * math.pi / 2)
        elif z <= 26:
            rx = 3.25
            ry = 3.05
        else:
            t = (z - 26) / 2.5
            rx = 3.25 - 0.65 * t
            ry = 3.05 - 0.55 * t

        for dx in range(-4, 5):
            for dy in range(-4, 5):
                norm = (abs(dx) / rx) ** 2.6 + (abs(dy) / ry) ** 2.6
                if norm <= 1.0:
                    x, y = CX + dx, HUB_Y + dy
                    inner_norm = (abs(dx) / max(0.8, rx - 1.0)) ** 2.6 + (abs(dy) / max(0.8, ry - 1.0)) ** 2.6
                    if inner_norm < 1.0 and 15 <= z <= 25:
                        set_b(reg, x, y, z, AIR)
                        continue

                    if abs(dx) >= rx - 0.9 and 14 <= z <= 18 and dy in (0, 1):
                        blk = GRAY_CONCRETE if z % 2 == 0 else BLACK_GLASS
                    elif abs(dx) >= rx - 0.9 and dy == 0 and 19 <= z <= 25:
                        blk = CYAN_CONCRETE if z % 2 == 0 else LIGHT_BLUE_CONCRETE
                    elif dy <= -2:
                        blk = LIGHT_GRAY_CONCRETE
                    elif z == 12:
                        blk = GRAY_CONCRETE if abs(dx) <= 1 and abs(dy) <= 1 else LIGHT_GRAY_CONCRETE
                    elif dy >= 2 and abs(dx) <= 1:
                        blk = SMOOTH_QUARTZ
                    else:
                        blk = WHITE_CONCRETE

                    set_b(reg, x, y, z, blk)

    # Smooth nacelle top crown bevels
    for z in range(15, 27):
        set_b(reg, CX - 2, HUB_Y + 3, z, SMOOTH_QUARTZ_SLAB)
        set_b(reg, CX + 2, HUB_Y + 3, z, SMOOTH_QUARTZ_SLAB)
        set_b(reg, CX - 1, HUB_Y + 3, z, SMOOTH_QUARTZ)
        set_b(reg, CX, HUB_Y + 3, z, SMOOTH_QUARTZ)
        set_b(reg, CX + 1, HUB_Y + 3, z, SMOOTH_QUARTZ)

    # Rear nacelle cooling radiator fins (z=11)
    for dx in (-1, 0, 1):
        for dy in (-1, 0, 1):
            set_b(reg, CX + dx, HUB_Y + dy, 11, IRON_BARS if dy == 0 else GRAY_CONCRETE)

    # Interior generator & gearbox machinery inside nacelle + solidly supported tower ladder top
    # Extend vertical ladder backing spine solidly up to HUB_Y - 1 so the ladder has full solid backing!
    for y in range(41, HUB_Y):
        set_b(reg, CX, y, CZ - 2, LIGHT_GRAY_CONCRETE)
        set_b(reg, CX, y, CZ - 1, BlockState("minecraft:ladder", facing="south"))

    # Drive shaft & copper generator coils
    for z in range(21, 27):
        set_b(reg, CX, HUB_Y, z, IRON_BLOCK if z % 2 == 0 else COPPER_BLOCK)
    set_b(reg, CX - 1, HUB_Y - 1, 22, ANVIL)
    set_b(reg, CX + 1, HUB_Y - 1, 22, OBSERVER_N)
    # Recessed interior ceiling light flush in nacelle roof (connected solidly!)
    set_b(reg, CX, HUB_Y + 2, 18, SEA_LANTERN)

    # Rooftop maintenance deck railing, skylight hatch, anemometer mast & glowing red aviation beacon
    set_b(reg, CX, HUB_Y + 3, 21, IRON_TRAPDOOR_BOT)
    for z in range(15, 22):
        set_b(reg, CX - 2, HUB_Y + 4, z, IRON_BARS)
        set_b(reg, CX + 2, HUB_Y + 4, z, IRON_BARS)
    set_b(reg, CX - 1, HUB_Y + 4, 15, IRON_BARS)
    set_b(reg, CX + 1, HUB_Y + 4, 15, IRON_BARS)

    # Weather anemometer & aviation obstruction beacon mast at rear top of nacelle (z=14)
    set_b(reg, CX, HUB_Y + 3, 14, POLISHED_DEEPSLATE)
    set_b(reg, CX, HUB_Y + 4, 14, IRON_BARS)
    set_b(reg, CX, HUB_Y + 5, 14, IRON_BARS)
    set_b(reg, CX, HUB_Y + 6, 14, REDSTONE_BLOCK)
    set_b(reg, CX, HUB_Y + 7, 14, REDSTONE_LAMP_LIT)
    set_b(reg, CX, HUB_Y + 8, 14, RED_GLASS)
    set_b(reg, CX, HUB_Y + 9, 14, LIGHTNING_ROD_UP)
    set_b(reg, CX - 1, HUB_Y + 5, 14, IRON_BARS)
    set_b(reg, CX + 1, HUB_Y + 5, 14, IRON_BARS)

    # Rotor Hub Collar (z=28) & Smooth Bullet-Shaped Aerodynamic Spinner (z=29..33)
    for dx in range(-3, 4):
        for dy in range(-3, 4):
            d = math.hypot(dx, dy)
            if d <= 2.4:
                set_b(reg, CX + dx, HUB_Y + dy, 28, GRAY_CONCRETE if d > 1.7 else IRON_BLOCK)

    spinner_radii = {
        29: 2.55,
        30: 2.30,
        31: 1.85,
        32: 1.25,
        33: 0.55,
    }
    for z, rad in spinner_radii.items():
        bound = int(math.ceil(rad)) + 1
        for dx in range(-bound, bound + 1):
            for dy in range(-bound, bound + 1):
                d = math.hypot(dx, dy)
                if d <= rad:
                    blk = SMOOTH_QUARTZ if z >= 32 else (LIGHT_GRAY_CONCRETE if z == 29 and d > 2.0 else WHITE_CONCRETE)
                    set_b(reg, CX + dx, HUB_Y + dy, z, blk)


def build_rotor_blades(reg: Region):
    """
    3 sculpted 3D aerodynamic airfoil blades at 120-degree intervals [62, 182, 302]:
    - Clean root pitch-bearing collar
    - Progressive aerodynamic twist & NACA airfoil taper
    - Crisp red-and-white aviation warning stripes on outer tips
    - Full sky margin inside all elevation renders
    """
    blade_length = 21.8
    blade_angles_deg = [62.0, 182.0, 302.0]

    for deg in blade_angles_deg:
        theta = math.radians(deg)
        ux, uy = math.cos(theta), math.sin(theta)
        vx, vy = -uy, ux

        steps_r = int(blade_length * 7)
        for i in range(7, steps_r + 1):
            r = i / 7.0
            frac = max(0.0, min(1.0, (r - 1.5) / (blade_length - 1.5)))

            if r < 3.3:
                t_root = (r - 1.0) / 2.3
                chord_lead = 0.85 + 0.20 * t_root
                chord_trail = 0.85 + 0.80 * t_root
                thick = 0.90 - 0.12 * t_root
                pitch_deg = 26.0
            else:
                t_span = (r - 3.3) / (blade_length - 3.3)
                chord_lead = 1.00 * (1.0 - 0.86 * (t_span ** 0.85))
                chord_trail = 1.95 * (1.0 - 0.90 * (t_span ** 0.78))
                thick = 0.78 * (1.0 - 0.82 * (t_span ** 0.85))
                pitch_deg = 24.0 * (1.0 - 0.82 * t_span)

            z_bend = 0.8 * (frac ** 1.8)
            blade_z0 = HUB_Z + 1.0 + z_bend

            pitch = math.radians(pitch_deg)
            cp, sp = math.cos(pitch), math.sin(pitch)

            c_min, c_max = -chord_trail, chord_lead
            n_c = max(6, int((c_max - c_min) * 5))
            n_h = max(3, int(thick * 2 * 5))

            for ic in range(n_c + 1):
                c = c_min + (c_max - c_min) * (ic / n_c)
                s = (chord_lead - c) / max(0.01, (chord_lead + chord_trail))
                if r < 3.0:
                    half_h = thick * math.sqrt(max(0.0, 1.0 - (2 * s - 1) ** 2))
                else:
                    half_h = thick * (2.5 * math.sqrt(max(0.0, s)) * (1.0 - s) * (1.0 - 0.15 * s))
                    half_h = min(thick, max(0.12, half_h))

                for ih in range(-n_h, n_h + 1):
                    h = (ih / n_h) * half_h
                    v_off = c * cp - h * sp
                    z_off = c * sp + h * cp

                    wx = CX + r * ux + v_off * vx
                    wy = HUB_Y + r * uy + v_off * vy
                    wz = blade_z0 + z_off

                    bx, by, bz = int(round(wx)), int(round(wy)), int(round(wz))
                    if not in_bounds(bx, by, bz):
                        continue

                    if r < 2.8:
                        blk = LIGHT_GRAY_CONCRETE
                    elif r >= 18.4 or (15.4 <= r <= 16.7):
                        blk = RED_CONCRETE
                    elif s > 0.72 and r > 4.0:
                        blk = LIGHT_GRAY_CONCRETE
                    elif s < 0.25:
                        blk = SMOOTH_QUARTZ
                    else:
                        blk = WHITE_CONCRETE

                    set_b(reg, bx, by, bz, blk)


def build_substation_and_solar(reg: Region):
    """Compact modern transformer substation on West plaza and dual solidly-grounded angled solar arrays on East."""
    # 1. Transformer Substation (x = 7..11, z = 19..24, y = 4..8)
    for x in range(6, 12):
        for z in range(18, 26):
            for y in range(0, 4):
                set_b(reg, x, y, z, STONE if y == 0 else (DIRT if y < 3 else POLISHED_ANDESITE))

    fill_box(reg, 7, 4, 20, 10, 6, 23, GRAY_CONCRETE)
    for x in (7, 9, 10):
        set_b(reg, x, 5, 19, IRON_BARS)
        set_b(reg, x, 5, 24, IRON_BARS)
    for z in (20, 22, 23):
        set_b(reg, 8, 7, z, COPPER_BLOCK)
        set_b(reg, 8, 8, z, LIGHTNING_ROD_UP)
    set_b(reg, 10, 5, 21, REDSTONE_BLOCK)
    set_b(reg, 10, 5, 22, REDSTONE_LAMP_LIT)
    for z in range(18, 26):
        set_b(reg, 6, 4, z, IRON_BARS)
    for x in range(6, 12):
        set_b(reg, x, 4, 18, IRON_BARS)
        set_b(reg, x, 4, 25, IRON_BARS)

    # 2. Two Sleek Modern Ground-Mounted Solar Panels on East side (solid vertical posts from y=4 to y=5!)
    for panel_z in (17, 23):
        for x in range(36, 41):
            for z in range(panel_z - 1, panel_z + 2):
                for y in range(0, 4):
                    set_b(reg, x, y, z, STONE if y == 0 else (DIRT if y < 3 else SMOOTH_STONE))
        # Continuous solid steel support legs from ground (y=4) directly into frame (y=6)
        for px in (37, 39):
            set_b(reg, px, 4, panel_z, IRON_BARS)
            set_b(reg, px, 5, panel_z, IRON_BARS)
            set_b(reg, px, 4, panel_z - 1, IRON_BARS)
            set_b(reg, px, 5, panel_z - 1, IRON_BARS)
        # Angled photovoltaic array (tilted south toward +Z)
        for x in range(36, 41):
            set_b(reg, x, 5, panel_z + 1, POLISHED_DEEPSLATE_SLAB_TOP)
            set_b(reg, x, 6, panel_z + 1, DAYLIGHT_DETECTOR)
            set_b(reg, x, 6, panel_z, POLISHED_DEEPSLATE)
            set_b(reg, x, 7, panel_z, DAYLIGHT_DETECTOR)
            set_b(reg, x, 6, panel_z - 1, POLISHED_DEEPSLATE)
            set_b(reg, x, 7, panel_z - 1, BLUE_GLASS)


def build_landscape_details(reg: Region):
    """Modern bollard lights, viewing bench, sculpted ornamental trees, and wildflower meadow."""
    rng = random.Random(108)

    # 1. Modern architectural bollard lights flanking the driveway & plaza
    bollard_coords = [
        (19, 31), (27, 31),
        (21, 36), (29, 36),
        (13, 27), (33, 27),
        (15, 7), (31, 7),
    ]
    for bx, bz in bollard_coords:
        gy = 3
        while gy > 0 and get_b(reg, bx, gy, bz) == AIR:
            gy -= 1
        if gy >= 1:
            set_b(reg, bx, gy + 1, bz, DEEPSLATE_BRICK_WALL)
            set_b(reg, bx, gy + 2, bz, SEA_LANTERN)
            set_b(reg, bx, gy + 3, bz, POLISHED_DEEPSLATE_SLAB)

    # 2. Sleek modern timber viewing bench on front-east concrete terrace
    for x in range(31, 34):
        set_b(reg, x, 4, 24, BlockState("minecraft:spruce_stairs", facing="north", half="bottom"))
    set_b(reg, 30, 4, 24, POLISHED_DEEPSLATE_SLAB)
    set_b(reg, 34, 4, 24, POLISHED_DEEPSLATE_SLAB)

    # 3. Sculpted modern ornamental trees for vivid scale reference
    def plant_birch(tx: int, tz: int, height: int):
        gy = 3
        while gy > 0 and get_b(reg, tx, gy, tz) == AIR:
            gy -= 1
        set_b(reg, tx, gy, tz, GRASS_BLOCK)
        for y in range(gy + 1, gy + height + 1):
            set_b(reg, tx, y, tz, BIRCH_LOG)
        top = gy + height
        for dy in range(-2, 3):
            rad = 2.4 if dy in (-1, 0) else (1.7 if dy == 1 else (1.4 if dy == -2 else 0.9))
            for dx in range(-3, 4):
                for dz in range(-3, 4):
                    if dx == 0 and dz == 0 and dy <= 0:
                        continue
                    if math.hypot(dx, dz) <= rad + (0.2 if (dx + dz) % 2 == 0 else -0.1):
                        if get_b(reg, tx + dx, top + dy, tz + dz) == AIR:
                            set_b(reg, tx + dx, top + dy, tz + dz, BIRCH_LEAVES)

    def plant_spruce(tx: int, tz: int, height: int):
        gy = 3
        while gy > 0 and get_b(reg, tx, gy, tz) == AIR:
            gy -= 1
        set_b(reg, tx, gy, tz, GRASS_BLOCK)
        for y in range(gy + 1, gy + height + 1):
            set_b(reg, tx, y, tz, SPRUCE_LOG)
        for y in range(gy + 3, gy + height + 3):
            dist_from_top = (gy + height + 2) - y
            if dist_from_top == 0:
                rad = 0.2
            elif dist_from_top == 1:
                rad = 1.1
            elif dist_from_top % 2 == 0:
                rad = min(2.6, 0.8 + dist_from_top * 0.35)
            else:
                rad = min(2.0, 0.5 + dist_from_top * 0.22)
            for dx in range(-3, 4):
                for dz in range(-3, 4):
                    if dx == 0 and dz == 0 and y <= gy + height:
                        continue
                    if math.hypot(dx, dz) <= rad:
                        if get_b(reg, tx + dx, y, tz + dz) == AIR:
                            set_b(reg, tx + dx, y, tz + dz, SPRUCE_LEAVES)

    plant_birch(8, 35, 6)
    plant_spruce(39, 9, 8)
    plant_birch(38, 33, 5)
    plant_spruce(7, 12, 7)

    # 4. Natural meadow grass, ferns, and wildflowers on exposed grass/moss blocks
    flora = [SHORT_GRASS, SHORT_GRASS, SHORT_GRASS, FERN, OXEYE_DAISY, CORNFLOWER, AZURE_BLUET, WHITE_TULIP, POPPY]
    for x in range(2, W - 2):
        for z in range(2, L - 2):
            for y in range(3, 0, -1):
                blk = get_b(reg, x, y, z)
                if blk != AIR:
                    if blk in (GRASS_BLOCK, MOSS_BLOCK) and get_b(reg, x, y + 1, z) == AIR:
                        if rng.random() < 0.22:
                            set_b(reg, x, y + 1, z, rng.choice(flora))
                    break


def main():
    reg = Region(0, 0, 0, W, H, L)

    build_terrain_and_site(reg)
    build_control_pavilion(reg)
    build_turbine_tower(reg)
    build_nacelle_and_hub(reg)
    build_rotor_blades(reg)
    build_substation_and_solar(reg)
    build_landscape_details(reg)

    schem = Schematic(
        name="Modern Windmill",
        author="Antigravity",
        description="Sleek modern wind turbine with beveled tapered tubular tower, aerodynamic nacelle, 3 pitched airfoil blades with aviation warning tips, modern white-fascia glass & green-roof control pavilion, substation, solar arrays, and landscaped meadow.",
        regions={"main": reg},
    )
    out_path = "/Volumes/The Vault/mcai-bench/runs/neon4_ablation_5m/windmill_litemapy-full/result.litematic"
    schem.save(out_path)

    count = 0
    for x in range(W):
        for y in range(H):
            for z in range(L):
                if reg[x, y, z] != AIR:
                    count += 1
    print(f"Saved {out_path} ({W}x{H}x{L}, {count} non-air blocks)")


if __name__ == "__main__":
    main()
