from __future__ import annotations

import math
from castle_core import (
    CastleBuilder,
    bs,
    AIR,
    stone_masonry,
    deepslate_masonry,
    deepslate_roof,
    dungeon_stone,
)


def build_keep_shell_and_roof(b: CastleBuilder) -> None:
    # Keep footprint: x=25..59 (35 wide, center x=42), z=15..41 (27 deep, center z=28)
    x1, x2, z1, z2 = 25, 59, 15, 41

    # 1. Main Keep Exterior Walls & Floor Slabs (Y=7..30)
    for x in range(x1, x2 + 1):
        for z in range(z1, z2 + 1):
            on_wall = (x in (x1, x2) or z in (z1, z2))
            for y in range(7, 31):
                if on_wall:
                    if y in (15, 23, 30):
                        b.set(x, y, z, deepslate_masonry(x, y, z))
                    else:
                        b.set(x, y, z, stone_masonry(x, y, z, 10))
                else:
                    if y == 7:
                        b.set(x, y, z, bs("polished_andesite") if (x + z) % 2 == 0 else bs("stone_bricks"))
                    elif y == 15:
                        b.set(x, y, z, bs("spruce_planks"))
                    elif y == 23:
                        b.set(x, y, z, bs("spruce_planks"))
                    elif y == 30:
                        b.set(x, y, z, bs("stone_bricks"))
                    else:
                        b.set(x, y, z, AIR)

    # Battered stone plinth & exterior buttresses around Keep facade
    for x in range(x1, x2 + 1):
        for z_out, fdir in [(z1 - 1, "south"), (z2 + 1, "north")]:
            if z_out == z2 + 1 and 39 <= x <= 45:
                continue  # Keep Grand South Entrance clear
            b.set(x, 7, z_out, stone_masonry(x, 7, z_out, 10))
            b.set(x, 8, z_out, stone_masonry(x, 8, z_out, 10))
            b.stair(x, 9, z_out, "stone_brick", fdir, "bottom")
            # Buttresses every 6 blocks (skip central entrance at z2+1, x=38..46)
            if (x - x1) % 6 == 0 and not (z_out == z2 + 1 and 38 <= x <= 46):
                b.fill(x, 7, z_out, x, 28, z_out, stone_masonry)
                b.stair(x, 29, z_out, "stone_brick", fdir, "bottom")
    for z in range(z1, z2 + 1):
        for x_out, fdir in [(x1 - 1, "east"), (x2 + 1, "west")]:
            if 30 <= z <= 34:
                continue  # Keep cloister passages clear
            b.set(x_out, 7, z, stone_masonry(x_out, 7, z, 10))
            b.set(x_out, 8, z, stone_masonry(x_out, 8, z, 10))
            b.stair(x_out, 9, z, "stone_brick", fdir, "bottom")
            if (z - z1) % 6 == 0:
                b.fill(x_out, 7, z, x_out, 28, z, stone_masonry)
                b.stair(x_out, 29, z, "stone_brick", fdir, "bottom")

    # Machicolated overhanging battlements around Keep Roof Terrace (Y=30..33)
    for x in range(x1 - 1, x2 + 2):
        for z_edge, fdir in [(z1 - 1, "south"), (z2 + 1, "north")]:
            b.stair(x, 30, z_edge, "deepslate_brick", fdir, "top")
            b.set(x, 31, z_edge, bs("stone_bricks"))
            if x % 3 == 0:
                b.slab(x, 32, z_edge, "stone_brick", "bottom")
            else:
                b.set(x, 32, z_edge, stone_masonry(x, 32, z_edge))
                b.slab(x, 33, z_edge, "stone_brick", "bottom")
    for z in range(z1 - 1, z2 + 2):
        for x_edge, fdir in [(x1 - 1, "east"), (x2 + 1, "west")]:
            b.stair(x_edge, 30, z, "deepslate_brick", fdir, "top")
            b.set(x_edge, 31, z, bs("stone_bricks"))
            if z % 3 == 0:
                b.slab(x_edge, 32, z, "stone_brick", "bottom")
            else:
                b.set(x_edge, 32, z, stone_masonry(x_edge, 32, z))
                b.slab(x_edge, 33, z, "stone_brick", "bottom")

    # 2. Four Tall Keep Corner Turrets at (25, 15), (59, 15), (25, 41), (59, 41)
    for tcx, tcz in [(x1, z1), (x2, z1), (x1, z2), (x2, z2)]:
        for y in range(7, 38):
            r_out = 3.35 if y > 9 else 3.8
            for dx in range(-4, 5):
                for dz in range(-4, 5):
                    d = math.hypot(dx, dz)
                    tx, tz = tcx + dx, tcz + dz
                    if d <= r_out:
                        # Do not overwrite Keep interior rooms on Y=8..29!
                        in_keep_int = (x1 + 1 <= tx <= x2 - 1 and z1 + 1 <= tz <= z2 - 1 and 8 <= y <= 29)
                        if in_keep_int:
                            continue
                        if y > 30 and d <= 1.8:
                            b.set(tx, y, tz, AIR)
                        elif y in (15, 23, 30, 36):
                            b.set(tx, y, tz, deepslate_masonry(tx, y, tz))
                        else:
                            b.set(tx, y, tz, stone_masonry(tx, y, tz, 10))
        # Turret battlements Y=37..39
        for dx in range(-4, 5):
            for dz in range(-4, 5):
                d = math.hypot(dx, dz)
                tx, tz = tcx + dx, tcz + dz
                if 2.6 < d <= 3.9:
                    b.slab(tx, 37, tz, "deepslate_brick", "top")
                    b.set(tx, 38, tz, bs("stone_bricks"))
                    if (tx + tz) % 2 == 0:
                        b.slab(tx, 39, tz, "stone_brick", "bottom")
        # Conical deepslate-tile spire Y=39..46
        for step in range(8):
            y = 39 + step
            r = 3.5 * (1.0 - step / 7.5) + 0.35
            for dx in range(-4, 5):
                for dz in range(-4, 5):
                    if math.hypot(dx, dz) <= r:
                        b.set(tcx + dx, y, tcz + dz, deepslate_roof(tcx + dx, y, tcz + dz))
        # Turret gold-tipped spire flagpole Y=47..49
        b.set(tcx, 47, tcz, bs("stone_brick_wall"))
        b.set(tcx, 48, tcz, bs("spruce_fence"))
        b.set(tcx, 49, tcz, bs("gold_block"))
        fdir = -1 if tcx < 42 else 1
        b.set(tcx + fdir, 48, tcz, bs("red_wool"))

    # 3. Grand Central Keep Pitched Hall Roof (x=31..53, z=20..36, Y=31..39)
    # Stone gable walls on West (x=31) & East (x=53) + pitched deepslate-tile slopes on North & South!
    for step in range(9):
        y = 31 + step
        za = 20 + step
        zb = 36 - step
        if za > zb:
            break
        for x in range(31, 54):
            if x in (31, 53):
                # Gable masonry fill
                for z in range(za, zb + 1):
                    if z in (za, zb):
                        b.set(x, y, z, bs("deepslate_bricks"))
                    else:
                        b.set(x, y, z, stone_masonry(x, y, z))
            else:
                b.set(x, y, za, deepslate_roof(x, y, za))
                b.set(x, y, zb, deepslate_roof(x, y, zb))
                if za < zb:
                    b.stair(x, y, za - 1 if za - 1 >= 20 else za, "deepslate_tile", "south", "bottom")
                    b.stair(x, y, zb + 1 if zb + 1 <= 36 else zb, "deepslate_tile", "north", "bottom")
    # Crest ridge cap along z=28, Y=39..40
    for x in range(31, 54):
        b.set(x, 39, 28, bs("deepslate_bricks"))
        b.slab(x, 40, 28, "stone_brick", "bottom")

    # 4. Soaring Central Stone Belfry & Needle Spire (x=38..46, z=24..32, Y=39..54)
    bcx, bcz = 42, 28
    # Solid belfry base plinth Y=38..40
    b.fill(38, 38, 24, 46, 40, 32, stone_masonry)
    b.clear(39, 40, 25, 45, 40, 31)
    # Open-arched belfry chamber Y=41..45 with 4 heavy corner piers (2x2 chamfered) & stone arches
    for y in range(41, 46):
        for px, pz in [(38, 24), (39, 24), (38, 25), (46, 24), (45, 24), (46, 25),
                       (38, 32), (39, 32), (38, 31), (46, 32), (45, 32), (46, 31)]:
            b.set(px, y, pz, stone_masonry(px, y, pz))
    # Arched lintels on all 4 sides of belfry at Y=44..45
    for x in range(38, 47):
        b.set(x, 45, 24, bs("deepslate_bricks"))
        b.set(x, 45, 32, bs("deepslate_bricks"))
    for z in range(24, 33):
        b.set(38, 45, z, bs("deepslate_bricks"))
        b.set(46, 45, z, bs("deepslate_bricks"))
    b.stair(40, 44, 24, "stone_brick", "west", "top")
    b.stair(44, 44, 24, "stone_brick", "east", "top")
    b.stair(40, 44, 32, "stone_brick", "west", "top")
    b.stair(44, 44, 32, "stone_brick", "east", "top")
    b.stair(38, 44, 26, "stone_brick", "north", "top")
    b.stair(38, 44, 30, "stone_brick", "south", "top")
    b.stair(46, 44, 26, "stone_brick", "north", "top")
    b.stair(46, 44, 30, "stone_brick", "south", "top")
    # Belfry ceiling & real hanging Bell inside!
    b.fill(39, 45, 25, 45, 45, 31, bs("dark_oak_planks"))
    b.set(bcx, 44, bcz, bs("bell", attachment="ceiling", facing="south", powered="false"))
    b.lantern(bcx - 2, 44, bcz - 2, hanging=True)
    b.lantern(bcx + 2, 44, bcz - 2, hanging=True)
    b.lantern(bcx - 2, 44, bcz + 2, hanging=True)
    b.lantern(bcx + 2, 44, bcz + 2, hanging=True)

    # Steep Needle Spire rising Y=46..51 + Golden Finial & Royal Banner (Y=52..54)
    for step in range(6):
        y = 46 + step
        r = max(0, 4 - step)
        for dx in range(-r, r + 1):
            for dz in range(-r, r + 1):
                if abs(dx) >= r - 1 or abs(dz) >= r - 1 or r <= 1:
                    if not (abs(dx) == r and abs(dz) == r and r >= 2):
                        b.set(bcx + dx, y, bcz + dz, deepslate_roof(bcx + dx, y, bcz + dz))
    b.set(bcx, 51, bcz, bs("deepslate_bricks"))
    b.set(bcx, 52, bcz, bs("gold_block"))
    b.set(bcx, 53, bcz, bs("spruce_fence"))
    b.set(bcx, 54, bcz, bs("gold_block"))
    # Royal fluttering flag at pinnacle (eastward)
    b.set(bcx + 1, 54, bcz, bs("red_wool"))
    b.set(bcx + 2, 54, bcz, bs("yellow_wool"))
    b.set(bcx + 3, 54, bcz, bs("red_wool"))
    b.set(bcx + 1, 53, bcz, bs("yellow_wool"))
    b.set(bcx + 2, 53, bcz, bs("red_wool"))

    # Exterior Heraldic Banners & Roof Terrace Lanterns (on guaranteed solid stone piers)
    for lx in (28, 36, 48, 56):
        b.lantern(lx, 31, 17, hanging=False)
        b.lantern(lx, 31, 39, hanging=False)
    for bx in (29, 38, 46, 55):
        b.wall_banner(bx, 28, z2 + 1, "south", "red" if bx in (29, 55) else "yellow")
    # North facade banners flanking the skybridge
    for bx in (33, 37, 47, 51):
        b.wall_banner(bx, 28, z1 - 1, "north", "red" if bx in (33, 51) else "yellow")


def build_dungeon(b: CastleBuilder) -> None:
    # Subterranean Dungeon under Keep: x=26..58, z=16..40
    # Floor Y=1, interior Y=2..5 (4 blocks tall), stone ceiling Y=6 (Keep Floor 1 paving sits at Y=7!)
    b.fill(25, 1, 15, 59, 6, 41, dungeon_stone)
    b.clear(26, 2, 16, 58, 5, 40)
    # Textured damp dungeon floor at Y=1
    b.fill(26, 1, 16, 58, 1, 40, dungeon_stone)
    # Vaulted ceiling ribs at Y=5 every 4 blocks in central corridor (x=38..46)
    for z in range(18, 39, 4):
        b.stair(38, 5, z, "stone_brick", "west", "top")
        b.stair(46, 5, z, "stone_brick", "east", "top")

    # 1. Central Guard Corridor walls & iron bars separating Cell Blocks:
    # West Cell Block: x=26..37, z=16..34 (3 cells: z=17..22, 24..28, 30..34)
    # East Cell Block: x=47..58, z=23..34 (2 cells: z=24..28, 30..34; z=17..22 is Dungeon Stair Landing!)
    # Warden's Interrogation Hall: x=26..58, z=36..40 (separated by barred wall at z=35)
    for z_part in (23, 29, 35):
        b.fill(26, 2, z_part, 37, 5, z_part, dungeon_stone)
        b.fill(47, 2, z_part, 58, 5, z_part, dungeon_stone)

    # Barred iron front walls for West cells (x=37) and East cells (x=47)
    west_cells = [(17, 22, 21), (24, 28, 26), (30, 34, 32)]
    for idx, (za, zb, door_z) in enumerate(west_cells):
        for z in range(za, zb + 1):
            b.set(37, 2, z, bs("iron_bars"))
            b.set(37, 3, z, bs("iron_bars"))
            b.set(37, 4, z, bs("iron_bars"))
            b.set(37, 5, z, bs("stone_bricks"))
        # Iron cell door + lever outside
        b.clear(37, 2, door_z, 37, 3, door_z)
        b.door(37, 2, door_z, "iron", "west", "left", "false")
        b.set(37, 4, door_z, bs("stone_bricks"))
        b.set(37, 3, door_z + 1, bs("stone_bricks"))
        b.set(38, 3, door_z + 1, bs("lever", face="wall", facing="east", powered="false"))
        # Cell furnishings: straw hay bed, brown carpet mat, water cauldron bucket, cobwebs, skull
        b.set(27, 2, za + 1, bs("hay_block", axis="y"))
        b.set(28, 2, za + 1, bs("brown_carpet"))
        b.set(29, 2, za + 1, bs("brown_carpet"))
        b.set(27, 2, zb - 1, bs("cauldron"))
        b.set(27, 5, za, bs("cobweb"))
        b.set(35, 5, zb, bs("cobweb"))
        if idx == 0:
            b.set(29, 2, zb - 1, bs("skeleton_skull", rotation="4"))
            b.set(30, 2, zb - 1, bs("bone_block", axis="x"))
        elif idx == 1:
            b.set(28, 2, zb - 1, bs("barrel", facing="up", open="false"))
        else:
            b.set(28, 2, zb - 1, bs("cobweb"))
        # Dim soul lantern hanging in central corridor outside cell
        b.lantern(39, 5, door_z, hanging=True, soul=True)

    east_cells = [(24, 28, 26), (30, 34, 32)]
    for idx, (za, zb, door_z) in enumerate(east_cells):
        for z in range(za, zb + 1):
            b.set(47, 2, z, bs("iron_bars"))
            b.set(47, 3, z, bs("iron_bars"))
            b.set(47, 4, z, bs("iron_bars"))
            b.set(47, 5, z, bs("stone_bricks"))
        b.clear(47, 2, door_z, 47, 3, door_z)
        b.door(47, 2, door_z, "iron", "east", "left", "false")
        b.set(47, 4, door_z, bs("stone_bricks"))
        b.set(47, 3, door_z + 1, bs("stone_bricks"))
        b.set(46, 3, door_z + 1, bs("lever", face="wall", facing="west", powered="false"))
        # Cell interior
        b.set(57, 2, za + 1, bs("hay_block", axis="y"))
        b.set(56, 2, za + 1, bs("brown_carpet"))
        b.set(55, 2, za + 1, bs("brown_carpet"))
        b.set(57, 2, zb - 1, bs("cauldron"))
        b.set(57, 5, zb, bs("cobweb"))
        if idx == 0:
            b.set(54, 2, zb - 1, bs("skeleton_skull", rotation="12"))
        b.lantern(45, 5, door_z, hanging=True, soul=True)

    # 2. North Dungeon Vault / Crypt (x=38..46, z=16..19) separated by barred gate at z=19
    b.fill(38, 2, 19, 46, 5, 19, dungeon_stone)
    for x in (39, 40, 44, 45):
        b.set(x, 2, 19, bs("iron_bars"))
        b.set(x, 3, 19, bs("iron_bars"))
        b.set(x, 4, 19, bs("iron_bars"))
    b.clear(42, 2, 19, 42, 3, 19)
    b.door(42, 2, 19, "iron", "north", "left", "false")
    b.set(43, 3, 20, bs("lever", face="wall", facing="south", powered="false"))
    # Treasure & Relics inside Vault
    b.set(40, 2, 17, bs("gold_block"))
    b.set(41, 2, 17, bs("gold_block"))
    b.set(40, 3, 17, bs("gold_block"))
    b.set(42, 2, 17, bs("chest", facing="south", type="single", waterlogged="false"))
    b.set(43, 2, 17, bs("emerald_block"))
    b.set(44, 2, 17, bs("chest", facing="south", type="single", waterlogged="false"))
    b.lantern(42, 5, 17, hanging=True)

    # 3. South Warden's Guard & Interrogation Chamber (x=26..58, z=36..40)
    b.fill(38, 2, 35, 46, 5, 35, dungeon_stone)
    b.arch_doorway_z(42, 2, 35, 35, half_w=2, clear_h=4, mat="stone_brick")
    # Warden's Desk (West side)
    for x in range(30, 35):
        b.set(x, 2, 38, bs("dark_oak_planks"))
    b.set(32, 3, 38, bs("white_candle", candles="3", lit="true", waterlogged="false"))
    b.set(34, 3, 38, bs("flower_pot"))
    b.stair(32, 2, 39, "dark_oak", "south", "bottom")
    b.set(28, 2, 39, bs("bookshelf"))
    b.set(28, 3, 39, bs("bookshelf"))
    b.set(29, 2, 39, bs("lectern", facing="north", has_book="true", powered="false"))
    # Central Soul-Fire Brazier
    b.set(42, 2, 38, bs("soul_campfire", facing="north", lit="true", signal_fire="false", waterlogged="false"))
    b.set(41, 2, 38, bs("iron_bars"))
    b.set(43, 2, 38, bs("iron_bars"))
    # East Guard Armory & Restraints
    b.set(50, 2, 38, bs("anvil", facing="north"))
    b.set(52, 2, 38, bs("grindstone", face="floor", facing="north"))
    b.set(54, 2, 39, bs("chest", facing="north", type="single", waterlogged="false"))
    b.set(55, 2, 39, bs("barrel", facing="north", open="false"))
    b.set(56, 2, 39, bs("iron_block"))
    b.lantern(32, 5, 38, hanging=True)
    b.lantern(42, 5, 38, hanging=True, soul=True)
    b.lantern(52, 5, 38, hanging=True)

    # 4. Dungeon Descending Staircase from Keep Floor 1 (x=51..57, z=18..19)
    # Clear stair tunnel through floor Y=6..7 cleanly
    for step in range(6):
        sx = 51 + step
        sy = 7 - step  # x=51->Y=7 down to x=56->Y=2
        b.clear(sx, sy, 18, sx, sy + 4, 19)
        b.stair(sx, sy, 18, "stone_brick", "west", "bottom")
        b.stair(sx, sy, 19, "stone_brick", "west", "bottom")
        # Solid masonry below steps
        for fy in range(2, sy):
            b.set(sx, fy, 18, dungeon_stone(sx, fy, 18))
            b.set(sx, fy, 19, dungeon_stone(sx, fy, 19))
    # Clear landing at x=57..58, z=17..22 and open corridor west to x=46 at z=19..21!
    b.clear(56, 2, 20, 58, 5, 22)
    b.clear(47, 2, 20, 56, 5, 22)
    b.lantern(57, 5, 20, hanging=True, soul=True)
    b.lantern(50, 5, 21, hanging=True, soul=True)


def build_keep_floor1_great_hall(b: CastleBuilder) -> None:
    # Keep Floor 1: Y=7 (floor), interior Y=8..14 (7 blocks tall!), ceiling Y=15
    # 1. Grand South Entrance Portal & Ornate Stone Portico (x=39..45, z=41..44)
    b.clear(39, 8, 42, 45, 14, 44)
    b.arch_doorway_z(42, 8, 41, 41, half_w=2, clear_h=6, mat="stone_brick")
    # Recessed stone entry porch & ceremonial doors at x=41..42, z=41
    b.fill(39, 7, 42, 45, 7, 44, bs("stone_bricks"))
    b.set(40, 8, 41, bs("chiseled_stone_bricks"))
    b.set(40, 9, 41, bs("chiseled_stone_bricks"))
    b.set(44, 8, 41, bs("chiseled_stone_bricks"))
    b.set(44, 9, 41, bs("chiseled_stone_bricks"))
    b.set(43, 8, 41, bs("stone_bricks"))
    b.set(43, 9, 41, bs("stone_bricks"))
    b.double_door_z(41, 8, 41, "dark_oak", "north", "false")
    # Ornate stone portico arch & columns framing the Keep entrance at z=43
    for px in (39, 45):
        b.fill(px, 8, 43, px, 13, 43, bs("stone_bricks"))
        b.set(px, 8, 43, bs("chiseled_stone_bricks"))
        b.set(px, 13, 43, bs("chiseled_stone_bricks"))
    b.fill(39, 14, 42, 45, 14, 43, bs("deepslate_bricks"))
    b.slab(39, 15, 43, "stone_brick", "bottom")
    b.slab(41, 15, 43, "stone_brick", "bottom")
    b.slab(42, 15, 43, "stone_brick", "bottom")
    b.slab(43, 15, 43, "stone_brick", "bottom")
    b.slab(45, 15, 43, "stone_brick", "bottom")
    b.stair(40, 13, 43, "stone_brick", "west", "top")
    b.stair(44, 13, 43, "stone_brick", "east", "top")
    b.lantern(42, 13, 43, hanging=True)
    # Flanking entrance braziers & banners on South Keep Porch
    for px in (38, 46):
        b.set(px, 8, 43, bs("stone_bricks"))
        b.set(px, 9, 43, bs("chiseled_stone_bricks"))
        b.set(px, 10, 43, bs("campfire", facing="south", lit="true", signal_fire="false", waterlogged="false"))
        b.wall_banner(px, 12, 42, "south", "red")

    # 2. Cloister Doorways on West (x=25, z=32 -> Kitchen) & East (x=59, z=32 -> Armory)
    b.arch_doorway_x(25, 26, 8, 32, half_w=1, clear_h=4)
    b.door(25, 8, 32, "dark_oak", "west", "left", "false")
    b.arch_doorway_x(58, 59, 8, 32, half_w=1, clear_h=4)
    b.door(59, 8, 32, "dark_oak", "east", "left", "false")

    # 3. Tall Gothic Lancet Windows on South Wall (z=41) & Side Walls
    for wx in (31, 32, 35, 36, 48, 49, 52, 53):
        for wy in range(9, 14):
            b.set(wx, wy, 41, bs("light_gray_stained_glass_pane") if wy < 13 else bs("yellow_stained_glass_pane"))
    for wz in (25, 26, 28, 29):
        for wy in range(10, 14):
            b.set(25, wy, wz, bs("light_gray_stained_glass_pane"))
            b.set(59, wy, wz, bs("light_gray_stained_glass_pane"))

    # 4. North Colonnade Screen Separating Great Hall (z=23..40) from Rear Grand Stair Hall (z=16..22)
    b.fill(26, 8, 22, 58, 14, 22, stone_masonry)
    b.arch_doorway_z(32, 8, 22, 22, half_w=2, clear_h=5, mat="stone_brick")
    b.arch_doorway_z(52, 8, 22, 22, half_w=2, clear_h=5, mat="stone_brick")

    # 5. Great Hall Interior Architecture: Stone Arcade Columns, Timber Rafters, Chandeliers
    for cz in (26, 30, 34, 38):
        for cx in (29, 55):
            b.fill(cx, 8, cz, cx, 14, cz, bs("stone_bricks"))
            b.set(cx, 8, cz, bs("chiseled_stone_bricks"))
            b.set(cx, 13, cz, bs("chiseled_stone_bricks"))
            # Arched ribs overhead spanning X
            b.stair(cx + (1 if cx < 42 else -1), 14, cz, "stone_brick", "west" if cx < 42 else "east", "top")
            # Heraldic banners on arcade pillars
            b.wall_banner(cx + (1 if cx < 42 else -1), 12, cz, "east" if cx < 42 else "west", "red" if cz in (26, 34) else "yellow")
        # Heavy dark oak ceiling rafters at Y=14
        for rx in range(30, 55):
            b.set(rx, 14, cz, bs("dark_oak_log", axis="x"))

    # Royal Crimson & Gold Carpet Runner down center of Great Hall (x=40..44, z=27..40)
    for z in range(27, 41):
        for x in range(40, 45):
            b.set(x, 8, z, bs("yellow_carpet") if x in (40, 44) else bs("red_carpet"))

    # 3 Grand Chandeliers hanging from Y=15 ceiling along Great Hall centerline
    for cz in (28, 33, 38):
        b.chandelier(42, 15, cz, drop=2, radius=1)

    # 6. Two Long Medieval Banquet Tables (West: x=33..36, East: x=48..51, z=28..38)
    for tx_center in (34, 50):
        for tz in range(28, 39):
            # Table legs at ends & middle, top slabs in between
            if tz in (28, 33, 38):
                b.stair(tx_center, 8, tz, "dark_oak", "north" if tz == 28 else "south", "top")
                b.stair(tx_center + 1, 8, tz, "dark_oak", "north" if tz == 28 else "south", "top")
            else:
                b.slab(tx_center, 8, tz, "dark_oak", "top")
                b.slab(tx_center + 1, 8, tz, "dark_oak", "top")
            # Feast tableware on top at Y=9
            if tz in (29, 33, 37):
                b.set(tx_center, 9, tz, bs("white_candle", candles="3", lit="true", waterlogged="false"))
            elif tz in (31, 35):
                b.set(tx_center + 1, 9, tz, bs("cake", bites="0"))
            elif tz % 2 == 0:
                b.set(tx_center, 9, tz, bs("heavy_weighted_pressure_plate", power="0"))
                b.set(tx_center + 1, 9, tz, bs("heavy_weighted_pressure_plate", power="0"))
            # Bench seating facing inward toward tables
            if tz % 2 == 0:
                b.stair(tx_center - 1, 8, tz, "spruce", "west", "bottom")
                b.stair(tx_center + 2, 8, tz, "spruce", "east", "bottom")

    # 7. High Table on Elevated Stone Dais at North End (x=35..49, z=23..26)
    b.fill(36, 8, 23, 48, 8, 25, bs("polished_andesite"))
    for x in range(36, 49):
        b.stair(x, 8, 26, "stone_brick", "north", "bottom")
    # High Table along z=25 (x=37..47)
    for x in range(37, 48):
        if x in (37, 42, 47):
            b.set(x, 9, 25, bs("dark_oak_planks"))
        else:
            b.slab(x, 9, 25, "dark_oak", "top")
        if x in (38, 46):
            b.set(x, 10, 25, bs("white_candle", candles="4", lit="true", waterlogged="false"))
        elif x == 42:
            b.set(x, 10, 25, bs("cake", bites="0"))
        elif x in (40, 44):
            b.set(x, 10, 25, bs("potted_red_tulip"))
    # Lord & Lady's High-Backed Chairs at z=24 facing South (+z -> stair facing="north")
    for hx in (39, 41, 42, 43, 45):
        b.stair(hx, 9, 24, "dark_oak", "north", "bottom")
    b.set(42, 10, 23, bs("gold_block"))
    b.wall_banner(42, 12, 23, "south", "yellow")
    b.wall_banner(40, 12, 23, "south", "red")
    b.wall_banner(44, 12, 23, "south", "red")

    # 8. Colossal Great Hall Fireplace on West Wall (x=26..27, z=35..39)
    b.fill(26, 8, 35, 27, 14, 39, stone_masonry)
    b.clear(26, 8, 36, 27, 10, 38)
    for fz in (36, 37, 38):
        b.set(26, 8, fz, bs("campfire", facing="east", lit="true", signal_fire="false", waterlogged="false"))
        b.set(27, 8, fz, bs("iron_bars"))
        b.stair(27, 10, fz, "stone_brick", "west", "top")
    b.set(27, 12, 37, bs("chiseled_stone_bricks"))
    b.wall_banner(28, 12, 37, "east", "red")
    # East Musicians' Corner & Tapestry Alcove (x=56..58, z=36..39)
    b.set(57, 8, 37, bs("jukebox"))
    b.set(57, 8, 38, bs("note_block"))
    b.set(57, 8, 36, bs("lectern", facing="west", has_book="true", powered="false"))
    b.wall_banner(58, 12, 37, "west", "yellow")

    # 9. Rear Grand Stair Hall (x=26..58, z=16..21)
    # Grand Imperial Staircase rising West -> East from x=37 (Y=8) to x=44 (Y=15), z=17..20 (4 wide!)
    b.clear(37, 8, 17, 45, 21, 20)
    for step in range(8):
        sx = 37 + step
        sy = 8 + step
        for sz in range(17, 21):
            b.stair(sx, sy, sz, "stone_brick", "east", "bottom")
            # Solid support underneath stairs
            for fy in range(8, sy):
                b.set(sx, fy, sz, stone_masonry(sx, fy, sz))
        # Stone balustrade sides at z=16 and z=21? Wait z=16..20 -> keep z=16 and z=21 clear or add low stone railing
        b.set(sx, sy + 1, 16, bs("stone_brick_wall"))
        b.set(sx, sy + 1, 21, bs("stone_brick_wall"))
    # Clear Floor 2 landing at x=45..48, z=17..20, Y=16..21 (ensure Floor 2 floor at Y=15 is solid!)
    b.fill(45, 15, 16, 48, 15, 21, bs("polished_andesite"))
    # Wine Cellar & Butler's Pantry in NW Rear Corner (x=26..34, z=16..21)
    for z in range(16, 21):
        b.set(26, 8, z, bs("barrel", facing="east", open="false"))
        b.set(26, 9, z, bs("barrel", facing="east", open="false"))
        b.set(26, 10, z, bs("barrel", facing="east", open="false"))
    for x in range(27, 33):
        b.set(x, 8, 16, bs("barrel", facing="south", open="false") if x % 2 == 0 else bs("chest", facing="south", type="single", waterlogged="false"))
    b.lantern(30, 14, 19, hanging=True)
    # Iron-Gated Dungeon Entry at x=50, z=17..20
    b.fill(50, 8, 16, 50, 14, 21, stone_masonry)
    b.clear(50, 8, 18, 50, 10, 19)
    b.door(50, 8, 18, "iron", "east", "left", "false")
    b.door(50, 8, 19, "iron", "east", "right", "false")
    b.set(49, 9, 17, bs("lever", face="wall", facing="west", powered="false"))
    b.wall_torch(49, 10, 20, "west", soul=True)
    b.lantern(52, 14, 19, hanging=True)


def build_keep_floor2_throne_library_council(b: CastleBuilder) -> None:
    # Keep Floor 2: floor Y=15, interior Y=16..22 (7 blocks tall!), ceiling Y=23
    # Room partition walls:
    # West wall of Throne Room: x=35 (separates Royal Library x=26..34)
    # East wall of Throne Room: x=49 (separates War Council Room x=50..58)
    # North wall of Throne Room: z=22 (separates Grand Stair Landing z=16..21)
    b.fill(35, 16, 16, 35, 22, 40, stone_masonry)
    b.fill(49, 16, 16, 49, 22, 40, stone_masonry)
    b.fill(36, 16, 22, 48, 22, 22, stone_masonry)

    # Doorways connecting all 3 rooms & Stair Landing cleanly!
    # Landing -> Throne Room (grand 5-wide gilded arch at x=42, z=22)
    b.arch_doorway_z(42, 16, 22, 22, half_w=2, clear_h=5, mat="stone_brick")
    # Landing -> Library (x=35, z=19) & Throne Room -> Library (x=35, z=30)
    b.arch_doorway_x(35, 35, 16, 19, half_w=1, clear_h=4)
    b.door(35, 16, 19, "dark_oak", "west", "left", "false")
    b.arch_doorway_x(35, 35, 16, 30, half_w=1, clear_h=4)
    b.door(35, 16, 30, "dark_oak", "west", "left", "false")
    # Landing -> War Council (x=49, z=19) & Throne Room -> War Council (x=49, z=30)
    b.arch_doorway_x(49, 49, 16, 19, half_w=1, clear_h=4)
    b.door(49, 16, 19, "dark_oak", "east", "left", "false")
    b.arch_doorway_x(49, 49, 16, 30, half_w=1, clear_h=4)
    b.door(49, 16, 30, "dark_oak", "east", "left", "false")

    # Skybridge stair from North Landing (x=41..43, z=15, Y=16) up to North Curtain Wall-Walk (z=11, Y=20)!
    for step in range(4):
        sz = 15 - step  # z=15, 14, 13, 12
        sy = 16 + step  # Y=16, 17, 18, 19
        b.clear(41, sy, sz, 43, sy + 4, sz)
        for sx in (41, 42, 43):
            b.stair(sx, sy, sz, "stone_brick", "north", "bottom")
            for fy in range(15, sy):
                b.set(sx, fy, sz, stone_masonry(sx, fy, sz))
        b.set(40, sy + 1, sz, bs("stone_brick_wall"))
        b.set(44, sy + 1, sz, bs("stone_brick_wall"))
    # Clear exit onto North Curtain Wall-Walk at x=41..43, z=11..12, Y=20
    b.clear(41, 20, 11, 43, 22, 12)
    b.fill(41, 19, 11, 43, 19, 12, bs("stone_bricks"))

    # --- 1. ROYAL THRONE ROOM (x=36..48, z=23..40, Y=16..22) ---
    # Checkered Quartz & Polished Andesite Floor
    for x in range(36, 49):
        for z in range(23, 41):
            b.set(x, 15, z, bs("quartz_block") if (x + z) % 2 == 0 else bs("polished_andesite"))
    # Royal Crimson & Gold Carpet Runner down centerline (x=40..44, z=22..35)
    for z in range(22, 36):
        for x in range(40, 45):
            b.set(x, 16, z, bs("yellow_carpet") if x in (40, 44) else bs("red_carpet"))
    # Flanking Quartz & Stone Arcade Columns along x=37 and x=47
    for cz in (25, 29, 33):
        for cx in (37, 47):
            b.set(cx, 16, cz, bs("chiseled_quartz_block"))
            b.fill(cx, 17, cz, cx, 21, cz, bs("quartz_pillar", axis="y"))
            b.set(cx, 22, cz, bs("chiseled_quartz_block"))
            b.wall_banner(cx + (1 if cx < 42 else -1), 20, cz, "east" if cx < 42 else "west", "red" if cz != 29 else "yellow")
    # Ornate Raised 2-Step Royal Throne Dais at South End (x=37..47, z=36..40)
    b.fill(37, 16, 37, 47, 16, 40, bs("quartz_block"))
    b.fill(39, 17, 38, 45, 17, 40, bs("quartz_block"))
    for x in range(37, 48):
        b.stair(x, 16, 36, "quartz", "south", "bottom")
    for x in range(39, 46):
        b.stair(x, 17, 37, "quartz", "south", "bottom")
    # Carpet on Dais leading to Throne
    for x in range(41, 44):
        b.set(x, 18, 38, bs("red_carpet"))
    # THE GOLDEN & CRIMSON ROYAL THRONE at (42, 18, 39) facing NORTH (+backrest on South -> facing="south")
    b.stair(42, 18, 39, "dark_oak", "south", "bottom")
    b.set(41, 18, 39, bs("gold_block"))
    b.set(43, 18, 39, bs("gold_block"))
    b.set(41, 19, 39, bs("spruce_slab", type="bottom", waterlogged="false"))
    b.set(43, 19, 39, bs("spruce_slab", type="bottom", waterlogged="false"))
    # High Throne Back & Crimson Canopy
    b.set(42, 18, 40, bs("gold_block"))
    b.set(42, 19, 40, bs("red_wool"))
    b.set(42, 20, 40, bs("gold_block"))
    b.wall_banner(41, 20, 39, "north", "red")
    b.wall_banner(43, 20, 39, "north", "red")
    # Twin Royal Braziers flanking the Dais
    for bx in (38, 46):
        b.set(bx, 17, 37, bs("gold_block"))
        b.set(bx, 18, 37, bs("campfire", facing="north", lit="true", signal_fire="false", waterlogged="false"))
    # SPECTACULAR 7x5 Stained-Glass Gothic Window on South Wall behind Throne (x=39..45, z=41, Y=18..22)
    glass_pattern = [
        "bbryrbb",
        "brywyrb",
        "rywgywr",
        "brywyrb",
        "bbryrbb",
    ]
    gmap = {
        "r": "red_stained_glass_pane",
        "y": "yellow_stained_glass_pane",
        "b": "blue_stained_glass_pane",
        "w": "white_stained_glass_pane",
        "g": "orange_stained_glass_pane",
    }
    for dy, row in enumerate(glass_pattern):
        for dx, ch in enumerate(row):
            b.set(39 + dx, 18 + dy, 41, bs(gmap[ch]))
    # Twin Grand Chandeliers in Throne Room
    b.chandelier(42, 23, 27, drop=2, radius=1)
    b.chandelier(42, 23, 33, drop=2, radius=1)

    # --- 2. GRAND ROYAL LIBRARY & SCRIPTORIUM (West Wing: x=26..34, z=16..40, Y=16..22) ---
    # Floor-to-ceiling Bookshelf alcoves along West Wall (x=26) & East Wall (x=34)
    for z in range(17, 35):
        if z in (19, 29, 30, 31):
            continue  # Skip doorways
        for wy in range(16, 21):
            b.set(26, wy, z, bs("bookshelf"))
            b.set(34, wy, z, bs("bookshelf"))
        # Library ladders every 5 blocks
        if z in (21, 27, 33):
            b.ladder(27, 16, 20, z, "east")
    # Bookshelf bay dividers creating cozy reading niches at z=23 and z=28
    for dz in (23, 28):
        for bx in (27, 28):
            for wy in range(16, 21):
                b.set(bx, wy, dz, bs("bookshelf"))
    # Reading Desks, Lecterns, Candles & Carpets down center of Library
    for tz in (20, 25, 31):
        b.set(30, 16, tz, bs("dark_oak_planks"))
        b.set(31, 16, tz, bs("dark_oak_planks"))
        b.set(30, 17, tz, bs("white_candle", candles="3", lit="true", waterlogged="false"))
        b.set(31, 17, tz, bs("potted_oak_sapling") if tz == 25 else bs("flower_pot"))
        b.stair(30, 16, tz + 1, "spruce", "south", "bottom")
        b.stair(31, 16, tz - 1, "spruce", "north", "bottom")
    b.set(32, 16, 23, bs("lectern", facing="west", has_book="true", powered="false"))
    b.set(32, 16, 28, bs("lectern", facing="west", has_book="true", powered="false"))
    # South Arcane Enchanting Reading Bay (x=26..34, z=35..40)
    for x in range(28, 33):
        for z in range(36, 40):
            b.set(x, 16, z, bs("blue_carpet"))
    b.set(30, 16, 37, bs("enchanting_table"))
    for bx in (28, 29, 30, 31, 32):
        b.set(bx, 16, 39, bs("bookshelf"))
        b.set(bx, 17, 39, bs("bookshelf"))
    for bz in (36, 37, 38):
        b.set(27, 16, bz, bs("bookshelf"))
        b.set(27, 17, bz, bs("bookshelf"))
        b.set(33, 16, bz, bs("bookshelf"))
        b.set(33, 17, bz, bs("bookshelf"))
    # Stained-glass South window in Library
    for wx in (29, 30, 31):
        for wy in (18, 19, 20, 21):
            b.set(wx, wy, 41, bs("blue_stained_glass_pane") if wy % 2 == 0 else bs("yellow_stained_glass_pane"))
    for lz in (20, 26, 32, 37):
        b.chandelier(30, 23, lz, drop=2, radius=1)

    # --- 3. WAR COUNCIL & MAP ROOM (East Wing: x=50..58, z=16..40, Y=16..22) ---
    # Giant Tactical War Map Table (x=52..56, z=26..34)
    for x in range(52, 57):
        for z in range(26, 35):
            if x in (52, 56) or z in (26, 34):
                b.set(x, 16, z, bs("dark_oak_planks"))
            else:
                b.set(x, 16, z, bs("cartography_table") if (x == 54 and z == 30) else bs("spruce_planks"))
            # Miniature relief map on top of table
            if 53 <= x <= 55 and 27 <= z <= 33:
                if z == 30:
                    b.set(x, 17, z, bs("blue_carpet"))  # River
                elif (x + z) % 3 == 0:
                    b.set(x, 17, z, bs("green_carpet"))
                elif x == 54 and z == 28:
                    b.set(x, 17, z, bs("red_candle", candles="2", lit="true", waterlogged="false"))
                elif x == 54 and z == 32:
                    b.set(x, 17, z, bs("yellow_carpet"))
                else:
                    b.set(x, 17, z, bs("green_carpet"))
    # Council Chairs around the War Table
    for cz in (27, 29, 31, 33):
        b.stair(51, 16, cz, "dark_oak", "west", "bottom")
        b.stair(57, 16, cz, "dark_oak", "east", "bottom")
    b.stair(54, 16, 25, "dark_oak", "north", "bottom")
    b.stair(54, 16, 35, "dark_oak", "south", "bottom")
    # Map Cabinets, Bookshelves & Banners along South Wall (z=40)
    for x in range(51, 58):
        b.set(x, 16, 40, bs("bookshelf") if x % 2 == 0 else bs("barrel", facing="north", open="false"))
        b.set(x, 17, 40, bs("bookshelf"))
    for wx in (53, 54, 55):
        for wy in (18, 19, 20, 21):
            b.set(wx, wy, 41, bs("red_stained_glass_pane") if wy % 2 == 0 else bs("yellow_stained_glass_pane"))
    for lz in (24, 30, 36):
        b.chandelier(54, 23, lz, drop=2, radius=1)

    # Keep Spiral Staircase in NE Corner (cx=56, cz=18) ascending Floor 2 (16) -> Floor 3 (24) -> Roof Terrace (31)!
    b.place_spiral_stair(56, 18, 16, 31, mat="stone_brick", pillar_mat="chiseled_stone_bricks")
    # Build solid top landing at Y=30 on East side of stairhead so headroom above Y=28 stays 100% open
    b.set(57, 30, 18, bs("stone_bricks"))
    b.set(57, 30, 19, bs("stone_bricks"))
    # Build neat stone stairhead cupola on Keep Roof Terrace (Y=31..34)
    b.hollow_box(54, 31, 16, 58, 34, 20, stone_masonry, ceil_fn=bs("deepslate_bricks"))
    b.clear(57, 31, 20, 57, 32, 20)
    b.door(57, 31, 20, "dark_oak", "south", "left", "false")
    b.lantern(56, 33, 19, hanging=True)

    # Matching exterior Gothic lancet windows on East (x=59), West (x=25), & North (z=15) for Floor 2
    for wz in (25, 29, 33, 37):
        for wy in (18, 19, 20, 21):
            b.set(59, wy, wz, bs("light_gray_stained_glass_pane") if wy < 21 else bs("yellow_stained_glass_pane"))
    for wz in (36, 37, 38):
        for wy in (18, 19, 20):
            b.set(25, wy, wz, bs("blue_stained_glass_pane"))
    for wx in (29, 30, 32, 33, 51, 52):
        for wy in (18, 19, 20):
            b.set(wx, wy, 15, bs("light_gray_stained_glass_pane"))


def build_keep_floor3_royal_quarters_chapel(b: CastleBuilder) -> None:
    # Keep Floor 3: floor Y=23, interior Y=24..29 (6 blocks tall), ceiling Y=30
    # Central north-south divider at x=42 separating:
    # - West: Royal Bedchamber / Lord's Solar (x=26..41, z=16..40)
    # - East: Royal Chapel (z=24..40) & Gated Royal Treasury (x=43..53, z=16..23)
    # - North Gallery Corridor (z=16..22) connecting Spiral Stair (56, 18) -> Royal Bedchamber & Chapel!
    b.fill(42, 24, 22, 42, 29, 40, stone_masonry)
    b.fill(26, 24, 22, 41, 29, 22, stone_masonry)
    b.fill(43, 24, 23, 58, 29, 23, stone_masonry)

    # Doorways from North Gallery into Royal Bedchamber (x=34, z=22) & Royal Chapel (x=50, z=23)
    b.arch_doorway_z(34, 24, 22, 22, half_w=1, clear_h=4)
    b.door(34, 24, 22, "dark_oak", "south", "left", "false")
    b.arch_doorway_z(50, 24, 23, 23, half_w=1, clear_h=4)
    b.door(50, 24, 23, "dark_oak", "south", "left", "false")
    # Connecting door between Royal Bedchamber and Chapel at x=42, z=32
    b.arch_doorway_x(42, 42, 24, 32, half_w=1, clear_h=4)
    b.door(42, 24, 32, "dark_oak", "east", "left", "false")

    # --- 1. ROYAL BEDCHAMBER / LORD'S SOLAR (x=26..41, z=23..40, Y=24..29) ---
    # Warm plush red/yellow carpet rug in center
    for x in range(30, 39):
        for z in range(27, 36):
            is_border = (x in (30, 38) or z in (27, 35))
            b.set(x, 24, z, bs("yellow_carpet") if is_border else bs("red_carpet"))
    # Grand Four-Poster Royal Canopy Bed against West Wall (x=27..30, z=28..31)
    b.fill(27, 24, 28, 29, 24, 31, bs("dark_oak_planks"))
    b.bed(29, 25, 29, "west", color="red")
    b.bed(29, 25, 30, "west", color="red")
    for px, pz in [(27, 28), (29, 28), (27, 31), (29, 31)]:
        b.fill(px, 25, pz, px, 27, pz, bs("dark_oak_fence"))
    for x in range(27, 30):
        for z in range(28, 32):
            b.set(x, 28, z, bs("red_wool") if (x + z) % 2 == 0 else bs("white_wool"))
    # Bedside nightstands with glowing candles & flowers
    b.set(27, 24, 27, bs("spruce_planks"))
    b.set(27, 25, 27, bs("white_candle", candles="3", lit="true", waterlogged="false"))
    b.set(27, 24, 32, bs("spruce_planks"))
    b.set(27, 25, 32, bs("potted_poppy"))
    # Royal Fireplace on South-West wall (x=26..27, z=35..39)
    b.fill(26, 24, 35, 27, 29, 39, stone_masonry)
    b.clear(26, 24, 36, 27, 26, 38)
    for fz in (36, 37, 38):
        b.set(26, 24, fz, bs("campfire", facing="east", lit="true", signal_fire="false", waterlogged="false"))
        b.stair(27, 26, fz, "stone_brick", "west", "top")
    # Cozy Reading Chairs facing Fireplace
    b.stair(31, 24, 36, "dark_oak", "east", "bottom")
    b.stair(31, 24, 38, "dark_oak", "east", "bottom")
    # Lord's Wardrobe, Study Desk, Jukebox & Washbasin along East Wall (x=40..41)
    for z in range(24, 29):
        b.set(41, 24, z, bs("bookshelf") if z != 26 else bs("cartography_table"))
        b.set(41, 25, z, bs("bookshelf") if z != 26 else bs("white_candle", candles="2", lit="true", waterlogged="false"))
    b.set(41, 24, 36, bs("water_cauldron", level="3"))
    b.set(41, 24, 37, bs("jukebox"))
    b.set(41, 24, 38, bs("chest", facing="west", type="single", waterlogged="false"))
    # South Windows overlooking Courtyard
    for wx in (31, 32, 35, 36):
        for wy in (25, 26, 27):
            b.set(wx, wy, 41, bs("glass_pane"))
    b.chandelier(34, 30, 29, drop=2, radius=1)
    b.chandelier(34, 30, 36, drop=2, radius=1)

    # --- 2. ROYAL CHAPEL (East Half: x=43..58, z=24..40, Y=24..29) ---
    # Blue & Gold Carpet Aisle leading to South Altar (x=50..51, z=24..36)
    for z in range(24, 37):
        b.set(50, 24, z, bs("blue_carpet"))
        b.set(51, 24, z, bs("blue_carpet"))
        b.set(49, 24, z, bs("yellow_carpet"))
        b.set(52, 24, z, bs("yellow_carpet"))
    # Oak Chapel Pews on both sides facing South (+z -> stair facing="north")
    for pz in (26, 29, 32, 35):
        for px in (45, 46, 47, 48):
            b.stair(px, 24, pz, "spruce", "north", "bottom")
        for px in (53, 54, 55, 56):
            b.stair(px, 24, pz, "spruce", "north", "bottom")
    # Raised Quartz & Gold Chapel Altar at South End (x=47..54, z=38..40)
    b.fill(47, 24, 38, 54, 24, 40, bs("quartz_block"))
    for x in range(47, 55):
        b.stair(x, 24, 37, "quartz", "south", "bottom")
    b.fill(49, 25, 39, 52, 25, 39, bs("chiseled_quartz_block"))
    b.set(49, 26, 39, bs("white_candle", candles="4", lit="true", waterlogged="false"))
    b.set(52, 26, 39, bs("white_candle", candles="4", lit="true", waterlogged="false"))
    b.set(50, 26, 39, bs("lectern", facing="north", has_book="true", powered="false"))
    b.set(51, 26, 39, bs("potted_blue_orchid"))
    # Stained-Glass Chapel Windows behind Altar (z=41)
    for wx in (48, 49, 50, 51, 52, 53):
        for wy in (25, 26, 27, 28):
            if wx in (50, 51) and wy in (26, 27):
                b.set(wx, wy, 41, bs("yellow_stained_glass_pane"))
            else:
                b.set(wx, wy, 41, bs("blue_stained_glass_pane") if (wx + wy) % 2 == 0 else bs("red_stained_glass_pane"))
    b.chandelier(50, 30, 29, drop=2, radius=1)
    b.chandelier(50, 30, 35, drop=2, radius=1)

    # --- 3. IRON-BARRED ROYAL TREASURY VAULT (x=43..52, z=16..22, Y=24..29) ---
    b.fill(52, 24, 16, 52, 29, 22, stone_masonry)
    # Iron bar viewing grille + iron door facing East toward Spiral Stair Gallery (x=52)
    for z in (17, 18, 20, 21):
        b.set(52, 24, z, bs("iron_bars"))
        b.set(52, 25, z, bs("iron_bars"))
        b.set(52, 26, z, bs("iron_bars"))
    b.clear(52, 24, 19, 52, 25, 19)
    b.door(52, 24, 19, "iron", "west", "left", "false")
    b.set(53, 25, 18, bs("lever", face="wall", facing="east", powered="false"))
    # Vault Hoard: gold, emerald, lapis, iron blocks, chests & ender chest!
    for x in range(44, 50):
        b.set(x, 24, 17, bs("gold_block") if x % 2 == 0 else bs("emerald_block"))
        if x in (45, 47):
            b.set(x, 25, 17, bs("gold_block"))
        b.set(x, 24, 21, bs("chest", facing="north", type="single", waterlogged="false") if x % 2 == 0 else bs("barrel", facing="north", open="false"))
    b.set(44, 24, 19, bs("ender_chest", facing="east", waterlogged="false"))
    b.set(46, 24, 19, bs("lapis_block"))
    b.set(47, 24, 19, bs("raw_gold_block"))
    b.lantern(48, 29, 19, hanging=True)

    # North Gallery Corridor lighting & carpet (x=27..41, z=16..21)
    for x in range(28, 41):
        b.set(x, 24, 19, bs("red_carpet"))
    b.lantern(31, 29, 19, hanging=True)
    b.lantern(38, 29, 19, hanging=True)
    b.lantern(54, 29, 21, hanging=True)

    # Matching Floor 3 lancet windows on West (x=25), East (x=59), & North (z=15) facades
    for wz in (25, 26, 33, 34):
        for wy in (25, 26, 27):
            b.set(25, wy, wz, bs("glass_pane"))
            b.set(59, wy, wz, bs("blue_stained_glass_pane") if wy == 27 else bs("light_gray_stained_glass_pane"))
    for wx in (30, 31, 37, 38, 47, 48):
        for wy in (25, 26, 27):
            b.set(wx, wy, 15, bs("glass_pane"))
