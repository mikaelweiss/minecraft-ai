from __future__ import annotations

import math
from castle_core import (
    CastleBuilder,
    bs,
    AIR,
    WATER,
    stone_masonry,
    deepslate_masonry,
    deepslate_roof,
    courtyard_paving,
    pos_hash,
)


def build_terrain_and_moat(b: CastleBuilder) -> None:
    # Solid bedrock/stone base across the entire footprint so nothing is hollow underneath
    b.fill(0, 0, 0, b.w - 1, 2, b.l - 1, bs("deepslate"))
    b.fill(0, 3, 0, b.w - 1, 6, b.l - 1, bs("stone"))
    # Ground level Y=7: outer grass lawn, inner castle island stone foundation
    b.fill(0, 7, 0, b.w - 1, 7, b.l - 1, bs("grass_block"))
    b.fill(5, 7, 5, 79, 7, 79, courtyard_paving)

    # Carve water moat around the castle: x in 2..4 or 80..82, z in 2..4 or 80..82
    for x in range(2, 83):
        for z in range(2, 83):
            in_moat = (x <= 4 or x >= 80 or z <= 4 or z >= 80)
            if in_moat:
                b.set(x, 3, z, bs("gravel") if pos_hash(x, 3, z, 7) % 3 == 0 else bs("cobblestone"))
                for y in range(4, 7):
                    b.set(x, y, z, WATER)
                b.set(x, 7, z, AIR)

    # Stone retaining walls lining the moat (inner edge at 5/79, outer edge at 1/83)
    for i in range(1, 84):
        for y in range(3, 7):
            # Outer bank masonry under grass
            b.set(1, y, i, stone_masonry(1, y, i, 7))
            b.set(83, y, i, stone_masonry(83, y, i, 7))
            b.set(i, y, 1, stone_masonry(i, y, 1, 7))
            b.set(i, y, 83, stone_masonry(i, y, 83, 7))
        if 5 <= i <= 79:
            for y in range(3, 8):
                b.set(5, y, i, stone_masonry(5, y, i, 9))
                b.set(79, y, i, stone_masonry(79, y, i, 9))
                b.set(i, y, 5, stone_masonry(i, y, 5, 9))
                b.set(i, y, 79, stone_masonry(i, y, 79, 9))

    # Scatter subtle greenery & flowers along outer grass bank
    flowers = ["poppy", "dandelion", "cornflower", "oxeye_daisy", "fern"]
    for x in range(b.w):
        for z in range(b.l):
            if x <= 1 or x >= 83 or z <= 1 or z >= 83:
                if 36 <= x <= 48 and z >= 79:
                    continue
                h = pos_hash(x, 8, z, 91) % 100
                if h < 12:
                    b.set(x, 8, z, bs(flowers[h % len(flowers)]))


def build_south_bridge(b: CastleBuilder) -> None:
    # Arched stone bridge spanning South moat (x=37..47, z=79..84)
    # Stone abutments at z=79 and z=83..84
    b.fill(37, 3, 79, 47, 7, 79, stone_masonry)
    b.fill(37, 3, 83, 47, 7, 84, stone_masonry)
    # Bridge deck at Y=7 over moat (z=80..82)
    for z in range(79, 85):
        for x in range(38, 47):
            if x in (38, 46):
                b.set(x, 7, z, bs("polished_andesite"))
            else:
                b.set(x, 7, z, courtyard_paving(x, 7, z))
        # Outer bridge trim walls
        b.set(37, 7, z, bs("stone_bricks"))
        b.set(47, 7, z, bs("stone_bricks"))

    # Under-arch stone vaulting so water still flows cleanly underneath at Y=4..5
    for x in range(37, 48):
        b.set(x, 6, 80, bs("stone_bricks"))
        b.set(x, 6, 82, bs("stone_bricks"))
        b.stair(x, 5, 80, "stone_brick", "north", "top")
        b.stair(x, 5, 82, "stone_brick", "south", "top")
        b.slab(x, 6, 81, "stone_brick", "top")

    # Bridge parapets and lantern piers
    for z in range(79, 85):
        for x in (37, 47):
            if z in (80, 84):
                b.set(x, 8, z, bs("chiseled_stone_bricks"))
                b.set(x, 9, z, bs("stone_brick_wall"))
                b.lantern(x, 10, z, hanging=False)
            else:
                b.set(x, 8, z, bs("stone_brick_wall"))


def build_curtain_walls(b: CastleBuilder) -> None:
    # Wall footprints:
    # West:  x=8..12,  z=14..70 (outer face x=8, inner x=12)
    # East:  x=72..76, z=14..70 (outer face x=76, inner x=72)
    # North: x=14..70, z=8..12  (outer face z=8, inner z=12)
    # South: x=14..33 and x=51..70, z=72..76 (outer face z=76, inner z=72)
    wall_segments = [
        ("west",  8, 12, 14, 70),
        ("east",  72, 76, 14, 70),
        ("north", 14, 70, 8, 12),
        ("south", 14, 33, 72, 76),
        ("south", 51, 70, 72, 76),
    ]

    for side, x1, x2, z1, z2 in wall_segments:
        # Solid masonry body Y=7..19
        b.fill(x1, 7, z1, x2, 19, z2, stone_masonry)
        # Decorative deepslate horizontal stringcourse at Y=10 and Y=17 on outer face
        if side == "west":
            for z in range(z1, z2 + 1):
                # Battered stone plinth at x=7, Y=7..9
                b.fill(7, 7, z, 7, 8, z, stone_masonry)
                b.stair(7, 9, z, "stone_brick", "east", "bottom")
                # Deepslate band
                b.set(8, 10, z, deepslate_masonry(8, 10, z))
                b.set(8, 17, z, deepslate_masonry(8, 17, z))
                # Buttresses every 8 blocks
                if (z - 14) % 8 == 4:
                    b.fill(7, 7, z, 7, 16, z, stone_masonry)
                    b.stair(7, 17, z, "stone_brick", "east", "bottom")
                # Arrow slit embrasures between buttresses
                elif (z - 14) % 8 == 0:
                    b.clear(8, 13, z, 8, 15, z)
                    b.set(8, 13, z, bs("stone_brick_wall"))
                    b.set(8, 14, z, bs("stone_brick_wall"))
                    b.set(8, 15, z, bs("stone_brick_wall"))
                # Machicolated corbel overhang at x=7, Y=18..19
                b.stair(7, 18, z, "stone_brick", "east", "top")
                b.set(7, 19, z, bs("stone_bricks"))
                # Outer crenellations at x=7, Y=20..21
                if z % 3 == 0:
                    b.slab(7, 20, z, "stone_brick", "bottom")
                else:
                    b.set(7, 20, z, stone_masonry(7, 20, z))
                    b.slab(7, 21, z, "stone_brick", "bottom")
                # Wall-walk paving Y=19 (x=8..11) and clear headroom Y=20..23
                b.clear(8, 20, z, 12, 23, z)
                for wx in range(8, 12):
                    b.set(wx, 19, z, bs("stone_bricks") if (wx + z) % 2 == 0 else bs("polished_andesite"))
                # Inner safety parapet at x=12, Y=20
                b.set(12, 20, z, bs("stone_brick_wall"))
                if z % 8 == 2:
                    b.set(12, 20, z, bs("stone_bricks"))
                    b.set(12, 21, z, bs("stone_brick_wall"))
                    b.lantern(12, 22, z, hanging=False)

        elif side == "east":
            for z in range(z1, z2 + 1):
                b.fill(77, 7, z, 77, 8, z, stone_masonry)
                b.stair(77, 9, z, "stone_brick", "west", "bottom")
                b.set(76, 10, z, deepslate_masonry(76, 10, z))
                b.set(76, 17, z, deepslate_masonry(76, 17, z))
                if (z - 14) % 8 == 4:
                    b.fill(77, 7, z, 77, 16, z, stone_masonry)
                    b.stair(77, 17, z, "stone_brick", "west", "bottom")
                elif (z - 14) % 8 == 0:
                    for ay in (13, 14, 15):
                        b.set(76, ay, z, bs("stone_brick_wall"))
                b.stair(77, 18, z, "stone_brick", "west", "top")
                b.set(77, 19, z, bs("stone_bricks"))
                if z % 3 == 0:
                    b.slab(77, 20, z, "stone_brick", "bottom")
                else:
                    b.set(77, 20, z, stone_masonry(77, 20, z))
                    b.slab(77, 21, z, "stone_brick", "bottom")
                b.clear(72, 20, z, 76, 23, z)
                for wx in range(73, 77):
                    b.set(wx, 19, z, bs("stone_bricks") if (wx + z) % 2 == 0 else bs("polished_andesite"))
                b.set(72, 20, z, bs("stone_brick_wall"))
                if z % 8 == 2:
                    b.set(72, 20, z, bs("stone_bricks"))
                    b.set(72, 21, z, bs("stone_brick_wall"))
                    b.lantern(72, 22, z, hanging=False)

        elif side == "north":
            for x in range(x1, x2 + 1):
                b.fill(x, 7, 7, x, 8, 7, stone_masonry)
                b.stair(x, 9, 7, "stone_brick", "south", "bottom")
                b.set(x, 10, 8, deepslate_masonry(x, 10, 8))
                b.set(x, 17, 8, deepslate_masonry(x, 17, 8))
                if (x - 14) % 8 == 4:
                    b.fill(x, 7, 7, x, 16, 7, stone_masonry)
                    b.stair(x, 17, 7, "stone_brick", "south", "bottom")
                elif (x - 14) % 8 == 0:
                    for ay in (13, 14, 15):
                        b.set(x, ay, 8, bs("stone_brick_wall"))
                b.stair(x, 18, 7, "stone_brick", "south", "top")
                b.set(x, 19, 7, bs("stone_bricks"))
                if x % 3 == 0:
                    b.slab(x, 20, 7, "stone_brick", "bottom")
                else:
                    b.set(x, 20, 7, stone_masonry(x, 20, 7))
                    b.slab(x, 21, 7, "stone_brick", "bottom")
                b.clear(x, 20, 8, x, 23, 12)
                for wz in range(8, 12):
                    b.set(x, 19, wz, bs("stone_bricks") if (x + wz) % 2 == 0 else bs("polished_andesite"))
                b.set(x, 20, 12, bs("stone_brick_wall"))
                if x % 8 == 2:
                    b.set(x, 20, 12, bs("stone_bricks"))
                    b.set(x, 21, 12, bs("stone_brick_wall"))
                    b.lantern(x, 22, 12, hanging=False)

        elif side == "south":
            for x in range(x1, x2 + 1):
                b.fill(x, 7, 77, x, 8, 77, stone_masonry)
                b.stair(x, 9, 77, "stone_brick", "north", "bottom")
                b.set(x, 10, 76, deepslate_masonry(x, 10, 76))
                b.set(x, 17, 76, deepslate_masonry(x, 17, 76))
                if (x - 14) % 6 == 3:
                    b.fill(x, 7, 77, x, 16, 77, stone_masonry)
                    b.stair(x, 17, 77, "stone_brick", "north", "bottom")
                elif (x - 14) % 6 == 0:
                    for ay in (13, 14, 15):
                        b.set(x, ay, 76, bs("stone_brick_wall"))
                b.stair(x, 18, 77, "stone_brick", "north", "top")
                b.set(x, 19, 77, bs("stone_bricks"))
                if x % 3 == 0:
                    b.slab(x, 20, 77, "stone_brick", "bottom")
                else:
                    b.set(x, 20, 77, stone_masonry(x, 20, 77))
                    b.slab(x, 21, 77, "stone_brick", "bottom")
                b.clear(x, 20, 72, x, 23, 76)
                for wz in range(73, 77):
                    b.set(x, 19, wz, bs("stone_bricks") if (x + wz) % 2 == 0 else bs("polished_andesite"))
                b.set(x, 20, 72, bs("stone_brick_wall"))
                if x % 8 == 2:
                    b.set(x, 20, 72, bs("stone_bricks"))
                    b.set(x, 21, 72, bs("stone_brick_wall"))
                    b.lantern(x, 22, 72, hanging=False)


def build_corner_tower(b: CastleBuilder, cx: int, cz: int, wall_dirs: tuple[str, str], court_dir: str) -> None:
    # Massive circular/chamfered corner drum tower (radius 5.3, interior radius 3.3)
    # Floors at Y=7 (ground), Y=13 (mid), Y=19 (wall-walk), Y=26 (battlement crown)
    # Conical deepslate-tile spire Y=29..39, flagpole Y=40..44
    for y in range(4, 27):
        r_outer = 5.6 if y <= 8 else 5.25
        r_inner = 3.25
        for dx in range(-6, 7):
            for dz in range(-6, 7):
                d = math.hypot(dx, dz)
                x, z = cx + dx, cz + dz
                if d <= r_outer:
                    if y <= 7:
                        b.set(x, y, z, stone_masonry(x, y, z, 10))
                    elif d > r_inner:
                        if y in (10, 17, 25):
                            b.set(x, y, z, deepslate_masonry(x, y, z))
                        else:
                            b.set(x, y, z, stone_masonry(x, y, z, 10))
                    else:
                        if y in (13, 19, 26):
                            b.set(x, y, z, bs("spruce_planks") if y < 26 else bs("stone_bricks"))
                        else:
                            b.set(x, y, z, AIR)

    # Sloped plinth trim around Y=9
    for dx in range(-6, 7):
        for dz in range(-6, 7):
            d = math.hypot(dx, dz)
            if 5.25 < d <= 5.65:
                b.slab(cx + dx, 9, cz + dz, "stone_brick", "bottom")

    # Machicolated cantilevered crown at Y=26..28 (radius 5.8)
    for dx in range(-6, 7):
        for dz in range(-6, 7):
            d = math.hypot(dx, dz)
            x, z = cx + dx, cz + dz
            if 4.6 < d <= 5.9:
                b.slab(x, 26, z, "deepslate_brick", "top")
                b.set(x, 27, z, stone_masonry(x, 27, z))
                # Crenellations at Y=28
                if d > 5.0:
                    ang = int(round((math.atan2(dz, dx) + math.pi) / (math.pi / 8))) % 2
                    if ang == 0:
                        b.set(x, 28, z, bs("stone_bricks"))
                        b.slab(x, 29, z, "stone_brick", "bottom")
                    else:
                        b.slab(x, 28, z, "stone_brick", "bottom")
            elif d <= 4.6:
                b.set(x, 26, z, bs("stone_bricks"))
                b.clear(x, 27, z, x, 29, z)

    # Steep conical deepslate-tile roof rising Y=29..39 (supported on 4 stone corner posts at Y=27..29!)
    for dx, dz in [(-3, -3), (3, -3), (-3, 3), (3, 3), (-4, 0), (4, 0), (0, -4), (0, 4)]:
        b.fill(cx + dx, 27, cz + dz, cx + dx, 29, cz + dz, bs("stone_bricks"))
        if abs(dx) == 4 or abs(dz) == 4:
            b.lantern(cx + dx, 28, cz + dz, hanging=False)

    for y in range(29, 40):
        t = (y - 29) / 10.0
        r = 5.4 * (1.0 - t) + 0.55
        r_in = 0.0 if y >= 37 else max(0.0, r - 1.8)
        for dx in range(-6, 7):
            for dz in range(-6, 7):
                d = math.hypot(dx, dz)
                x, z = cx + dx, cz + dz
                if d <= r and (y >= 37 or d > r_in):
                    b.set(x, y, z, deepslate_roof(x, y, z))
    # Guarantee solid spire core at y=38..39 so finial connects orthogonally
    b.set(cx, 38, cz, bs("deepslate_tiles"))
    b.set(cx, 39, cz, bs("deepslate_tiles"))

    # Spire finial & crimson/gold flagpole (Y=40..44)
    b.set(cx, 40, cz, bs("polished_deepslate"))
    b.set(cx, 41, cz, bs("stone_brick_wall"))
    b.set(cx, 42, cz, bs("spruce_fence"))
    b.set(cx, 43, cz, bs("spruce_fence"))
    b.set(cx, 44, cz, bs("gold_block"))
    # Pennant flag trailing toward east or west
    flag_dx = 1 if cx < 42 else -1
    b.set(cx + flag_dx, 43, cz, bs("red_wool"))
    b.set(cx + 2 * flag_dx, 43, cz, bs("yellow_wool"))
    b.set(cx + flag_dx, 42, cz, bs("red_wool"))

    # Arrow-slit windows on exterior sides of tower at Y=10..11, Y=15..16, Y=22..23
    for ay in (10, 15, 22):
        for dx, dz in [(-5, 0), (5, 0), (0, -5), (0, 5)]:
            # Skip wall-walk junctions at Y=22
            if ay == 22:
                if dx == -5 and "west" in wall_dirs:
                    continue
                if dx == 5 and "east" in wall_dirs:
                    continue
                if dz == -5 and "north" in wall_dirs:
                    continue
                if dz == 5 and "south" in wall_dirs:
                    continue
            b.set(cx + dx, ay, cz + dz, bs("iron_bars"))
            b.set(cx + dx, ay + 1, cz + dz, bs("iron_bars"))
            # Deep window splay inside
            sx = cx + (dx // 5) * 4
            sz = cz + (dz // 5) * 4
            b.clear(sx, ay, sz, sx, ay + 1, sz)

    # Interior spiral staircase connecting Ground (Y=8) -> Mid (Y=14) -> Wall-Walk (Y=20) -> Roof Deck (Y=27)
    b.place_spiral_stair(cx, cz, 8, 27, mat="stone_brick", pillar_mat="chiseled_stone_bricks")
    # Cap central pillar nicely on roof deck
    b.set(cx, 27, cz, bs("chiseled_stone_bricks"))
    b.lantern(cx, 28, cz, hanging=False)

    # Cut open arched doorways onto both adjacent curtain wall-walks at Y=20..22
    for d in wall_dirs:
        if d == "east":
            b.arch_doorway_x(cx + 2, cx + 6, 20, cz, half_w=1, clear_h=3)
            b.fill(cx + 2, 19, cz - 1, cx + 6, 19, cz + 1, bs("stone_bricks"))
        elif d == "west":
            b.arch_doorway_x(cx - 6, cx - 2, 20, cz, half_w=1, clear_h=3)
            b.fill(cx - 6, 19, cz - 1, cx - 2, 19, cz + 1, bs("stone_bricks"))
        elif d == "north":
            b.arch_doorway_z(cx, 20, cz - 6, cz - 2, half_w=1, clear_h=3)
            b.fill(cx - 1, 19, cz - 6, cx + 1, 19, cz - 2, bs("stone_bricks"))
        elif d == "south":
            b.arch_doorway_z(cx, 20, cz + 2, cz + 6, half_w=1, clear_h=3)
            b.fill(cx - 1, 19, cz + 2, cx + 1, 19, cz + 6, bs("stone_bricks"))

    # Cut ground-floor arched doorway facing the courtyard/bailey
    if court_dir == "ne":  # SW tower opens north into SW bailey yard (z=68)
        b.arch_doorway_z(cx + 1, 8, cz - 6, cz - 2, half_w=1, clear_h=3)
        b.door(cx + 1, 8, cz - 4, "spruce", "south", "left", "false")
    elif court_dir == "nw":  # SE tower opens north into SE bailey yard (z=68)
        b.arch_doorway_z(cx - 1, 8, cz - 6, cz - 2, half_w=1, clear_h=3)
        b.door(cx - 1, 8, cz - 4, "spruce", "south", "left", "false")
    elif court_dir == "se":  # NW tower opens south
        b.arch_doorway_z(cx + 1, 8, cz + 2, cz + 6, half_w=1, clear_h=3)
        b.door(cx + 1, 8, cz + 4, "spruce", "north", "left", "false")
    elif court_dir == "sw":  # NE tower opens south
        b.arch_doorway_z(cx - 1, 8, cz + 2, cz + 6, half_w=1, clear_h=3)
        b.door(cx - 1, 8, cz + 4, "spruce", "north", "left", "false")

    # Furnish tower interior floors (guard barrels, weapon crates, wall torches)
    for fy in (8, 14, 20):
        b.set(cx + 2, fy, cz + 2, bs("barrel", facing="up", open="false"))
        b.set(cx - 2, fy, cz - 2, bs("chest", facing="south", type="single", waterlogged="false"))
        b.wall_torch(cx + 2, fy + 2, cz, "west")
        b.wall_torch(cx - 2, fy + 2, cz, "east")
        b.wall_torch(cx, fy + 2, cz + 2, "north")
        b.wall_torch(cx, fy + 2, cz - 2, "south")

    # Exterior crimson banners hanging from upper tower shaft
    if cz > 42:
        b.wall_banner(cx, 23, cz + 6, "south", "red")
    else:
        b.wall_banner(cx, 23, cz - 6, "north", "red")
    if cx < 42:
        b.wall_banner(cx - 6, 23, cz, "west", "red")
    else:
        b.wall_banner(cx + 6, 23, cz, "east", "red")


def build_gatehouse(b: CastleBuilder) -> None:
    # Monumental Twin-Towered South Gatehouse (x=33..51, z=69..79, centered at x=42)
    # 1. Twin Flanking Barbican Turrets: West (x=33..38, z=69..79) and East (x=46..51, z=69..79)
    for tx1, tx2, side in [(33, 38, "west"), (46, 51, "east")]:
        # Solid base to Y=7, hollow interior Y=8..28
        for x in range(tx1, tx2 + 1):
            for z in range(69, 80):
                # Chamfer outer front corners at z=79
                if z == 79 and x in (tx1, tx2):
                    continue
                for y in range(4, 29):
                    on_edge = (x in (tx1, tx2) or z in (69, 79) or (z == 78 and x in (tx1, tx2)))
                    if y <= 7:
                        b.set(x, y, z, stone_masonry(x, y, z, 10))
                    elif on_edge:
                        if y in (10, 17, 25):
                            b.set(x, y, z, deepslate_masonry(x, y, z))
                        else:
                            b.set(x, y, z, stone_masonry(x, y, z, 10))
                    else:
                        if y in (15, 22, 28):
                            b.set(x, y, z, bs("spruce_planks") if y < 28 else bs("stone_bricks"))
                        else:
                            b.set(x, y, z, AIR)

        # Machicolated turret crown Y=28..31
        for x in range(tx1 - 1, tx2 + 2):
            for z in range(68, 81):
                on_ring = (x in (tx1 - 1, tx2 + 1) or z in (68, 80))
                if on_ring:
                    if (x in (tx1 - 1, tx2 + 1)) and (z in (68, 80)):
                        continue
                    b.slab(x, 28, z, "deepslate_brick", "top")
                    b.set(x, 29, z, bs("stone_bricks"))
                    if (x + z) % 2 == 0:
                        b.set(x, 30, z, bs("stone_bricks"))
                        b.slab(x, 31, z, "stone_brick", "bottom")
                    else:
                        b.slab(x, 30, z, "stone_brick", "bottom")

        # Steep pyramid deepslate-tile roof Y=30..38 (face-connected layers, solid interior cap)
        tcx = (tx1 + tx2) // 2
        tcz = 74
        # Base ring connecting directly to turret walls at Y=29..30
        for x in range(tx1, tx2 + 1):
            for z in range(69, 80):
                if z == 79 and x in (tx1, tx2):
                    continue
                if x in (tx1, tx2) or z in (69, 79) or (z == 78 and x in (tx1, tx2)):
                    b.set(x, 29, z, bs("stone_bricks"))
                    b.set(x, 30, z, deepslate_roof(x, 30, z))
        for step in range(8):
            y = 31 + step
            rx = max(0, 3 - step // 2)
            rz = max(0, 5 - step)
            xa = max(tx1, tcx - rx)
            xb = min(tx2, tcx + rx + 1 if rx > 0 else tcx + 1)
            za = max(69, tcz - rz)
            zb = min(79, tcz + rz)
            for x in range(xa, xb + 1):
                for z in range(za, zb + 1):
                    # Overlap shell by 2 blocks thickness so every layer is face-connected to layer below
                    on_thick_shell = (
                        x <= xa + 1 or x >= xb - 1 or z <= za + 1 or z >= zb - 1 or step >= 5
                    )
                    if on_thick_shell:
                        b.set(x, y, z, deepslate_roof(x, y, z))
        # Ensure flagpole base sits squarely on roof peak
        b.set(tcx, 38, tcz, bs("deepslate_bricks"))
        b.fill(tcx, 39, tcz, tcx, 41, tcz, bs("spruce_fence"))
        b.set(tcx, 42, tcz, bs("gold_block"))
        fdir = -1 if side == "west" else 1
        b.set(tcx + fdir, 41, tcz, bs("red_wool"))
        b.set(tcx + fdir, 40, tcz, bs("yellow_wool"))

        # Spiral staircase inside each gate tower connecting Ground (8) -> Winch Room (16) -> Wall-Walk (20) -> Roof (29)
        scx = tx1 + 2 if side == "west" else tx2 - 2
        scz = 73
        b.place_spiral_stair(scx, scz, 8, 29, mat="stone_brick", pillar_mat="stone_bricks")

        # Arrow slits on South front (z=79)
        for ay in (11, 18, 24):
            b.set(tcx, ay, 79, bs("iron_bars"))
            b.set(tcx + 1, ay, 79, bs("iron_bars"))
            b.set(tcx, ay + 1, 79, bs("iron_bars"))
            b.set(tcx + 1, ay + 1, 79, bs("iron_bars"))
            b.clear(tcx, ay, 78, tcx + 1, ay + 1, 78)

        # Ground floor Guardroom door to Courtyard (north face z=69)
        b.clear(tcx, 8, 69, tcx + 1, 10, 69)
        b.door(tcx, 8, 69, "dark_oak", "south", "left", "false")
        b.set(tcx + 1, 8, 69, bs("stone_bricks"))
        b.set(tcx + 1, 9, 69, bs("stone_bricks"))
        b.set(tcx + 1, 10, 69, bs("stone_bricks"))
        # Torch & barrel inside guardroom
        b.set(tcx, 8, 76, bs("barrel", facing="up", open="false"))
        b.set(tcx + 1, 8, 76, bs("chest", facing="north", type="single", waterlogged="false"))
        b.lantern(tcx, 14, 76, hanging=True)

        # Connect gate tower to adjacent South Curtain Wall-Walk at Y=20
        if side == "west":
            b.arch_doorway_x(32, 34, 20, 74, half_w=1, clear_h=3)
            b.fill(32, 19, 73, 34, 19, 75, bs("stone_bricks"))
        else:
            b.arch_doorway_x(50, 52, 20, 74, half_w=1, clear_h=3)
            b.fill(50, 19, 73, 52, 19, 75, bs("stone_bricks"))

        # Exterior crimson heraldic banners on front of twin gate towers
        b.wall_banner(tcx, 22, 80, "south", "red")
        b.wall_banner(tcx + 1, 22, 80, "south", "yellow")

    # 2. Central Gatehouse Archway, Portcullis & Upper Winch Room (x=39..45, z=69..78)
    b.fill(39, 7, 69, 45, 24, 78, stone_masonry)
    # Grand vaulted Gate Passage (x=39..45 -> clear width 7, y=8..14)
    b.arch_doorway_z(42, 8, 69, 78, half_w=3, clear_h=7, mat="stone_brick")
    # Ensure walkable stone road through passage at Y=7
    for z in range(69, 79):
        for x in range(39, 46):
            b.set(x, 7, z, bs("polished_andesite") if x in (39, 45) else courtyard_paving(x, 7, z))
    # Decorative recessed dark-oak/deepslate arch ribs inside the passage at z=78, 74, 70
    for rz in (78, 74, 70):
        b.set(39, 12, rz, bs("deepslate_bricks"))
        b.set(45, 12, rz, bs("deepslate_bricks"))
        b.stair(39, 13, rz, "deepslate_brick", "west", "top")
        b.stair(45, 13, rz, "deepslate_brick", "east", "top")
        b.stair(40, 14, rz, "deepslate_brick", "west", "top")
        b.stair(44, 14, rz, "deepslate_brick", "east", "top")

    # Raised Iron Portcullis at z=77 (hanging down to Y=12, leaving Y=8..11 wide open!)
    for x in range(40, 45):
        b.set(x, 14, 77, bs("dark_oak_planks"))
        b.set(x, 13, 77, bs("iron_bars"))
        if x % 2 == 0:
            b.set(x, 12, 77, bs("iron_bars"))
        else:
            b.set(x, 12, 77, bs("dark_oak_fence"))
    # Hanging lanterns illuminating the vaulted passage
    b.lantern(42, 13, 72, hanging=True)
    b.lantern(42, 13, 76, hanging=True)
    b.wall_torch(39, 10, 72, "east")
    b.wall_torch(45, 10, 72, "west")
    b.wall_torch(39, 10, 76, "east")
    b.wall_torch(45, 10, 76, "west")

    # Upper Gatehouse Winch & War Room (x=39..45, z=70..77, floor Y=15, interior Y=16..22, ceil Y=23)
    b.clear(39, 16, 70, 45, 22, 77)
    b.fill(39, 15, 70, 45, 15, 77, bs("spruce_planks"))
    b.fill(39, 23, 69, 45, 23, 78, bs("stone_bricks"))
    # Murder holes in the floor overlooking the gate passage!
    for mx in (41, 43):
        b.set(mx, 15, 73, bs("iron_bars"))
        b.set(mx, 15, 75, bs("iron_bars"))
    # Portcullis Winch Mechanism against south wall (z=77)
    for wx in range(40, 45):
        b.set(wx, 17, 77, bs("stripped_dark_oak_log", axis="x"))
        b.set(wx, 16, 77, bs("iron_bars"))
    b.set(39, 17, 77, bs("grindstone", face="floor", facing="north"))
    b.set(45, 17, 77, bs("grindstone", face="floor", facing="north"))
    b.set(42, 16, 76, bs("lever", face="floor", facing="north", powered="false"))
    b.set(40, 16, 71, bs("barrel", facing="up", open="false"))
    b.set(44, 16, 71, bs("chest", facing="south", type="single", waterlogged="false"))
    b.lantern(42, 22, 74, hanging=True)

    # Doorways from Winch Room into both Gate Towers at Y=16..18
    b.clear(38, 16, 73, 39, 18, 75)
    b.clear(45, 16, 73, 46, 18, 75)
    # South lancet windows in Winch Room (z=78)
    for wx in (40, 42, 44):
        b.set(wx, 18, 78, bs("iron_bars"))
        b.set(wx, 19, 78, bs("iron_bars"))
    # North windows overlooking Courtyard (z=69)
    for wx in (40, 42, 44):
        b.set(wx, 18, 69, bs("glass_pane"))
        b.set(wx, 19, 69, bs("glass_pane"))

    # Gatehouse Heraldic Crest & Machicolated Battlements on Bridge Roof (Y=23..26)
    b.set(42, 20, 78, bs("gold_block"))
    b.set(41, 20, 78, bs("red_wool"))
    b.set(43, 20, 78, bs("red_wool"))
    b.set(42, 21, 78, bs("red_wool"))
    b.set(42, 19, 78, bs("chiseled_stone_bricks"))
    b.wall_banner(41, 21, 79, "south", "red")
    b.wall_banner(43, 21, 79, "south", "red")
    b.wall_banner(42, 22, 79, "south", "yellow")

    # Crenellations on Gatehouse center bridge (Y=24..26)
    b.clear(39, 24, 70, 45, 27, 77)
    for x in range(39, 46):
        b.stair(x, 23, 79, "stone_brick", "north", "top")
        b.set(x, 24, 79, bs("stone_bricks"))
        if x % 2 == 0:
            b.set(x, 25, 79, bs("stone_bricks"))
            b.slab(x, 26, 79, "stone_brick", "bottom")
        else:
            b.slab(x, 25, 79, "stone_brick", "bottom")
        # Inner courtyard parapet on gatehouse bridge
        b.set(x, 24, 69, bs("stone_brick_wall"))
    # Bridge doors into upper gate towers at Y=24
    b.clear(38, 24, 73, 39, 26, 75)
    b.clear(45, 24, 73, 46, 26, 75)


def build_courtyard(b: CastleBuilder) -> None:
    # Open courtyard plaza: x=24..60, z=42..68
    # Grand stone processional avenue from Gatehouse (x=42, z=69) to Keep Grand Steps (x=42, z=43)
    for z in range(43, 69):
        for x in range(39, 46):
            if x in (39, 45):
                b.set(x, 7, z, bs("polished_andesite"))
            elif x == 42 and z % 2 == 0:
                b.set(x, 7, z, bs("chiseled_stone_bricks"))
            else:
                b.set(x, 7, z, bs("stone_bricks") if (x + z) % 2 == 0 else bs("andesite"))

    # East-West cross avenue at z=54..58 leading to West Wing (Stables/Kitchen) and East Wing (Barracks/Armory)
    for x in range(23, 62):
        for z in range(54, 59):
            if z in (54, 58):
                b.set(x, 7, z, bs("polished_andesite"))
            else:
                b.set(x, 7, z, bs("stone_bricks") if (x + z) % 2 == 0 else bs("andesite"))

    # Centerpiece at (42, 56): Covered Medieval Stone Well & Fountain
    wcx, wcz = 42, 56
    # Octagonal stone fountain plaza around well
    for dx in range(-4, 5):
        for dz in range(-4, 5):
            if abs(dx) + abs(dz) <= 6:
                b.set(wcx + dx, 7, wcz + dz, bs("polished_andesite") if (abs(dx) == 4 or abs(dz) == 4) else bs("stone_bricks"))
    # Water basin (5x5 outer stone brick rim, 3x3 water)
    for dx in range(-2, 3):
        for dz in range(-2, 3):
            if abs(dx) == 2 or abs(dz) == 2:
                b.set(wcx + dx, 8, wcz + dz, bs("stone_bricks"))
                b.slab(wcx + dx, 9, wcz + dz, "stone_brick", "bottom")
            else:
                b.set(wcx + dx, 7, wcz + dz, bs("mossy_stone_bricks"))
                b.set(wcx + dx, 8, wcz + dz, WATER)
    # Central stone fountain spout & canopy posts
    b.set(wcx, 8, wcz, bs("chiseled_stone_bricks"))
    b.set(wcx, 9, wcz, bs("stone_brick_wall"))
    b.set(wcx, 10, wcz, bs("water", level="0"))  # Wait: avoid water pouring everywhere! Use decorative stone finial + hanging lantern!
    b.set(wcx, 10, wcz, bs("chiseled_stone_bricks"))
    for dx, dz in [(-2, -2), (2, -2), (-2, 2), (2, 2)]:
        b.fill(wcx + dx, 8, wcz + dz, wcx + dx, 11, wcz + dz, bs("stone_brick_wall"))
        b.set(wcx + dx, 8, wcz + dz, bs("stone_bricks"))
    # Pyramid spruce-wood well canopy roof at Y=12..14
    for dx in range(-2, 3):
        for dz in range(-2, 3):
            b.slab(wcx + dx, 12, wcz + dz, "dark_oak", "bottom")
    for dx in range(-1, 2):
        for dz in range(-1, 2):
            b.set(wcx + dx, 13, wcz + dz, bs("dark_oak_planks"))
    b.slab(wcx, 14, wcz, "dark_oak", "bottom")
    b.lantern(wcx, 11, wcz, hanging=True)

    # 4 Symmetrical Courtyard Garden Quadrants with manicured shrubs, flowers, benches & lampposts
    gardens = [
        (28, 45, 36, 51),  # NW garden
        (48, 45, 56, 51),  # NE garden
    ]
    for gx1, gz1, gx2, gz2 in gardens:
        for x in range(gx1, gx2 + 1):
            for z in range(gz1, gz2 + 1):
                on_edge = (x in (gx1, gx2) or z in (gz1, gz2))
                if on_edge:
                    b.set(x, 7, z, bs("stone_bricks"))
                    if (x in (gx1, gx2)) and (z in (gz1, gz2)):
                        b.set(x, 8, z, bs("stone_brick_wall"))
                        b.lantern(x, 9, z, hanging=False)
                    elif (x + z) % 2 == 0:
                        b.slab(x, 8, z, "stone_brick", "bottom")
                else:
                    b.set(x, 7, z, bs("grass_block"))
                    h = pos_hash(x, 8, z, 123) % 10
                    if x == (gx1 + gx2) // 2 and z == (gz1 + gz2) // 2:
                        # Ornamental courtyard oak tree!
                        b.fill(x, 8, z, x, 11, z, bs("oak_log", axis="y"))
                        for lx in range(x - 2, x + 3):
                            for lz in range(z - 2, z + 3):
                                for ly in range(11, 14):
                                    if abs(lx - x) + abs(lz - z) + (ly - 11) <= 3:
                                        if not (lx == x and lz == z and ly <= 11):
                                            b.set(lx, ly, lz, bs("flowering_azalea_leaves" if (lx + lz + ly) % 3 == 0 else "oak_leaves", persistent="true", distance="1"))
                    elif h == 0:
                        b.set(x, 8, z, bs("poppy"))
                    elif h == 1:
                        b.set(x, 8, z, bs("cornflower"))
                    elif h == 2:
                        b.set(x, 8, z, bs("dandelion"))
                    elif h == 3:
                        b.set(x, 8, z, bs("azalea_leaves", persistent="true", distance="1"))

    # SE Courtyard Archery Training Yard (x=50..59, z=61..67)
    for tx in (53, 56, 59):
        b.set(tx, 8, 66, bs("spruce_fence"))
        b.set(tx, 9, 66, bs("target", power="0"))
        b.set(tx, 8, 67, bs("hay_block", axis="y"))
    # Archery wooden shooting line & weapon rack
    for x in range(52, 60):
        b.slab(x, 8, 61, "spruce", "bottom")
    b.set(51, 8, 63, bs("fletching_table"))
    b.set(51, 8, 64, bs("barrel", facing="up", open="false"))
    # Training dummy
    b.set(50, 8, 66, bs("spruce_fence"))
    b.set(50, 9, 66, bs("hay_block", axis="y"))
    b.set(49, 9, 66, bs("spruce_fence"))
    b.set(51, 9, 66, bs("spruce_fence"))
    b.set(50, 10, 66, bs("carved_pumpkin", facing="north"))

    # SW Courtyard Supply Cart, Crates & Benches (x=25..34, z=61..67)
    # Medieval timber supply wagon!
    for wx in range(27, 32):
        for wz in range(63, 66):
            b.slab(wx, 8, wz, "spruce", "top")
    for wx, wz in [(27, 63), (31, 63), (27, 65), (31, 65)]:
        b.set(wx, 8, wz, bs("dark_oak_log", axis="z"))
    b.set(28, 9, 64, bs("hay_block", axis="y"))
    b.set(29, 9, 64, bs("barrel", facing="east", open="false"))
    b.set(30, 9, 64, bs("chest", facing="north", type="single", waterlogged="false"))
    b.set(32, 8, 64, bs("spruce_fence"))
    b.set(33, 8, 64, bs("spruce_fence"))
    # Stacked supply barrels & hay near SW wall
    b.set(25, 8, 66, bs("barrel", facing="up", open="false"))
    b.set(26, 8, 66, bs("barrel", facing="up", open="false"))
    b.set(25, 9, 66, bs("barrel", facing="up", open="false"))
    b.set(25, 8, 65, bs("hay_block", axis="y"))

    # Courtyard Lampposts along the main avenue
    for lx in (38, 46):
        for lz in (47, 52, 61, 66):
            b.set(lx, 8, lz, bs("stone_brick_wall"))
            b.set(lx, 9, lz, bs("spruce_fence"))
            b.set(lx, 10, lz, bs("spruce_fence"))
            b.set(lx, 11, lz, bs("spruce_fence"))
            b.lantern(lx, 12, lz, hanging=False)

    # Courtyard Wooden Benches framing the Fountain Plaza
    for bx in (41, 42, 43):
        b.stair(bx, 8, 52, "spruce", "north", "bottom")
        b.stair(bx, 8, 60, "spruce", "south", "bottom")
    for bz in (55, 56, 57):
        b.stair(38, 8, bz, "spruce", "west", "bottom")
        b.stair(46, 8, bz, "spruce", "east", "bottom")

    # Courtyard banners along inner South Curtain Wall flanking the Gatehouse
    for bx in (20, 24, 28, 56, 60, 64):
        b.wall_banner(bx, 15, 71, "north", "red" if bx % 8 == 0 else "yellow")
    # Exterior banners along South Curtain Wall outer face
    for bx in (20, 26, 58, 64):
        b.wall_banner(bx, 15, 77, "south", "red" if bx in (20, 64) else "yellow")
