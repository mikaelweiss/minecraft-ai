import math
import os
import struct
import zlib
import mcschematic

OUT_DIR = "/Volumes/The Vault/mcai-bench/runs/neon4_ablation_5m/windmill_mcschematic"
CX, CZ = 32, 28
HY = 58
HZ = 34


class Builder:
    def __init__(self):
        self.blocks = {}

    def set(self, x, y, z, block):
        xi, yi, zi = int(round(x)), int(round(y)), int(round(z))
        if xi < 0 or yi < 0 or zi < 0:
            return
        self.blocks[(xi, yi, zi)] = block

    def clear(self, x, y, z):
        xi, yi, zi = int(round(x)), int(round(y)), int(round(z))
        self.blocks.pop((xi, yi, zi), None)

    def get(self, x, y, z):
        return self.blocks.get((int(round(x)), int(round(y)), int(round(z))))

    def fill(self, x1, y1, z1, x2, y2, z2, block):
        for x in range(min(x1, x2), max(x1, x2) + 1):
            for y in range(min(y1, y2), max(y1, y2) + 1):
                for z in range(min(z1, z2), max(z1, z2) + 1):
                    self.set(x, y, z, block)

    def to_schematic(self):
        schem = mcschematic.MCSchematic()
        for (x, y, z), block in self.blocks.items():
            schem.setBlock((x, y, z), block)
        return schem


def hash2(x, z):
    n = math.sin(x * 12.9898 + z * 78.233) * 43758.5453
    return n - math.floor(n)


def smooth_noise(x, z):
    return (
        0.5 * math.sin(x * 0.14 + 0.7) * math.cos(z * 0.13 - 0.4)
        + 0.3 * math.sin((x + z) * 0.09 + 1.2)
        + 0.2 * math.cos((x - z) * 0.17 - 0.9)
    )


def road_center_x(z):
    t = max(0.0, min(1.0, (56.0 - z) / 16.0))
    return 22.0 + 4.5 * (t * t * (3.0 - 2.0 * t))


def in_apron(x, z):
    if 21 <= x <= 44 and 34 <= z <= 42:
        return True
    dx = (x - CX) / 14.5
    dz = (z - (CZ + 3)) / 12.5
    if dx * dx + dz * dz <= 1.0:
        return True
    return False


def is_road(x, z):
    if z < 40 or z > 56:
        return False
    rc = road_center_x(z)
    return abs(x - rc) <= 3.0


def is_road_curb(x, z):
    if z < 41 or z > 56:
        return False
    rc = road_center_x(z)
    d = abs(x - rc)
    return 3.0 < d <= 4.0


def build_terrain_and_site(b: Builder):
    width, length = 65, 57
    surface_y = {}

    for x in range(width):
        for z in range(length):
            dx = x - CX
            dz = z - CZ
            dist = math.hypot(dx, dz)

            edge_dist = min(x, width - 1 - x, z, length - 1 - z)
            hill = 2.4 * math.exp(-((dist / 23.0) ** 2.4))
            hill += 0.35 * smooth_noise(x, z) * min(1.0, edge_dist / 5.0)

            if dist <= 13.5 or in_apron(x, z) or (41 <= x <= 51 and 23 <= z <= 33):
                h = 2
            elif is_road(x, z) or is_road_curb(x, z):
                t = max(0.0, min(1.0, (56.0 - z) / 15.0))
                h = int(round(2.0 * t))
            else:
                if edge_dist <= 2:
                    h = 0
                else:
                    h = max(0, min(2, int(round(hill))))

            surface_y[(x, z)] = h
            for y in range(0, h):
                b.set(x, y, z, "minecraft:dirt")
            b.set(x, h, z, "minecraft:grass_block")

    for x in range(width):
        for z in range(length):
            h = surface_y[(x, z)]
            if in_apron(x, z):
                r_n = hash2(x, z)
                if r_n < 0.14:
                    mat = "minecraft:gray_concrete_powder"
                elif r_n < 0.24:
                    mat = "minecraft:andesite"
                else:
                    mat = "minecraft:gray_concrete"
                b.set(x, 2, z, mat)
                for y in range(0, 2):
                    b.set(x, y, z, "minecraft:stone")
                # Clean modern parking & maintenance bay markings
                if z == 41 and 23 <= x <= 42 and x % 3 != 0:
                    b.set(x, 2, z, "minecraft:white_concrete")
                if x in (22, 29, 43) and 35 <= z <= 41:
                    b.set(x, 2, z, "minecraft:white_concrete")
            elif is_road(x, z):
                rc = road_center_x(z)
                r_n = hash2(x, z)
                if abs(x - rc) <= 0.45 and (z % 4 in (0, 1)):
                    mat = "minecraft:white_concrete"
                elif r_n < 0.18:
                    mat = "minecraft:gray_concrete_powder"
                elif r_n < 0.28:
                    mat = "minecraft:andesite"
                else:
                    mat = "minecraft:gray_concrete"
                b.set(x, h, z, mat)
            elif is_road_curb(x, z):
                b.set(x, h, z, "minecraft:polished_andesite")
                if h < 2 and surface_y.get((x, max(0, z - 1)), h) > h:
                    b.set(x, h + 1, z, "minecraft:smooth_stone_slab[type=bottom]")

    # Modern low architectural bollard lights along road & apron
    bollard_coords = [
        (18, 53), (26, 53),
        (19, 47), (28, 47),
        (21, 42), (32, 42), (43, 42),
    ]
    for bx, bz in bollard_coords:
        bh = surface_y[(bx, bz)]
        b.set(bx, bh, bz, "minecraft:polished_andesite")
        b.set(bx, bh + 1, bz, "minecraft:polished_deepslate_wall")
        b.set(bx, bh + 2, bz, "minecraft:sea_lantern")
        b.set(bx, bh + 3, bz, "minecraft:iron_trapdoor[half=bottom]")

    # Wildflowers, meadow grass, and natural boulders
    for x in range(2, width - 2):
        for z in range(2, length - 2):
            if b.get(x, surface_y[(x, z)], z) != "minecraft:grass_block":
                continue
            dist = math.hypot(x - CX, z - CZ)
            if dist < 12.5:
                continue
            if 41 <= x <= 52 and 22 <= z <= 34:
                continue
            if 10 <= x <= 17 and 31 <= z <= 37:
                continue
            if 17 <= x <= 26 and 42 <= z <= 46:
                continue
            h = surface_y[(x, z)]
            r = hash2(x * 3.1, z * 2.7)
            if r < 0.08:
                b.set(x, h + 1, z, "minecraft:short_grass")
            elif r < 0.105:
                b.set(x, h + 1, z, "minecraft:fern")
            elif r < 0.118:
                b.set(x, h + 1, z, "minecraft:oxeye_daisy")
            elif r < 0.128:
                b.set(x, h + 1, z, "minecraft:cornflower")
            elif r < 0.134:
                b.set(x, h + 1, z, "minecraft:azure_bluet")
            elif r > 0.992 and dist > 18:
                b.set(x, h + 1, z, "minecraft:andesite")
                if hash2(x + 1, z) > 0.5:
                    b.set(x + 1, h + 1, z, "minecraft:andesite_slab[type=bottom]")

    # Small windbreak trees in far corners for monumental scale contrast
    build_tree(b, 9, surface_y[(9, 9)], 9, height=6, kind="birch")
    build_tree(b, 15, surface_y[(15, 7)], 7, height=5, kind="oak")
    build_tree(b, 55, surface_y[(55, 10)], 10, height=7, kind="birch")
    build_tree(b, 50, surface_y[(50, 7)], 7, height=5, kind="oak")
    build_tree(b, 8, surface_y[(8, 46)], 46, height=5, kind="oak")

    return surface_y


def build_tree(b: Builder, tx, ty, tz, height=6, kind="birch"):
    log = "minecraft:birch_log[axis=y]" if kind == "birch" else "minecraft:oak_log[axis=y]"
    leaves = "minecraft:birch_leaves[persistent=true]" if kind == "birch" else "minecraft:oak_leaves[persistent=true]"
    for y in range(ty + 1, ty + height + 1):
        b.set(tx, y, tz, log)
    top = ty + height
    for dy in range(-2, 2):
        rad = 2.4 if dy <= 0 else 1.4
        for dx in range(-3, 4):
            for dz in range(-3, 4):
                d = math.hypot(dx, dz)
                if d <= rad + 0.25 * hash2(tx + dx, tz + dz + dy):
                    if not (dx == 0 and dz == 0 and dy <= 0):
                        b.set(tx + dx, top + dy, tz + dz, leaves)
    b.set(tx, top + 2, tz, leaves)


def build_service_van(b: Builder):
    # Modern white-and-cyan electric wind-tech maintenance van parked in bay x=24..27, z=36..40, facing north (-Z)
    # Wheels at y=3
    for wx in (24, 27):
        for wz in (36, 39):
            b.set(wx, 3, wz, "minecraft:black_concrete")
    # Undercarriage & bumpers at y=3
    b.fill(25, 3, 36, 26, 3, 40, "minecraft:polished_deepslate")
    b.set(24, 3, 37, "minecraft:smooth_stone_slab[type=top]")
    b.set(24, 3, 38, "minecraft:smooth_stone_slab[type=top]")
    b.set(27, 3, 37, "minecraft:smooth_stone_slab[type=top]")
    b.set(27, 3, 38, "minecraft:smooth_stone_slab[type=top]")
    b.set(24, 3, 40, "minecraft:gray_concrete")
    b.set(27, 3, 40, "minecraft:gray_concrete")
    # Main body at y=4 (with teal company stripe & headlights/taillights)
    b.fill(24, 4, 36, 27, 4, 40, "minecraft:white_concrete")
    for z in (37, 38, 39):
        b.set(24, 4, z, "minecraft:cyan_concrete")
        b.set(27, 4, z, "minecraft:cyan_concrete")
    # Front hood (z=36) & headlights
    b.set(24, 4, 36, "minecraft:sea_lantern")
    b.set(27, 4, 36, "minecraft:sea_lantern")
    # Rear taillights (z=40)
    b.set(24, 4, 40, "minecraft:red_concrete")
    b.set(27, 4, 40, "minecraft:red_concrete")
    # Cabin windshield & upper cargo van body at y=5
    b.fill(24, 5, 37, 27, 5, 40, "minecraft:white_concrete")
    for x in (24, 25, 26, 27):
        b.set(x, 5, 37, "minecraft:light_blue_stained_glass")
    b.set(24, 5, 38, "minecraft:light_blue_stained_glass")
    b.set(27, 5, 38, "minecraft:light_blue_stained_glass")
    # Roof rack & amber safety strobe at y=6
    for x in (24, 25, 26, 27):
        for z in (37, 38, 39, 40):
            b.set(x, 6, z, "minecraft:smooth_quartz_slab[type=bottom]")
    b.set(25, 6, 37, "minecraft:yellow_concrete")
    b.set(26, 6, 37, "minecraft:yellow_concrete")


def build_foundation_and_entrance(b: Builder):
    # Reinforced chamfered octagonal concrete foundation pedestal (y=2..4)
    for x in range(CX - 10, CX + 11):
        for z in range(CZ - 10, CZ + 11):
            dx = abs(x - CX)
            dz = abs(z - CZ)
            oct_d = max(dx, dz, (dx + dz) * 0.72)

            if oct_d <= 9.2:
                b.set(x, 2, z, "minecraft:light_gray_concrete")
                if oct_d <= 8.5:
                    b.set(x, 3, z, "minecraft:smooth_stone")
                elif oct_d <= 9.2:
                    b.set(x, 3, z, "minecraft:smooth_stone_slab[type=bottom]")

            if oct_d <= 6.8:
                b.set(x, 4, z, "minecraft:polished_andesite")
                if oct_d > 6.1:
                    b.set(x, 4, z, "minecraft:smooth_stone_slab[type=bottom]")

    # Steel anchor-bolt flange collar at y=4..5
    for deg in range(0, 360, 15):
        rad = math.radians(deg)
        fx = CX + 4.8 * math.cos(rad)
        fz = CZ + 4.8 * math.sin(rad)
        b.set(fx, 4, fz, "minecraft:polished_deepslate")
        if deg % 30 == 0:
            b.set(fx, 5, fz, "minecraft:polished_deepslate_slab[type=bottom]")

    # Galvanized steel entry platform & staircase on south (+Z) side
    b.fill(30, 4, 33, 34, 4, 35, "minecraft:polished_deepslate")
    b.fill(30, 5, 33, 34, 5, 35, "minecraft:smooth_stone_slab[type=top]")
    for px in (30, 34):
        for py in range(2, 5):
            b.set(px, py, 35, "minecraft:polished_deepslate_wall")

    for z in (33, 34, 35):
        b.set(30, 6, z, "minecraft:iron_bars")
    b.set(31, 6, 35, "minecraft:iron_bars")
    b.set(34, 6, 33, "minecraft:iron_bars")
    b.set(34, 6, 34, "minecraft:iron_bars")

    for sx in (32, 33, 34):
        b.set(sx, 5, 36, "minecraft:polished_andesite_stairs[facing=north,half=bottom]")
        b.set(sx, 4, 36, "minecraft:polished_deepslate")
        b.set(sx, 4, 37, "minecraft:polished_andesite_stairs[facing=north,half=bottom]")
        b.set(sx, 3, 37, "minecraft:polished_deepslate")
        b.set(sx, 3, 38, "minecraft:polished_andesite_stairs[facing=north,half=bottom]")
        b.set(sx, 2, 38, "minecraft:polished_deepslate")

    b.set(31, 6, 36, "minecraft:iron_bars")
    b.set(31, 5, 37, "minecraft:iron_bars")
    b.set(31, 4, 38, "minecraft:iron_bars")
    b.set(35, 6, 35, "minecraft:iron_bars")
    b.set(35, 6, 36, "minecraft:iron_bars")
    b.set(35, 5, 37, "minecraft:iron_bars")
    b.set(35, 4, 38, "minecraft:iron_bars")

    for i, sx in enumerate(range(31, 36)):
        b.set(sx, 2, 39, "minecraft:yellow_concrete" if i % 2 == 0 else "minecraft:black_concrete")


def build_transformer_substation(b: Builder):
    b.fill(43, 2, 24, 50, 2, 32, "minecraft:smooth_stone")
    for x in range(43, 51):
        b.set(x, 2, 24, "minecraft:yellow_concrete" if x % 2 == 0 else "minecraft:black_concrete")
        b.set(x, 2, 32, "minecraft:yellow_concrete" if x % 2 == 0 else "minecraft:black_concrete")

    for x in range(43, 51):
        b.set(x, 3, 24, "minecraft:iron_bars")
        b.set(x, 4, 24, "minecraft:iron_bars")
        if x not in (46, 47):
            b.set(x, 3, 32, "minecraft:iron_bars")
            b.set(x, 4, 32, "minecraft:iron_bars")
    for z in range(25, 32):
        b.set(43, 3, z, "minecraft:iron_bars")
        b.set(43, 4, z, "minecraft:iron_bars")
        b.set(50, 3, z, "minecraft:iron_bars")
        b.set(50, 4, z, "minecraft:iron_bars")
    for cx, cz in [(43, 24), (50, 24), (43, 32), (50, 32)]:
        b.set(cx, 3, cz, "minecraft:polished_deepslate_wall")
        b.set(cx, 4, cz, "minecraft:polished_deepslate_wall")

    b.fill(45, 3, 26, 48, 5, 30, "minecraft:cyan_terracotta")
    b.fill(45, 5, 26, 48, 5, 30, "minecraft:gray_concrete")
    for z in (26, 28, 30):
        for y in (3, 4):
            b.set(44, y, z, "minecraft:iron_bars")
            b.set(49, y, z, "minecraft:iron_bars")
    for z in (27, 28, 29):
        b.set(46, 6, z, "minecraft:polished_andesite_wall")
        b.set(46, 7, z, "minecraft:lightning_rod[facing=up]")
    b.set(47, 4, 30, "minecraft:observer[facing=south]")
    b.set(46, 4, 30, "minecraft:iron_block")
    b.set(47, 5, 29, "minecraft:sea_lantern")

    for x in range(38, 45):
        b.set(x, 2, 28, "minecraft:polished_deepslate")
        b.set(x, 3, 28, "minecraft:polished_deepslate_slab[type=bottom]")


def build_site_props(b: Builder, surface_y):
    # 1. Slim meteorological mast & windsock on west side (x=13, z=34)
    mx, mz = 13, 34
    my = surface_y[(mx, mz)]
    b.fill(mx - 1, my, mz - 1, mx + 1, my, mz + 1, "minecraft:smooth_stone")
    b.set(mx, my + 1, mz, "minecraft:polished_deepslate_wall")
    for y in range(my + 2, my + 11):
        b.set(mx, y, mz, "minecraft:iron_bars")
    for y in range(my + 11, my + 15):
        b.set(mx, y, mz, "minecraft:end_rod[facing=up]")
    b.set(mx - 1, my + 13, mz, "minecraft:end_rod[facing=west]")
    b.set(mx + 1, my + 13, mz, "minecraft:end_rod[facing=east]")
    b.set(mx, my + 15, mz, "minecraft:lightning_rod[facing=up]")
    b.set(mx + 1, my + 11, mz, "minecraft:red_wool")
    b.set(mx + 2, my + 11, mz, "minecraft:white_wool")
    b.set(mx + 3, my + 10, mz, "minecraft:red_wool")

    # 2. Modern Wind Farm Information Kiosk near apron entry (x=19..21, z=43)
    ky = surface_y[(20, 43)]
    b.fill(18, ky, 42, 22, ky, 44, "minecraft:polished_andesite")
    b.set(19, ky + 1, 43, "minecraft:polished_deepslate_wall")
    b.set(21, ky + 1, 43, "minecraft:polished_deepslate_wall")
    b.set(19, ky + 2, 43, "minecraft:cyan_concrete")
    b.set(20, ky + 2, 43, "minecraft:light_blue_concrete")
    b.set(21, ky + 2, 43, "minecraft:cyan_concrete")
    b.set(19, ky + 3, 43, "minecraft:white_concrete")
    b.set(20, ky + 3, 43, "minecraft:cyan_concrete")
    b.set(21, ky + 3, 43, "minecraft:white_concrete")
    b.set(19, ky + 4, 43, "minecraft:polished_deepslate_slab[type=bottom]")
    b.set(20, ky + 4, 43, "minecraft:daylight_detector")
    b.set(21, ky + 4, 43, "minecraft:polished_deepslate_slab[type=bottom]")


def tower_radius(y):
    # Smooth, continuous, sleek tubular taper from y=5 (R=4.35) to y=54 (R=2.45)
    t = max(0.0, min(1.0, (y - 5.0) / 49.0))
    return 4.35 - 1.90 * (t ** 0.85)


def build_tower(b: Builder):
    for x in range(CX - 5, CX + 6):
        for z in range(CZ - 5, CZ + 6):
            if math.hypot(x - CX, z - CZ) <= 4.6:
                b.set(x, 4, z, "minecraft:polished_deepslate")

    # Tapered hollow tubular steel tower y=5..54
    for y in range(5, 55):
        r_out = tower_radius(y)
        r_in = max(1.05, r_out - 1.15)
        is_seam = y in (16, 28, 40)
        is_base_flange = y == 5
        is_yaw_ring = y == 54

        for x in range(CX - 6, CX + 7):
            for z in range(CZ - 6, CZ + 7):
                d = math.hypot(x - CX, z - CZ)
                if d <= r_out:
                    if d >= r_in or is_yaw_ring:
                        if is_yaw_ring:
                            mat = "minecraft:gray_concrete"
                        elif is_base_flange:
                            mat = "minecraft:light_gray_concrete"
                        elif is_seam:
                            # Delicate off-white steel section weld seam (calcite)
                            mat = "minecraft:calcite"
                        else:
                            mat = "minecraft:smooth_quartz" if (x - CX + z - CZ) % 6 == 0 else "minecraft:white_concrete"
                        b.set(x, y, z, mat)
                    else:
                        b.clear(x, y, z)

    # Smooth tapered bevels at diameter transitions using white/quartz slabs on exterior steps
    for y in range(6, 53):
        for x in range(CX - 5, CX + 6):
            for z in range(CZ - 5, CZ + 6):
                if b.get(x, y, z) is None and b.get(x, y - 1, z) in (
                    "minecraft:white_concrete",
                    "minecraft:smooth_quartz",
                    "minecraft:calcite",
                ):
                    if math.hypot(x - CX, z - CZ) > tower_radius(y):
                        # Soften step-down shelf with a crisp smooth_quartz_slab
                        b.set(x, y, z, "minecraft:smooth_quartz_slab[type=bottom]")

    # Interior control room at ground level (y=5..9)
    b.set(CX - 2, 5, CZ - 2, "minecraft:gray_concrete")
    b.set(CX - 2, 6, CZ - 2, "minecraft:observer[facing=south]")
    b.set(CX - 2, 7, CZ - 2, "minecraft:redstone_lamp[lit=true]")
    b.set(CX - 1, 5, CZ - 2, "minecraft:gray_concrete")
    b.set(CX - 1, 6, CZ - 2, "minecraft:iron_block")
    b.set(CX + 2, 5, CZ - 2, "minecraft:gray_concrete")
    b.set(CX + 2, 6, CZ - 2, "minecraft:iron_bars")
    b.set(CX, 9, CZ, "minecraft:sea_lantern")

    # Interior service ladder & rest decks from y=5 to y=54
    for y in range(5, 55):
        r_in = max(1.05, tower_radius(y) - 1.15)
        lz = CZ - 1
        if b.get(CX, y, lz - 1) is None:
            b.set(CX, y, lz - 1, "minecraft:gray_concrete")
        b.set(CX, y, lz, "minecraft:ladder[facing=south]")

        if y in (16, 28, 40):
            for x in range(CX - 2, CX + 3):
                for z in range(CZ - 2, CZ + 3):
                    if math.hypot(x - CX, z - CZ) < r_in - 0.1 and not (x == CX and z == lz):
                        b.set(x, y, z, "minecraft:smooth_stone_slab[type=top]")
            b.set(CX, y, lz, "minecraft:ladder[facing=south]")
            b.set(CX + 1, y + 2, CZ, "minecraft:end_rod[facing=up]")

    # Recessed entry doorway on south (+Z) side of tower at y=6..7
    for z in range(CZ + 2, CZ + 6):
        b.clear(CX, 6, z)
        b.clear(CX, 7, z)
    b.set(CX - 1, 6, CZ + 4, "minecraft:polished_deepslate")
    b.set(CX + 1, 6, CZ + 4, "minecraft:polished_deepslate")
    b.set(CX - 1, 7, CZ + 4, "minecraft:polished_deepslate")
    b.set(CX + 1, 7, CZ + 4, "minecraft:polished_deepslate")
    b.set(CX - 1, 8, CZ + 4, "minecraft:polished_deepslate")
    b.set(CX, 8, CZ + 4, "minecraft:polished_deepslate")
    b.set(CX + 1, 8, CZ + 4, "minecraft:polished_deepslate")
    b.set(CX, 6, CZ + 4, "minecraft:iron_door[facing=south,half=lower,hinge=left,open=false]")
    b.set(CX, 7, CZ + 4, "minecraft:iron_door[facing=south,half=upper,hinge=left,open=false]")
    b.set(CX + 1, 6, CZ + 5, "minecraft:stone_button[face=wall,facing=south]")
    for ax in (CX - 1, CX, CX + 1):
        b.set(ax, 8, CZ + 5, "minecraft:polished_deepslate_slab[type=bottom]")
    b.set(CX, 8, CZ + 5, "minecraft:sea_lantern")
    b.set(CX, 9, CZ + 5, "minecraft:polished_deepslate_slab[type=bottom]")


def build_nacelle(b: Builder):
    # Sleek, sculpted aerodynamic nacelle centered at x=CX (32), y=55..61, z=16..31
    # Yaw bearing collar at y=54..55
    for x in range(CX - 3, CX + 4):
        for z in range(CZ - 3, CZ + 4):
            if math.hypot(x - CX, z - CZ) <= 2.75:
                b.set(x, 54, z, "minecraft:gray_concrete")
                b.set(x, 55, z, "minecraft:polished_deepslate")

    # Main aerodynamic fuselage shell (z=17..30, y=55..61)
    for z in range(17, 31):
        if z in (17, 30):
            half_w = 3
        else:
            half_w = 4
        # Streamlined aerodynamic roof slope tapering slightly downward at the rear (z=17..19)
        top_y = 60 if z <= 18 else 61

        for dx in range(-half_w, half_w + 1):
            x = CX + dx
            for y in range(55, top_y + 1):
                adx = abs(dx)
                if adx == half_w and y in (55, top_y):
                    continue
                is_shell = (
                    adx == half_w
                    or y in (55, top_y)
                    or z in (17, 30)
                    or (adx == half_w - 1 and y in (56, top_y - 1))
                )
                if not is_shell:
                    b.clear(x, y, z)
                    continue

                mat = "minecraft:white_concrete"
                # Sleek horizontal cyan brand/architectural accent stripe on sides
                if adx == half_w and y == 58 and 21 <= z <= 29:
                    mat = "minecraft:cyan_concrete"
                elif adx == half_w and y in (57, 58, 59) and z in (18, 19, 20):
                    mat = "minecraft:gray_concrete"
                elif adx == half_w and y == 59 and z in (25, 26):
                    mat = "minecraft:light_blue_stained_glass"
                elif z == 17 and adx <= 2 and y in (57, 58, 59):
                    mat = "minecraft:gray_concrete"
                elif y == top_y and adx <= 2 and 20 <= z <= 28:
                    mat = "minecraft:light_gray_concrete"
                elif y == 55:
                    mat = "minecraft:smooth_quartz"

                b.set(x, y, z, mat)

        # Rounded aerodynamic chines along length using smooth_quartz_stairs
        if half_w == 4:
            b.set(CX - 4, top_y, z, "minecraft:smooth_quartz_stairs[facing=east,half=bottom]")
            b.set(CX + 4, top_y, z, "minecraft:smooth_quartz_stairs[facing=west,half=bottom]")
            b.set(CX - 4, 55, z, "minecraft:smooth_quartz_stairs[facing=east,half=top]")
            b.set(CX + 4, 55, z, "minecraft:smooth_quartz_stairs[facing=west,half=top]")

    # Smooth rear roof taper transition at z=19
    for dx in range(-3, 4):
        b.set(CX + dx, 61, 18, "minecraft:smooth_quartz_slab[type=bottom]")

    # Recessed side cooling louvers (iron_bars over dark interior)
    for z in (18, 19, 20):
        for y in (57, 58, 59):
            b.set(CX - 4, y, z, "minecraft:iron_bars")
            b.set(CX + 4, y, z, "minecraft:iron_bars")
            b.set(CX - 3, y, z, "minecraft:gray_concrete")
            b.set(CX + 3, y, z, "minecraft:gray_concrete")

    # Aerodynamic rear radiator cowling at z=16
    for dx in range(-2, 3):
        for y in range(57, 60):
            b.set(CX + dx, y, 16, "minecraft:iron_bars")
        b.set(CX + dx, 60, 16, "minecraft:smooth_quartz_stairs[facing=south,half=bottom]")
        b.set(CX + dx, 56, 16, "minecraft:smooth_quartz_stairs[facing=south,half=top]")

    # Front rotor neck transition collar at z=31 (subtle recessed steel seam)
    for dx in range(-2, 3):
        for dy in range(-2, 3):
            if math.hypot(dx, dy) <= 2.45:
                b.set(CX + dx, HY + dy, 31, "minecraft:gray_concrete")

    # Interior nacelle drive train (main shaft, gearbox, copper generator)
    for z in range(26, 32):
        b.set(CX, HY, z, "minecraft:iron_block")
    b.fill(CX - 1, HY - 1, 23, CX + 1, HY + 1, 25, "minecraft:gray_concrete")
    b.fill(CX - 1, HY - 1, 19, CX + 1, HY + 1, 22, "minecraft:waxed_copper_block")
    b.set(CX, HY + 2, 23, "minecraft:sea_lantern")
    b.set(CX, HY + 2, 27, "minecraft:sea_lantern")
    b.clear(CX, 54, CZ - 1)
    b.clear(CX, 55, CZ - 1)
    b.set(CX, 55, CZ - 1, "minecraft:ladder[facing=south]")

    # Rooftop maintenance deck, sleek safety rails, anemometer mast & crisp 1-block red aviation beacons
    b.set(CX, 61, 26, "minecraft:iron_trapdoor[half=top]")
    for z in range(20, 28):
        b.set(CX - 3, 62, z, "minecraft:iron_bars")
        b.set(CX + 3, 62, z, "minecraft:iron_bars")
    for dx in range(-3, 4):
        b.set(CX + dx, 62, 20, "minecraft:iron_bars")
        b.set(CX + dx, 62, 28, "minecraft:iron_bars")

    # Crisp 1-block-wide twin red aviation obstruction beacons (no bulky mushrooms!)
    for bx in (CX - 2, CX + 2):
        b.set(bx, 62, 19, "minecraft:iron_bars")
        b.set(bx, 63, 19, "minecraft:red_stained_glass")
        b.set(bx, 61, 19, "minecraft:shroomlight")

    # Slim rear meteorological sensor & anemometer mast
    b.set(CX, 61, 17, "minecraft:polished_deepslate_wall")
    for y in range(62, 66):
        b.set(CX, y, 17, "minecraft:iron_bars")
    b.set(CX, 66, 17, "minecraft:lightning_rod[facing=up]")
    b.set(CX - 1, 64, 17, "minecraft:end_rod[facing=west]")
    b.set(CX + 1, 64, 17, "minecraft:end_rod[facing=east]")
    b.set(CX, 65, 16, "minecraft:end_rod[facing=north]")


def build_spinner_nose_cone(b: Builder):
    # Sleek, seamless aerodynamic bullet/ogive spinner extending from z=32 to z=39, centered at (CX, HY)
    profile = {
        32: 3.10,
        33: 3.05,
        34: 2.85,
        35: 2.45,
        36: 1.95,
        37: 1.35,
        38: 0.75,
        39: 0.30,
    }
    for z, rad in profile.items():
        r_int = int(math.ceil(rad)) + 1
        for dx in range(-r_int, r_int + 1):
            for dy in range(-r_int, r_int + 1):
                d = math.hypot(dx, dy)
                if d <= rad:
                    if z == 32 and d >= rad - 0.85:
                        mat = "minecraft:cyan_concrete"
                    elif z >= 37:
                        mat = "minecraft:smooth_quartz"
                    else:
                        mat = "minecraft:white_concrete"
                    b.set(CX + dx, HY + dy, z, mat)


def build_rotor_blades(b: Builder):
    # Three 120-degree spaced sculpted tapered airfoil blades (L = 31.0 blocks!)
    blade_angles_deg = [82.0, 202.0, 322.0]
    L = 31.0

    for angle_deg in blade_angles_deg:
        theta = math.radians(angle_deg)
        ux, uy = math.cos(theta), math.sin(theta)
        vx, vy = uy, -ux

        steps_r = int((L - 1.8) / 0.25)
        for ir in range(steps_r + 1):
            r = 1.8 + ir * 0.25
            t_norm = max(0.0, min(1.0, (r - 2.0) / (L - 2.0)))

            # Gentle forward coning (+Z) so blades curve away from the tower
            z_cone = 0.048 * max(0.0, r - 3.0)
            # Subtle graceful aft winglet sweep at tip
            tip_sweep = -0.45 * max(0.0, (r - 25.5) / 5.5) ** 1.8

            # Realistic aerodynamic twist: 21 deg at root -> 5 deg at tip
            pitch = math.radians(21.0 * (1.0 - 0.76 * (t_norm ** 0.7)))
            cp, sp = math.cos(pitch), math.sin(pitch)

            if r < 4.6:
                # Seamless white root cylinder with delicate light-gray pitch bearing hairline
                frac = (r - 1.8) / (4.6 - 1.8)
                rad_root = 1.15 - 0.08 * frac
                for a_i in range(24):
                    ang = 2.0 * math.pi * a_i / 24.0
                    for rr in (0.0, 0.45, 0.85, 1.0):
                        c_off = rr * rad_root * math.cos(ang)
                        t_off = rr * rad_root * math.sin(ang)
                        wx = CX + r * ux + c_off * vx
                        wy = HY + r * uy + c_off * vy
                        wz = HZ + z_cone + t_off
                        mat = "minecraft:light_gray_concrete" if 2.9 <= r <= 3.4 else "minecraft:white_concrete"
                        b.set(wx, wy, wz, mat)
                continue

            # Sweeping tapered chord & thickness profile
            if r < 7.8:
                u = (r - 4.6) / 3.2
                chord = 2.25 + 1.65 * math.sin(u * math.pi * 0.5)
                thick = 1.70 - 0.22 * u
            else:
                u = (r - 7.8) / (L - 7.8)
                chord = 3.90 * (1.0 - 0.74 * (u ** 0.86))
                thick = 1.48 * (1.0 - 0.54 * (u ** 0.85))
            chord = max(0.82, chord)
            thick = max(0.60, thick)

            n_s = max(8, int(chord / 0.22))
            for is_ in range(n_s + 1):
                s = is_ / n_s
                naca = 2.9 * (
                    0.2969 * math.sqrt(max(0.0, s))
                    - 0.1260 * s
                    - 0.3516 * (s ** 2)
                    + 0.2843 * (s ** 3)
                    - 0.1015 * (s ** 4)
                )
                half_t = max(0.18, naca * thick * 0.52)
                camber = 0.22 * thick * math.sin(math.pi * s)

                c_local = (0.32 - s) * chord + tip_sweep

                n_t = max(3, int((2.0 * half_t) / 0.28))
                for it in range(n_t + 1):
                    frac_t = -1.0 + 2.0 * (it / n_t)
                    t_local = camber + frac_t * half_t

                    c_rot = c_local * cp - t_local * sp
                    t_rot = c_local * sp + t_local * cp

                    wx = CX + r * ux + c_rot * vx
                    wy = HY + r * uy + c_rot * vy
                    wz = HZ + z_cone + t_rot

                    # Crisp red-white-red aviation warning bands on outer 7.5 blocks
                    if 23.5 <= r < 26.0 or r >= 28.2:
                        mat = "minecraft:red_concrete"
                    elif s < 0.22 and r < 23.5:
                        mat = "minecraft:white_concrete"
                    else:
                        mat = "minecraft:smooth_quartz" if t_local > 0 else "minecraft:white_concrete"

                    b.set(wx, wy, wz, mat)


def write_png(path, width, height, rgb_bytes):
    def chunk(tag, data):
        return struct.pack("!I", len(data)) + tag + data + struct.pack("!I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    raw = bytearray()
    stride = width * 3
    for y in range(height):
        raw.append(0)
        raw.extend(rgb_bytes[y * stride : (y + 1) * stride])

    png = bytearray(b"\x89PNG\r\n\x1a\n")
    png.extend(chunk(b"IHDR", struct.pack("!IIBBBBB", width, height, 8, 2, 0, 0, 0)))
    png.extend(chunk(b"IDAT", zlib.compress(bytes(raw), 6)))
    png.extend(chunk(b"IEND", b""))
    with open(path, "wb") as f:
        f.write(png)


BLOCK_COLORS = {
    "white_concrete": (236, 240, 244),
    "smooth_quartz": (244, 242, 236),
    "smooth_quartz_stairs": (240, 238, 232),
    "smooth_quartz_slab": (240, 238, 232),
    "calcite": (224, 224, 220),
    "light_gray_concrete": (175, 180, 184),
    "gray_concrete": (82, 88, 94),
    "gray_concrete_powder": (94, 100, 106),
    "polished_deepslate": (62, 66, 74),
    "polished_deepslate_slab": (62, 66, 74),
    "polished_deepslate_wall": (62, 66, 74),
    "polished_andesite": (146, 150, 152),
    "polished_andesite_stairs": (146, 150, 152),
    "polished_andesite_wall": (146, 150, 152),
    "andesite": (136, 140, 142),
    "andesite_slab": (136, 140, 142),
    "smooth_stone": (166, 168, 170),
    "smooth_stone_slab": (166, 168, 170),
    "stone": (128, 128, 128),
    "red_concrete": (198, 42, 42),
    "red_wool": (196, 48, 44),
    "white_wool": (240, 240, 240),
    "cyan_concrete": (22, 134, 152),
    "cyan_terracotta": (76, 98, 102),
    "light_blue_concrete": (58, 160, 206),
    "light_blue_stained_glass": (110, 195, 232),
    "yellow_concrete": (235, 192, 34),
    "black_concrete": (26, 28, 32),
    "grass_block": (102, 158, 72),
    "dirt": (132, 96, 66),
    "birch_log": (222, 218, 208),
    "oak_log": (114, 88, 56),
    "birch_leaves": (108, 152, 76),
    "oak_leaves": (78, 130, 56),
    "iron_bars": (136, 144, 152),
    "iron_door": (214, 218, 222),
    "iron_trapdoor": (210, 214, 218),
    "iron_block": (215, 218, 222),
    "sea_lantern": (190, 238, 232),
    "shroomlight": (248, 180, 90),
    "red_stained_glass": (224, 48, 48),
    "end_rod": (245, 240, 228),
    "lightning_rod": (196, 124, 92),
    "waxed_copper_block": (192, 108, 78),
    "short_grass": (112, 168, 78),
    "fern": (92, 146, 68),
    "oxeye_daisy": (240, 242, 220),
    "cornflower": (76, 118, 218),
    "azure_bluet": (228, 236, 242),
}


def block_rgb(block_str):
    name = block_str.split("[")[0].replace("minecraft:", "")
    return BLOCK_COLORS.get(name, (180, 180, 180))


def render_preview(b: Builder, out_png):
    panel_w, panel_h = 240, 280
    W, H = panel_w * 3, panel_h
    buf = bytearray(W * H * 3)

    for py in range(H):
        t = py / H
        sr = int(138 + 70 * t)
        sg = int(186 + 48 * t)
        sb = int(235 + 15 * t)
        row_start = py * W * 3
        for px in range(W):
            idx = row_start + px * 3
            buf[idx] = sr
            buf[idx + 1] = sg
            buf[idx + 2] = sb

    def draw_proj(panel_idx, proj_fn, scale=2.55, cx_off=0, cy_off=0):
        zbuf = {}
        ox = panel_idx * panel_w + panel_w // 2 + cx_off
        oy = panel_h - 18 + cy_off
        for (x, y, z), blk in b.blocks.items():
            u, v, depth = proj_fn(x, y, z)
            sx = int(round(ox + u * scale))
            sy = int(round(oy - v * scale))
            r, g, bl = block_rgb(blk)
            shade = 0.82 + 0.18 * max(0.0, min(1.0, (y / 92.0) * 0.7 + 0.3))
            if (x, y + 1, z) not in b.blocks:
                shade *= 1.07
            if (x, y, z + 1) in b.blocks and (x + 1, y, z) in b.blocks:
                shade *= 0.86
            col = (
                min(255, int(r * shade)),
                min(255, int(g * shade)),
                min(255, int(bl * shade)),
            )
            rad_px = max(1, int(scale * 0.65))
            for dy in range(-rad_px, rad_px + 1):
                for dx in range(-rad_px, rad_px + 1):
                    px = sx + dx
                    py = sy + dy
                    if panel_idx * panel_w <= px < (panel_idx + 1) * panel_w and 0 <= py < panel_h:
                        key = (px, py)
                        if key not in zbuf or depth > zbuf[key]:
                            zbuf[key] = depth
                            idx = (py * W + px) * 3
                            buf[idx] = col[0]
                            buf[idx + 1] = col[1]
                            buf[idx + 2] = col[2]

    draw_proj(0, lambda x, y, z: (x - CX, y, z), scale=2.5)
    draw_proj(1, lambda x, y, z: (z - CZ, y, x), scale=2.5)

    ang = math.radians(34)
    elev = math.radians(16)
    ca, sa = math.cos(ang), math.sin(ang)
    ce, se = math.cos(elev), math.sin(elev)

    def iso(x, y, z):
        dx = x - CX
        dz = z - CZ
        rx = dx * ca - dz * sa
        rz = dx * sa + dz * ca
        ry = y * ce - rz * se
        depth = rz * ce + y * se
        return (rx, ry, depth)

    draw_proj(2, iso, scale=2.3, cy_off=-8)
    write_png(out_png, W, H, buf)


def main():
    b = Builder()
    surface_y = build_terrain_and_site(b)
    build_foundation_and_entrance(b)
    build_service_van(b)
    build_transformer_substation(b)
    build_site_props(b, surface_y)
    build_tower(b)
    build_nacelle(b)
    build_spinner_nose_cone(b)
    build_rotor_blades(b)

    xs = [p[0] for p in b.blocks]
    ys = [p[1] for p in b.blocks]
    zs = [p[2] for p in b.blocks]
    assert min(xs) >= 0 and min(ys) >= 0 and min(zs) >= 0, "Negative coordinates detected!"
    print(f"Total blocks: {len(b.blocks)}")
    print(f"Bounds X: [{min(xs)}, {max(xs)}], Y: [{min(ys)}, {max(ys)}], Z: [{min(zs)}, {max(zs)}]")

    schem = b.to_schematic()
    schem.save(OUT_DIR, "result", mcschematic.Version.JE_1_21_5)
    print(f"Saved {os.path.join(OUT_DIR, 'result.schem')}")

    preview_path = os.path.join(OUT_DIR, "preview.png")
    render_preview(b, preview_path)
    print(f"Rendered {preview_path}")


if __name__ == "__main__":
    main()
