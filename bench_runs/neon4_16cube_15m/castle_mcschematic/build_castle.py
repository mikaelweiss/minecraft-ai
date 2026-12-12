import math
import os
from builder_core import CastleBuilder, DIR_DELTA, OPP_DIR, hash_float

OUT_DIR = "/Volumes/The Vault/mcai-bench/runs/neon4_16cube_15m/castle_mcschematic"
CX = 34
CZ = 34


def build_terrain_and_courtyard_base(b: CastleBuilder):
    # Solid foundation at Y=0 across entire 69x69 footprint
    b.fill(0, 0, 0, 68, 0, 68, "minecraft:stone")

    # Outer grass & manicured perimeter at Y=1
    for x in range(0, 69):
        for z in range(0, 69):
            inside_walls = 7 <= x <= 61 and 7 <= z <= 61
            if inside_walls:
                b.set(x, 1, z, b.stone_wall_block(x, 1, z, base_y=1, palette="courtyard"))
            else:
                r = hash_float(x, 1, z, 77)
                # Stone footing apron right outside curtain walls
                near_wall = (5 <= x <= 63 and 5 <= z <= 63)
                if near_wall and r < 0.55:
                    b.set(x, 1, z, "minecraft:mossy_cobblestone" if r < 0.25 else "minecraft:cobblestone")
                elif r < 0.08:
                    b.set(x, 1, z, "minecraft:coarse_dirt")
                elif r < 0.14:
                    b.set(x, 1, z, "minecraft:moss_block")
                else:
                    b.set(x, 1, z, "minecraft:grass_block[snowy=false]")

    # Ceremonial South Approach Road outside Gatehouse (Z=61..68, X=31..37)
    for z in range(60, 69):
        for x in range(30, 39):
            if x in (30, 38):
                b.set(x, 1, z, "minecraft:stone_bricks")
            elif x == 34 and z % 2 == 0:
                b.set(x, 1, z, "minecraft:chiseled_stone_bricks")
            else:
                b.set(x, 1, z, b.stone_wall_block(x, 1, z, base_y=1, palette="road"))

    # Approach road flanking lantern pillars at Z=67
    for px in (29, 39):
        b.set(px, 1, 67, "minecraft:stone_bricks")
        b.set(px, 2, 67, "minecraft:stone_brick_wall")
        b.set(px, 3, 67, "minecraft:stone_brick_wall")
        b.set(px, 4, 67, "minecraft:stone_brick_wall")
        b.set(px, 5, 67, "minecraft:chiseled_stone_bricks")
        b.lantern(px, 6, 67, hanging=False)

    # Outer decorative shrubs/hedges outside corners
    for gx, gz in [(22, 66), (23, 66), (45, 66), (46, 66), (2, 34), (66, 34), (34, 2)]:
        b.set(gx, 2, gz, "minecraft:azalea_leaves[persistent=true]")
        b.set(gx, 1, gz, "minecraft:moss_block")


def build_curtain_walls(b: CastleBuilder):
    # Wall heights: solid Y=1..11, wall-walk at Y=11 (widens inward by 1 block), battlements Y=12..14

    # 1. NORTH CURTAIN WALL (Z=6..8, X=12..56)
    b.fill_textured(12, 1, 6, 56, 11, 8, palette="castle", base_y=1)
    # Inward widened walkway at Z=9, Y=11 with corbelled stone arches underneath
    b.fill_textured(12, 11, 9, 56, 11, 9, palette="castle", base_y=1)
    for x in range(13, 56):
        if x % 4 == 0:
            b.fill_textured(x, 2, 9, x, 10, 9, palette="castle", base_y=1)
        elif x % 4 == 1:
            b.set(x, 10, 9, "minecraft:stone_brick_stairs[facing=west,half=top,shape=straight]")
        elif x % 4 == 3:
            b.set(x, 10, 9, "minecraft:stone_brick_stairs[facing=east,half=top,shape=straight]")
    # Battlements & machicolations on North outer face (Z=6)
    for x in range(12, 57):
        b.set(x, 12, 6, "minecraft:stone_bricks")
        # Inner railing
        b.set(x, 12, 9, "minecraft:stone_brick_wall")
        # Crenellations: merlons 2 wide, embrasures 1 wide
        if (x - 12) % 3 != 2:
            b.set(x, 13, 6, b.stone_wall_block(x, 13, 6, palette="castle"))
            b.set(x, 14, 6, "minecraft:stone_brick_slab[type=bottom]")
        # Corbelled machicolation trim at Z=5, Y=10..11
        if x % 2 == 0:
            b.set(x, 10, 5, "minecraft:stone_brick_stairs[facing=south,half=top,shape=straight]")
            b.set(x, 11, 5, "minecraft:stone_brick_slab[type=top]")
        # Exterior buttresses every 6 blocks
        if x % 6 == 4 and 16 <= x <= 52:
            b.fill_textured(x, 1, 5, x, 9, 5, palette="castle", base_y=1)
            b.set(x, 10, 5, "minecraft:stone_brick_stairs[facing=south,half=bottom,shape=straight]")
            b.set(x, 1, 4, "minecraft:cobblestone")
            b.set(x, 2, 4, "minecraft:stone_brick_stairs[facing=south,half=bottom,shape=straight]")
        # Hanging banners on exterior North face
        if x % 8 == 2 and 16 <= x <= 52:
            col = "red" if (x // 8) % 2 == 0 else "yellow"
            b.wall_banner(x, 9, 5, "north", color=col)
            b.wall_banner(x, 8, 5, "north", color=col)
        # Carved arrow slits on North exterior wall (between buttresses)
        if x % 6 == 1 and 15 <= x <= 53:
            b.set(x, 5, 6, "minecraft:iron_bars")
            b.set(x, 6, 6, "minecraft:iron_bars")
            b.set(x, 5, 7, "minecraft:air")
            b.set(x, 6, 7, "minecraft:air")
        # Wall-walk lantern posts
        if x % 8 == 0 and 16 <= x <= 52:
            b.set(x, 13, 9, "minecraft:stone_brick_wall")
            b.lantern(x, 14, 9, hanging=False)

    # 2. SOUTH CURTAIN WALL (Z=60..62, X=12..25 and X=43..56)
    for seg_x1, seg_x2 in [(12, 25), (43, 56)]:
        b.fill_textured(seg_x1, 1, 60, seg_x2, 11, 62, palette="castle", base_y=1)
        b.fill_textured(seg_x1, 11, 59, seg_x2, 11, 59, palette="castle", base_y=1)
        for x in range(seg_x1, seg_x2 + 1):
            if x % 4 == 0:
                b.fill_textured(x, 2, 59, x, 10, 59, palette="castle", base_y=1)
            elif x % 4 == 1:
                b.set(x, 10, 59, "minecraft:stone_brick_stairs[facing=west,half=top,shape=straight]")
            elif x % 4 == 3:
                b.set(x, 10, 59, "minecraft:stone_brick_stairs[facing=east,half=top,shape=straight]")
            b.set(x, 12, 62, "minecraft:stone_bricks")
            b.set(x, 12, 59, "minecraft:stone_brick_wall")
            if (x - seg_x1) % 3 != 2:
                b.set(x, 13, 62, b.stone_wall_block(x, 13, 62, palette="castle"))
                b.set(x, 14, 62, "minecraft:stone_brick_slab[type=bottom]")
            if x % 2 == 0:
                b.set(x, 10, 63, "minecraft:stone_brick_stairs[facing=north,half=top,shape=straight]")
                b.set(x, 11, 63, "minecraft:stone_brick_slab[type=top]")
            if x in (16, 22, 46, 52):
                b.fill_textured(x, 1, 63, x, 9, 63, palette="castle", base_y=1)
                b.set(x, 10, 63, "minecraft:stone_brick_stairs[facing=north,half=bottom,shape=straight]")
                b.set(x, 1, 64, "minecraft:cobblestone")
                b.set(x, 2, 64, "minecraft:stone_brick_stairs[facing=north,half=bottom,shape=straight]")
            if x in (19, 49):
                b.wall_banner(x, 9, 63, "south", color="red")
                b.wall_banner(x, 8, 63, "south", color="yellow")
            if x in (18, 50):
                b.set(x, 13, 59, "minecraft:stone_brick_wall")
                b.lantern(x, 14, 59, hanging=False)

    # 3. WEST CURTAIN WALL (X=6..8, Z=12..56)
    b.fill_textured(6, 1, 12, 8, 11, 56, palette="castle", base_y=1)
    b.fill_textured(9, 11, 12, 9, 11, 56, palette="castle", base_y=1)
    for z in range(12, 57):
        # Corbel arches only where barracks roof doesn't occupy (Z < 38 or Z > 53)
        if z < 38 or z > 53:
            if z % 4 == 0:
                b.fill_textured(9, 2, z, 9, 10, z, palette="castle", base_y=1)
            elif z % 4 == 1:
                b.set(9, 10, z, "minecraft:stone_brick_stairs[facing=north,half=top,shape=straight]")
            elif z % 4 == 3:
                b.set(9, 10, z, "minecraft:stone_brick_stairs[facing=south,half=top,shape=straight]")
        b.set(6, 12, z, "minecraft:stone_bricks")
        b.set(9, 12, z, "minecraft:stone_brick_wall")
        if (z - 12) % 3 != 2:
            b.set(6, 13, z, b.stone_wall_block(6, 13, z, palette="castle"))
            b.set(6, 14, z, "minecraft:stone_brick_slab[type=bottom]")
        if z % 2 == 0:
            b.set(5, 10, z, "minecraft:stone_brick_stairs[facing=east,half=top,shape=straight]")
            b.set(5, 11, z, "minecraft:stone_brick_slab[type=top]")
        if z % 6 == 4 and 16 <= z <= 52:
            b.fill_textured(5, 1, z, 5, 9, z, palette="castle", base_y=1)
            b.set(5, 10, z, "minecraft:stone_brick_stairs[facing=east,half=bottom,shape=straight]")
            b.set(4, 1, z, "minecraft:cobblestone")
            b.set(4, 2, z, "minecraft:stone_brick_stairs[facing=east,half=bottom,shape=straight]")
        if z % 8 == 2 and 16 <= z <= 52:
            col = "red" if (z // 8) % 2 == 0 else "yellow"
            b.wall_banner(5, 9, z, "west", color=col)
            b.wall_banner(5, 8, z, "west", color=col)
        if z % 6 == 1 and 15 <= z <= 53:
            b.set(6, 5, z, "minecraft:iron_bars")
            b.set(6, 6, z, "minecraft:iron_bars")
            b.set(7, 5, z, "minecraft:air")
            b.set(7, 6, z, "minecraft:air")
        if z % 8 == 0 and 16 <= z <= 52:
            b.set(9, 13, z, "minecraft:stone_brick_wall")
            b.lantern(9, 14, z, hanging=False)

    # 4. EAST CURTAIN WALL (X=60..62, Z=12..56)
    b.fill_textured(60, 1, 12, 62, 11, 56, palette="castle", base_y=1)
    b.fill_textured(59, 11, 12, 59, 11, 56, palette="castle", base_y=1)
    for z in range(12, 57):
        if z < 38 or z > 53:
            if z % 4 == 0:
                b.fill_textured(59, 2, z, 59, 10, z, palette="castle", base_y=1)
            elif z % 4 == 1:
                b.set(59, 10, z, "minecraft:stone_brick_stairs[facing=north,half=top,shape=straight]")
            elif z % 4 == 3:
                b.set(59, 10, z, "minecraft:stone_brick_stairs[facing=south,half=top,shape=straight]")
        b.set(62, 12, z, "minecraft:stone_bricks")
        b.set(59, 12, z, "minecraft:stone_brick_wall")
        if (z - 12) % 3 != 2:
            b.set(62, 13, z, b.stone_wall_block(62, 13, z, palette="castle"))
            b.set(62, 14, z, "minecraft:stone_brick_slab[type=bottom]")
        if z % 2 == 0:
            b.set(63, 10, z, "minecraft:stone_brick_stairs[facing=west,half=top,shape=straight]")
            b.set(63, 11, z, "minecraft:stone_brick_slab[type=top]")
        if z % 6 == 4 and 16 <= z <= 52:
            b.fill_textured(63, 1, z, 63, 9, z, palette="castle", base_y=1)
            b.set(63, 10, z, "minecraft:stone_brick_stairs[facing=west,half=bottom,shape=straight]")
            b.set(64, 1, z, "minecraft:cobblestone")
            b.set(64, 2, z, "minecraft:stone_brick_stairs[facing=west,half=bottom,shape=straight]")
        if z % 8 == 2 and 16 <= z <= 52:
            col = "red" if (z // 8) % 2 == 0 else "yellow"
            b.wall_banner(63, 9, z, "east", color=col)
            b.wall_banner(63, 8, z, "east", color=col)
        if z % 6 == 1 and 15 <= z <= 53:
            b.set(62, 5, z, "minecraft:iron_bars")
            b.set(62, 6, z, "minecraft:iron_bars")
            b.set(61, 5, z, "minecraft:air")
            b.set(61, 6, z, "minecraft:air")
        if z % 8 == 0 and 16 <= z <= 52:
            b.set(59, 13, z, "minecraft:stone_brick_wall")
            b.lantern(59, 14, z, hanging=False)

    # Interior Curtain Wall-Walk Access Staircases (West & East walls, climbing North from Z=34 -> Z=25)
    # West stair: X=10..11, Z=34 (Y=2) -> Z=25 (Y=11), landing onto X=9..11, Z=23..24 at Y=11
    b.fill_textured(10, 1, 22, 11, 11, 24, palette="castle", base_y=1)
    b.clear(10, 12, 22, 11, 15, 24)
    # Open railing on West wall-walk at landing Z=22..24
    b.clear(9, 12, 22, 9, 14, 24)
    b.straight_stair(10, 1, 34, "north", 10, width=2, mat="stone_brick", solid_under=True, headroom=4)
    # Low parapet along East edge of stair landing
    for z in range(22, 25):
        b.set(11, 12, z, "minecraft:stone_brick_wall")
    b.set(11, 12, 22, "minecraft:stone_bricks")
    b.lantern(11, 13, 22, hanging=False)

    # East stair: X=57..58, Z=34 (Y=2) -> Z=25 (Y=11), landing onto X=57..59, Z=23..24 at Y=11
    b.fill_textured(57, 1, 22, 58, 11, 24, palette="castle", base_y=1)
    b.clear(57, 12, 22, 58, 15, 24)
    b.clear(59, 12, 22, 59, 14, 24)
    b.straight_stair(57, 1, 34, "north", 10, width=2, mat="stone_brick", solid_under=True, headroom=4)
    for z in range(22, 25):
        b.set(57, 12, z, "minecraft:stone_brick_wall")
    b.set(57, 12, 22, "minecraft:stone_bricks")
    b.lantern(57, 13, 22, hanging=False)


def build_corner_tower(b: CastleBuilder, cx: int, cz: int, corner: str):
    """
    Build a cylindrical stone corner tower (outer radius 6, interior radius 4)
    with floors at Y=1, 11, 17, 23, interior spiral staircase, wall-walk archways,
    corbelled battlements, conical deepslate spire roof, and interior furnishings.
    """
    R_OUT = 6.1
    R_IN = 3.9

    # 1. Tower cylinder shell (Y=1..23) & clear interior
    for dx in range(-7, 8):
        for dz in range(-7, 8):
            d2 = dx * dx + dz * dz
            x, z = cx + dx, cz + dz
            if d2 <= R_IN * R_IN:
                # Interior floors & air
                b.set(x, 1, z, "minecraft:stone_bricks" if (dx + dz) % 2 == 0 else "minecraft:polished_andesite")
                b.clear(x, 2, z, x, 10, z)
                b.set(x, 11, z, "minecraft:spruce_planks")
                b.clear(x, 12, z, x, 16, z)
                b.set(x, 17, z, "minecraft:spruce_planks")
                b.clear(x, 18, z, x, 22, z)
                b.set(x, 23, z, "minecraft:stone_bricks")
                b.clear(x, 24, z, x, 38, z)
            elif d2 <= R_OUT * R_OUT:
                for y in range(1, 24):
                    # Decorative stone banding at Y=7, 15, 22
                    if y in (7, 15, 22):
                        b.set(x, y, z, "minecraft:chiseled_stone_bricks" if (dx + dz) % 2 == 0 else "minecraft:polished_andesite")
                    else:
                        b.set(x, y, z, b.stone_wall_block(x, y, z, base_y=1, palette="castle"))

    # 2. Plinth footing around base (Y=1..2)
    for dx in range(-7, 8):
        for dz in range(-7, 8):
            d2 = dx * dx + dz * dz
            if R_OUT * R_OUT < d2 <= 6.8 * 6.8:
                x, z = cx + dx, cz + dz
                if 0 <= x <= 68 and 0 <= z <= 68:
                    b.set(x, 1, z, "minecraft:cobblestone")
                    b.set(x, 2, z, "minecraft:stone_brick_slab[type=bottom]")

    # 3. Corbelled Battlement Crown (Y=22..25)
    for dx in range(-7, 8):
        for dz in range(-7, 8):
            d2 = dx * dx + dz * dz
            x, z = cx + dx, cz + dz
            if not (0 <= x <= 68 and 0 <= z <= 68):
                continue
            if 5.6 * 5.6 < d2 <= 6.8 * 6.8:
                # Corbel overhang
                b.set(x, 23, z, "minecraft:stone_bricks")
                b.set(x, 24, z, "minecraft:stone_bricks")
                # Alternating merlons around perimeter angle
                ang = int(round((math.atan2(dz, dx) + math.pi) / (math.pi / 8)))
                if ang % 2 == 0:
                    b.set(x, 25, z, b.stone_wall_block(x, 25, z, palette="castle"))
                    b.set(x, 26, z, "minecraft:stone_brick_slab[type=bottom]")
                else:
                    b.set(x, 25, z, "minecraft:stone_brick_slab[type=bottom]")
                # Corbel bracket below
                if d2 > R_OUT * R_OUT:
                    b.set(x, 22, z, "minecraft:cobblestone_wall" if (dx + dz) % 2 == 0 else "minecraft:stone_bricks")

    # 4. Conical Deepslate Tile Spire Roof (Y=25..36) + Finial (Y=37..39)
    # Supported by 4 stone-brick pillars at diagonals inside crown so roof lookout is open & walkable!
    for pdx, pdz in [(-3, -3), (3, -3), (-3, 3), (3, 3)]:
        b.fill(cx + pdx, 24, cz + pdz, cx + pdx, 27, cz + pdz, "minecraft:stone_bricks")
    for y in range(26, 37):
        t = (y - 26) / 10.0
        r_layer = max(0.6, 5.8 * (1.0 - t))
        r_inner = max(0.0, r_layer - 1.2)
        for dx in range(-6, 7):
            for dz in range(-6, 7):
                dist = math.hypot(dx, dz)
                if r_inner <= dist <= r_layer:
                    b.set(cx + dx, y, cz + dz, b.stone_wall_block(cx + dx, y, cz + dz, palette="roof"))
    # Spire tip & gilded finial
    b.set(cx, 36, cz, "minecraft:deepslate_tiles")
    b.set(cx, 37, cz, "minecraft:gold_block")
    b.set(cx, 38, cz, "minecraft:lightning_rod[facing=up]")
    b.set(cx, 39, cz, "minecraft:lightning_rod[facing=up]")

    # 5. Arrow Slit Windows at Y=4..6 and Y=19..20 on all 4 cardinal sides
    for d, (dx, dz) in DIR_DELTA.items():
        for wy in (4, 19):
            # Carve embrasure inside and narrow vertical slit through outer wall
            for dist in (4, 5, 6):
                wx, wz = cx + dx * dist, cz + dz * dist
                if dist == 4:
                    b.clear(wx, wy, wz, wx, wy + 1, wz)
                else:
                    b.set(wx, wy, wz, "minecraft:iron_bars")
                    b.set(wx, wy + 1, wz, "minecraft:iron_bars")

    # 6. Wall-Walk Archways (Y=11..14) connecting cleanly to BOTH adjacent curtain walls
    # Keep outer parapet solid (X=6, X=62, Z=6, Z=62) and carve the 2-wide inner walkway cleanly!
    if "N" in corner:
        ax1, ax2 = (7, 8) if "W" in corner else (60, 61)
        b.clear(ax1, 12, cz + 3, ax2, 14, cz + 6)
        b.fill(ax1, 11, cz + 3, ax2, 11, cz + 6, "minecraft:stone_bricks")
    if "S" in corner:
        ax1, ax2 = (7, 8) if "W" in corner else (60, 61)
        b.clear(ax1, 12, cz - 6, ax2, 14, cz - 3)
        b.fill(ax1, 11, cz - 6, ax2, 11, cz - 3, "minecraft:stone_bricks")
    if "W" in corner:
        az1, az2 = (7, 8) if "N" in corner else (60, 61)
        b.clear(cx + 3, 12, az1, cx + 6, 14, az2)
        b.fill(cx + 3, 11, az1, cx + 6, 11, az2, "minecraft:stone_bricks")
    if "E" in corner:
        az1, az2 = (7, 8) if "N" in corner else (60, 61)
        b.clear(cx - 6, 12, az1, cx - 3, 14, az2)
        b.fill(cx - 6, 11, az1, cx - 3, 11, az2, "minecraft:stone_bricks")

    # 7. Ground Floor Entrance Doorway facing inward into the bailey (Y=2..4)
    if corner == "NW":
        # Open South-East at X=cx+2, Z=cz+4..6 -> straight into inner ward at (9, 13)
        b.clear(cx + 2, 2, cz + 3, cx + 2, 4, cz + 6)
        b.fill(cx + 2, 1, cz + 3, cx + 2, 1, cz + 6, "minecraft:stone_bricks")
        b.door(cx + 2, 2, cz + 5, "north", hinge="left", mat="spruce")
        b.lantern(cx + 2, 4, cz + 6, hanging=False) if False else b.wall_torch(cx + 3, 4, cz + 6, "south")
    elif corner == "NE":
        b.clear(cx - 2, 2, cz + 3, cx - 2, 4, cz + 6)
        b.fill(cx - 2, 1, cz + 3, cx - 2, 1, cz + 6, "minecraft:stone_bricks")
        b.door(cx - 2, 2, cz + 5, "north", hinge="right", mat="spruce")
        b.wall_torch(cx - 3, 4, cz + 6, "south")
    elif corner == "SW":
        b.clear(cx + 2, 2, cz - 6, cx + 2, 4, cz - 3)
        b.fill(cx + 2, 1, cz - 6, cx + 2, 1, cz - 3, "minecraft:stone_bricks")
        b.door(cx + 2, 2, cz - 5, "south", hinge="right", mat="spruce")
        b.wall_torch(cx + 3, 4, cz - 6, "north")
    elif corner == "SE":
        b.clear(cx - 2, 2, cz - 6, cx - 2, 4, cz - 3)
        b.fill(cx - 2, 1, cz - 6, cx - 2, 1, cz - 3, "minecraft:stone_bricks")
        b.door(cx - 2, 2, cz - 5, "south", hinge="left", mat="spruce")
        b.wall_torch(cx - 3, 4, cz - 6, "north")

    # 8. Interior Spiral Staircase around central 1x1 column (cx, cz) from Y=2 to Y=23
    # Using a clean 12-position clockwise ring at radius 1..2 with wide 2-block steps & cleared headroom!
    b.fill(cx, 1, cz, cx, 26, cz, "minecraft:stone_bricks")
    # 12-step ring: (dx, dz, stair_facing)
    ring = [
        (1, -2, "south"), (2, -1, "south"), (2, 0, "south"), (2, 1, "west"),
        (1, 2, "west"), (0, 2, "west"), (-1, 2, "north"), (-2, 1, "north"),
        (-2, 0, "north"), (-2, -1, "east"), (-1, -2, "east"), (0, -2, "east"),
    ]
    # Inner corner fillers for solid continuous spiral steps
    inner_map = {
        0: (1, -1), 1: (1, -1), 2: (1, 0), 3: (1, 1),
        4: (1, 1), 5: (0, 1), 6: (-1, 1), 7: (-1, 1),
        8: (-1, 0), 9: (-1, -1), 10: (-1, -1), 11: (0, -1),
    }
    for i in range(22):  # Y = 2 .. 23
        y = 2 + i
        idx = i % len(ring)
        dx, dz, facing = ring[idx]
        idx_prev = (i - 1) % len(ring)
        # Clear 4 blocks headroom above step (and carve through floor slabs cleanly!)
        for dy in (1, 2, 3, 4):
            b.set(cx + dx, y + dy, cz + dz, "minecraft:air")
            ix, iz = inner_map[idx]
            b.set(cx + ix, y + dy, cz + iz, "minecraft:air")
        # Place step
        b.set(cx + dx, y, cz + dz, f"minecraft:stone_brick_stairs[facing={facing},half=bottom,shape=straight]")
        b.walkable_stairs.append((cx + dx, y, cz + dz))
        ix, iz = inner_map[idx]
        b.set(cx + ix, y, cz + iz, "minecraft:stone_brick_slab[type=top]")

    # 9. Interior Furnishings & Lighting inside Corner Tower
    # Ground floor storage crates & lantern
    b.set(cx - 3, 2, cz, "minecraft:barrel[facing=up,open=false]")
    b.set(cx - 3, 2, cz - 1, "minecraft:chest[facing=east,type=single]")
    b.lantern(cx - 3, 3, cz, hanging=False)
    b.wall_torch(cx, 5, cz - 1, "north")
    b.wall_torch(cx, 14, cz + 1, "south")
    # Upper watch room (Y=17): map/watch lectern, chest, lantern
    b.set(cx + 3, 18, cz, "minecraft:lectern[facing=west,has_book=true]")
    b.set(cx - 3, 18, cz, "minecraft:chest[facing=east,type=single]")
    b.lantern(cx + 3, 19, cz + 1, hanging=False) if not b.get(cx + 3, 18, cz + 1) == "minecraft:air" else b.set(cx + 3, 18, cz + 1, "minecraft:barrel[facing=up,open=false]")
    b.lantern(cx + 3, 19, cz + 1, hanging=False)
    # Roof lookout lanterns
    for ldx, ldz in [(-3, -3), (3, -3), (-3, 3), (3, 3)]:
        b.lantern(cx + ldx, 28, cz + ldz, hanging=False) if False else b.wall_torch(cx + (2 if ldx > 0 else -2), 25, cz + ldz, "west" if ldx > 0 else "east")

    # 10. Exterior Hanging Banners on outer faces of Corner Tower
    if "N" in corner:
        b.wall_banner(cx, 16, cz - 7, "north", color="red")
        b.wall_banner(cx, 15, cz - 7, "north", color="yellow")
    if "S" in corner:
        b.wall_banner(cx, 16, cz + 7, "south", color="red")
        b.wall_banner(cx, 15, cz + 7, "south", color="yellow")
    if "W" in corner:
        b.wall_banner(cx - 7, 16, cz, "west", color="red")
        b.wall_banner(cx - 7, 15, cz, "west", color="yellow")
    if "E" in corner:
        b.wall_banner(cx + 7, 16, cz, "east", color="red")
        b.wall_banner(cx + 7, 15, cz, "east", color="yellow")


def build_gatehouse(b: CastleBuilder):
    """
    Twin-towered South Gatehouse (X: 25..43, Z: 56..65) with:
    - Chamfered flanking barbican towers (Y=1..21 + peaked deepslate roofs to Y=29)
    - Vaulted gate passage (X=31..37, Z=56..64, Y=2..7)
    - Outer raised iron portcullis (Z=63)
    - Inner framed dark oak double doors (Z=56, X=33..34, outer hinges)
    - Murder holes & Portcullis Winch Room above (Y=8..13)
    - Flanking ground guardrooms & wall-walk connections
    - Machicolated upper gallery bridge with royal crest banners
    """
    # 1. Twin Flanking Gatehouse Towers: West (25..30, 56..65), East (38..43, 56..65)
    for tx1, tx2, side in [(25, 30, "W"), (38, 43, "E")]:
        # Solid shell with chamfered front outer corners at Z=65
        for x in range(tx1, tx2 + 1):
            for z in range(56, 66):
                # Chamfer front outer corners
                if z == 65 and x in (tx1, tx2):
                    continue
                is_wall = (
                    x in (tx1, tx2)
                    or z in (56, 65)
                    or (z == 64 and x in (tx1, tx2))
                )
                for y in range(1, 22):
                    if is_wall:
                        if y in (7, 14, 20):
                            b.set(x, y, z, "minecraft:chiseled_stone_bricks" if (x + z) % 2 == 0 else "minecraft:polished_andesite")
                        else:
                            b.set(x, y, z, b.stone_wall_block(x, y, z, base_y=1, palette="castle"))
                    else:
                        if y == 1:
                            b.set(x, y, z, "minecraft:stone_bricks")
                        elif y in (8, 15, 21):
                            b.set(x, y, z, "minecraft:spruce_planks" if y < 21 else "minecraft:stone_bricks")
                        else:
                            b.set(x, y, z, "minecraft:air")

        # Crenellations around Gate Tower crown (Y=22..24)
        for x in range(tx1, tx2 + 1):
            for z in range(56, 66):
                if z == 65 and x in (tx1, tx2):
                    continue
                is_edge = x in (tx1, tx2) or z in (56, 65) or (z == 64 and x in (tx1, tx2))
                if is_edge:
                    b.set(x, 22, z, "minecraft:stone_bricks")
                    if (x + z) % 2 == 0:
                        b.set(x, 23, z, b.stone_wall_block(x, 23, z, palette="castle"))
                        b.set(x, 24, z, "minecraft:stone_brick_slab[type=bottom]")

        # Peaked Deepslate Pyramidal Roof (Y=23..29) + Finial
        for layer in range(6):
            y = 23 + layer
            rx1 = tx1 + 1 + (layer // 2)
            rx2 = tx2 - 1 - (layer // 2)
            rz1 = 57 + layer
            rz2 = 64 - layer
            if rx1 > rx2 or rz1 > rz2:
                break
            for x in range(rx1, rx2 + 1):
                for z in range(rz1, rz2 + 1):
                    if x in (rx1, rx2) or z in (rz1, rz2) or layer >= 4:
                        b.set(x, y, z, b.stone_wall_block(x, y, z, palette="roof"))
        # Roof ridge finial
        mid_x = (tx1 + tx2) // 2
        b.set(mid_x, 28, 60, "minecraft:deepslate_tiles")
        b.set(mid_x, 28, 61, "minecraft:deepslate_tiles")
        b.set(mid_x, 29, 60, "minecraft:gold_block")
        b.set(mid_x, 30, 60, "minecraft:lightning_rod[facing=up]")

        # Arrow slits on front South face (Z=65)
        for wy in (4, 11, 17):
            b.set(tx1 + 2, wy, 65, "minecraft:iron_bars")
            b.set(tx1 + 2, wy + 1, 65, "minecraft:iron_bars")
            b.set(tx1 + 3, wy, 65, "minecraft:iron_bars")
            b.set(tx1 + 3, wy + 1, 65, "minecraft:iron_bars")

        # Hanging exterior banners on front of gate towers
        b.wall_banner(tx1 + 2, 16, 66, "south", color="red")
        b.wall_banner(tx1 + 2, 15, 66, "south", color="red")
        b.wall_banner(tx1 + 3, 16, 66, "south", color="yellow")
        b.wall_banner(tx1 + 3, 15, 66, "south", color="yellow")

        # Ground Guardroom entrance door from Courtyard (Z=56, facing south)
        door_x = tx1 + 2 if side == "W" else tx1 + 3
        b.clear(door_x, 2, 56, door_x, 4, 56)
        b.door(door_x, 2, 56, "south", hinge="left" if side == "W" else "right", mat="spruce")
        b.wall_torch(door_x + (1 if side == "W" else -1), 4, 55, "north")

        # Ground Guardroom furnishings (Y=2)
        b.set(tx1 + 1, 2, 63, "minecraft:chest[facing=north,type=single]")
        b.set(tx2 - 1, 2, 63, "minecraft:barrel[facing=up,open=false]")
        b.lantern(tx2 - 1, 3, 63, hanging=False)
        b.set(tx1 + 2, 2, 62, "minecraft:spruce_planks")
        b.chair(tx1 + 2, 2, 61, "south", mat="spruce")

        # Connect Curtain Wall-Walk (Y=11) into Gate Tower at Y=11 (X=25 for W, X=43 for E)
        wall_x = tx1 if side == "W" else tx2
        b.clear(wall_x, 12, 59, wall_x, 14, 61)
        b.fill(wall_x, 11, 59, wall_x, 11, 61, "minecraft:stone_bricks")

        # Connect Gate Tower (Y=8..11) to Portcullis Winch Room (Y=8) via 3-step stair!
        in_x = tx2 if side == "W" else tx1
        b.clear(in_x, 9, 59, in_x, 12, 61)
        b.fill(in_x, 8, 59, in_x, 8, 61, "minecraft:spruce_planks")
        # Internal stair inside tower from Y=8 up to Y=11 wall-walk landing
        if side == "W":
            b.fill(26, 11, 59, 27, 11, 61, "minecraft:spruce_planks")
            b.clear(26, 12, 59, 27, 14, 61)
            for s in range(3):
                b.set(29 - s, 9 + s, 60, "minecraft:spruce_stairs[facing=west,half=bottom,shape=straight]")
                b.walkable_stairs.append((29 - s, 9 + s, 60))
                b.clear(29 - s, 10 + s, 60, 29 - s, 13 + s, 60)
        else:
            b.fill(41, 11, 59, 42, 11, 61, "minecraft:spruce_planks")
            b.clear(41, 12, 59, 42, 14, 61)
            for s in range(3):
                b.set(39 + s, 9 + s, 60, "minecraft:spruce_stairs[facing=east,half=bottom,shape=straight]")
                b.walkable_stairs.append((39 + s, 9 + s, 60))
                b.clear(39 + s, 10 + s, 60, 39 + s, 13 + s, 60)

        # Ladder along back corner connecting Ground Guardroom (Y=2) -> Winch Floor (Y=8) -> Upper Watch (Y=15)
        lad_x = tx1 + 1 if side == "W" else tx2 - 1
        for y in range(2, 21):
            b.set(lad_x, y, 57, "minecraft:ladder[facing=south]")
            b.set(lad_x, y, 58, "minecraft:air")

    # 2. Central Gatehouse Arch Passage (X=31..37, Z=56..64)
    # Floor road through gatehouse
    for x in range(31, 38):
        for z in range(56, 65):
            b.set(x, 1, z, b.stone_wall_block(x, 1, z, base_y=1, palette="road"))
            b.clear(x, 2, z, x, 7, z)

    # Vaulted ceiling slab at Y=7 (becomes floor of Winch Room at Y=8!)
    b.fill_textured(31, 7, 56, 37, 8, 64, palette="castle", base_y=1)
    # Carve grand vaulted arch ribs along Z=56..64
    for z in range(56, 65):
        b.arch_ew(31, 37, 1, 6, z)
    # Reinforce outer arch facade at Z=64 with recessed dark stone trim
    b.set(31, 6, 64, "minecraft:deepslate_brick_stairs[facing=west,half=top,shape=straight]")
    b.set(37, 6, 64, "minecraft:deepslate_brick_stairs[facing=east,half=top,shape=straight]")
    b.set(32, 7, 64, "minecraft:deepslate_brick_stairs[facing=west,half=top,shape=straight]")
    b.set(36, 7, 64, "minecraft:deepslate_brick_stairs[facing=east,half=top,shape=straight]")
    b.set(34, 7, 64, "minecraft:chiseled_stone_bricks")

    # Outer Raised Iron Portcullis at Z=63 (headroom Y=2..4 completely clear!)
    for x in range(32, 37):
        b.set(x, 6, 63, "minecraft:stripped_dark_oak_log[axis=x]")
        b.set(x, 5, 63, "minecraft:iron_bars")
    # Spikes / fence bottom accents at X=32, 34, 36? Keep Y=5 iron bars clean so Y=2..4 is full 3-block headroom!

    # Murder Holes in ceiling at Z=60 (Y=7..8)
    for x in (33, 34, 35):
        b.set(x, 7, 60, "minecraft:iron_bars")
        b.set(x, 8, 60, "minecraft:iron_bars")

    # Inner Grand Framed Double Dark Oak Doors at Z=56 (X=33..34, Y=2..3)
    b.fill_textured(31, 2, 56, 32, 6, 56, palette="castle", base_y=1)
    b.fill_textured(36, 2, 56, 37, 6, 56, palette="castle", base_y=1)
    b.fill_textured(33, 4, 56, 35, 6, 56, palette="castle", base_y=1)
    # Carve neat 2-wide door opening at X=33..34, Y=2..3 (wait: symmetric around CX=34 -> X=33..34 or 33..35?)
    # Let's center double doors at X=33..34 and frame X=32 and X=35 cleanly!
    b.fill(32, 2, 56, 32, 4, 56, "minecraft:polished_deepslate")
    b.fill(35, 2, 56, 35, 4, 56, "minecraft:polished_deepslate")
    b.fill(32, 4, 56, 35, 4, 56, "minecraft:polished_deepslate")
    b.clear(33, 2, 56, 34, 3, 56)
    b.double_door_ew_wall(33, 2, 56, facing="north", mat="dark_oak")
    # Decorative arched iron transom above doors at Y=5
    b.set(33, 5, 56, "minecraft:iron_bars")
    b.set(34, 5, 56, "minecraft:iron_bars")
    # Flanking courtyard lanterns on gatehouse inner face
    b.wall_torch(32, 4, 55, "north")
    b.wall_torch(35, 4, 55, "north")
    b.lantern(32, 5, 64, hanging=True)
    b.lantern(36, 5, 64, hanging=True)

    # 3. Portcullis Winch Room above gate passage (X=31..37, Z=56..64, Y=9..13)
    b.clear(31, 9, 57, 37, 13, 63)
    b.fill_textured(31, 9, 56, 37, 14, 56, palette="castle", base_y=1)
    b.fill_textured(31, 9, 64, 37, 14, 64, palette="castle", base_y=1)
    # Ceiling of winch room / floor of upper bridge at Y=14
    b.fill_textured(31, 14, 56, 37, 14, 64, palette="castle", base_y=1)
    # Winch Drum & Chains at Z=62..63
    for x in range(32, 37):
        b.set(x, 10, 62, "minecraft:stripped_dark_oak_log[axis=x]")
    b.set(31, 9, 62, "minecraft:oak_fence")
    b.set(31, 10, 62, "minecraft:grindstone[face=wall,facing=east]")
    b.set(37, 9, 62, "minecraft:oak_fence")
    b.set(37, 10, 62, "minecraft:lever[face=wall,facing=west,powered=false]")
    for cx_chain in (32, 36):
        b.set(cx_chain, 9, 63, "minecraft:chain[axis=y,waterlogged=false]")
        b.set(cx_chain, 8, 63, "minecraft:chain[axis=y,waterlogged=false]")
        b.set(cx_chain, 7, 63, "minecraft:chain[axis=y,waterlogged=false]")
    # Arrow slits & lanterns in Winch Room
    for ax in (32, 34, 36):
        b.set(ax, 10, 64, "minecraft:iron_bars")
        b.set(ax, 11, 64, "minecraft:iron_bars")
    b.set(34, 10, 56, "minecraft:iron_bars")
    b.set(34, 11, 56, "minecraft:iron_bars")
    b.chain_lantern(34, 59, 14, 12)
    b.set(32, 9, 57, "minecraft:barrel[facing=up,open=false]")
    b.set(36, 9, 57, "minecraft:chest[facing=south,type=single]")

    # 4. Upper Gatehouse Bridge & Crenellated Gallery (Y=14..18)
    b.clear(31, 15, 57, 37, 19, 63)
    for x in range(31, 38):
        b.set(x, 15, 64, "minecraft:stone_bricks")
        b.set(x, 15, 56, "minecraft:stone_brick_wall")
        if x % 2 == 1:
            b.set(x, 16, 64, "minecraft:stone_bricks")
            b.set(x, 17, 64, "minecraft:stone_brick_slab[type=bottom]")
        # Corbels projecting South over gatehouse archway
        if x % 2 == 1:
            b.set(x, 13, 65, "minecraft:stone_brick_stairs[facing=north,half=top,shape=straight]")
            b.set(x, 14, 65, "minecraft:stone_brick_slab[type=top]")
    # Royal Crest Centerpiece Banner above Gatehouse Archway
    b.wall_banner(34, 13, 65, "south", color="red")
    b.wall_banner(34, 12, 65, "south", color="yellow")
    b.wall_banner(33, 12, 65, "south", color="red")
    b.wall_banner(35, 12, 65, "south", color="red")
    # Open archways from Gatehouse Upper Gallery into Gate Towers (Y=15)
    b.clear(30, 15, 59, 30, 17, 61)
    b.clear(38, 15, 59, 38, 17, 61)
    b.lantern(31, 16, 56, hanging=False)
    b.lantern(37, 16, 56, hanging=False)


def build_bailey_wings(b: CastleBuilder):
    """
    West Bailey Wing: Guard Barracks (X: 9..18, Z: 38..53, Y=1..10)
    East Bailey Wing: Armory & Forge (X: 50..59, Z: 38..53, Y=1..10)
    Both share the curtain walls as their back walls and tuck cleanly under the Y=11 wall-walks.
    """
    # ==================== WEST BAILEY: GUARD BARRACKS ====================
    # Walls: North Z=38, South Z=53, East X=18 (courtyard facade), Back is West curtain wall X=8
    b.fill_textured(9, 1, 38, 18, 6, 38, palette="castle", base_y=1)
    b.fill_textured(9, 1, 53, 18, 6, 53, palette="castle", base_y=1)
    b.fill_textured(18, 1, 38, 18, 6, 53, palette="castle", base_y=1)
    # Timber framing posts on Courtyard facade (X=18)
    for z in (38, 43, 48, 53):
        b.fill(18, 2, z, 18, 6, z, "minecraft:stripped_spruce_log[axis=y]")
    # Floor & Ceiling
    b.fill(9, 1, 39, 17, 1, 52, "minecraft:spruce_planks")
    b.clear(9, 2, 39, 17, 6, 52)
    b.fill(9, 7, 39, 18, 7, 52, "minecraft:spruce_planks")
    # Exposed ceiling rafters
    for z in (41, 45, 49):
        b.fill(9, 6, z, 17, 6, z, "minecraft:stripped_dark_oak_log[axis=x]")

    # Sloped Deepslate Tile Lean-to Roof rising from X=19 (Y=7) up to X=9 (Y=10)
    for step in range(4):
        rx = 18 - step * 3
        ry = 7 + step
        for dx in range(3):
            xx = rx - dx
            if xx < 9:
                continue
            for z in range(38, 54):
                if dx == 0:
                    b.set(xx, ry, z, "minecraft:deepslate_tile_stairs[facing=west,half=bottom,shape=straight]")
                else:
                    b.set(xx, ry, z, b.stone_wall_block(xx, ry, z, palette="roof"))
                # Fill gable ends at Z=38 and Z=53
                if z in (38, 53):
                    for fy in range(7, ry):
                        b.set(xx, fy, z, b.stone_wall_block(xx, fy, z, palette="castle"))
    # Roof eave overhang at X=19
    for z in range(38, 54):
        b.set(19, 6, z, "minecraft:deepslate_tile_stairs[facing=west,half=top,shape=straight]")

    # Framed Double Spruce Doors facing East into Courtyard (X=18, Z=45..46)
    b.clear(18, 2, 45, 18, 3, 46)
    b.double_door_ns_wall(18, 2, 45, facing="west", mat="spruce")
    b.set(18, 4, 45, "minecraft:stripped_dark_oak_log[axis=z]")
    b.set(18, 4, 46, "minecraft:stripped_dark_oak_log[axis=z]")
    b.lantern(19, 4, 44, hanging=False) if False else b.wall_torch(19, 4, 44, "east")
    b.wall_torch(19, 4, 47, "east")
    # Facade windows on X=18
    for wz in (40, 41, 50, 51):
        b.set(18, 3, wz, "minecraft:glass_pane")
        b.set(18, 4, wz, "minecraft:glass_pane")
        b.set(19, 2, wz, "minecraft:spruce_trapdoor[facing=east,half=top,open=true]")

    # Barracks Interior Furnishings:
    # 6 Guard Beds: 3 along North wall (Z=39 head, Z=40 foot), 3 along South wall (Z=52 head, Z=51 foot)
    for bx in (10, 13, 16):
        b.bed(bx, 2, 39, "north", color="red")
        b.set(bx, 2, 41, "minecraft:chest[facing=south,type=single]")
        b.bed(bx, 2, 52, "south", color="red")
        b.set(bx, 2, 50, "minecraft:chest[facing=north,type=single]")
    # Nightstands with lanterns between beds
    for nx in (11, 14):
        b.set(nx, 2, 39, "minecraft:barrel[facing=up,open=false]")
        b.lantern(nx, 3, 39, hanging=False)
        b.set(nx, 2, 52, "minecraft:barrel[facing=up,open=false]")
        b.lantern(nx, 3, 52, hanging=False)

    # Barracks Hearth Fireplace against West Wall (X=9..10, Z=44..48)
    b.fill(9, 1, 44, 10, 1, 48, "minecraft:cobblestone")
    b.fill(9, 2, 44, 10, 4, 44, "minecraft:stone_bricks")
    b.fill(9, 2, 48, 10, 4, 48, "minecraft:stone_bricks")
    b.fill(9, 4, 45, 10, 5, 47, "minecraft:stone_bricks")
    b.set(9, 2, 45, "minecraft:campfire[facing=east,lit=true,signal_fire=false]")
    b.set(9, 2, 46, "minecraft:campfire[facing=east,lit=true,signal_fire=false]")
    b.set(9, 2, 47, "minecraft:campfire[facing=east,lit=true,signal_fire=false]")
    b.set(10, 2, 46, "minecraft:iron_bars")
    b.set(10, 3, 45, "minecraft:stone_brick_stairs[facing=north,half=top,shape=straight]")
    b.set(10, 3, 47, "minecraft:stone_brick_stairs[facing=south,half=top,shape=straight]")
    b.lantern(10, 5, 44, hanging=False)
    b.lantern(10, 5, 48, hanging=False)

    # Barracks Mess Table & Benches (X=13..14, Z=44..47)
    for z in range(44, 48):
        b.set(13, 2, z, "minecraft:dark_oak_stairs[facing=west,half=top,shape=straight]")
        b.set(14, 2, z, "minecraft:dark_oak_stairs[facing=east,half=top,shape=straight]")
    b.set(13, 3, 45, "minecraft:white_candle[candles=2,lit=true]")
    b.set(14, 3, 46, "minecraft:cake[bites=0]")
    b.set(13, 3, 47, "minecraft:flower_pot")
    b.bench(12, 44, 12, 47, 2, "east", mat="spruce")
    b.bench(15, 44, 15, 47, 2, "west", mat="spruce")

    # Hanging central chandelier lanterns & banners
    b.chain_lantern(14, 45, 7, 5)
    b.wall_banner(17, 5, 43, "west", color="red")
    b.wall_banner(17, 5, 48, "west", color="yellow")
    # Weapon rack along North-East inner corner
    b.set(17, 2, 42, "minecraft:grindstone[face=floor,facing=west]")
    b.set(17, 2, 49, "minecraft:barrel[facing=up,open=false]")
    b.set(17, 3, 49, "minecraft:oak_fence")

    # ==================== EAST BAILEY: ARMORY & FORGE ====================
    b.fill_textured(50, 1, 38, 59, 6, 38, palette="castle", base_y=1)
    b.fill_textured(50, 1, 53, 59, 6, 53, palette="castle", base_y=1)
    b.fill_textured(50, 1, 38, 50, 6, 53, palette="castle", base_y=1)
    for z in (38, 43, 48, 53):
        b.fill(50, 2, z, 50, 6, z, "minecraft:stripped_dark_oak_log[axis=y]")
    # Floor & Ceiling
    b.fill_textured(51, 1, 39, 59, 1, 52, palette="keep", base_y=1)
    b.clear(51, 2, 39, 59, 6, 52)
    b.fill(50, 7, 39, 59, 7, 52, "minecraft:spruce_planks")
    for z in (41, 45, 49):
        b.fill(51, 6, z, 59, 6, z, "minecraft:stripped_dark_oak_log[axis=x]")

    # Sloped Deepslate Tile Lean-to Roof rising from X=50 (Y=7) up to X=59 (Y=10)
    for step in range(4):
        rx = 50 + step * 3
        ry = 7 + step
        for dx in range(3):
            xx = rx + dx
            if xx > 59:
                continue
            for z in range(38, 54):
                if dx == 0:
                    b.set(xx, ry, z, "minecraft:deepslate_tile_stairs[facing=east,half=bottom,shape=straight]")
                else:
                    b.set(xx, ry, z, b.stone_wall_block(xx, ry, z, palette="roof"))
                if z in (38, 53):
                    for fy in range(7, ry):
                        b.set(xx, fy, z, b.stone_wall_block(xx, fy, z, palette="castle"))
    for z in range(38, 54):
        b.set(49, 6, z, "minecraft:deepslate_tile_stairs[facing=east,half=top,shape=straight]")

    # Framed Double Dark Oak Doors facing West into Courtyard (X=50, Z=45..46)
    b.clear(50, 2, 45, 50, 3, 46)
    b.double_door_ns_wall(50, 2, 45, facing="east", mat="dark_oak")
    b.set(50, 4, 45, "minecraft:stripped_dark_oak_log[axis=z]")
    b.set(50, 4, 46, "minecraft:stripped_dark_oak_log[axis=z]")
    b.wall_torch(49, 4, 44, "west")
    b.wall_torch(49, 4, 47, "west")
    for wz in (40, 41, 50, 51):
        b.set(50, 3, wz, "minecraft:iron_bars")
        b.set(50, 4, wz, "minecraft:iron_bars")
        b.set(49, 2, wz, "minecraft:dark_oak_trapdoor[facing=west,half=top,open=true]")

    # Blacksmith Forge Hearth (X=57..59, Z=39..44)
    b.fill(57, 1, 39, 59, 1, 44, "minecraft:cobbled_deepslate")
    b.fill(58, 2, 39, 59, 6, 39, "minecraft:deepslate_bricks")
    b.fill(58, 2, 44, 59, 6, 44, "minecraft:deepslate_bricks")
    b.fill(57, 4, 40, 59, 6, 43, "minecraft:deepslate_bricks")
    # Chimney flue rising cleanly through roof to Y=13 (tucked west of East wall-walk railing X=59)
    b.fill(57, 7, 41, 58, 13, 42, "minecraft:deepslate_bricks")
    b.set(57, 14, 41, "minecraft:deepslate_brick_wall")
    b.set(58, 14, 42, "minecraft:deepslate_brick_wall")
    # Blast furnaces & glowing forge fire
    b.set(59, 2, 40, "minecraft:blast_furnace[facing=west,lit=true]")
    b.set(59, 2, 43, "minecraft:blast_furnace[facing=west,lit=true]")
    b.set(59, 2, 41, "minecraft:campfire[facing=west,lit=true,signal_fire=false]")
    b.set(59, 2, 42, "minecraft:campfire[facing=west,lit=true,signal_fire=false]")
    b.set(58, 2, 41, "minecraft:iron_bars")
    b.set(58, 2, 42, "minecraft:iron_bars")
    b.set(58, 3, 40, "minecraft:deepslate_brick_stairs[facing=north,half=top,shape=straight]")
    b.set(58, 3, 43, "minecraft:deepslate_brick_stairs[facing=south,half=top,shape=straight]")
    # Quenching cauldron & coal pile
    b.set(56, 2, 40, "minecraft:water_cauldron[level=3]")
    b.set(56, 2, 43, "minecraft:coal_block")
    b.set(57, 2, 44, "minecraft:coal_block")
    b.set(56, 3, 43, "minecraft:coal_block")

    # Smithing Workstations
    b.set(54, 2, 41, "minecraft:anvil[facing=north]")
    b.set(54, 2, 43, "minecraft:anvil[facing=north]")
    b.set(52, 2, 39, "minecraft:smithing_table")
    b.set(53, 2, 39, "minecraft:grindstone[face=floor,facing=south]")
    b.set(54, 2, 39, "minecraft:stonecutter[facing=south]")
    b.set(55, 2, 39, "minecraft:crafting_table")
    b.lantern(52, 3, 39, hanging=False)

    # Armory Weapon & Armor Display Racks (South half Z=47..52)
    for ax in (52, 54, 56, 58):
        b.set(ax, 2, 52, "minecraft:polished_deepslate_slab[type=bottom]")
        b.add_armor_stand(
            ax + 0.5, 2.5, 52.5, 180.0,
            helmet="iron_helmet" if ax != 56 else "diamond_helmet",
            chest="iron_chestplate" if ax != 56 else "diamond_chestplate",
            legs="iron_leggings" if ax != 56 else "diamond_leggings",
            boots="iron_boots" if ax != 56 else "diamond_boots",
            mainhand="iron_sword" if ax % 4 == 0 else "iron_axe",
        )
    # Storage chests, barrels & iron weapon racks along East wall
    for az in (46, 47, 48, 49, 50):
        if az % 2 == 0:
            b.set(59, 2, az, "minecraft:chest[facing=west,type=single]")
            b.set(59, 4, az, "minecraft:barrel[facing=west,open=false]")
        else:
            b.set(59, 2, az, "minecraft:barrel[facing=west,open=false]")
            b.set(59, 3, az, "minecraft:iron_bars")
            b.set(59, 4, az, "minecraft:iron_bars")
    # Armory central work/inspection table
    b.set(54, 2, 48, "minecraft:dark_oak_planks")
    b.set(55, 2, 48, "minecraft:dark_oak_planks")
    b.lantern(54, 3, 48, hanging=False)
    b.set(55, 3, 48, "minecraft:heavy_weighted_pressure_plate[power=0]")
    b.chain_lantern(54, 45, 7, 5)
    b.wall_banner(51, 5, 43, "east", color="red")
    b.wall_banner(51, 5, 48, "east", color="yellow")


def build_courtyard_props(b: CastleBuilder):
    """
    Richly detailed medieval courtyard:
    - Ceremonial paved avenue from Gatehouse (Z=55) to Keep Stairs (Z=41)
    - Roofed Stone Well with recessed water, chain, and hanging lantern
    - Archery Targets & Combat Training Yard
    - Wooden Supply Cart loaded with barrels & hay bales
    - Wrought-iron Courtyard Lampposts & Stone Leaf Planters
    """
    # 1. Grand Ceremonial Stone Avenue (X=31..37, Z=41..55)
    for z in range(41, 56):
        for x in range(31, 38):
            if x in (31, 37):
                b.set(x, 1, z, "minecraft:stone_bricks")
            elif x == 34 and z % 2 == 0:
                b.set(x, 1, z, "minecraft:chiseled_stone_bricks")
            else:
                b.set(x, 1, z, b.stone_wall_block(x, 1, z, base_y=1, palette="road"))
    # Side paths to Barracks & Armory doors (Z=45..46)
    for x in range(19, 31):
        b.set(x, 1, 45, b.stone_wall_block(x, 1, 45, palette="road"))
        b.set(x, 1, 46, b.stone_wall_block(x, 1, 46, palette="road"))
    for x in range(38, 50):
        b.set(x, 1, 45, b.stone_wall_block(x, 1, 45, palette="road"))
        b.set(x, 1, 46, b.stone_wall_block(x, 1, 46, palette="road"))

    # 2. Medieval Roofed Stone Well (X=23..27, Z=48..52)
    wx, wz = 25, 50
    # Curb & recessed water shaft (Y=0..1)
    for dx in range(-2, 3):
        for dz in range(-2, 3):
            if abs(dx) == 2 and abs(dz) == 2:
                continue
            x, z = wx + dx, wz + dz
            if abs(dx) <= 1 and abs(dz) <= 1:
                if dx == 0 and dz == 0:
                    b.set(x, 0, z, "minecraft:cobblestone")
                    b.set(x, 1, z, "minecraft:water[level=0]")
                    b.set(x, 2, z, "minecraft:air")
                else:
                    b.set(x, 1, z, "minecraft:mossy_stone_bricks")
                    b.set(x, 2, z, "minecraft:stone_brick_stairs[facing=" + (
                        "south" if dz == -1 else "north" if dz == 1 else "east" if dx == -1 else "west"
                    ) + ",half=bottom,shape=straight]")
    # 4 corner posts on diagonal corners of curb
    for pdx, pdz in [(-1, -1), (1, -1), (-1, 1), (1, 1)]:
        b.set(wx + pdx, 2, wz + pdz, "minecraft:stone_bricks")
        b.set(wx + pdx, 3, wz + pdz, "minecraft:spruce_fence")
        b.set(wx + pdx, 4, wz + pdz, "minecraft:spruce_fence")
    # Pitched Spruce Roof over Well (Y=5..6)
    for dx in range(-2, 3):
        for dz in range(-2, 3):
            if abs(dx) == 2 or abs(dz) == 2:
                b.set(wx + dx, 5, wz + dz, "minecraft:spruce_slab[type=bottom]")
            elif abs(dx) <= 1 and abs(dz) <= 1:
                b.set(wx + dx, 5, wz + dz, "minecraft:spruce_planks")
                b.set(wx + dx, 6, wz + dz, "minecraft:spruce_slab[type=bottom]")
    b.set(wx, 6, wz, "minecraft:spruce_planks")
    b.set(wx, 7, wz, "minecraft:spruce_slab[type=bottom]")
    # Iron chain descending into well + lantern
    b.set(wx, 4, wz, "minecraft:chain[axis=y,waterlogged=false]")
    b.set(wx, 3, wz, "minecraft:chain[axis=y,waterlogged=false]")
    b.set(wx, 2, wz, "minecraft:chain[axis=y,waterlogged=false]")
    b.lantern(wx, 4, wz - 1, hanging=True)
    b.set(wx - 2, 2, wz, "minecraft:water_cauldron[level=3]")

    # 3. Archery & Combat Training Yard (East courtyard: X=41..47, Z=48..53)
    for tz in (49, 52):
        b.set(46, 2, tz, "minecraft:oak_fence")
        b.set(46, 3, tz, "minecraft:target")
        b.set(47, 2, tz, "minecraft:hay_block[axis=y]")
        b.set(47, 3, tz, "minecraft:hay_block[axis=y]")
    # Training dummy
    b.set(42, 2, 51, "minecraft:oak_fence")
    b.set(42, 3, 51, "minecraft:hay_block[axis=y]")
    b.set(42, 4, 51, "minecraft:carved_pumpkin[facing=west]")
    b.set(42, 3, 50, "minecraft:oak_fence")
    b.set(42, 3, 52, "minecraft:oak_fence")
    # Arrow barrels & weapon rack beside targets
    b.set(44, 2, 53, "minecraft:barrel[facing=up,open=false]")
    b.set(45, 2, 53, "minecraft:barrel[facing=up,open=false]")
    b.lantern(44, 3, 53, hanging=False)

    # 4. Medieval Wooden Supply Cart (West-North courtyard: X=21..25, Z=39..42)
    for cx_c in range(21, 25):
        for cz_c in (40, 41):
            b.set(cx_c, 2, cz_c, "minecraft:oak_slab[type=top]")
    # Wheels
    for wx_c in (21, 24):
        for wz_c in (39, 42):
            b.set(wx_c, 2, wz_c, "minecraft:stripped_dark_oak_log[axis=z]")
            b.set(wx_c, 2, wz_c + (-1 if wz_c == 39 else 1), f"minecraft:polished_blackstone_button[face=wall,facing={'north' if wz_c == 39 else 'south'}]")
    # Pull shafts
    b.set(25, 2, 40, "minecraft:oak_fence")
    b.set(25, 2, 41, "minecraft:oak_fence")
    # Cargo on cart
    b.set(21, 3, 40, "minecraft:hay_block[axis=y]")
    b.set(22, 3, 40, "minecraft:barrel[facing=up,open=false]")
    b.set(23, 3, 40, "minecraft:chest[facing=north,type=single]")
    b.set(21, 3, 41, "minecraft:barrel[facing=up,open=false]")
    b.set(22, 3, 41, "minecraft:hay_block[axis=y]")
    b.set(23, 3, 41, "minecraft:hay_block[axis=x]")

    # 5. Courtyard Wrought-Iron Lampposts along Avenue
    for lx, lz in [(30, 52), (38, 52), (30, 43), (38, 43)]:
        b.set(lx, 2, lz, "minecraft:stone_brick_wall")
        b.set(lx, 3, lz, "minecraft:dark_oak_fence")
        b.set(lx, 4, lz, "minecraft:dark_oak_fence")
        b.set(lx, 5, lz, "minecraft:dark_oak_fence")
        dx_arm = 1 if lx == 30 else -1
        b.set(lx + dx_arm, 5, lz, "minecraft:dark_oak_fence")
        b.lantern(lx + dx_arm, 4, lz, hanging=True)

    # 6. Stone Courtyard Planters with Manicured Azalea Topiaries
    for px, pz in [(27, 41), (41, 41), (28, 54), (40, 54)]:
        b.set(px, 2, pz, "minecraft:moss_block")
        for d, (ddx, ddz) in DIR_DELTA.items():
            b.set(px + ddx, 2, pz + ddz, f"minecraft:spruce_trapdoor[facing={d},half=bottom,open=true]")
        b.set(px, 3, pz, "minecraft:oak_fence")
        b.set(px, 4, pz, "minecraft:flowering_azalea_leaves[persistent=true]")
        b.set(px, 5, pz, "minecraft:azalea_leaves[persistent=true]")

    # 7. Horse Hitching Post, Hay Pile & Water Trough near SW Courtyard (X=19..23, Z=56..58)
    b.set(20, 2, 57, "minecraft:oak_fence")
    b.set(20, 3, 57, "minecraft:oak_fence")
    b.set(21, 3, 57, "minecraft:oak_fence")
    b.set(22, 3, 57, "minecraft:oak_fence")
    b.set(22, 2, 57, "minecraft:oak_fence")
    b.set(21, 2, 58, "minecraft:water_cauldron[level=3]")
    b.set(23, 2, 58, "minecraft:hay_block[axis=y]")
    b.set(24, 2, 58, "minecraft:hay_block[axis=x]")
    b.set(23, 3, 58, "minecraft:hay_block[axis=z]")


def build_keep_corner_turret(b: CastleBuilder, x1: int, z1: int, corner: str):
    """
    7x7 Keep Corner Turret (interior 5x5) rising from Y=1 to Y=31 battlements + tall spire to Y=41.
    SW & SE turrets house the Grand Keep Interior Perimeter Staircases connecting Y=1, 7, 15, 22!
    NW & NE turrets connect to North Curtain Wall-Walk at Y=11 and house watch chambers!
    """
    x2, z2 = x1 + 6, z1 + 6
    # Shell Y=1..30
    for x in range(x1, x2 + 1):
        for z in range(z1, z2 + 1):
            is_wall = x in (x1, x2) or z in (z1, z2)
            for y in range(1, 31):
                if is_wall:
                    if y in (7, 15, 22, 29):
                        b.set(x, y, z, "minecraft:chiseled_stone_bricks" if (x + z) % 2 == 0 else "minecraft:polished_andesite")
                    else:
                        b.set(x, y, z, b.stone_wall_block(x, y, z, base_y=1, palette="keep"))
                else:
                    if y == 1:
                        b.set(x, y, z, "minecraft:stone_bricks")
                    elif y == 29:
                        b.set(x, y, z, "minecraft:stone_bricks")
                    else:
                        b.set(x, y, z, "minecraft:air")

    # Corbelled Crown & Crenellations (Y=30..33)
    for x in range(x1 - 1, x2 + 2):
        for z in range(z1 - 1, z2 + 2):
            is_outer = x in (x1 - 1, x2 + 1) or z in (z1 - 1, z2 + 1)
            is_corner = (x in (x1 - 1, x2 + 1)) and (z in (z1 - 1, z2 + 1))
            if is_outer and not is_corner:
                b.set(x, 30, z, "minecraft:stone_bricks")
                b.set(x, 31, z, "minecraft:stone_bricks")
                if (x + z) % 2 == 0:
                    b.set(x, 32, z, "minecraft:stone_bricks")
                    b.set(x, 33, z, "minecraft:stone_brick_slab[type=bottom]")
                # Corbel stair underneath
                if x == x1 - 1:
                    b.set(x, 29, z, "minecraft:stone_brick_stairs[facing=east,half=top,shape=straight]")
                elif x == x2 + 1:
                    b.set(x, 29, z, "minecraft:stone_brick_stairs[facing=west,half=top,shape=straight]")
                elif z == z1 - 1:
                    b.set(x, 29, z, "minecraft:stone_brick_stairs[facing=south,half=top,shape=straight]")
                elif z == z2 + 1:
                    b.set(x, 29, z, "minecraft:stone_brick_stairs[facing=north,half=top,shape=straight]")

    # Tall Pyramidal Deepslate Spire Roof (Y=32..40) + Gilded Finial (Y=41..42)
    cx_t, cz_t = x1 + 3, z1 + 3
    for step in range(9):
        y = 32 + step
        rad = max(0, 3 - (step // 2))
        for dx in range(-rad, rad + 1):
            for dz in range(-rad, rad + 1):
                if abs(dx) == rad or abs(dz) == rad or rad == 0:
                    b.set(cx_t + dx, y, cz_t + dz, b.stone_wall_block(cx_t + dx, y, cz_t + dz, palette="roof"))
    b.set(cx_t, 41, cz_t, "minecraft:gold_block")
    b.set(cx_t, 42, cz_t, "minecraft:lightning_rod[facing=up]")

    # Exterior arrow slits & royal banners
    for wy in (4, 10, 18, 25):
        if "S" in corner:
            b.set(cx_t, wy, z2, "minecraft:iron_bars")
            b.set(cx_t, wy + 1, z2, "minecraft:iron_bars")
        if "N" in corner:
            b.set(cx_t, wy, z1, "minecraft:iron_bars")
            b.set(cx_t, wy + 1, z1, "minecraft:iron_bars")
        if "W" in corner:
            b.set(x1, wy, cz_t, "minecraft:iron_bars")
            b.set(x1, wy + 1, cz_t, "minecraft:iron_bars")
        if "E" in corner:
            b.set(x2, wy, cz_t, "minecraft:iron_bars")
            b.set(x2, wy + 1, cz_t, "minecraft:iron_bars")
    if "S" in corner:
        b.wall_banner(cx_t, 27, z2 + 1, "south", color="red")
        b.wall_banner(cx_t, 26, z2 + 1, "south", color="yellow")
    if "N" in corner:
        b.wall_banner(cx_t, 27, z1 - 1, "north", color="red")
        b.wall_banner(cx_t, 26, z1 - 1, "north", color="yellow")

    # Staircase inside SW & SE Turrets connecting Y=1 -> Y=7 -> Y=15 -> Y=22!
    if corner in ("SW", "SE"):
        mirror = (corner == "SE")

        def uv(u: int, v: int) -> tuple[int, int]:
            uu = (4 - u) if mirror else u
            return x1 + 1 + uu, z1 + 1 + v

        def mdir(d: str) -> str:
            if not mirror:
                return d
            return {"east": "west", "west": "east", "north": "north", "south": "south"}[d]

        # Open central light shaft with 4 corner stone pillars? No, keep center 3x3 open with a hanging chain lantern chandelier!
        b.fill(cx_t, 29, cz_t, cx_t, 29, cz_t, "minecraft:stone_bricks")
        for ly in (26, 19, 11, 5):
            b.chain_lantern(cx_t, cz_t, 29 if ly == 26 else ly + 4, ly)
        for y in range(6, 29):
            if b.get(cx_t, y, cz_t) == "minecraft:air":
                b.set(cx_t, y, cz_t, "minecraft:chain[axis=y,waterlogged=false]")

        def place_step(u: int, v: int, y: int, facing: str | None):
            xx, zz = uv(u, v)
            if facing is None:
                b.set(xx, y, zz, "minecraft:stone_bricks")
            else:
                b.set(xx, y, zz, f"minecraft:stone_brick_stairs[facing={mdir(facing)},half=bottom,shape=straight]")
                b.walkable_stairs.append((xx, y, zz))
            # Support bracket directly underneath so zero steps float awkwardly
            b.set(xx, y - 1, zz, "minecraft:stone_brick_slab[type=top]" if facing else "minecraft:stone_bricks")
            # Clear 4 blocks headroom above step
            for dy in (1, 2, 3, 4):
                if b.get(xx, y + dy, zz) != "minecraft:chain":
                    b.set(xx, y + dy, zz, "minecraft:air")

        # Floor 1 (Y=1) landing at East side (u=4, v=1..4) -> ascends to Floor 2 (Y=7)
        for v in range(1, 5):
            xx, zz = uv(4, v)
            b.set(xx, 1, zz, "minecraft:stone_bricks")
        # South edge climbing West: (3,4) y=2, (2,4) y=3, (1,4) y=4, corner (0,4) y=4
        place_step(3, 4, 2, "west")
        place_step(2, 4, 3, "west")
        place_step(1, 4, 4, "west")
        place_step(0, 4, 4, None)
        # West edge climbing North: (0,3) y=5, (0,2) y=6, (0,1) y=7, corner (0,0) y=7
        place_step(0, 3, 5, "north")
        place_step(0, 2, 6, "north")
        place_step(0, 1, 7, "north")
        place_step(0, 0, 7, None)
        # North & East landing at Y=7
        for u in (1, 2, 3, 4):
            place_step(u, 0, 7, None)
        for v in (1, 2, 3, 4):
            place_step(4, v, 7, None)

        # Floor 2 (Y=7) -> Floor 3 (Y=15) (delta = 8)
        place_step(3, 4, 8, "west")
        place_step(2, 4, 9, "west")
        place_step(1, 4, 10, "west")
        place_step(0, 4, 10, None)
        place_step(0, 3, 11, "north")
        place_step(0, 2, 12, "north")
        place_step(0, 1, 13, "north")
        place_step(0, 0, 13, None)
        place_step(1, 0, 14, "east")
        place_step(2, 0, 15, "east")
        place_step(3, 0, 15, None)
        place_step(4, 0, 15, None)
        for v in (1, 2, 3, 4):
            place_step(4, v, 15, None)

        # Floor 3 (Y=15) -> Keep Roof (Y=22) (delta = 7)
        place_step(3, 4, 16, "west")
        place_step(2, 4, 17, "west")
        place_step(1, 4, 18, "west")
        place_step(0, 4, 18, None)
        place_step(0, 3, 19, "north")
        place_step(0, 2, 20, "north")
        place_step(0, 1, 21, "north")
        place_step(0, 0, 21, None)
        place_step(1, 0, 22, "east")
        for u in (2, 3, 4):
            place_step(u, 0, 22, None)
        for v in (1, 2, 3, 4):
            place_step(4, v, 22, None)

        # Safety railings along the inner edge of the landings
        for fy in (7, 15, 22):
            rx, rz = uv(3, 2)
            b.set(rx, fy + 1, rz, "minecraft:air")

    else:
        # NW & NE Turrets: solid floors at Y=1, 7, 11, 15, 22 with guard/watch alcoves & bridge to North Curtain Wall-Walk!
        for fy in (7, 11, 15, 22):
            b.fill(x1 + 1, fy, z1 + 1, x2 - 1, fy, z2 - 1, "minecraft:spruce_planks" if fy < 22 else "minecraft:stone_bricks")
        # Stone bridge connecting NW/NE turret North wall (Z=10) directly to North Curtain Wall-Walk (Z=9) at Y=11!
        b.clear(cx_t - 1, 12, z1, cx_t + 1, 14, z1)
        b.fill(cx_t - 1, 11, z1 - 1, cx_t + 1, 11, z1, "minecraft:stone_bricks")
        b.clear(cx_t - 1, 12, z1 - 1, cx_t + 1, 14, z1 - 1)
        b.lantern(cx_t, 14, z1 + 1, hanging=True)
        # Furnish Y=15 turret study/alcove
        b.set(cx_t, 16, z1 + 2, "minecraft:chest[facing=south,type=single]")
        b.lantern(cx_t, 17, z1 + 2, hanging=False)


def build_grand_keep(b: CastleBuilder):
    """
    The Grand Keep (X: 20..48, Z: 12..34) + 4 Corner Turrets:
    - Floor 1 (Y=1..6): Vaulted Undercroft -> Central Entry Hall, West Dungeon & 4 Cells, East Kitchen & Pantry
    - Floor 2 (Y=7..14): Grand Great Hall (South) & Elevated Royal Throne Room (North)
    - Floor 3 (Y=15..21): Royal Library (West), Council War Room (NE), Lord's Royal Bedchamber (SE)
    - Roof (Y=22..32): Walkable Roof Battlements + Steep Pitched Deepslate Gable Roof + Chimneys
    - Grand Exterior Ceremonial Double Staircase rising from Courtyard (Y=1) to Great Hall Portal (Y=7)
    """
    # 1. Main Keep Exterior Walls (X=20..48, Z=12..34, Y=1..22)
    b.hollow_box(20, 1, 12, 48, 22, 34, palette="keep", base_y=1, thickness=1)
    # Stone stringcourse bands around Keep exterior at Y=7, 15, 22
    for sy in (7, 15, 22):
        for x in range(20, 49):
            b.set(x, sy, 12, "minecraft:chiseled_stone_bricks" if x % 2 == 0 else "minecraft:polished_andesite")
            b.set(x, sy, 34, "minecraft:chiseled_stone_bricks" if x % 2 == 0 else "minecraft:polished_andesite")
        for z in range(12, 35):
            b.set(20, sy, z, "minecraft:chiseled_stone_bricks" if z % 2 == 0 else "minecraft:polished_andesite")
            b.set(48, sy, z, "minecraft:chiseled_stone_bricks" if z % 2 == 0 else "minecraft:polished_andesite")

    # Exterior Keep Buttresses along North, South, West, East walls
    for bx in (24, 29, 39, 44):
        b.fill_textured(bx, 1, 11, bx, 21, 11, palette="keep", base_y=1)
        b.set(bx, 22, 11, "minecraft:stone_brick_stairs[facing=south,half=bottom,shape=straight]")
        if bx in (24, 44):
            b.fill_textured(bx, 1, 35, bx, 21, 35, palette="keep", base_y=1)
            b.set(bx, 22, 35, "minecraft:stone_brick_stairs[facing=north,half=bottom,shape=straight]")
    for bz in (19, 23, 27):
        b.fill_textured(19, 1, bz, 19, 21, bz, palette="keep", base_y=1)
        b.set(19, 22, bz, "minecraft:stone_brick_stairs[facing=east,half=bottom,shape=straight]")
        b.fill_textured(49, 1, bz, 49, 21, bz, palette="keep", base_y=1)
        b.set(49, 22, bz, "minecraft:stone_brick_stairs[facing=west,half=bottom,shape=straight]")

    # Clear interior floors & build structural floor slabs (Y=1, 7, 15, 22)
    b.clear(21, 2, 13, 47, 21, 33)
    b.fill_textured(21, 1, 13, 47, 1, 33, palette="keep", base_y=1)
    b.fill(21, 7, 13, 47, 7, 33, "minecraft:spruce_planks")
    b.fill(21, 15, 13, 47, 15, 33, "minecraft:oak_planks")
    b.fill_textured(21, 22, 13, 47, 22, 33, palette="keep", base_y=22)

    # 2. Build 4 Keep Corner Turrets (BEFORE cutting doorways into Keep so doorways open cleanly!)
    build_keep_corner_turret(b, 15, 30, "SW")
    build_keep_corner_turret(b, 47, 30, "SE")
    build_keep_corner_turret(b, 15, 10, "NW")
    build_keep_corner_turret(b, 47, 10, "NE")

    # Open framed doorways between SW & SE Stair Turrets and Keep on ALL 4 levels!
    for fy in (1, 7, 15, 22):
        # SW Turret (X=20..21 wall, Z=32..33)
        b.clear(20, fy + 1, 32, 21, fy + 3, 33)
        b.fill(20, fy, 32, 21, fy, 33, "minecraft:stone_bricks")
        if fy < 22:
            b.door(20, fy + 1, 32, "east", hinge="left", mat="spruce")
            b.set(20, fy + 1, 33, "minecraft:stone_bricks")
            b.set(20, fy + 2, 33, "minecraft:stone_bricks")
        # SE Turret (X=47..48 wall, Z=32..33)
        b.clear(47, fy + 1, 32, 48, fy + 3, 33)
        b.fill(47, fy, 32, 48, fy, 33, "minecraft:stone_bricks")
        if fy < 22:
            b.door(48, fy + 1, 32, "west", hinge="right", mat="spruce")
            b.set(48, fy + 1, 33, "minecraft:stone_bricks")
            b.set(48, fy + 2, 33, "minecraft:stone_bricks")

    # Open doorways from NW & NE turrets into Keep Floor 3 (Library & Council Room) at Y=15
    b.clear(20, 16, 14, 21, 18, 14)
    b.door(20, 16, 14, "east", hinge="left", mat="oak")
    b.clear(47, 16, 14, 48, 18, 14)
    b.door(48, 16, 14, "west", hinge="right", mat="oak")

    # 3. GRAND EXTERIOR CEREMONIAL STAIRCASE (Z=35..41, X=30..38)
    # Landing balcony at Y=7 (X=30..38, Z=35..36) with vaulted undercroft porch below (Y=2..6)!
    b.fill_textured(30, 7, 35, 38, 7, 36, palette="keep", base_y=1)
    # Corner support piers under balcony (X=30, 38, Z=35..36)
    b.fill_textured(30, 1, 35, 30, 7, 36, palette="keep", base_y=1)
    b.fill_textured(38, 1, 35, 38, 7, 36, palette="keep", base_y=1)
    # Clear vaulted passage beneath landing into Undercroft entrance (Z=35..36, X=31..37, Y=2..6)
    b.clear(31, 2, 35, 37, 6, 36)
    # Side entry arches into undercroft porch from West (X=30, Z=35) and East (X=38, Z=35)
    b.clear(30, 2, 35, 30, 5, 35)
    b.clear(38, 2, 35, 38, 5, 35)
    b.set(30, 5, 35, "minecraft:stone_brick_stairs[facing=south,half=top,shape=straight]")
    b.set(38, 5, 35, "minecraft:stone_brick_stairs[facing=south,half=top,shape=straight]")
    # Wide 5-block Ceremonial Staircase rising North from Z=42 (Y=2) to Z=37 (Y=7)
    b.straight_stair(32, 1, 42, "north", 6, width=5, mat="stone_brick", solid_under=True, headroom=5)
    # Ornate stepped stone balustrades flanking the staircase (X=31 and X=37, Z=37..42)
    for i in range(6):
        sz = 42 - i
        sy = 2 + i
        for bx in (31, 37):
            b.fill_textured(bx, 1, sz, bx, sy, sz, palette="keep", base_y=1)
            b.set(bx, sy + 1, sz, "minecraft:stone_brick_wall")
    # Grand lantern pedestals at bottom and top of staircase
    for bx in (31, 37):
        b.set(bx, 2, 43, "minecraft:stone_bricks")
        b.set(bx, 3, 43, "minecraft:chiseled_stone_bricks")
        b.lantern(bx, 4, 43, hanging=False)
    for bx in (30, 38):
        b.set(bx, 8, 36, "minecraft:chiseled_stone_bricks")
        b.lantern(bx, 9, 36, hanging=False)
        b.set(bx, 8, 35, "minecraft:stone_brick_wall")
    b.set(31, 8, 36, "minecraft:stone_brick_wall")
    b.set(37, 8, 36, "minecraft:stone_brick_wall")

    # ==================== KEEP FLOOR 1: VAULTED UNDERCROFT (Y=1..6) ====================
    # Framed Undercroft Entrance Double Doors under balcony (Z=34, X=33..34, Y=2..3)
    b.clear(33, 2, 34, 34, 3, 34)
    b.double_door_ew_wall(33, 2, 34, facing="north", mat="dark_oak")
    b.set(32, 2, 34, "minecraft:polished_deepslate")
    b.set(32, 3, 34, "minecraft:polished_deepslate")
    b.set(35, 2, 34, "minecraft:polished_deepslate")
    b.set(35, 3, 34, "minecraft:polished_deepslate")
    b.wall_torch(32, 4, 35, "south")
    b.wall_torch(35, 4, 35, "south")

    # Central Undercroft Hall (X=31..37, Z=13..33)
    b.fill_textured(30, 2, 13, 30, 6, 33, palette="keep", base_y=1)
    b.fill_textured(38, 2, 13, 38, 6, 33, palette="keep", base_y=1)
    # Vaulted ceiling ribs down Central Hall
    for z in (16, 20, 24, 28, 32):
        b.arch_ew(31, 37, 1, 6, z)
    for z in range(14, 34):
        b.set(34, 2, z, "minecraft:red_carpet")
    b.chain_lantern(34, 18, 7, 5)
    b.chain_lantern(34, 26, 7, 5)
    b.chain_lantern(34, 31, 7, 5)
    # Decorative armor stands & banners in Undercroft vestibule
    b.wall_banner(31, 5, 29, "east", color="red")
    b.wall_banner(37, 5, 29, "west", color="red")
    b.set(33, 2, 14, "minecraft:chest[facing=south,type=single]")
    b.set(35, 2, 14, "minecraft:barrel[facing=up,open=false]")
    b.lantern(35, 3, 14, hanging=False)

    # Archways from Central Hall into West Dungeon & East Kitchen/Pantry
    b.arch_ns(30, 1, 5, 22, 24)
    b.arch_ns(38, 1, 5, 26, 28)
    b.arch_ns(38, 1, 5, 16, 18)

    # ---------- WEST UNDERCROFT: DUNGEON & PRISON CELLS (X=21..29, Z=13..33) ----------
    b.fill_textured(21, 1, 13, 29, 1, 33, palette="dungeon", base_y=1)
    # Guard Desk & Iron Gate at Dungeon Entrance (X=28..29, Z=21..25)
    b.set(28, 2, 25, "minecraft:dark_oak_planks")
    b.set(28, 3, 25, "minecraft:lectern[facing=north,has_book=true]")
    b.chair(28, 2, 26, "north", mat="dark_oak")
    b.set(29, 2, 25, "minecraft:barrel[facing=up,open=false]")
    b.lantern(29, 3, 25, hanging=False, soul=True)

    # 3 Spacious Iron-Barred Prison Cells along West Wall (X=21..25, Z=13..30)
    # Leaves Z=31..33 completely clear as the South Dungeon Corridor from SW Stair Turret (X=20, Z=32)!
    cell_spans = [(13, 18), (19, 24), (25, 30)]
    for idx, (cz1, cz2) in enumerate(cell_spans):
        # Divider walls between cells + solid South wall closing Cell 3 at Z=30
        if idx > 0:
            b.fill_textured(21, 2, cz1, 25, 6, cz1, palette="dungeon", base_y=1)
        if idx == len(cell_spans) - 1:
            b.fill_textured(21, 2, cz2, 25, 6, cz2, palette="dungeon", base_y=1)
        # Front cell iron-bar wall at X=25
        for z in range(cz1 + 1, cz2):
            for y in range(2, 6):
                b.set(25, y, z, "minecraft:iron_bars")
            b.set(25, 6, z, "minecraft:deepslate_bricks")
        # Framed iron door at middle of each cell + lever outside
        door_z = (cz1 + cz2) // 2
        b.clear(25, 2, door_z, 25, 3, door_z)
        b.door(25, 2, door_z, "west", hinge="left", mat="iron")
        b.set(25, 4, door_z, "minecraft:deepslate_bricks")
        b.set(26, 3, door_z - 1, "minecraft:lever[face=wall,facing=east,powered=false]")
        # Cell Interior Furnishings: straw/wooden cot, bucket cauldron, hanging chains
        b.set(21, 2, cz1 + 1, "minecraft:hay_block[axis=x]")
        b.set(22, 2, cz1 + 1, "minecraft:spruce_slab[type=bottom]")
        b.set(21, 2, cz2 - 1, "minecraft:cauldron")
        b.set(23, 6, door_z, "minecraft:chain[axis=y,waterlogged=false]")
        b.set(23, 5, door_z, "minecraft:chain[axis=y,waterlogged=false]")
        # High barred dungeon vent slit on West exterior wall
        b.set(20, 5, door_z, "minecraft:iron_bars")

    # Dungeon Corridor Soul Lanterns & Stockade/Chains Alcove (X=27..29, Z=13..19)
    for lz in (16, 22, 29):
        b.chain_lantern(27, lz, 7, 5, soul=True)
    b.set(29, 2, 14, "minecraft:anvil[facing=west]")
    b.set(29, 2, 16, "minecraft:cauldron")
    b.set(28, 6, 15, "minecraft:chain[axis=y,waterlogged=false]")
    b.set(28, 5, 15, "minecraft:chain[axis=y,waterlogged=false]")
    b.set(28, 4, 15, "minecraft:chain[axis=y,waterlogged=false]")
    b.set(29, 2, 18, "minecraft:chest[facing=west,type=single]")

    # ---------- EAST UNDERCROFT: CASTLE KITCHEN (Z=22..33) & PANTRY (Z=13..20) ----------
    # Partition wall between Pantry & Kitchen at Z=21 with arched doorway
    b.fill_textured(39, 2, 21, 47, 6, 21, palette="keep", base_y=1)
    b.arch_ew(41, 43, 1, 5, 21)

    # Kitchen floor (checkered stone brick & smooth stone)
    for x in range(39, 48):
        for z in range(22, 34):
            b.set(x, 1, z, "minecraft:polished_andesite" if (x + z) % 2 == 0 else "minecraft:stone_bricks")

    # Massive Kitchen Cooking Hearth along East Wall (X=45..47, Z=24..30)
    b.fill(46, 2, 24, 47, 6, 24, "minecraft:bricks")
    b.fill(46, 2, 30, 47, 6, 30, "minecraft:bricks")
    b.fill(45, 5, 24, 47, 6, 30, "minecraft:stone_bricks")
    b.set(47, 2, 25, "minecraft:smoker[facing=west,lit=true]")
    b.set(47, 2, 29, "minecraft:smoker[facing=west,lit=true]")
    b.set(47, 3, 25, "minecraft:furnace[facing=west,lit=true]")
    b.set(47, 3, 29, "minecraft:furnace[facing=west,lit=true]")
    for hz in (26, 27, 28):
        b.set(47, 2, hz, "minecraft:campfire[facing=west,lit=true,signal_fire=false]")
        b.set(46, 2, hz, "minecraft:iron_bars")
        b.set(46, 4, hz, "minecraft:stone_brick_stairs[facing=east,half=top,shape=straight]")
    b.lantern(45, 4, 24, hanging=True)
    b.lantern(45, 4, 30, hanging=True)

    # Central Butcher Block Prep Island (X=41..42, Z=25..29)
    for z in range(25, 30):
        b.set(41, 2, z, "minecraft:stripped_oak_log[axis=y]" if z % 2 == 1 else "minecraft:smooth_stone")
        b.set(42, 2, z, "minecraft:smooth_stone" if z % 2 == 1 else "minecraft:stripped_oak_log[axis=y]")
    b.set(41, 3, 25, "minecraft:oak_pressure_plate[powered=false]")
    b.set(42, 3, 26, "minecraft:cake[bites=0]")
    b.set(41, 3, 27, "minecraft:flower_pot")
    b.set(42, 3, 28, "minecraft:white_candle[candles=2,lit=true]")
    b.set(41, 3, 29, "minecraft:heavy_weighted_pressure_plate[power=0]")
    b.chain_lantern(41, 27, 7, 5)
    b.chain_lantern(42, 31, 7, 5)

    # Kitchen Dishwashing Sink & Counters along South Wall (Z=33)
    b.set(40, 2, 33, "minecraft:crafting_table")
    b.set(41, 2, 33, "minecraft:barrel[facing=up,open=false]")
    b.set(42, 2, 33, "minecraft:water_cauldron[level=3]")
    b.set(43, 2, 33, "minecraft:water_cauldron[level=3]")
    b.set(42, 3, 33, "minecraft:tripwire_hook[attached=false,facing=north,powered=false]") if False else None
    b.set(44, 2, 33, "minecraft:barrel[facing=up,open=false]")
    b.lantern(44, 3, 33, hanging=False)
    # Wall shelves above counter
    for sx in (40, 41, 42, 43, 44):
        b.set(sx, 4, 33, "minecraft:spruce_trapdoor[facing=north,half=bottom,open=false]")
    b.set(41, 5, 33, "minecraft:flower_pot")
    b.set(43, 5, 33, "minecraft:flower_pot")

    # Castle Pantry & Wine Cellar (X=39..47, Z=13..20)
    b.fill(39, 1, 13, 47, 1, 20, "minecraft:spruce_planks")
    # Wine Cask Rack along North Wall (Z=13..14)
    for wx in (40, 42, 44, 46):
        b.set(wx, 2, 13, "minecraft:oak_stairs[facing=south,half=top,shape=straight]")
        b.set(wx, 3, 13, "minecraft:barrel[facing=south,open=false]")
        b.set(wx, 4, 13, "minecraft:stripped_oak_log[axis=z]")
        b.set(wx, 4, 14, "minecraft:tripwire_hook[attached=false,facing=south,powered=false]")
    # Food Storage Shelves along East Wall (X=47, Z=15..20)
    for sz in (15, 16, 17, 18, 19, 20):
        b.set(47, 2, sz, "minecraft:barrel[facing=west,open=false]" if sz % 2 == 0 else "minecraft:chest[facing=west,type=single]")
        b.set(47, 3, sz, "minecraft:spruce_slab[type=bottom]")
        b.set(47, 4, sz, "minecraft:pumpkin" if sz % 3 == 0 else "minecraft:melon" if sz % 3 == 1 else "minecraft:hay_block[axis=y]")
    b.set(43, 2, 17, "minecraft:hay_block[axis=y]")
    b.set(44, 2, 17, "minecraft:hay_block[axis=y]")
    b.set(43, 3, 17, "minecraft:pumpkin")
    b.chain_lantern(43, 16, 7, 5)
    b.chain_lantern(43, 19, 7, 5)

    # ==================== KEEP FLOOR 2: GREAT HALL & THRONE ROOM (Y=7..14) ====================
    # Checkered spruce & polished deepslate floor
    for x in range(21, 48):
        for z in range(13, 34):
            if 33 <= x <= 35:
                b.set(x, 7, z, "minecraft:polished_deepslate")
            elif (x + z) % 2 == 0:
                b.set(x, 7, z, "minecraft:spruce_planks")
            else:
                b.set(x, 7, z, "minecraft:dark_oak_planks")

    # Grand Ceremonial Double Doors entering Great Hall from South Balcony (Z=34, X=33..34, Y=8..9)
    b.clear(33, 8, 34, 34, 10, 34)
    b.double_door_ew_wall(33, 8, 34, facing="north", mat="dark_oak")
    b.set(32, 8, 34, "minecraft:polished_deepslate")
    b.set(32, 9, 34, "minecraft:polished_deepslate")
    b.set(32, 10, 34, "minecraft:polished_deepslate")
    b.set(35, 8, 34, "minecraft:polished_deepslate")
    b.set(35, 9, 34, "minecraft:polished_deepslate")
    b.set(35, 10, 34, "minecraft:polished_deepslate")
    b.set(33, 10, 34, "minecraft:red_stained_glass_pane")
    b.set(34, 10, 34, "minecraft:yellow_stained_glass_pane")
    b.wall_banner(31, 11, 35, "south", color="red")
    b.wall_banner(31, 10, 35, "south", color="yellow")
    b.wall_banner(37, 11, 35, "south", color="red")
    b.wall_banner(37, 10, 35, "south", color="yellow")

    # Crimson & Gold Royal Carpet Runner down Center Aisle (X=33..35, Z=19..33)
    for z in range(19, 34):
        b.set(33, 8, z, "minecraft:red_carpet")
        b.set(34, 8, z, "minecraft:yellow_carpet" if z % 3 == 0 else "minecraft:red_carpet")
        b.set(35, 8, z, "minecraft:red_carpet")

    # Tall Lancet Stained-Glass Windows on Great Hall & Throne Room walls (Y=9..12)
    for wx in (25, 27, 41, 43):
        for y in range(9, 13):
            b.set(wx, y, 34, "minecraft:red_stained_glass_pane" if y == 12 else "minecraft:light_gray_stained_glass_pane")
    for wz in (16, 20, 29):
        for y in range(9, 13):
            b.set(20, y, wz, "minecraft:yellow_stained_glass_pane" if y == 12 else "minecraft:light_gray_stained_glass_pane")
            b.set(48, y, wz, "minecraft:yellow_stained_glass_pane" if y == 12 else "minecraft:light_gray_stained_glass_pane")

    # ---------- GREAT HALL (X=21..47, Z=22..33) ----------
    # Two Long Banquet Tables (West X=26..27, East X=41..42, Z=24..30)
    for tx_l, tx_r in [(26, 27), (41, 42)]:
        for z in range(24, 31):
            b.set(tx_l, 8, z, "minecraft:dark_oak_stairs[facing=west,half=top,shape=straight]")
            b.set(tx_r, 8, z, "minecraft:dark_oak_stairs[facing=east,half=top,shape=straight]")
        # Tableware: candles, cakes, flower-pot goblets, gold pressure-plate chargers
        b.set(tx_l, 9, 25, "minecraft:yellow_candle[candles=3,lit=true]")
        b.set(tx_r, 9, 26, "minecraft:cake[bites=0]")
        b.set(tx_l, 9, 27, "minecraft:flower_pot")
        b.set(tx_r, 9, 28, "minecraft:light_weighted_pressure_plate[power=0]")
        b.set(tx_l, 9, 29, "minecraft:yellow_candle[candles=3,lit=true]")
        b.set(tx_r, 9, 29, "minecraft:flower_pot")
        # Benches on BOTH sides facing the tables!
        b.bench(tx_l - 1, 24, tx_l - 1, 30, 8, "east", mat="oak")
        b.bench(tx_r + 1, 24, tx_r + 1, 30, 8, "west", mat="oak")

    # Monumental Great Hall Hearth Fireplace on West Wall (X=21..22, Z=24..28)
    b.fill(21, 8, 24, 22, 13, 24, "minecraft:stone_bricks")
    b.fill(21, 8, 28, 22, 13, 28, "minecraft:stone_bricks")
    b.fill(21, 11, 25, 22, 14, 27, "minecraft:stone_bricks")
    b.set(22, 10, 25, "minecraft:stone_brick_stairs[facing=north,half=top,shape=straight]")
    b.set(22, 10, 27, "minecraft:stone_brick_stairs[facing=south,half=top,shape=straight]")
    for fz in (25, 26, 27):
        b.set(21, 8, fz, "minecraft:campfire[facing=east,lit=true,signal_fire=false]")
        b.set(22, 8, fz, "minecraft:iron_bars")
    b.set(23, 12, 26, "minecraft:chiseled_stone_bricks")
    b.wall_banner(23, 12, 25, "east", color="red")
    b.wall_banner(23, 12, 27, "east", color="yellow")

    # Timber Hammerbeam Ceiling Arches & 3 Hanging Chandeliers in Great Hall (Y=13..14)
    for bz in (24, 28, 32):
        b.fill(21, 14, bz, 47, 14, bz, "minecraft:stripped_dark_oak_log[axis=x]")
        b.set(21, 13, bz, "minecraft:dark_oak_stairs[facing=west,half=top,shape=straight]")
        b.set(47, 13, bz, "minecraft:dark_oak_stairs[facing=east,half=top,shape=straight]")
    for ch_x, ch_z in [(27, 27), (34, 27), (41, 27)]:
        b.set(ch_x, 14, ch_z, "minecraft:chain[axis=y,waterlogged=false]")
        b.set(ch_x, 13, ch_z, "minecraft:dark_oak_fence")
        for d, (ddx, ddz) in DIR_DELTA.items():
            b.set(ch_x + ddx, 13, ch_z + ddz, "minecraft:dark_oak_fence")
            b.lantern(ch_x + ddx, 12, ch_z + ddz, hanging=True)
        b.lantern(ch_x, 12, ch_z, hanging=True)

    # ---------- TRIPLE COLONNADE ARCH BETWEEN GREAT HALL & THRONE ROOM (Z=21) ----------
    b.fill_textured(21, 8, 21, 47, 14, 21, palette="keep", base_y=7)
    b.arch_ew(31, 37, 7, 13, 21)  # Grand central arch
    b.arch_ew(23, 27, 7, 12, 21)  # West aisle arch
    b.arch_ew(41, 45, 7, 12, 21)  # East aisle arch
    # Banners on colonnade piers facing into Great Hall
    for px in (29, 39):
        b.wall_banner(px, 12, 22, "south", color="red")
        b.wall_banner(px, 11, 22, "south", color="yellow")
        b.wall_banner(px, 12, 20, "north", color="red")

    # ---------- ROYAL THRONE ROOM (X=21..47, Z=13..20) ----------
    # Elevated Royal Dais (X=29..39, Z=13..17, floor raised to Y=8!)
    b.fill(29, 8, 13, 39, 8, 17, "minecraft:polished_deepslate")
    # Decorative gold/quartz dais edge & steps at Z=18 ascending North!
    for x in range(29, 40):
        b.set(x, 8, 18, "minecraft:stone_brick_stairs[facing=north,half=bottom,shape=straight]")
        b.walkable_stairs.append((x, 8, 18))
    # Red & gold carpet across dais
    for x in range(31, 38):
        for z in range(15, 18):
            b.set(x, 9, z, "minecraft:yellow_carpet" if (x in (31, 37) or z == 17) else "minecraft:red_carpet")

    # THE SOVEREIGN'S GILDED THRONE (X=33..35, Z=14..15, facing SOUTH into the room!)
    b.fill(33, 9, 14, 35, 11, 14, "minecraft:gilded_blackstone")
    b.set(34, 12, 14, "minecraft:gold_block")
    b.set(33, 12, 14, "minecraft:polished_blackstone_brick_stairs[facing=east,half=bottom,shape=straight]")
    b.set(35, 12, 14, "minecraft:polished_blackstone_brick_stairs[facing=west,half=bottom,shape=straight]")
    # Throne seat facing SOUTH -> stair facing NORTH!
    b.chair(34, 9, 15, "south", mat="quartz")
    b.set(33, 9, 15, "minecraft:gold_block")
    b.set(35, 9, 15, "minecraft:gold_block")
    b.set(33, 10, 15, "minecraft:quartz_slab[type=bottom]")
    b.set(35, 10, 15, "minecraft:quartz_slab[type=bottom]")
    # Gilded Royal Canopy over Throne (Y=13)
    b.fill(32, 13, 13, 36, 13, 16, "minecraft:red_wool")
    b.set(32, 13, 16, "minecraft:gold_block")
    b.set(36, 13, 16, "minecraft:gold_block")
    b.lantern(34, 12, 16, hanging=True)
    # Royal Flanking Piers & Banners behind Throne
    b.fill(32, 9, 13, 32, 12, 13, "minecraft:gilded_blackstone")
    b.fill(36, 9, 13, 36, 12, 13, "minecraft:gilded_blackstone")
    b.wall_banner(32, 11, 14, "south", color="red")
    b.wall_banner(32, 10, 14, "south", color="yellow")
    b.wall_banner(36, 11, 14, "south", color="red")
    b.wall_banner(36, 10, 14, "south", color="yellow")

    # Flanking Advisor/Consort Chairs facing South
    b.chair(30, 9, 15, "south", mat="dark_oak")
    b.chair(38, 9, 15, "south", mat="dark_oak")
    b.set(29, 9, 15, "minecraft:chiseled_stone_bricks")
    b.lantern(29, 10, 15, hanging=False)
    b.set(39, 9, 15, "minecraft:chiseled_stone_bricks")
    b.lantern(39, 10, 15, hanging=False)

    # Royal Guard Plinths & Armored Guard Armor Stands in Throne Room
    for gx, gz, gyaw in [(24, 15, -90.0), (24, 19, -90.0), (44, 15, 90.0), (44, 19, 90.0)]:
        b.set(gx, 8, gz, "minecraft:chiseled_stone_bricks")
        b.add_armor_stand(
            gx + 0.5, 9.0, gz + 0.5, gyaw,
            helmet="golden_helmet", chest="golden_chestplate",
            legs="golden_leggings", boots="golden_boots", mainhand="golden_sword",
        )
    # Grand Stained-Glass Rose/Lancet Window behind Throne (North Wall Z=12, X=31..37, Y=10..13)
    for wx in range(31, 38):
        for wy in range(10, 14):
            if (wx in (31, 37) and wy == 13):
                continue
            col = "yellow" if (wx == 34 or wy == 11) else "red" if (wx + wy) % 2 == 0 else "blue"
            b.set(wx, wy, 12, f"minecraft:{col}_stained_glass_pane")
    # Throne Room Chandeliers
    for ch_x in (27, 34, 41):
        b.chain_lantern(ch_x, 18, 15, 12)

    # ==================== KEEP FLOOR 3: LIBRARY, COUNCIL & LORD'S SOLAR (Y=15..21) ====================
    # Main North-South divider wall at X=35 with framed double oak doors (Z=24..25 -> Solar) & oak door (Z=17 -> Council)
    b.fill_textured(35, 16, 13, 35, 21, 33, palette="keep", base_y=15)
    b.clear(35, 16, 24, 35, 17, 25)
    b.double_door_ns_wall(35, 16, 24, facing="east", mat="oak")
    b.set(35, 18, 24, "minecraft:stripped_dark_oak_log[axis=z]")
    b.set(35, 18, 25, "minecraft:stripped_dark_oak_log[axis=z]")
    b.clear(35, 16, 17, 35, 17, 17)
    b.door(35, 16, 17, "east", hinge="left", mat="oak")
    b.set(35, 18, 17, "minecraft:stripped_dark_oak_log[axis=z]")

    # Upper Floor Lancet Windows (Y=17..19)
    for wx in (24, 28, 32, 39, 43):
        for y in range(17, 20):
            b.set(wx, y, 34, "minecraft:light_gray_stained_glass_pane")
            b.set(wx, y, 12, "minecraft:light_gray_stained_glass_pane")
    for wz in (18, 23, 28):
        for y in range(17, 20):
            b.set(20, y, wz, "minecraft:light_gray_stained_glass_pane")
            b.set(48, y, wz, "minecraft:light_gray_stained_glass_pane")

    # ---------- WEST WING: ROYAL LIBRARY & ARCHIVE (X=21..34, Z=13..33) ----------
    # Royal blue & gold library carpet
    for x in range(23, 33):
        for z in range(15, 31):
            b.set(x, 16, z, "minecraft:yellow_carpet" if (x in (23, 32) or z in (15, 30)) else "minecraft:blue_carpet")

    # Floor-to-ceiling Bookshelves & Chiseled Bookshelves along North, West & South walls
    def book_block(x: int, y: int, z: int, facing: str) -> str:
        if (x + y + z) % 3 == 0:
            return f"minecraft:chiseled_bookshelf[facing={facing},slot_0_occupied=true,slot_1_occupied=true,slot_2_occupied=false,slot_3_occupied=true,slot_4_occupied=true,slot_5_occupied=true]"
        return "minecraft:bookshelf"

    for x in range(22, 34):
        if x in (24, 28, 32):
            continue  # preserve windows
        for y in range(16, 20):
            b.set(x, y, 13, book_block(x, y, 13, "south"))
            b.set(x, y, 33, book_block(x, y, 33, "north"))
        b.set(x, 20, 13, "minecraft:spruce_slab[type=bottom]")
        b.set(x, 20, 33, "minecraft:spruce_slab[type=bottom]")
    for z in range(15, 31):
        if z in (18, 23, 28):
            continue
        for y in range(16, 20):
            b.set(21, y, z, book_block(21, y, z, "east"))
        b.set(21, 20, z, "minecraft:spruce_slab[type=bottom]")
    # Library rolling ladder on North bookcase
    for y in range(16, 20):
        b.set(26, y, 14, "minecraft:ladder[facing=south]")

    # Two Free-Standing Bookcase Stacks (X=25..26, Z=16..19 and Z=26..29)
    for sz1, sz2 in [(16, 19), (26, 29)]:
        for z in range(sz1, sz2 + 1):
            for y in range(16, 20):
                b.set(25, y, z, book_block(25, y, z, "west"))
                b.set(26, y, z, book_block(26, y, z, "east"))
            b.set(25, 20, z, "minecraft:spruce_slab[type=bottom]")
            b.set(26, 20, z, "minecraft:spruce_slab[type=bottom]")
        b.lantern(25, 21, sz1, hanging=True)
        b.lantern(26, 21, sz2, hanging=True)

    # Reading Desks with Lecterns, Candles & Chairs facing the desks!
    for dz in (17, 27):
        b.set(30, 16, dz, "minecraft:dark_oak_stairs[facing=north,half=top,shape=straight]")
        b.set(31, 16, dz, "minecraft:dark_oak_stairs[facing=north,half=top,shape=straight]")
        b.set(30, 17, dz, "minecraft:white_candle[candles=2,lit=true]")
        b.set(31, 17, dz, "minecraft:flower_pot")
        b.chair(30, 16, dz + 1, "north", mat="oak")
        b.chair(31, 16, dz + 1, "north", mat="oak")
        b.set(32, 16, dz, "minecraft:lectern[facing=west,has_book=true]")

    # Arcane Study / Enchanting Nook (X=28..32, Z=21..24)
    b.set(30, 16, 23, "minecraft:enchanting_table")
    b.chain_lantern(30, 23, 22, 19)
    b.chain_lantern(28, 17, 22, 19)
    b.chain_lantern(28, 28, 22, 19)

    # ---------- EAST WING: COUNCIL WAR ROOM (Z=13..21) & LORD'S SOLAR (Z=23..33) ----------
    # Partition wall at Z=22 with framed oak door at X=41
    b.fill_textured(36, 16, 22, 47, 21, 22, palette="keep", base_y=15)
    b.clear(41, 16, 22, 41, 17, 22)
    b.door(41, 16, 22, "south", hinge="left", mat="oak")

    # Council / War Strategy Room (X=36..47, Z=13..21)
    # Central Map Table (X=40..44, Z=16..18)
    for x in range(40, 45):
        for z in range(16, 19):
            b.set(x, 16, z, "minecraft:dark_oak_planks")
            # Tactical terrain map using carpets!
            if (x, z) in [(41, 17), (42, 17), (42, 16)]:
                b.set(x, 17, z, "minecraft:blue_carpet")
            elif (x, z) in [(40, 16), (44, 18)]:
                b.set(x, 17, z, "minecraft:yellow_candle[candles=2,lit=true]")
            else:
                b.set(x, 17, z, "minecraft:green_carpet" if (x + z) % 2 == 0 else "minecraft:lime_carpet")
    # 6 Council Chairs facing INWARD toward the Map Table!
    for cx_c in (41, 42, 43):
        b.chair(cx_c, 16, 15, "south", mat="dark_oak")
        b.chair(cx_c, 16, 19, "north", mat="dark_oak")
    b.chair(39, 16, 17, "east", mat="dark_oak")
    b.chair(45, 16, 17, "west", mat="dark_oak")
    # Strategy Room scroll shelves & banners
    b.set(36, 16, 14, "minecraft:lectern[facing=east,has_book=true]")
    b.set(36, 16, 15, "minecraft:bookshelf")
    b.set(36, 17, 15, "minecraft:bookshelf")
    b.set(47, 16, 13, "minecraft:barrel[facing=south,open=false]")
    b.lantern(47, 17, 13, hanging=False)
    b.wall_banner(36, 19, 19, "east", color="red")
    b.wall_banner(47, 19, 17, "west", color="yellow")
    b.chain_lantern(42, 17, 22, 19)

    # Lord's Royal Bedchamber / Solar (X=36..47, Z=23..33)
    # Plush red & white bedroom carpet
    for x in range(38, 46):
        for z in range(25, 31):
            b.set(x, 16, z, "minecraft:white_carpet" if (x in (38, 45) or z in (25, 30)) else "minecraft:red_carpet")
    # Four-Poster Royal Canopy Bed (X=45..46, Z=26..27, head against East wall X=46)
    b.bed(46, 16, 26, "east", color="red")
    b.bed(46, 16, 27, "east", color="red")
    # Bed posts & canopy
    for bx in (44, 47):
        for bz in (25, 28):
            b.fill(bx, 16, bz, bx, 19, bz, "minecraft:spruce_fence")
    b.fill(44, 20, 25, 47, 20, 28, "minecraft:red_wool")
    b.set(46, 16, 25, "minecraft:barrel[facing=up,open=false]")
    b.lantern(46, 17, 25, hanging=False)
    # Bedroom Cozy Fireplace on West Partition Wall (X=36..37, Z=27..30) facing East toward Canopy Bed
    # Leaves SE Stair Turret entrance (X=47..48, Z=31..33) completely open!
    b.fill(36, 16, 27, 37, 21, 27, "minecraft:stone_bricks")
    b.fill(36, 16, 30, 37, 21, 30, "minecraft:stone_bricks")
    b.fill(36, 19, 28, 37, 21, 29, "minecraft:stone_bricks")
    b.set(36, 16, 28, "minecraft:campfire[facing=east,lit=true,signal_fire=false]")
    b.set(36, 16, 29, "minecraft:campfire[facing=east,lit=true,signal_fire=false]")
    b.set(37, 16, 28, "minecraft:iron_bars")
    b.set(37, 16, 29, "minecraft:iron_bars")
    b.lantern(37, 20, 27, hanging=False) if False else b.wall_torch(38, 19, 27, "east")
    b.wall_torch(38, 19, 30, "east")
    # Wardrobe Cabinet against North wall (X=37..39, Z=23)
    for wx in (37, 38, 39):
        b.set(wx, 16, 23, "minecraft:barrel[facing=south,open=false]")
        b.set(wx, 17, 23, "minecraft:barrel[facing=south,open=false]")
        b.set(wx, 18, 23, "minecraft:dark_oak_slab[type=bottom]")
    # Writing Desk by South Window (X=39..41, Z=32) with chair facing South toward desk/window
    b.set(39, 16, 32, "minecraft:dark_oak_stairs[facing=south,half=top,shape=straight]")
    b.set(40, 16, 32, "minecraft:dark_oak_stairs[facing=south,half=top,shape=straight]")
    b.set(41, 16, 32, "minecraft:lectern[facing=north,has_book=true]")
    b.set(39, 17, 32, "minecraft:white_candle[candles=2,lit=true]")
    b.chair(40, 16, 31, "south", mat="oak")
    b.chain_lantern(41, 27, 22, 19)

    # ==================== KEEP ROOF BATTLEMENTS & GREAT PITCHED GABLE ROOF (Y=22..32) ====================
    # Walkable Roof Battlement Parapet around Keep perimeter (X=20..48, Z=12..34)
    for x in range(20, 49):
        for z in (12, 34):
            b.set(x, 23, z, "minecraft:stone_bricks")
            if x % 3 != 1:
                b.set(x, 24, z, "minecraft:stone_bricks")
                b.set(x, 25, z, "minecraft:stone_brick_slab[type=bottom]")
            # Machicolation corbels at Y=21
            if x % 2 == 0 and 22 <= x <= 46:
                oz = 11 if z == 12 else 35
                f_dir = "south" if z == 12 else "north"
                if b.get(x, 21, oz) == "minecraft:air":
                    b.set(x, 21, oz, f"minecraft:stone_brick_stairs[facing={f_dir},half=top,shape=straight]")
                    b.set(x, 22, oz, "minecraft:stone_brick_slab[type=top]")
    for z in range(12, 35):
        for x in (20, 48):
            if 16 < z < 30:
                b.set(x, 23, z, "minecraft:stone_bricks")
                if z % 3 != 1:
                    b.set(x, 24, z, "minecraft:stone_bricks")
                    b.set(x, 25, z, "minecraft:stone_brick_slab[type=bottom]")
                if z % 2 == 0:
                    ox = 19 if x == 20 else 49
                    f_dir = "east" if x == 20 else "west"
                    if b.get(ox, 21, z) == "minecraft:air":
                        b.set(ox, 21, z, f"minecraft:stone_brick_stairs[facing={f_dir},half=top,shape=straight]")
                        b.set(ox, 22, z, "minecraft:stone_brick_slab[type=top]")

    # Keep Roof Perimeter Lanterns
    for lx in (25, 34, 43):
        b.lantern(lx, 24, 12, hanging=False) if b.get(lx, 24, 12) == "minecraft:air" else None
        b.lantern(lx, 24, 34, hanging=False) if b.get(lx, 24, 34) == "minecraft:air" else None

    # Steep Pitched Deepslate Tile Great Roof (X=23..45, Z=15..31, ridge at Z=23 rising to Y=31!)
    for step in range(9):
        y = 23 + step
        zn = 15 + step
        zs = 31 - step
        if zn > zs:
            break
        for x in range(23, 46):
            # Crow-stepped stone-brick gable walls at West (X=23) and East (X=45)
            if x in (23, 45):
                for gz in range(zn, zs + 1):
                    b.set(x, y, gz, b.stone_wall_block(x, y, gz, palette="keep"))
                b.set(x, y + 1, zn, "minecraft:stone_brick_slab[type=bottom]")
                b.set(x, y + 1, zs, "minecraft:stone_brick_slab[type=bottom]")
            else:
                if zn == zs:
                    # Ridge crest
                    b.set(x, y, zn, "minecraft:deepslate_tiles")
                    b.set(x, y + 1, zn, "minecraft:deepslate_tile_slab[type=bottom]" if x % 2 == 0 else "minecraft:stone_brick_wall")
                else:
                    b.set(x, y, zn, "minecraft:deepslate_tile_stairs[facing=south,half=bottom,shape=straight]")
                    b.set(x, y, zs, "minecraft:deepslate_tile_stairs[facing=north,half=bottom,shape=straight]")
                    # Backing stone/wood underneath slope for solid clean profile
                    if step > 0:
                        b.set(x, y - 1, zn, "minecraft:deepslate_bricks")
                        b.set(x, y - 1, zs, "minecraft:deepslate_bricks")

    # Roof Dormer Windows on South & North slopes (X=29 and X=39)
    for dx_d in (29, 39):
        for side_z, facing_d in [(29, "south"), (17, "north")]:
            b.fill(dx_d - 1, 24, side_z, dx_d + 1, 27, side_z, "minecraft:stone_bricks")
            b.set(dx_d, 25, side_z, "minecraft:yellow_stained_glass_pane")
            b.set(dx_d, 26, side_z, "minecraft:yellow_stained_glass_pane")
            b.set(dx_d, 28, side_z, "minecraft:deepslate_tile_slab[type=bottom]")
            b.set(dx_d - 1, 27, side_z, "minecraft:deepslate_tile_stairs[facing=east,half=bottom,shape=straight]")
            b.set(dx_d + 1, 27, side_z, "minecraft:deepslate_tile_stairs[facing=west,half=bottom,shape=straight]")

    # Keep Chimneys tucked cleanly into the West & East Roof Gables so perimeter roof walkway stays 100% clear!
    for ch_x, ch_z in [(23, 25), (44, 27)]:
        b.fill_textured(ch_x, 22, ch_z - 1, ch_x + 1, 33, ch_z, palette="keep", base_y=22)
        b.set(ch_x, 34, ch_z - 1, "minecraft:stone_brick_wall")
        b.set(ch_x + 1, 34, ch_z, "minecraft:stone_brick_wall")
        b.set(ch_x, 33, ch_z, "minecraft:campfire[facing=south,lit=true,signal_fire=true]")

    # Keep Exterior Heraldic Banners on Grand South Facade (Z=35)
    for bx in (26, 42):
        b.wall_banner(bx, 19, 35, "south", color="red")
        b.wall_banner(bx, 18, 35, "south", color="yellow")
        b.wall_banner(bx, 17, 35, "south", color="red")


def main():
    b = CastleBuilder()
    build_terrain_and_courtyard_base(b)
    build_curtain_walls(b)
    for cx, cz, corner in [(7, 7, "NW"), (61, 7, "NE"), (7, 61, "SW"), (61, 61, "SE")]:
        build_corner_tower(b, cx, cz, corner)
    build_gatehouse(b)
    build_bailey_wings(b)
    build_courtyard_props(b)
    build_grand_keep(b)

    stats = b.save(OUT_DIR, "result")
    issues = b.validate()

    print("=== BUILD STATS ===")
    print(stats)
    print(f"=== VALIDATION ({len(issues)} issues) ===")
    for iss in issues[:40]:
        print(" -", iss)
    if len(issues) > 40:
        print(f" ... and {len(issues) - 40} more")

    # Save ASCII inspection maps to scratch log for quick review
    with open(os.path.join(OUT_DIR, "inspect_maps.txt"), "w") as f:
        for y in (2, 8, 12, 16, 23):
            f.write(b.render_slice_ascii(y) + "\n\n")
        f.write(b.render_section_ns(34) + "\n\n")


if __name__ == "__main__":
    main()
