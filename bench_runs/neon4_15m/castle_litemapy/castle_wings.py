from __future__ import annotations

from castle_core import (
    CastleBuilder,
    bs,
    AIR,
    stone_masonry,
    deepslate_roof,
)


def _build_wing_shell(b: CastleBuilder, x_wall: int, x_court: int, z1: int, z2: int, is_west: bool) -> None:
    xa, xb = min(x_wall, x_court), max(x_wall, x_court)
    # Ground floor paving (Y=7), upper timber floor (Y=13), upper ceiling (Y=18)
    for x in range(xa, xb + 1):
        for z in range(z1, z2 + 1):
            # Ground floor: stone bricks & polished andesite
            if x != x_wall:
                b.set(x, 7, z, bs("stone_bricks") if (x + z) % 2 == 0 else bs("polished_andesite"))
                b.set(x, 13, z, bs("spruce_planks"))
                b.set(x, 18, z, bs("spruce_planks"))
            for y in range(8, 13):
                if x == x_court or z in (z1, z2):
                    # Medieval half-timbered upper + stone lower courtyard facade!
                    if (z - z1) % 4 == 0:
                        b.set(x, y, z, bs("dark_oak_log", axis="y"))
                    else:
                        b.set(x, y, z, stone_masonry(x, y, z, 10))
                elif x != x_wall:
                    b.set(x, y, z, AIR)
            for y in range(14, 18):
                if x == x_court or z in (z1, z2):
                    if (z - z1) % 4 == 0:
                        b.set(x, y, z, bs("dark_oak_log", axis="y"))
                    elif y == 14:
                        b.set(x, y, z, bs("dark_oak_planks"))
                    else:
                        b.set(x, y, z, bs("calcite") if x == x_court else stone_masonry(x, y, z, 10))
                elif x != x_wall:
                    b.set(x, y, z, AIR)

    # Timber floor beam trim along courtyard facade at Y=13 and Y=18
    for z in range(z1, z2 + 1):
        b.set(x_court, 13, z, bs("dark_oak_log", axis="z"))
        b.set(x_court, 18, z, bs("dark_oak_log", axis="z"))

    # Sloped medieval deepslate-tile lean-to roof abutting the Curtain Wall cleanly below Y=21
    eave_x = x_court + 1 if is_west else x_court - 1
    stair_dir = "west" if is_west else "east"
    for z in range(z1 - 1, z2 + 2):
        # Eave overhang at Y=18
        b.stair(eave_x, 18, z, "deepslate_tile", stair_dir, "bottom")
        # Step gently upward toward curtain wall: x_court -> Y=18, moving inward to Y=20
        step_xs = list(range(x_court, x_wall, -1)) if is_west else list(range(x_court, x_wall, 1))
        for idx, rx in enumerate(step_xs):
            ry = 18 + min(2, idx // 3)
            if idx % 3 == 0:
                b.stair(rx, ry, z, "deepslate_tile", stair_dir, "bottom")
            elif idx % 3 == 1:
                b.slab(rx, ry, z, "deepslate_tile", "top")
            else:
                b.set(rx, ry, z, deepslate_roof(rx, ry, z))
            # Fill solid gable end caps at z1 and z2
            if z in (z1, z2):
                for fy in range(18, ry):
                    b.set(rx, fy, z, bs("stone_bricks"))

    # Windows on upper floor overlooking courtyard
    for z in range(z1 + 2, z2 - 1, 4):
        b.set(x_court, 15, z, bs("glass_pane"))
        b.set(x_court, 16, z, bs("glass_pane"))
        b.set(x_court, 15, z + 1, bs("glass_pane"))
        b.set(x_court, 16, z + 1, bs("glass_pane"))
        # Window sill
        sill_x = x_court + 1 if is_west else x_court - 1
        b.slab(sill_x, 14, z, "dark_oak", "top")
        b.slab(sill_x, 14, z + 1, "dark_oak", "top")


def build_west_wing(b: CastleBuilder) -> None:
    # West Bailey Wing: x=12..22 (x=12 is West Curtain Wall inner face), z=16..66
    _build_wing_shell(b, x_wall=12, x_court=22, z1=16, z2=66, is_west=True)

    # Interior dividing walls on ground floor:
    # z=24 separates Pantry (z=17..23) and Kitchen (z=25..39)
    # z=40 separates Kitchen (z=25..39) and Stables/Stair Hall (z=41..65)
    b.fill(13, 8, 24, 21, 12, 24, stone_masonry)
    b.fill(13, 8, 40, 21, 12, 40, stone_masonry)

    # --- 1. PANTRY & LARDER (x=13..21, z=17..23, Y=8..12) ---
    # Open arched doorway from Kitchen at x=17..18, z=24
    b.clear(17, 8, 24, 18, 10, 24)
    b.door(17, 8, 24, "spruce", "north", "left", "false")
    b.set(18, 8, 24, AIR)
    b.set(18, 9, 24, AIR)
    # North yard door at x=22, z=20
    b.clear(22, 8, 20, 22, 10, 20)
    b.door(22, 8, 20, "spruce", "west", "left", "false")
    # Floor barrels, grain composters, food crates, shelving along West (x=13) & North (z=17) walls
    for z in range(17, 23):
        b.set(13, 8, z, bs("barrel", facing="east", open="false"))
        b.set(13, 9, z, bs("barrel", facing="east", open="false") if z % 2 == 0 else bs("chest", facing="east", type="single", waterlogged="false"))
        b.slab(13, 10, z, "spruce", "top")
        b.set(13, 11, z, bs("hay_block", axis="y") if z % 2 == 0 else bs("pumpkin"))
    for x in range(14, 21):
        b.set(x, 8, 17, bs("composter", level="5") if x % 3 == 0 else bs("barrel", facing="south", open="false"))
        b.slab(x, 10, 17, "spruce", "top")
        if x % 2 == 0:
            b.set(x, 11, 17, bs("melon"))
    # Central pantry island with cake & barrels
    b.fill(16, 8, 20, 19, 8, 21, bs("spruce_planks"))
    b.set(17, 9, 20, bs("cake", bites="0"))
    b.set(18, 9, 21, bs("potted_fern"))
    b.lantern(17, 12, 20, hanging=True)
    b.lantern(20, 12, 20, hanging=True)

    # --- 2. CASTLE KITCHEN (x=13..21, z=25..39, Y=8..12) ---
    # Courtyard entrance door at x=22, z=37
    b.clear(22, 8, 37, 22, 10, 37)
    b.door(22, 8, 37, "spruce", "west", "left", "false")
    # Windows overlooking courtyard at z=27..28 and z=35
    for wz in (27, 28, 35):
        b.set(22, 9, wz, bs("glass_pane"))
        b.set(22, 10, wz, bs("glass_pane"))
    # Massive Stone Roasting Hearth against West Wall (x=13..15, z=29..35)
    b.fill(13, 8, 29, 15, 12, 35, stone_masonry)
    b.clear(13, 8, 30, 15, 10, 34)
    # Twin crackling campfires + spit + brick hearth back
    for hz in (31, 32, 33):
        b.set(13, 8, hz, bs("bricks"))
        b.set(14, 8, hz, bs("campfire", facing="east", lit="true", signal_fire="false", waterlogged="false"))
        b.set(14, 9, hz, bs("iron_bars"))
        b.stair(15, 10, hz, "stone_brick", "west", "top")
    b.set(14, 8, 30, bs("smoker", facing="east", lit="true"))
    b.set(14, 8, 34, bs("furnace", facing="east", lit="true"))
    # Stone kitchen chimney rising through upper floor & roof to Y=24!
    b.fill(13, 13, 31, 14, 23, 33, stone_masonry)
    b.set(13, 24, 32, bs("campfire", facing="east", lit="true", signal_fire="false", waterlogged="false"))
    b.slab(14, 24, 32, "stone_brick", "bottom")
    b.slab(13, 24, 31, "stone_brick", "bottom")
    b.slab(13, 24, 33, "stone_brick", "bottom")

    # Central Butcher & Prep Counter (x=17..19, z=28..35)
    for z in range(28, 36):
        if z == 30:
            b.set(18, 8, z, bs("crafting_table"))
        elif z == 33:
            b.set(18, 8, z, bs("water_cauldron", level="3"))
        else:
            b.set(18, 8, z, bs("polished_andesite"))
        if z in (28, 35):
            b.set(18, 9, z, bs("white_candle", candles="2", lit="true", waterlogged="false"))
        elif z == 31:
            b.set(18, 9, z, bs("cake", bites="0"))
        elif z == 34:
            b.set(18, 9, z, bs("heavy_weighted_pressure_plate", power="0"))
    # Washbasin & wall shelves on South Kitchen Wall (z=39)
    for x in range(14, 20):
        b.set(x, 8, 39, bs("barrel", facing="north", open="false") if x % 2 == 0 else bs("smoker", facing="north", lit="true"))
        b.slab(x, 10, 39, "spruce", "top")
    # Hanging lanterns in Kitchen
    b.lantern(18, 12, 28, hanging=True)
    b.lantern(18, 12, 32, hanging=True)
    b.lantern(18, 12, 36, hanging=True)

    # Covered Stone Cloister Connecting Kitchen (x=22) directly into Great Hall (x=25) at z=30..34!
    b.fill(22, 7, 30, 25, 7, 34, bs("polished_andesite"))
    b.fill(22, 8, 30, 25, 12, 34, stone_masonry)
    b.arch_doorway_x(22, 25, 8, 32, half_w=1, clear_h=4)
    b.fill(22, 12, 30, 25, 12, 34, bs("stone_bricks"))
    b.slab(23, 13, 30, "deepslate_tile", "bottom")
    b.slab(24, 13, 30, "deepslate_tile", "bottom")
    b.slab(23, 13, 34, "deepslate_tile", "bottom")
    b.slab(24, 13, 34, "deepslate_tile", "bottom")
    b.lantern(23, 11, 32, hanging=True)

    # --- 3. STABLES & STAIR HALL (x=13..21, z=41..65, Y=8..12) ---
    # Open arched timber colonnade facing Courtyard along x=22 (z=42..58)
    for z in range(42, 59):
        if (z - 42) % 4 != 0:
            b.clear(22, 8, z, 22, 11, z)
            b.slab(22, 12, z, "dark_oak", "top")
    # Replace stable floor with coarse dirt + hay bedding
    b.fill(13, 7, 42, 20, 7, 58, bs("coarse_dirt"))
    # 3 Horse Stalls separated by spruce fences at z=46, 50, 54, 58
    for sz in (42, 46, 50, 54, 58):
        for x in range(13, 20):
            b.set(x, 8, sz, bs("spruce_fence"))
    # Front gates of stalls at x=19
    for sz in (44, 48, 52, 56):
        b.set(19, 8, sz - 1, bs("spruce_fence"))
        b.set(19, 8, sz, bs("spruce_fence_gate", facing="east", in_wall="false", open="false", powered="false"))
        b.set(19, 8, sz + 1, bs("spruce_fence"))
        # Hay + water trough inside each stall
        b.set(13, 8, sz - 1, bs("hay_block", axis="y"))
        b.set(13, 8, sz, bs("hay_block", axis="y"))
        b.set(13, 8, sz + 1, bs("water_cauldron", level="3"))
        b.lantern(16, 12, sz, hanging=True)

    # Courtyard door into South Stair Hall at x=22, z=62
    b.clear(22, 8, 62, 22, 10, 62)
    b.door(22, 8, 62, "spruce", "west", "left", "false")
    # Interior Wooden Staircase (x=14..16, z=60..65) ascending South -> North from Y=8 to Upper Floor Y=14!
    b.clear(14, 8, 59, 16, 17, 65)
    for step in range(6):
        sy = 8 + step
        sz = 64 - step  # z=64 down to z=59
        for sx in (14, 15):
            b.stair(sx, sy, sz, "spruce", "north", "bottom")
            # Solid support under stair
            for fy in range(8, sy):
                b.set(sx, fy, sz, bs("spruce_planks"))
        # Clear floor opening above stairs at Y=13
        b.clear(14, 13, sz, 15, 17, sz)

    # --- 4. WEST WING UPPER FLOOR: SERVANTS' QUARTERS & GRANARY LOFT (x=13..21, z=17..65, Y=14..17) ---
    # Clear upper floor divider wall at z=38 with doorway
    b.fill(13, 14, 38, 21, 17, 38, bs("spruce_planks"))
    b.clear(17, 14, 38, 18, 16, 38)
    b.door(17, 14, 38, "spruce", "north", "left", "false")
    # North Loft (z=17..37): Granary & Linen Room (looms, hay, barrels, chests, lanterns)
    for z in range(18, 36, 4):
        if 30 <= z <= 34:
            continue  # Skip kitchen chimney stack
        b.set(14, 14, z, bs("hay_block", axis="y"))
        b.set(14, 15, z, bs("hay_block", axis="y"))
        b.set(14, 14, z + 1, bs("barrel", facing="east", open="false"))
        b.set(20, 14, z, bs("loom", facing="west") if z == 22 else bs("chest", facing="west", type="single", waterlogged="false"))
        b.lantern(18, 17, z, hanging=True)
    # South Upper Wing (z=39..57): Servants' Dormitory (4 beds, foot chests, study table, carpets)
    for idx, bz in enumerate((41, 45, 49, 53)):
        color = "brown" if idx % 2 == 0 else "white"
        b.bed(15, 14, bz, "west", color=color)
        b.set(16, 14, bz + 1, bs("chest", facing="east", type="single", waterlogged="false"))
        b.set(14, 14, bz + 1, bs("spruce_planks"))
        b.lantern(14, 15, bz + 1, hanging=False)
        b.lantern(18, 17, bz, hanging=True)
    # Carpet runner along upper corridor
    for z in range(39, 58):
        b.set(18, 14, z, bs("brown_carpet"))

    # Upper stairs up onto West Curtain Wall-Walk (Y=20) at x=12..13, z=58..64
    for step in range(6):
        sy = 14 + step
        sz = 58 + step
        b.clear(12, sy, sz, 13, sy + 3, sz)
        b.stair(13, sy, sz, "stone_brick", "south", "bottom")
        for fy in range(14, sy):
            b.set(13, fy, sz, bs("stone_bricks"))
    # Open exit onto West Curtain Wall-Walk at x=11..13, z=64, Y=20
    b.clear(11, 20, 63, 13, 22, 65)
    b.fill(11, 19, 63, 13, 19, 65, bs("stone_bricks"))


def build_east_wing(b: CastleBuilder) -> None:
    # East Bailey Wing: x=62..72 (x=72 is East Curtain Wall inner face), z=16..66
    _build_wing_shell(b, x_wall=72, x_court=62, z1=16, z2=66, is_west=False)

    # Interior dividing walls on ground floor:
    # z=24 separates Apothecary (z=17..23) and Armory/Forge (z=25..39)
    # z=40 separates Armory (z=25..39) and Guard Barracks (z=41..65)
    b.fill(63, 8, 24, 71, 12, 24, stone_masonry)
    b.fill(63, 8, 40, 71, 12, 40, stone_masonry)

    # --- 1. APOTHECARY & ALCHEMY STUDY (x=63..71, z=17..23, Y=8..12) ---
    b.clear(67, 8, 24, 67, 10, 24)
    b.door(67, 8, 24, "spruce", "north", "left", "false")
    b.clear(62, 8, 20, 62, 10, 20)
    b.door(62, 8, 20, "spruce", "east", "left", "false")
    # Shelves of books, brewing stands, cauldrons, amethyst specimens
    for x in range(64, 71):
        b.set(x, 8, 17, bs("bookshelf"))
        b.set(x, 9, 17, bs("bookshelf"))
        b.set(x, 10, 17, bs("bookshelf"))
    for z in range(18, 23):
        b.set(71, 8, z, bs("dark_oak_planks"))
        if z in (19, 21):
            b.set(71, 9, z, bs("brewing_stand"))
        elif z == 20:
            b.set(71, 9, z, bs("potted_blue_orchid"))
        elif z == 22:
            b.set(71, 9, z, bs("white_candle", candles="3", lit="true", waterlogged="false"))
    b.set(66, 8, 20, bs("water_cauldron", level="3"))
    b.set(67, 8, 20, bs("lectern", facing="west", has_book="true", powered="false"))
    b.set(69, 8, 22, bs("amethyst_block"))
    b.lantern(67, 12, 20, hanging=True, soul=True)

    # --- 2. ROYAL ARMORY & BLACKSMITH FORGE (x=63..71, z=25..39, Y=8..12) ---
    # Courtyard entrance double door at x=62, z=36..37
    b.clear(62, 8, 36, 62, 10, 37)
    b.double_door_x(62, 8, 36, "dark_oak", "east", "false")
    # Windows at z=27..28
    for wz in (27, 28):
        b.set(62, 9, wz, bs("iron_bars"))
        b.set(62, 10, wz, bs("iron_bars"))
    # Blazing Blacksmith Forge against East Wall (x=69..71, z=29..35)
    b.fill(69, 8, 29, 71, 12, 35, bs("deepslate_bricks"))
    b.clear(69, 8, 30, 70, 10, 34)
    for hz in (31, 32, 33):
        b.set(71, 8, hz, bs("magma_block"))
        b.set(70, 8, hz, bs("campfire", facing="west", lit="true", signal_fire="false", waterlogged="false"))
        b.set(70, 9, hz, bs("iron_bars"))
        b.stair(69, 10, hz, "deepslate_brick", "east", "top")
    b.set(70, 8, 30, bs("blast_furnace", facing="west", lit="true"))
    b.set(70, 8, 34, bs("blast_furnace", facing="west", lit="true"))
    # Forge chimney rising cleanly through roof to Y=24
    b.fill(70, 13, 31, 71, 23, 33, bs("deepslate_bricks"))
    b.set(71, 24, 32, bs("campfire", facing="west", lit="true", signal_fire="false", waterlogged="false"))
    b.slab(70, 24, 32, "deepslate_brick", "bottom")
    b.slab(71, 24, 31, "deepslate_brick", "bottom")
    b.slab(71, 24, 33, "deepslate_brick", "bottom")

    # Forge Anvils, Grindstones, Quenching Cauldron & Smithing Table
    b.set(67, 8, 31, bs("anvil", facing="north"))
    b.set(67, 8, 33, bs("water_cauldron", level="3"))
    b.set(66, 8, 26, bs("grindstone", face="floor", facing="south"))
    b.set(68, 8, 26, bs("smithing_table"))
    b.set(69, 8, 26, bs("fletching_table"))
    # Weapon & Armor Rack Bay (z=36..39)
    for rx in (65, 67, 69):
        b.set(rx, 8, 39, bs("stone_brick_wall"))
        b.set(rx, 9, 39, bs("iron_block"))
        b.set(rx, 10, 39, bs("spruce_fence"))
    b.set(64, 8, 39, bs("chest", facing="north", type="single", waterlogged="false"))
    b.set(70, 8, 39, bs("barrel", facing="north", open="false"))
    b.lantern(66, 12, 29, hanging=True)
    b.lantern(66, 12, 34, hanging=True)
    b.lantern(66, 12, 38, hanging=True)

    # Covered Stone Cloister Connecting Great Hall (x=59) directly into Armory (x=62) at z=30..34!
    b.fill(59, 7, 30, 62, 7, 34, bs("polished_andesite"))
    b.fill(59, 8, 30, 62, 12, 34, stone_masonry)
    b.arch_doorway_x(59, 62, 8, 32, half_w=1, clear_h=4)
    b.fill(59, 12, 30, 62, 12, 34, bs("stone_bricks"))
    b.slab(60, 13, 30, "deepslate_tile", "bottom")
    b.slab(61, 13, 30, "deepslate_tile", "bottom")
    b.slab(60, 13, 34, "deepslate_tile", "bottom")
    b.slab(61, 13, 34, "deepslate_tile", "bottom")
    b.lantern(60, 11, 32, hanging=True)

    # --- 3. GUARD BARRACKS (Ground Floor: x=63..71, z=41..65, Y=8..12) ---
    # Courtyard main entrance at x=62, z=56
    b.clear(62, 8, 56, 62, 10, 56)
    b.door(62, 8, 56, "dark_oak", "east", "left", "false")
    # Door north into Armory at x=66, z=40
    b.clear(66, 8, 40, 66, 10, 40)
    b.door(66, 8, 40, "spruce", "north", "left", "false")
    # Windows on courtyard side
    for wz in (43, 44, 48, 49, 52, 53, 60, 61):
        b.set(62, 9, wz, bs("glass_pane"))
        b.set(62, 10, wz, bs("glass_pane"))

    # 6 Guard Bunks along East Wall (z=42, 45, 48, 51, 54, 57) with footlockers
    for idx, bz in enumerate((42, 45, 48, 51, 54, 57)):
        color = "red" if idx % 2 == 0 else "blue"
        b.bed(69, 8, bz, "east", color=color)
        b.set(68, 8, bz, bs("chest", facing="west", type="single", waterlogged="false"))
        b.set(70, 8, bz + 1, bs("barrel", facing="west", open="false"))
        b.wall_torch(71, 10, bz + 1, "west")
    # Guard Mess Table & Stools along West/Center (x=64..65, z=44..52)
    for tz in range(44, 53):
        b.slab(65, 8, tz, "dark_oak", "top")
        if tz % 2 == 0:
            b.stair(64, 8, tz, "spruce", "west", "bottom")
        if tz in (44, 48, 52):
            b.set(65, 9, tz, bs("white_candle", candles="2", lit="true", waterlogged="false"))
    b.lantern(67, 12, 45, hanging=True)
    b.lantern(67, 12, 51, hanging=True)
    b.lantern(67, 12, 57, hanging=True)

    # Interior Barracks Staircase (x=68..69, z=60..65) ascending South -> North from Y=8 to Upper Floor Y=14!
    b.clear(68, 8, 59, 70, 17, 65)
    for step in range(6):
        sy = 8 + step
        sz = 64 - step
        for sx in (68, 69):
            b.stair(sx, sy, sz, "spruce", "north", "bottom")
            for fy in range(8, sy):
                b.set(sx, fy, sz, bs("spruce_planks"))
        b.clear(68, 13, sz, 69, 17, sz)

    # --- 4. EAST WING UPPER FLOOR: CAPTAIN'S QUARTERS & UPPER BARRACKS (x=63..71, z=17..65, Y=14..17) ---
    b.fill(63, 14, 38, 71, 17, 38, bs("spruce_planks"))
    b.clear(66, 14, 38, 67, 16, 38)
    b.door(66, 14, 38, "spruce", "north", "left", "false")
    # Captain's Quarters (z=17..37): ornate carpet, red bed, desk, bookshelves, armor stand, chests
    for x in range(64, 70):
        for z in range(19, 28):
            if 65 <= x <= 68 and 20 <= z <= 26:
                b.set(x, 14, z, bs("red_carpet"))
    b.bed(68, 14, 19, "east", color="red")
    b.bed(68, 14, 20, "east", color="red")
    b.set(69, 14, 18, bs("spruce_planks"))
    b.lantern(69, 15, 18, hanging=False)
    # Captain's Desk & Bookshelf
    for x in range(64, 67):
        b.set(x, 14, 17, bs("bookshelf"))
        b.set(x, 15, 17, bs("bookshelf"))
    b.set(64, 14, 23, bs("dark_oak_planks"))
    b.set(64, 14, 24, bs("cartography_table"))
    b.set(64, 15, 23, bs("white_candle", candles="3", lit="true", waterlogged="false"))
    b.stair(65, 14, 24, "dark_oak", "east", "bottom")
    b.set(64, 14, 35, bs("fletching_table"))
    b.set(64, 14, 36, bs("chest", facing="east", type="single", waterlogged="false"))
    b.lantern(67, 17, 22, hanging=True)
    b.lantern(67, 17, 28, hanging=True)
    b.lantern(67, 17, 35, hanging=True)

    # Upper Barracks Dormitory (z=39..57): 4 additional guard bunks + corridor carpet
    for idx, bz in enumerate((41, 45, 49, 53)):
        color = "blue" if idx % 2 == 0 else "red"
        b.bed(68, 14, bz, "east", color=color)
        b.set(67, 14, bz + 1, bs("chest", facing="west", type="single", waterlogged="false"))
        b.lantern(66, 17, bz, hanging=True)
    for z in range(39, 58):
        b.set(65, 14, z, bs("red_carpet"))

    # Upper stairs up onto East Curtain Wall-Walk (Y=20) at x=71..72, z=58..64
    for step in range(6):
        sy = 14 + step
        sz = 58 + step
        b.clear(71, sy, sz, 72, sy + 3, sz)
        b.stair(71, sy, sz, "stone_brick", "south", "bottom")
        for fy in range(14, sy):
            b.set(71, fy, sz, bs("stone_bricks"))
    b.clear(71, 20, 63, 73, 22, 65)
    b.fill(71, 19, 63, 73, 19, 65, bs("stone_bricks"))
