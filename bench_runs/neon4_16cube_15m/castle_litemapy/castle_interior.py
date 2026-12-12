from castle_lib import CastleWorld, AIR, OPPOSITE


def build_courtyard_wings(w: CastleWorld):
    # =========================================================================
    # WEST WING (X=15..25, Z=34..56): North=Armory (Z=35..44), South=Barracks (Z=46..55)
    # =========================================================================
    # Outer walls & divider (West side backs onto West Curtain Wall X=11..14)
    w.fill(15, 6, 34, 25, 12, 56, w.stone_masonry)
    # Clear interior rooms (Y=7..11)
    w.clear(15, 7, 35, 24, 11, 44)  # Armory
    w.clear(15, 7, 46, 24, 11, 55)  # Barracks
    # Floors
    w.fill(15, 6, 35, 24, 6, 44, "cobblestone")
    w.fill(15, 6, 46, 24, 6, 55, "spruce_planks")
    # Ceiling timber beams at Y=11 & ceiling slab at Y=12
    w.fill(15, 12, 34, 25, 12, 56, "spruce_planks")
    for bz in (37, 41, 48, 52):
        w.fill(15, 11, bz, 24, 11, bz, "dark_oak_log", axis="x")

    # Sloped slate lean-to roof rising Westward from Y=12 (X=26) to Y=15 (X=15..16)
    for z in range(34, 57):
        w.set(26, 12, z, "deepslate_tile_stairs", facing="west", half="bottom", shape="straight")
        w.set(25, 12, z, "deepslate_bricks")
        w.set(24, 13, z, "deepslate_tile_stairs", facing="west", half="bottom", shape="straight")
        w.set(23, 13, z, "deepslate_tile_stairs", facing="west", half="bottom", shape="straight")
        w.fill(15, 13, z, 22, 13, z, w.slate_block)
        w.set(21, 14, z, "deepslate_tile_stairs", facing="west", half="bottom", shape="straight")
        w.fill(15, 14, z, 20, 14, z, w.slate_block)
        w.set(18, 15, z, "deepslate_tile_stairs", facing="west", half="bottom", shape="straight")
        w.fill(15, 15, z, 17, 15, z, w.slate_block)
    # Close gable ends at Z=34 & Z=56
    for gz in (34, 56):
        w.fill(15, 12, gz, 24, 13, gz, w.stone_masonry)
        w.fill(15, 14, gz, 20, 14, gz, w.stone_masonry)

    # Framed Doors: Courtyard -> Armory (X=25, Z=39), Courtyard -> Barracks (X=25, Z=51), Armory <-> Barracks (X=19, Z=45)
    for dz in (39, 51):
        w.clear(25, 7, dz, 25, 8, dz)
        w.set(25, 9, dz, "chiseled_stone_bricks")
        w.set(25, 7, dz - 1, "deepslate_bricks")
        w.set(25, 8, dz - 1, "deepslate_bricks")
        w.set(25, 7, dz + 1, "deepslate_bricks")
        w.set(25, 8, dz + 1, "deepslate_bricks")
        w.place_door(25, 7, dz, facing="west", hinge="left", door_id="spruce_door")
        # Exterior lantern above door
        w.set(26, 10, dz, "deepslate_brick_wall")
        w.place_lantern(26, 9, dz, hanging=True)
    # Interior connecting door Armory <-> Barracks
    w.clear(19, 7, 45, 19, 8, 45)
    w.place_door(19, 7, 45, facing="south", hinge="left", door_id="spruce_door")

    # Courtyard windows on East wall (X=25)
    for wz in (36, 42, 48, 54):
        w.set(25, 8, wz, "iron_bars")
        w.set(25, 9, wz, "iron_bars")
        w.set(26, 7, wz, "deepslate_brick_stairs", facing="west", half="top", shape="straight")

    # --- ARMORY FURNISHINGS (X=15..24, Z=35..44) ---
    # Stone Smithing Forge on West wall (X=15..16, Z=36..39)
    w.fill(15, 7, 36, 16, 7, 39, "deepslate_bricks")
    w.set(15, 7, 37, "campfire", facing="east", lit="true", signal_fire="false", waterlogged="false")
    w.set(15, 7, 38, "blast_furnace", facing="east", lit="true")
    w.set(16, 7, 37, "iron_bars")
    w.fill(15, 9, 36, 16, 11, 39, "deepslate_bricks")
    w.set(16, 9, 37, "deepslate_brick_stairs", facing="west", half="top", shape="straight")
    w.set(16, 9, 38, "deepslate_brick_stairs", facing="west", half="top", shape="straight")
    # Forge tools & quenching basin
    w.set(18, 7, 37, "anvil", facing="north")
    w.set(18, 7, 39, "grindstone", face="floor", facing="east")
    w.set(15, 7, 41, "smithing_table")
    w.set(15, 7, 42, "water_cauldron", level="3")
    w.set(15, 7, 43, "crafting_table")
    # Weapon & shield racks along North wall (Z=35)
    for rx in range(17, 24):
        w.set(rx, 7, 35, "spruce_slab", type="top", waterlogged="false")
        if rx % 2 == 1:
            w.set(rx, 8, 35, "spruce_fence")
            w.set(rx, 9, 35, "iron_bars")
        else:
            w.set(rx, 8, 35, "barrel", facing="south", open="false")
    # Supply chests & barrels on South-East corner
    w.set(22, 7, 44, "chest", facing="north", type="single", waterlogged="false")
    w.set(24, 7, 44, "barrel", facing="up", open="false")
    w.set(24, 8, 44, "barrel", facing="up", open="false")
    w.place_wall_banner(20, 9, 44, "north", "red")
    w.place_wall_banner(22, 9, 44, "north", "yellow")
    # Hanging lanterns from ceiling beams
    w.place_lantern(20, 10, 37, hanging=True)
    w.place_lantern(20, 10, 41, hanging=True)

    # --- GUARD BARRACKS FURNISHINGS (X=15..24, Z=46..55) ---
    # 4 Guard Cots along West wall (heads at X=15, feet at X=16) with dividers & footlockers
    for bz, col in [(47, "red"), (50, "blue"), (53, "red")]:
        w.place_bed(16, 7, bz, head_dir="west", color=col)
        w.set(15, 7, bz + 1, "chest", facing="east", type="single", waterlogged="false")
        w.set(15, 8, bz + 1, "lantern", hanging="false", waterlogged="false") if bz == 50 else None
    # 4th Cot on South-East wall (head at Z=55, foot at Z=54)
    w.place_bed(22, 7, 54, head_dir="south", color="blue")
    w.set(23, 7, 55, "barrel", facing="up", open="false")
    # Central Guard Mess Table (X=20..21, Z=49..51) with stools facing INWARD toward table
    for z in (49, 50, 51):
        w.set(20, 7, z, "oak_slab", type="top", waterlogged="false")
        w.set(21, 7, z, "oak_slab", type="top", waterlogged="false")
    w.place_lantern(20, 8, 50, hanging=False)
    w.set(21, 8, 49, "potted_fern")
    w.place_chair(19, 7, 49, "east", "spruce_stairs")
    w.place_chair(19, 7, 51, "east", "spruce_stairs")
    w.place_chair(22, 7, 49, "west", "spruce_stairs")
    w.place_chair(22, 7, 51, "west", "spruce_stairs")
    # Carpet strip & wall banners
    for z in range(47, 54):
        w.place_carpet(18, 7, z, "gray")
    w.place_lantern(20, 10, 48, hanging=True)
    w.place_lantern(20, 10, 52, hanging=True)
    w.place_wall_banner(23, 9, 46, "south", "red")

    # =========================================================================
    # EAST WING (X=48..58, Z=34..56): North=Kitchen (Z=35..44), South=Pantry (Z=46..55)
    # =========================================================================
    w.fill(48, 6, 34, 58, 12, 56, w.stone_masonry)
    w.clear(49, 7, 35, 58, 11, 44)  # Kitchen
    w.clear(49, 7, 46, 58, 11, 55)  # Pantry
    w.fill(49, 6, 35, 58, 6, 44, "polished_andesite")
    w.fill(49, 6, 46, 58, 6, 55, "spruce_planks")
    w.fill(48, 12, 34, 58, 12, 56, "spruce_planks")
    for bz in (37, 41, 48, 52):
        w.fill(49, 11, bz, 58, 11, bz, "dark_oak_log", axis="x")

    # Sloped slate lean-to roof rising Eastward from Y=12 (X=47) to Y=15 (X=56..58)
    for z in range(34, 57):
        w.set(47, 12, z, "deepslate_tile_stairs", facing="east", half="bottom", shape="straight")
        w.set(48, 12, z, "deepslate_bricks")
        w.set(49, 13, z, "deepslate_tile_stairs", facing="east", half="bottom", shape="straight")
        w.set(50, 13, z, "deepslate_tile_stairs", facing="east", half="bottom", shape="straight")
        w.fill(51, 13, z, 58, 13, z, w.slate_block)
        w.set(52, 14, z, "deepslate_tile_stairs", facing="east", half="bottom", shape="straight")
        w.fill(53, 14, z, 58, 14, z, w.slate_block)
        w.set(55, 15, z, "deepslate_tile_stairs", facing="east", half="bottom", shape="straight")
        w.fill(56, 15, z, 58, 15, z, w.slate_block)
    for gz in (34, 56):
        w.fill(49, 12, gz, 58, 13, gz, w.stone_masonry)
        w.fill(53, 14, gz, 58, 14, gz, w.stone_masonry)

    # Framed Doors: Courtyard -> Kitchen (X=48, Z=39), Courtyard -> Pantry (X=48, Z=51), Kitchen <-> Pantry (X=54, Z=45)
    for dz in (39, 51):
        w.clear(48, 7, dz, 48, 8, dz)
        w.set(48, 9, dz, "chiseled_stone_bricks")
        w.set(48, 7, dz - 1, "deepslate_bricks")
        w.set(48, 8, dz - 1, "deepslate_bricks")
        w.set(48, 7, dz + 1, "deepslate_bricks")
        w.set(48, 8, dz + 1, "deepslate_bricks")
        w.place_door(48, 7, dz, facing="east", hinge="right", door_id="spruce_door")
        w.set(47, 10, dz, "deepslate_brick_wall")
        w.place_lantern(47, 9, dz, hanging=True)
    w.clear(54, 7, 45, 54, 8, 45)
    w.place_door(54, 7, 45, facing="south", hinge="left", door_id="spruce_door")

    # Courtyard windows on West wall (X=48)
    for wz in (36, 42, 48, 54):
        w.set(48, 8, wz, "iron_bars")
        w.set(48, 9, wz, "iron_bars")
        w.set(47, 7, wz, "deepslate_brick_stairs", facing="east", half="top", shape="straight")

    # --- KITCHEN FURNISHINGS (X=49..58, Z=35..44) ---
    # Grand Twin Hearth Fireplace along East wall (X=57..58, Z=37..42) + Chimney rising to Y=21
    w.fill(57, 7, 37, 58, 11, 42, "stone_bricks")
    w.clear(57, 7, 38, 57, 8, 41)
    w.set(57, 7, 38, "campfire", facing="west", lit="true", signal_fire="false", waterlogged="false")
    w.set(57, 7, 41, "campfire", facing="west", lit="true", signal_fire="false", waterlogged="false")
    w.set(57, 7, 39, "smoker", facing="west", lit="true")
    w.set(57, 7, 40, "furnace", facing="west", lit="true")
    # Hanging cauldron over hearth
    w.set(57, 9, 38, "iron_bars")
    w.set(57, 8, 38, "cauldron")
    # Hood corbels
    for hz in range(38, 42):
        w.set(56, 9, hz, "deepslate_brick_stairs", facing="east", half="top", shape="straight")
    # Stone Chimney Flue rising cleanly above roof (X=57..58, Z=39..40, Y=12..21)
    w.fill(57, 12, 39, 58, 20, 40, w.stone_masonry)
    w.set(57, 21, 39, "deepslate_brick_slab", type="bottom", waterlogged="false")
    w.set(58, 21, 40, "deepslate_brick_slab", type="bottom", waterlogged="false")
    w.set(57, 21, 40, "campfire", facing="west", lit="true", signal_fire="true", waterlogged="false")

    # Central Butcher Block & Prep Island (X=52..54, Z=38..41)
    for x in (52, 53, 54):
        for z in (38, 39, 40, 41):
            w.set(x, 7, z, "oak_planks" if x == 53 else "polished_andesite")
    w.set(53, 8, 38, "cake", bites="0")
    w.set(52, 8, 39, "oak_pressure_plate", powered="false")
    w.set(54, 8, 40, "white_candle", candles="2", lit="true", waterlogged="false")
    w.set(53, 8, 41, "potted_oxeye_daisy")
    w.place_lantern(52, 8, 41, hanging=False)

    # Storage barrels & counter along North-East wall (Z=35)
    for bx in (54, 55, 56, 57):
        w.set(bx, 7, 35, "barrel", facing="south", open="false")
        w.set(bx, 9, 35, "spruce_slab", type="bottom", waterlogged="false")
    w.set(55, 8, 35, "flower_pot")
    w.set(56, 8, 35, "cake", bites="0")
    w.set(58, 7, 35, "water_cauldron", level="3")
    w.place_lantern(53, 10, 37, hanging=True)
    w.place_lantern(53, 10, 41, hanging=True)

    # --- PANTRY & SCULLERY FURNISHINGS (X=49..58, Z=46..55) ---
    # Floor-to-ceiling Barrel & Produce Racks along East wall (X=57..58) & South wall (Z=55)
    for pz in range(47, 55):
        if pz % 2 == 1:
            w.set(58, 7, pz, "barrel", facing="west", open="false")
            w.set(58, 8, pz, "barrel", facing="west", open="false")
            w.set(58, 9, pz, "chest", facing="west", type="single", waterlogged="false")
        else:
            w.set(58, 7, pz, "hay_block", axis="y")
            w.set(58, 8, pz, "spruce_slab", type="top", waterlogged="false")
            w.set(58, 9, pz, "pumpkin" if pz < 51 else "melon")
    for px in range(50, 58):
        w.set(px, 7, 55, "barrel" if px % 2 == 0 else "oak_planks", **({"facing": "north", "open": "false"} if px % 2 == 0 else {}))
        if px in (51, 53, 55):
            w.set(px, 8, 55, "melon" if px == 51 else ("pumpkin" if px == 53 else "cake"), **({"bites": "0"} if px == 55 else {}))
    # Scullery Washbasin counter along North-West corner (X=50..52, Z=46)
    w.set(50, 7, 46, "polished_andesite")
    w.set(51, 7, 46, "water_cauldron", level="3")
    w.set(51, 8, 46, "lever", face="wall", facing="south", powered="false")
    w.set(52, 7, 46, "polished_andesite")
    w.set(52, 8, 46, "flower_pot")
    # Center crate island
    w.set(53, 7, 50, "hay_block", axis="y")
    w.set(54, 7, 50, "dried_kelp_block")
    w.set(53, 7, 51, "chest", facing="west", type="single", waterlogged="false")
    w.set(54, 7, 51, "barrel", facing="up", open="false")
    w.place_lantern(53, 10, 48, hanging=True)
    w.place_lantern(53, 10, 52, hanging=True)


def build_keep_shell_and_roof(w: CastleWorld):
    # =========================================================================
    # ROYAL KEEP STRUCTURE (X=19..54, Z=10..34, Floor1=6, Floor2=14, Floor3=23, Roof=31..47)
    # Interior cavity: X=21..52, Z=12..32
    # =========================================================================
    # Outer fortified walls (2 blocks thick: X=19..20, X=53..54, Z=10..11, Z=33..34)
    w.fill(19, 1, 10, 54, 31, 34, w.stone_masonry)
    # Clear floor cavities cleanly
    w.clear(21, 2, 12, 52, 5, 32)    # Undercroft Dungeon
    w.clear(21, 7, 12, 52, 13, 32)   # 1F Great Hall
    w.clear(21, 15, 12, 52, 22, 32)  # 2F Royal Throne Room
    w.clear(21, 24, 12, 52, 30, 32)  # 3F Library, Council, Bedchamber

    # Deepslate architectural stringcourses (belt courses) & corner quoins on Keep exterior
    for by in (6, 14, 23, 30):
        for x in range(19, 55):
            w.set(x, by, 10, "polished_deepslate")
            w.set(x, by, 34, "polished_deepslate")
        for z in range(10, 35):
            w.set(19, by, z, "polished_deepslate")
            w.set(54, by, z, "polished_deepslate")
    for cx in (19, 54):
        for cz in (10, 34):
            for y in range(6, 32):
                if y % 2 == 0:
                    w.set(cx, y, cz, "deepslate_bricks")

    # External Stone Buttresses on Keep South (flanking portal, clear of Wing interiors!), North, East, West facades
    for bx in (31, 42):
        w.fill(bx, 6, 35, bx + 1, 28, 35, w.stone_masonry)
        w.set(bx, 29, 35, "deepslate_brick_stairs", facing="north", half="bottom", shape="straight")
        w.set(bx + 1, 29, 35, "deepslate_brick_stairs", facing="north", half="bottom", shape="straight")
    for bx in (24, 31, 42, 49):
        w.fill(bx, 6, 9, bx + 1, 28, 9, w.stone_masonry)
        w.set(bx, 29, 9, "deepslate_brick_stairs", facing="south", half="bottom", shape="straight")
        w.set(bx + 1, 29, 9, "deepslate_brick_stairs", facing="south", half="bottom", shape="straight")
    for bz in (15, 22, 29):
        for ex, inward in [(18, "east"), (55, "west")]:
            w.fill(ex, 6, bz, ex, 28, bz + 1, w.stone_masonry)
            w.set(ex, 29, bz, "deepslate_brick_stairs", facing=inward, half="bottom", shape="straight")
            w.set(ex, 29, bz + 1, "deepslate_brick_stairs", facing=inward, half="bottom", shape="straight")

    # Keep Main Floor Slabs
    w.fill(21, 1, 12, 52, 1, 32, w.dungeon_stone)
    for x in range(21, 53):
        for z in range(12, 33):
            w.set(x, 6, z, "polished_andesite" if (x + z) % 2 == 0 else "stone_bricks")
            w.set(x, 14, z, "polished_andesite" if (x + z) % 2 == 0 else "stone_bricks")
            w.set(x, 23, z, "spruce_planks" if (x + z) % 2 == 0 else "dark_oak_planks")
            w.set(x, 31, z, "polished_andesite" if (x + z) % 2 == 0 else "stone_bricks")

    # Tall Gothic Lancet Stained-Glass Windows on Keep Exterior with 3D stone sills & hoods!
    def build_lancet_ew(wall_x1, wall_x2, cz, y_bot, y_top, glass_main="light_gray_stained_glass_pane", glass_accent="yellow_stained_glass_pane"):
        out_x = wall_x1 + (-1 if wall_x1 < wall_x2 else 1)
        in_dir = "east" if wall_x1 < wall_x2 else "west"
        for y in range(y_bot, y_top + 1):
            w.clear(wall_x1, y, cz, wall_x2, y, cz)
            w.set(wall_x1, y, cz, glass_accent if y == y_top else glass_main)
            w.set(wall_x2, y, cz, AIR)
        w.set(wall_x1, y_bot - 1, cz, "deepslate_bricks")
        w.set(wall_x1, y_top + 1, cz, "chiseled_stone_bricks")
        # 3D exterior sill & Gothic hood mould
        w.set(out_x, y_bot - 1, cz, "deepslate_brick_stairs", facing=in_dir, half="top", shape="straight")
        w.set(out_x, y_top + 1, cz, "deepslate_brick_stairs", facing=in_dir, half="bottom", shape="straight")

    def build_lancet_ns(wall_z1, wall_z2, cx, y_bot, y_top, glass_main="light_gray_stained_glass_pane", glass_accent="red_stained_glass_pane"):
        out_z = wall_z1 + (-1 if wall_z1 < wall_z2 else 1)
        in_dir = "south" if wall_z1 < wall_z2 else "north"
        for y in range(y_bot, y_top + 1):
            w.clear(cx, y, wall_z1, cx, y, wall_z2)
            w.set(cx, y, wall_z1, glass_accent if y == y_top else glass_main)
            w.set(cx, y, wall_z2, AIR)
        w.set(cx, y_bot - 1, wall_z1, "deepslate_bricks")
        w.set(cx, y_top + 1, wall_z1, "chiseled_stone_bricks")
        # 3D exterior sill & hood mould
        w.set(cx, y_bot - 1, out_z, "deepslate_brick_stairs", facing=in_dir, half="top", shape="straight")
        w.set(cx, y_top + 1, out_z, "deepslate_brick_stairs", facing=in_dir, half="bottom", shape="straight")

    # 1F Great Hall windows (East/West & South flanking portal)
    for wz in (18, 25):
        build_lancet_ew(19, 20, wz, 8, 11, "white_stained_glass_pane", "red_stained_glass_pane")
        build_lancet_ew(54, 53, wz, 8, 11, "white_stained_glass_pane", "red_stained_glass_pane")
    for wx in (27, 28, 45, 46):
        build_lancet_ns(34, 33, wx, 8, 11, "white_stained_glass_pane", "yellow_stained_glass_pane")

    # 2F Throne Room stained-glass lancets (East/West & South Gallery)
    for wz in (18, 25):
        build_lancet_ew(19, 20, wz, 16, 20, "blue_stained_glass_pane", "yellow_stained_glass_pane")
        build_lancet_ew(54, 53, wz, 16, 20, "blue_stained_glass_pane", "yellow_stained_glass_pane")
    for wx in (27, 28, 36, 37, 45, 46):
        build_lancet_ns(34, 33, wx, 16, 20, "red_stained_glass_pane" if wx in (36, 37) else "yellow_stained_glass_pane", "white_stained_glass_pane")

    # Iconic North Throne Room Stained-Glass Rose Window (X=34..39, Y=17..22, Z=10..11)
    for x in range(34, 40):
        for y in range(17, 23):
            dx = x - 36.5
            dy = y - 19.5
            r = (dx * dx + dy * dy) ** 0.5
            if r <= 2.7:
                w.clear(x, y, 10, x, y, 11)
                if r <= 1.0:
                    w.set(x, y, 10, "yellow_stained_glass_pane")
                elif abs(dx) < 1.0 or abs(dy) < 1.0:
                    w.set(x, y, 10, "red_stained_glass_pane")
                else:
                    w.set(x, y, 10, "blue_stained_glass_pane")

    # 3F Windows (Library West/South, Council/Bedchamber East/South, North Corridor)
    for wz in (19, 25, 29):
        build_lancet_ew(19, 20, wz, 25, 28, "white_stained_glass_pane", "yellow_stained_glass_pane")
        build_lancet_ew(54, 53, wz, 25, 28, "white_stained_glass_pane", "red_stained_glass_pane")
    for wx in (27, 28, 36, 37, 45, 46):
        build_lancet_ns(34, 33, wx, 25, 28, "white_stained_glass_pane", "yellow_stained_glass_pane")
    for wx in (27, 28, 36, 37):
        build_lancet_ns(10, 11, wx, 25, 28, "white_stained_glass_pane", "blue_stained_glass_pane")

    # Elevated Stone Arch Bridges connecting Keep 2F (Y=14 -> Y=16) to West & East Curtain Wall-Walks (Z=27..28)!
    for side in ("west", "east"):
        if side == "west":
            # Keep wall X=19..20 -> Bridge X=15..18 -> West Curtain Wall X=12..14
            # 2 steps climbing West from Y=14 (inside Keep X=20) to Y=16 (bridge X=15..18)
            for z in (27, 28):
                w.clear(14, 15, z, 20, 19, z)
                w.set(20, 15, z, "stone_brick_stairs", facing="west", half="bottom", shape="straight")
                w.set(19, 16, z, "stone_brick_stairs", facing="west", half="bottom", shape="straight")
                for bx in range(14, 19):
                    w.set(bx, 16, z, "polished_andesite")
                    w.set(bx, 15, z, "deepslate_bricks")
            # Parapet rails on bridge sides (Z=26, Z=29)
            for bx in range(15, 19):
                w.set(bx, 17, 26, "stone_brick_wall")
                w.set(bx, 17, 29, "stone_brick_wall")
                w.set(bx, 16, 26, "deepslate_bricks")
                w.set(bx, 16, 29, "deepslate_bricks")
            # Arch underside corbels
            for z in (26, 27, 28, 29):
                w.set(15, 14, z, "deepslate_brick_stairs", facing="west", half="top", shape="straight")
                w.set(18, 14, z, "deepslate_brick_stairs", facing="east", half="top", shape="straight")
        else:
            for z in (27, 28):
                w.clear(53, 15, z, 59, 19, z)
                w.set(53, 15, z, "stone_brick_stairs", facing="east", half="bottom", shape="straight")
                w.set(54, 16, z, "stone_brick_stairs", facing="east", half="bottom", shape="straight")
                for bx in range(55, 60):
                    w.set(bx, 16, z, "polished_andesite")
                    w.set(bx, 15, z, "deepslate_bricks")
            for bx in range(55, 59):
                w.set(bx, 17, 26, "stone_brick_wall")
                w.set(bx, 17, 29, "stone_brick_wall")
                w.set(bx, 16, 26, "deepslate_bricks")
                w.set(bx, 16, 29, "deepslate_bricks")
            for z in (26, 27, 28, 29):
                w.set(58, 14, z, "deepslate_brick_stairs", facing="east", half="top", shape="straight")
                w.set(55, 14, z, "deepslate_brick_stairs", facing="west", half="top", shape="straight")

    # =========================================================================
    # KEEP ROOF BATTLEMENTS (Y=31..34), 4 CORNER BARTIZAN TURRETS & CENTRAL SPIRE (Y=31..47)
    # =========================================================================
    # Overhanging machicolations + crenellations around Keep roof perimeter
    for i, x in enumerate(range(19, 55)):
        for z, out_z, in_dir in [(10, 9, "south"), (34, 35, "north")]:
            if i % 2 == 0:
                w.place_corbel(x, 30, out_z, in_dir, "deepslate_brick_stairs")
            else:
                w.set(x, 30, out_z, "deepslate_brick_slab", type="top", waterlogged="false")
            w.set(x, 31, out_z, "deepslate_bricks")
            if i % 2 == 0:
                w.set(x, 32, out_z, "stone_bricks")
                w.set(x, 33, out_z, "stone_bricks")
                w.set(x, 34, out_z, "polished_andesite_slab", type="bottom", waterlogged="false")
            else:
                w.set(x, 32, out_z, "stone_brick_slab", type="bottom", waterlogged="false")
    for i, z in enumerate(range(10, 35)):
        for x, out_x, in_dir in [(19, 18, "east"), (54, 55, "west")]:
            if i % 2 == 0:
                w.place_corbel(out_x, 30, z, in_dir, "deepslate_brick_stairs")
            else:
                w.set(out_x, 30, z, "deepslate_brick_slab", type="top", waterlogged="false")
            w.set(out_x, 31, z, "deepslate_bricks")
            if i % 2 == 0:
                w.set(out_x, 32, z, "stone_bricks")
                w.set(out_x, 33, z, "stone_bricks")
                w.set(out_x, 34, z, "polished_andesite_slab", type="bottom", waterlogged="false")
            else:
                w.set(out_x, 32, z, "stone_brick_slab", type="bottom", waterlogged="false")

    # High-pitched Slate Gable Keep Roof over inner Keep (X=24..49, Z=15..29, rising Y=32..39)
    # Leaves a 4-block wide walkable battlement terrace around the entire Keep roof!
    for step in range(8):
        ry = 32 + step
        z_south = 29 - step
        z_north = 15 + step
        if z_north > z_south:
            break
        # Sloped roof faces
        for x in range(24, 50):
            if z_north == z_south:
                w.set(x, ry, z_north, "deepslate_tiles")
            else:
                w.set(x, ry, z_north, "deepslate_tile_stairs", facing="south", half="bottom", shape="straight")
                w.set(x, ry, z_south, "deepslate_tile_stairs", facing="north", half="bottom", shape="straight")
            # Interior fill along gable ends X=24..25 and X=48..49
            if x in (24, 49):
                w.fill(x, ry, z_north + 1, x, ry, z_south - 1, w.stone_masonry)
                w.set(x, ry, z_north, "polished_deepslate_stairs", facing="south", half="bottom", shape="straight")
                w.set(x, ry, z_south, "polished_deepslate_stairs", facing="north", half="bottom", shape="straight")
        # Close base walls at Y=32 under gable
        if step == 0:
            w.fill(25, 32, 16, 48, 32, 28, "dark_oak_planks")
    # Decorative ridge crest along Z=22, Y=39..40 + 4 Slate Roof Dormer Windows!
    for x in range(24, 50):
        w.set(x, 39, 22, "polished_deepslate")
        if x % 3 == 0:
            w.set(x, 40, 22, "deepslate_brick_wall")
    for dx in (28, 44):
        for dz, out_dz, face_out in [(28, 29, "south"), (16, 15, "north")]:
            w.fill(dx, 33, dz, dx + 2, 35, dz, "stone_bricks")
            w.set(dx + 1, 34, dz, "yellow_stained_glass_pane")
            w.set(dx, 36, dz, "deepslate_tile_stairs", facing="east", half="bottom", shape="straight")
            w.set(dx + 2, 36, dz, "deepslate_tile_stairs", facing="west", half="bottom", shape="straight")
            w.set(dx + 1, 36, dz, "deepslate_tiles")
            w.set(dx + 1, 37, dz, "deepslate_tile_slab", type="bottom", waterlogged="false")

    # 4 Corner Bartizan Turrets perched at Keep roof corners!
    for tx, tz in [(19, 10), (54, 10), (19, 34), (54, 34)]:
        x1, x2 = tx - 1, tx + 1
        z1, z2 = tz - 1, tz + 1
        # Corbel support & turret body Y=31..36
        w.fill(x1, 31, z1, x2, 36, z2, "deepslate_bricks")
        w.clear(tx, 33, tz, tx, 35, tz)
        # Arrow slit windows on turret faces
        for dx, dz in [(-1, 0), (1, 0), (0, -1), (0, 1)]:
            w.set(tx + dx, 34, tz + dz, "iron_bars")
        # Conical turret spire Y=37..42
        w.fill(x1 - 1, 37, z1 - 1, x2 + 1, 37, z2 + 1, "deepslate_tile_slab", type="bottom", waterlogged="false")
        w.fill(x1, 37, z1, x2, 38, z2, w.slate_block)
        w.set(tx, 39, tz, "deepslate_tiles")
        w.set(tx, 40, tz, "deepslate_brick_wall")
        w.set(tx, 41, tz, "iron_bars")
        w.set(tx, 42, tz, "iron_bars")

    # Central Crown Belfry Tower & Spire rising above Keep roof ridge (X=34..39, Z=19..24, Y=36..47)!
    w.fill(34, 32, 19, 39, 39, 24, w.stone_masonry)
    # Open arched Belfry Chamber at Y=39..42
    w.clear(35, 39, 20, 38, 42, 23)
    for cx in (34, 39):
        for cz in (19, 24):
            w.fill(cx, 39, cz, cx, 42, cz, "deepslate_bricks")
    # Arched belfry openings on all 4 sides
    for x in (36, 37):
        w.clear(x, 39, 19, x, 41, 19)
        w.clear(x, 39, 24, x, 41, 24)
        w.set(x, 39, 19, "stone_brick_wall")
        w.set(x, 39, 24, "stone_brick_wall")
    for z in (21, 22):
        w.clear(34, 39, z, 34, 41, z)
        w.clear(39, 39, z, 39, 41, z)
        w.set(34, 39, z, "stone_brick_wall")
        w.set(39, 39, z, "stone_brick_wall")
    # Hanging Golden Royal Bell inside Belfry
    w.set(36, 42, 21, "dark_oak_planks")
    w.set(37, 42, 21, "dark_oak_planks")
    w.set(36, 41, 21, "bell", attachment="ceiling", facing="south", powered="false")
    w.place_lantern(37, 41, 22, hanging=True)
    # Steep Spire Roof Y=43..47
    w.fill(33, 43, 18, 40, 43, 25, "deepslate_tile_slab", type="bottom", waterlogged="false")
    w.fill(34, 43, 19, 39, 43, 24, "deepslate_tiles")
    w.fill(35, 44, 20, 38, 44, 23, "deepslate_tiles")
    w.fill(36, 45, 21, 37, 45, 22, "gold_block")
    w.set(36, 46, 21, "iron_bars")
    w.set(36, 47, 21, "iron_bars")
    w.set(37, 46, 21, "red_wool")
    w.set(38, 46, 21, "yellow_wool")

    # Roof battlement wall lanterns along Keep perimeter
    for lx, lz in [(26, 12), (47, 12), (26, 32), (47, 32), (21, 22), (52, 22)]:
        w.set(lx, 32, lz, "stone_brick_wall")
        w.place_lantern(lx, 33, lz, hanging=False)

    # Royal banners draped on Keep South exterior facade!
    for bx in (29, 33, 40, 44):
        w.place_wall_banner(bx, 28, 35, "south", "red" if bx in (29, 44) else "yellow")
        w.place_wall_banner(bx, 20, 35, "south", "yellow" if bx in (29, 44) else "red")


def build_dungeon(w: CastleWorld):
    # =========================================================================
    # UNDERCROFT DUNGEON & PRISON CELLS (X=21..52, Z=12..32, Floor Y=1, Interior Y=2..5)
    # =========================================================================
    # Central Vaulted Corridor: Z=19..24, X=21..52
    # 3 North Cells: Z=12..17 (X=21..30, X=32..41, X=43..52), front cell wall at Z=18
    # 2 South-East Cells: Z=26..32 (X=32..41, X=43..52), front cell wall at Z=25
    # South-West Guard/Interrogation Room: X=21..30, Z=26..32 (front wall Z=25)
    for wz in (18, 25):
        w.fill(21, 2, wz, 52, 5, wz, w.dungeon_stone)
    for wx in (31, 42):
        w.fill(wx, 2, 12, wx, 5, 18, w.dungeon_stone)
        w.fill(wx, 2, 25, wx, 5, 32, w.dungeon_stone)

    # Vaulted arch ribs & dim soul lanterns down the central corridor
    for rx in range(25, 51, 5):
        w.set(rx, 5, 19, "deepslate_brick_stairs", facing="north", half="top", shape="straight")
        w.set(rx, 5, 24, "deepslate_brick_stairs", facing="south", half="top", shape="straight")
        w.set(rx, 5, 21, "iron_bars")
        w.place_lantern(rx, 4, 21, hanging=True, soul=True)

    # Warden's Station at West Corridor end (X=25..28, Z=20..22)
    w.set(27, 2, 20, "dark_oak_slab", type="top", waterlogged="false")
    w.set(28, 2, 20, "dark_oak_slab", type="top", waterlogged="false")
    w.place_lantern(27, 3, 20, hanging=False)
    w.place_chair(28, 2, 21, "north", "dark_oak_stairs")
    w.set(26, 2, 20, "lectern", facing="south", has_book="true", powered="false")
    w.set(25, 2, 20, "chest", facing="south", type="single", waterlogged="false")

    # 5 Furnished Prison Cells with iron-bar grilles & framed outer-hinged iron doors
    north_cells = [(21, 30, 25), (32, 41, 36), (43, 52, 47)]
    for x1, x2, door_x in north_cells:
        # Iron bar window sections in Z=18
        for ix in range(x1 + 1, x2):
            if ix not in (door_x - 1, door_x, door_x + 1):
                w.set(ix, 3, 18, "iron_bars")
                w.set(ix, 4, 18, "iron_bars")
        # Framed iron door at (door_x, 2, 18) with lever on corridor side
        w.clear(door_x, 2, 18, door_x, 3, 18)
        w.place_door(door_x, 2, 18, facing="north", hinge="left", door_id="iron_door")
        w.set(door_x + 1, 3, 19, "lever", face="wall", facing="south", powered="false")
        # Cell furnishings: straw cot, stone bench, cauldron bucket, hanging iron chains, dim lantern
        w.set(x1 + 1, 2, 12, "hay_block", axis="x")
        w.set(x1 + 2, 2, 12, "spruce_slab", type="bottom", waterlogged="false")
        w.set(x1 + 1, 2, 15, "stone_brick_slab", type="bottom", waterlogged="false")
        w.set(x1 + 1, 2, 16, "stone_brick_slab", type="bottom", waterlogged="false")
        w.set(x2 - 1, 2, 12, "cauldron")
        w.set(x2 - 1, 2, 14, "barrel", facing="up", open="false")
        w.set(x1 + 4, 5, 14, "iron_bars")
        w.set(x1 + 4, 4, 14, "iron_bars")
        w.place_lantern(x2 - 2, 5, 15, hanging=True, soul=True)

    south_cells = [(32, 41, 36), (43, 52, 47)]
    for x1, x2, door_x in south_cells:
        for ix in range(x1 + 1, x2):
            if ix not in (door_x - 1, door_x, door_x + 1):
                w.set(ix, 3, 25, "iron_bars")
                w.set(ix, 4, 25, "iron_bars")
        w.clear(door_x, 2, 25, door_x, 3, 25)
        w.place_door(door_x, 2, 25, facing="south", hinge="left", door_id="iron_door")
        w.set(door_x + 1, 3, 24, "lever", face="wall", facing="north", powered="false")
        w.set(x1 + 1, 2, 32, "hay_block", axis="x")
        w.set(x1 + 2, 2, 32, "spruce_slab", type="bottom", waterlogged="false")
        w.set(x1 + 1, 2, 28, "stone_brick_slab", type="bottom", waterlogged="false")
        w.set(x1 + 1, 2, 29, "stone_brick_slab", type="bottom", waterlogged="false")
        w.set(x2 - 1, 2, 32, "cauldron")
        w.set(x2 - 1, 2, 30, "barrel", facing="up", open="false")
        w.set(x1 + 4, 5, 29, "iron_bars")
        w.set(x1 + 4, 4, 29, "iron_bars")
        w.place_lantern(x2 - 2, 5, 28, hanging=True, soul=True)

    # South-West Dungeon Guard / Storage Room (X=21..30, Z=26..32)
    w.clear(27, 2, 25, 27, 3, 25)
    w.place_door(27, 2, 25, facing="south", hinge="left", door_id="spruce_door")
    w.set(22, 2, 31, "barrel", facing="up", open="false")
    w.set(23, 2, 31, "barrel", facing="up", open="false")
    w.set(24, 2, 31, "chest", facing="north", type="single", waterlogged="false")
    w.set(28, 2, 30, "anvil", facing="east")
    w.set(29, 2, 30, "water_cauldron", level="2")
    w.place_lantern(26, 5, 29, hanging=True)

    # East Dungeon Alcove (evidence & iron gate) + corridor floor drain grate
    w.set(52, 2, 21, "chest", facing="west", type="single", waterlogged="false")
    w.set(52, 2, 22, "barrel", facing="west", open="false")
    w.place_wall_torch(52, 4, 20, "west")
    for gx in (35, 38):
        w.set(gx, 1, 21, "iron_bars")
        w.set(gx, 0, 21, "water", level="0")


def build_great_hall(w: CastleWorld):
    # =========================================================================
    # KEEP 1ST FLOOR: THE GREAT HALL (X=21..52, Z=12..32, Floor Y=6, Ceiling Y=14)
    # =========================================================================
    # Grand South Entry Portal (Z=33..34, X=35..38)
    w.clear(35, 7, 33, 38, 11, 34)
    # Pointed exterior arch & deepslate surround
    w.fill(34, 7, 34, 35, 11, 34, "deepslate_bricks")
    w.fill(38, 7, 34, 39, 11, 34, "deepslate_bricks")
    w.fill(36, 9, 34, 37, 11, 34, "deepslate_bricks")
    w.set(36, 9, 34, "chiseled_stone_bricks")
    w.set(37, 9, 34, "chiseled_stone_bricks")
    # Clear inner vestibule passage behind double doors
    w.clear(36, 7, 33, 37, 8, 34)
    w.set(36, 6, 33, "polished_andesite")
    w.set(37, 6, 33, "polished_andesite")
    w.set(36, 6, 34, "polished_andesite")
    w.set(37, 6, 34, "polished_andesite")
    # Outer-hinged Dark Oak Double Doors
    w.place_double_door(36, 7, 34, 37, 34, facing="north", door_id="dark_oak_door")
    # Exterior flanking lanterns on Keep Portal
    for lx in (34, 39):
        w.set(lx, 10, 35, "deepslate_brick_wall")
        w.place_lantern(lx, 9, 35, hanging=True)

    # Direct Service Passage to Castle Kitchen on South-East wall (X=50..51, Z=33..34)
    w.clear(50, 7, 33, 50, 8, 34)
    w.set(50, 6, 33, "polished_andesite")
    w.set(50, 6, 34, "polished_andesite")
    w.set(50, 9, 33, "chiseled_stone_bricks")
    w.set(50, 9, 34, "chiseled_stone_bricks")
    w.place_door(50, 7, 34, facing="south", hinge="right", door_id="spruce_door")

    # Central Royal Crimson & Gold Carpet Runner (X=35..38, Z=16..32)
    for z in range(16, 33):
        w.place_carpet(35, 7, z, "yellow")
        w.place_carpet(36, 7, z, "red")
        w.place_carpet(37, 7, z, "red")
        w.place_carpet(38, 7, z, "yellow")

    # Monumental North Hearth Fireplace (X=33..40, Z=12..13)
    w.fill(33, 7, 12, 40, 13, 13, "stone_bricks")
    w.clear(35, 7, 12, 38, 9, 13)
    for fx in range(35, 39):
        w.set(fx, 6, 12, "deepslate_bricks")
        w.set(fx, 7, 12, "campfire", facing="south", lit="true", signal_fire="false", waterlogged="false")
        w.set(fx, 7, 13, "iron_bars")
        w.set(fx, 10, 13, "deepslate_brick_stairs", facing="north", half="top", shape="straight")
    # Carved mantelpiece & lanterns
    w.set(34, 11, 14, "deepslate_brick_stairs", facing="north", half="top", shape="straight")
    w.set(39, 11, 14, "deepslate_brick_stairs", facing="north", half="top", shape="straight")
    w.place_lantern(34, 12, 14, hanging=False)
    w.place_lantern(39, 12, 14, hanging=False)
    w.place_wall_banner(33, 10, 14, "south", "red")
    w.place_wall_banner(40, 10, 14, "south", "red")

    # Two Grand Banquet Tables (West: X=27..28, Z=16..27; East: X=45..46, Z=16..27)
    for tx1, tx2 in [(27, 28), (45, 46)]:
        for z in range(16, 28):
            if z in (16, 21, 27):
                w.set(tx1, 7, z, "dark_oak_stairs", facing="east", half="top", shape="straight")
                w.set(tx2, 7, z, "dark_oak_stairs", facing="west", half="top", shape="straight")
            else:
                w.set(tx1, 7, z, "dark_oak_slab", type="top", waterlogged="false")
                w.set(tx2, 7, z, "dark_oak_slab", type="top", waterlogged="false")
            # Table settings
            if z in (18, 25):
                w.set(tx1, 8, z, "cake", bites="0")
                w.set(tx2, 8, z, "white_candle", candles="2", lit="true", waterlogged="false")
            elif z in (20, 23):
                w.place_lantern(tx1, 8, z, hanging=False)
                w.set(tx2, 8, z, "potted_red_tulip" if z == 20 else "potted_fern")
            elif z % 2 == 1:
                w.set(tx1, 8, z, "oak_pressure_plate", powered="false")
                w.set(tx2, 8, z, "oak_pressure_plate", powered="false")
        # Banquet Benches facing INWARD toward the tables!
        for z in (17, 18, 19, 21, 22, 23, 25, 26):
            w.place_chair(tx1 - 1, 7, z, "east", "spruce_stairs")
            w.place_chair(tx2 + 1, 7, z, "west", "spruce_stairs")

    # Heavy Dark Oak Transverse Ceiling Beams at Y=13 + Corbels
    for bz in (15, 19, 23, 27):
        w.fill(21, 13, bz, 52, 13, bz, "dark_oak_log", axis="x")
        w.set(21, 12, bz, "dark_oak_stairs", facing="west", half="top", shape="straight")
        w.set(52, 12, bz, "dark_oak_stairs", facing="east", half="top", shape="straight")
        w.place_wall_banner(21, 11, bz, "east", "red" if bz in (15, 23) else "yellow")
        w.place_wall_banner(52, 11, bz, "west", "red" if bz in (15, 23) else "yellow")

    # 3 Grand Wrought-Iron & Lantern Chandeliers down the center nave
    for cz in (19, 23, 27):
        w.place_chandelier(36, 13, cz, drop=1)

    # Enclosed Dungeon Staircase descending from Great Hall West Alcove (X=21..22, Z=22..27, Y=6 -> Y=1)
    # Stone enclosure wall along X=23 (Z=22..26) & Z=21 (X=21..23)
    w.fill(23, 7, 22, 23, 10, 26, "stone_bricks")
    w.fill(21, 7, 21, 23, 10, 21, "stone_bricks")
    # Clear stair shaft from Y=2..9 so headroom is >= 4 blocks everywhere!
    w.clear(21, 2, 22, 22, 9, 26)
    w.clear(21, 7, 27, 23, 9, 27)  # Open entrance vestibule at Z=27
    # Framed spruce door into dungeon stairwell at (23, 7, 27)
    w.set(23, 9, 27, "chiseled_stone_bricks")
    w.set(23, 7, 28, "stone_bricks")
    w.set(23, 8, 28, "stone_bricks")
    w.set(23, 9, 28, "stone_bricks")
    w.place_door(23, 7, 27, facing="west", hinge="right", door_id="spruce_door")
    # 5 descending stone steps (climbing up goes South -> facing="south")
    for idx, (sz, sy) in enumerate([(26, 5), (25, 4), (24, 3), (23, 2)]):
        for sx in (21, 22):
            w.set(sx, sy, sz, "stone_brick_stairs", facing="south", half="bottom", shape="straight")
            w.fill(sx, 1, sz, sx, sy - 1, sz, "stone_bricks")
    # Landing at Z=22, Y=1 connects directly into Dungeon corridor (Z=19..24)
    w.set(21, 1, 22, "polished_andesite")
    w.set(22, 1, 22, "polished_andesite")
    w.place_wall_torch(22, 8, 26, "west")
    w.place_wall_torch(22, 4, 23, "west")

    # Grand Twin Imperial Stone Staircases (Y=6 -> Y=14) along South Hall (Z=30..31)
    # West flight: X=31 (Y=7) climbing WEST to X=24 (Y=14), landing at X=21..23, Y=14
    for step in range(8):
        sx = 31 - step
        sy = 7 + step
        for sz in (30, 31):
            w.set(sx, sy, sz, "stone_brick_stairs", facing="west", half="bottom", shape="straight")
            # Solid underside support for clean masonry soffit
            if sy > 7:
                w.set(sx, sy - 1, sz, "stone_brick_stairs", facing="east", half="top", shape="straight")
            w.clear(sx, sy + 1, sz, sx, min(19, sy + 5), sz)
    # East flight: exact mirror X=42 (Y=7) climbing EAST to X=49 (Y=14), landing at X=50..52, Y=14
    for step in range(8):
        sx = 42 + step
        sy = 7 + step
        for sz in (30, 31):
            w.set(sx, sy, sz, "stone_brick_stairs", facing="east", half="bottom", shape="straight")
            if sy > 7:
                w.set(sx, sy - 1, sz, "stone_brick_stairs", facing="west", half="top", shape="straight")
            w.clear(sx, sy + 1, sz, sx, min(19, sy + 5), sz)

    # Clear 2nd Floor stairwell cutouts over the climbing spans (X=25..31 & X=42..48, Z=30..31)
    w.clear(25, 14, 30, 31, 19, 31)
    w.clear(42, 14, 30, 48, 19, 31)
    # Protective stone balustrade on 2nd Floor along Z=29 & stair ends
    for bx in list(range(24, 32)) + list(range(42, 50)):
        w.set(bx, 15, 29, "stone_brick_wall")
    w.set(32, 15, 30, "stone_brick_wall")
    w.set(32, 15, 31, "stone_brick_wall")
    w.set(41, 15, 30, "stone_brick_wall")
    w.set(41, 15, 31, "stone_brick_wall")
    w.place_lantern(32, 16, 29, hanging=False)
    w.place_lantern(41, 16, 29, hanging=False)


def build_throne_room(w: CastleWorld):
    # =========================================================================
    # KEEP 2ND FLOOR: ROYAL THRONE ROOM (X=21..52, Z=12..32, Floor Y=14, Ceiling Y=23)
    # =========================================================================
    # Royal Processional Carpet (X=35..38, Z=17..28)
    for z in range(17, 29):
        w.place_carpet(35, 15, z, "yellow")
        w.place_carpet(36, 15, z, "red")
        w.place_carpet(37, 15, z, "red")
        w.place_carpet(38, 15, z, "yellow")

    # Stately Stone Colonnade Pillars flanking the nave (X=28 & X=45, Z=18, 22, 26)
    for px in (28, 45):
        for pz in (18, 22, 26):
            w.set(px, 15, pz, "deepslate_bricks")
            w.fill(px, 16, pz, px, 20, pz, "stone_bricks")
            w.set(px, 21, pz, "chiseled_stone_bricks")
            w.set(px, 22, pz, "deepslate_bricks")
            # Corbel capitals & wall banners facing center aisle
            in_dir = "east" if px == 28 else "west"
            w.place_corbel(px + (1 if px == 28 else -1), 22, pz, OPPOSITE[in_dir], "stone_brick_stairs")
            w.place_wall_banner(px + (1 if px == 28 else -1), 19, pz, in_dir, "red" if pz == 22 else "yellow")
            # Hanging lantern on inner bracket
            w.set(px + (1 if px == 28 else -1), 21, pz, "iron_bars")
            w.place_lantern(px + (1 if px == 28 else -1), 20, pz, hanging=True)
        # Longitudinal stone beam connecting pillar capitals at Y=22
        w.fill(px, 22, 17, px, 22, 27, "deepslate_bricks")

    # Grand Raised Royal Dais at North end (X=31..42, Z=12..16)
    # Step 1 (Y=15): X=31..42, Z=12..16
    w.fill(31, 15, 12, 42, 15, 15, "polished_deepslate")
    for x in range(32, 42):
        w.set(x, 15, 16, "polished_deepslate_stairs", facing="north", half="bottom", shape="straight")
    w.set(31, 15, 16, "chiseled_stone_bricks")
    w.set(42, 15, 16, "chiseled_stone_bricks")
    # Step 2 (Y=16): X=33..40, Z=12..14
    w.fill(33, 16, 12, 40, 16, 13, "polished_deepslate")
    for x in range(34, 40):
        w.set(x, 16, 14, "polished_deepslate_stairs", facing="north", half="bottom", shape="straight")
    w.set(33, 16, 14, "gold_block")
    w.set(40, 16, 14, "gold_block")
    w.place_lantern(33, 17, 14, hanging=False)
    w.place_lantern(40, 17, 14, hanging=False)

    # Royal Twin Thrones facing SOUTH into the room (X=35..38, Z=12..13, Y=17)
    # Crimson velvet carpet on dais
    for x in (35, 36, 37, 38):
        w.place_carpet(x, 17, 13, "red")
    # Backrest & Gilded Canopy behind thrones at Z=12 (below Rose Window which starts at Y=17..22 -> keep canopy framing around window!)
    w.set(34, 17, 12, "deepslate_bricks")
    w.set(34, 18, 12, "deepslate_brick_wall")
    w.set(34, 19, 12, "deepslate_brick_wall")
    w.set(39, 17, 12, "deepslate_bricks")
    w.set(39, 18, 12, "deepslate_brick_wall")
    w.set(39, 19, 12, "deepslate_brick_wall")
    w.set(35, 17, 12, "red_wool")
    w.set(36, 17, 12, "gold_block")
    w.set(37, 17, 12, "gold_block")
    w.set(38, 17, 12, "red_wool")
    # Ornate Thrones at Z=13, Y=17 facing SOUTH (look_dir="south")
    w.place_chair(36, 17, 13, "south", "dark_oak_stairs")
    w.place_chair(37, 17, 13, "south", "dark_oak_stairs")
    w.set(35, 17, 13, "dark_oak_slab", type="bottom", waterlogged="false")
    w.set(38, 17, 13, "dark_oak_slab", type="bottom", waterlogged="false")
    # Flanking potted azaleas, gilded canopy frieze & banners on dais wings
    w.set(31, 16, 16, "potted_azalea_bush")
    w.set(42, 16, 16, "potted_azalea_bush")
    w.place_wall_banner(31, 19, 12, "south", "red")
    w.place_wall_banner(42, 19, 12, "south", "red")
    w.place_wall_banner(33, 20, 12, "south", "yellow")
    w.place_wall_banner(40, 20, 12, "south", "yellow")

    # 2 Grand Chandeliers hanging along Throne Room central nave
    w.place_chandelier(36, 22, 20, drop=1)
    w.place_chandelier(36, 22, 26, drop=1)

    # Side Seating Benches along East Wall (X=51..52, facing West into the Throne Room)
    for bz in (17, 18, 19, 23, 24, 25):
        w.place_chair(52, 15, bz, "west", "dark_oak_stairs")
    w.set(52, 15, 21, "lectern", facing="west", has_book="true", powered="false")

    # Staircase from 2nd Floor (Y=14) to 3rd Floor (Y=23) along West Aisle (X=21..22, Z=16..24)
    # Climbs NORTH: Z=24 (Y=15) -> Z=16 (Y=23), landing at Z=12..15, X=21..23, Y=23
    for step in range(9):
        sz = 24 - step
        sy = 15 + step
        for sx in (21, 22):
            w.set(sx, sy, sz, "stone_brick_stairs", facing="north", half="bottom", shape="straight")
            if sy > 15:
                w.set(sx, sy - 1, sz, "stone_brick_stairs", facing="south", half="top", shape="straight")
            w.clear(sx, sy + 1, sz, sx, min(28, sy + 5), sz)
    # Cut out 3rd floor slab above staircase (X=21..22, Z=17..24)
    w.clear(21, 23, 17, 22, 28, 24)
    # Protective railing on 3F around stairwell (X=23, Z=16..25; Z=25, X=21..23)
    for rz in range(16, 26):
        w.set(23, 24, rz, "spruce_fence")
    w.set(21, 24, 25, "spruce_fence")
    w.set(22, 24, 25, "spruce_fence")
    w.place_lantern(23, 25, 16, hanging=False)


def build_third_floor(w: CastleWorld):
    # =========================================================================
    # KEEP 3RD FLOOR (X=21..52, Z=12..32, Floor Y=23, Ceiling Y=31):
    # - North Corridor: Z=12..15, X=21..52
    # - Central Spine Hallway: X=36..38, Z=16..27
    # - West: GRAND ROYAL LIBRARY (X=21..34, Z=17..32; note X=21..23, Z=17..25 has stair cutout!)
    #   Wait: let's put Library partition at Z=16 (X=24..35) & keep stair rail inside West edge, OR
    #   enclose the stair cleanly at X=23 (Z=16..25) so Library spans X=24..34 (Z=17..25) & X=21..34 (Z=26..32)!
    # - North-East: WAR COUNCIL CHAMBER (X=40..52, Z=17..23)
    # - South-East: ROYAL BEDCHAMBER (X=40..52, Z=25..32)
    # =========================================================================
    # Timber-framed stone partition walls (Y=24..30)
    # North corridor South wall at Z=16 (leaving opening at X=36..38 for Central Spine Hallway)
    w.fill(24, 24, 16, 35, 30, 16, "stone_bricks")
    w.fill(39, 24, 16, 52, 30, 16, "stone_bricks")
    # Stairwell enclosure wall on Library side (X=23, Z=16..25) with framed arch open at North Corridor Z=15
    w.fill(23, 24, 16, 23, 30, 25, "stone_bricks")
    w.fill(21, 24, 25, 23, 30, 25, "stone_bricks")
    # Spine Hallway walls (X=35 & X=39, Z=16..32), open all the way to sunlit South Overlook Window (Z=32)!
    w.fill(35, 24, 16, 35, 30, 32, "stone_bricks")
    w.fill(39, 24, 16, 39, 30, 32, "stone_bricks")
    # Divider between War Council (Z=17..23) and Royal Bedchamber (Z=25..32) at Z=24
    w.fill(39, 24, 24, 52, 30, 24, "stone_bricks")

    # Dark oak horizontal beam accents along partition walls at Y=30
    for x in range(21, 53):
        w.set(x, 30, 16, "dark_oak_log", axis="x") if x not in (36, 37, 38) else None
    w.fill(35, 30, 16, 35, 30, 32, "dark_oak_log", axis="z")
    w.fill(39, 30, 16, 39, 30, 32, "dark_oak_log", axis="z")

    # Framed Hallway Archway at Z=16, X=36..38
    w.clear(36, 24, 16, 38, 27, 16)
    w.set(36, 27, 16, "dark_oak_stairs", facing="west", half="top", shape="straight")
    w.set(38, 27, 16, "dark_oak_stairs", facing="east", half="top", shape="straight")

    # Carpet, lanterns & South Window Overlook Gallery bench in Spine Hallway
    for x in range(24, 42):
        w.place_carpet(x, 24, 14, "red")
    for z in range(15, 31):
        w.place_carpet(37, 24, z, "red")
    w.set(36, 24, 32, "dark_oak_slab", type="top", waterlogged="false")
    w.set(37, 24, 32, "dark_oak_slab", type="top", waterlogged="false")
    w.set(38, 24, 32, "dark_oak_slab", type="top", waterlogged="false")
    w.set(36, 25, 32, "potted_fern")
    w.set(38, 25, 32, "potted_red_tulip")
    w.place_lantern(37, 25, 32, hanging=False)
    w.place_lantern(29, 30, 14, hanging=True)
    w.place_lantern(37, 30, 14, hanging=True)
    w.place_lantern(37, 30, 20, hanging=True)
    w.place_lantern(37, 30, 27, hanging=True)

    # Framed Doors off Central Spine Hallway:
    # 1) Library Double Doors at X=35, Z=20..21
    w.clear(35, 24, 20, 35, 25, 21)
    w.place_double_door(35, 24, 20, 35, 21, facing="west", door_id="spruce_door")
    # 2) War Council Door at X=39, Z=20
    w.clear(39, 24, 20, 39, 25, 20)
    w.place_door(39, 24, 20, facing="east", hinge="left", door_id="dark_oak_door")
    # 3) Royal Bedchamber Door at X=39, Z=26
    w.clear(39, 24, 26, 39, 25, 26)
    w.place_door(39, 24, 26, facing="east", hinge="left", door_id="dark_oak_door")

    # --- GRAND ROYAL LIBRARY (X=24..34 Z=17..24 + X=21..34 Z=26..32) ---
    # Floor-to-ceiling Bookshelf & filled Chiseled Bookshelf Walls
    def set_shelf(sx, sy, sz, face_dir):
        if (sx + sy + sz) % 3 == 0:
            w.set(
                sx, sy, sz, "chiseled_bookshelf",
                facing=face_dir,
                slot_0_occupied="true",
                slot_1_occupied="true" if (sx + sy) % 2 == 0 else "false",
                slot_2_occupied="true",
                slot_3_occupied="true",
                slot_4_occupied="true" if (sy + sz) % 2 == 0 else "false",
                slot_5_occupied="true",
            )
        else:
            w.set(sx, sy, sz, "bookshelf")

    for y in range(24, 29):
        for bx in range(25, 34):
            set_shelf(bx, y, 17, "south")
        for bz in range(18, 25):
            set_shelf(24, y, bz, "east")
        for bz in (18, 23, 24, 25, 27, 28, 30, 31):
            set_shelf(34, y, bz, "west")
        for bx in (22, 23, 24, 25, 30, 31, 32, 33):
            set_shelf(bx, y, 32, "north")
    # Double-sided freestanding Library Stack (X=26..27, Z=27..29, Y=24..27)
    for y in range(24, 28):
        for bz in (27, 28, 29):
            w.set(26, y, bz, "bookshelf")
            w.set(27, y, bz, "bookshelf")
    # Reading Desks with chairs facing desks!
    # Desk 1 (North reading nook: X=28..30, Z=20..21)
    for dx in (28, 29, 30):
        w.set(dx, 24, 20, "oak_slab", type="top", waterlogged="false")
    w.place_lantern(29, 25, 20, hanging=False)
    w.set(28, 25, 20, "white_candle", candles="2", lit="true", waterlogged="false")
    w.place_chair(28, 24, 21, "north", "spruce_stairs")
    w.place_chair(30, 24, 21, "north", "spruce_stairs")
    # Desk 2 (South-East alcove: X=30..31, Z=28..30)
    for dz in (28, 29, 30):
        w.set(31, 24, dz, "oak_slab", type="top", waterlogged="false")
    w.place_lantern(31, 25, 29, hanging=False)
    w.place_chair(30, 24, 28, "east", "spruce_stairs")
    w.place_chair(30, 24, 30, "east", "spruce_stairs")
    # Arcane / Scholarly Centerpiece (X=29, Z=25): Enchanting Table + Lecterns + Rug
    for rx in range(27, 32):
        for rz in range(23, 27):
            w.place_carpet(rx, 24, rz, "blue" if (rx == 29 and rz == 25) else "red")
    w.set(29, 24, 24, "enchanting_table")
    w.set(26, 24, 23, "lectern", facing="east", has_book="true", powered="false")
    w.set(32, 24, 23, "lectern", facing="west", has_book="true", powered="false")
    # Cozy Reading Chair by West Window (X=22, Z=28)
    w.place_chair(22, 24, 28, "east", "dark_oak_stairs")
    w.set(22, 24, 27, "oak_slab", type="top", waterlogged="false")
    w.place_lantern(22, 25, 27, hanging=False)
    # Library hanging chandeliers/lanterns
    w.place_lantern(29, 30, 20, hanging=True)
    w.place_lantern(29, 30, 26, hanging=True)
    w.place_lantern(23, 30, 29, hanging=True)

    # --- WAR COUNCIL & STRATEGY CHAMBER (X=40..52, Z=17..23) ---
    # Large Oak Map Strategy Table (X=44..48, Z=19..21)
    for x in range(44, 49):
        for z in (19, 20, 21):
            w.set(x, 24, z, "dark_oak_planks")
            # Map terrain carpets on top!
            if (x, z) in [(45, 20), (46, 20)]:
                w.set(x, 25, z, "blue_carpet")
            elif (x, z) in [(44, 19), (48, 21)]:
                w.set(x, 25, z, "red_candle", candles="1", lit="true", waterlogged="false")
            elif (x, z) == (46, 19):
                w.set(x, 25, z, "yellow_candle", candles="2", lit="true", waterlogged="false")
            else:
                w.set(x, 25, z, "green_carpet" if (x + z) % 2 == 0 else "brown_carpet")
    # 6 Council Chairs facing INWARD toward the Map Table!
    for cx in (45, 47):
        w.place_chair(cx, 24, 18, "south", "dark_oak_stairs")
        w.place_chair(cx, 24, 22, "north", "dark_oak_stairs")
    w.place_chair(43, 24, 20, "east", "dark_oak_stairs")
    w.place_chair(49, 24, 20, "west", "dark_oak_stairs")
    # Bookshelves, weapon chest, banners along North & East walls
    for bx in (41, 42, 50, 51):
        w.set(bx, 24, 17, "bookshelf")
        w.set(bx, 25, 17, "bookshelf")
    w.set(52, 24, 22, "chest", facing="west", type="single", waterlogged="false")
    w.set(52, 24, 17, "lectern", facing="west", has_book="true", powered="false")
    w.place_wall_banner(46, 27, 17, "south", "red")
    w.place_wall_banner(44, 27, 17, "south", "yellow")
    w.place_wall_banner(48, 27, 17, "south", "yellow")
    w.place_chandelier(46, 30, 20, drop=1)

    # --- ROYAL BEDCHAMBER (X=40..52, Z=25..32) ---
    # Lush Royal Crimson & Gold Carpet
    for rx in range(42, 50):
        for rz in range(26, 31):
            w.place_carpet(rx, 24, rz, "yellow" if rx in (42, 49) or rz in (26, 30) else "red")
    # Grand Four-Poster Crimson Canopy Bed against East wall (X=50..52, Z=27..29, heads at X=52!)
    w.place_bed(51, 24, 28, head_dir="east", color="red")
    w.place_bed(51, 24, 29, head_dir="east", color="red")
    # 4 Poster posts & crimson canopy at Y=27
    for px in (50, 52):
        for pz in (27, 30):
            w.fill(px, 24, pz, px, 27, pz, "dark_oak_fence")
    for cx in (50, 51, 52):
        for cz in (27, 28, 29, 30):
            if cx in (50, 52) or cz in (27, 30):
                w.set(cx, 28, cz, "red_wool")
            else:
                w.set(cx, 28, cz, "yellow_wool")
    # Nightstands with lanterns & flower pots flanking bed
    w.set(51, 24, 27, "dark_oak_slab", type="top", waterlogged="false")
    w.place_lantern(51, 25, 27, hanging=False)
    w.set(51, 24, 30, "dark_oak_slab", type="top", waterlogged="false")
    w.set(51, 25, 30, "potted_red_tulip")
    # Royal Hearth Fireplace on North divider wall (X=44..47, Z=25)
    w.fill(44, 24, 25, 47, 27, 25, "stone_bricks")
    w.clear(45, 24, 25, 46, 25, 25)
    w.set(45, 24, 25, "campfire", facing="south", lit="true", signal_fire="false", waterlogged="false")
    w.set(46, 24, 25, "campfire", facing="south", lit="true", signal_fire="false", waterlogged="false")
    w.set(45, 26, 25, "deepslate_brick_stairs", facing="north", half="top", shape="straight")
    w.set(46, 26, 25, "deepslate_brick_stairs", facing="north", half="top", shape="straight")
    w.place_lantern(44, 28, 25, hanging=False)
    w.place_lantern(47, 28, 25, hanging=False)
    # Wardrobe & Dressing Table along West & South walls
    w.set(40, 24, 30, "barrel", facing="east", open="false")
    w.set(40, 25, 30, "barrel", facing="east", open="false")
    w.set(40, 24, 31, "chest", facing="east", type="single", waterlogged="false")
    w.set(42, 24, 32, "dark_oak_slab", type="top", waterlogged="false")
    w.set(43, 24, 32, "dark_oak_slab", type="top", waterlogged="false")
    w.set(42, 25, 32, "potted_oxeye_daisy")
    w.set(43, 25, 32, "white_candle", candles="2", lit="true", waterlogged="false")
    w.place_chair(43, 24, 31, "south", "dark_oak_stairs")
    w.place_lantern(46, 30, 29, hanging=True)

    # --- STAIRCASE FROM 3RD FLOOR (Y=23) TO KEEP ROOF BATTLEMENTS (Y=31) ---
    # Along North Corridor East end: Z=12..13, climbing EAST from X=43 (Y=24) to X=50 (Y=31)
    for step in range(8):
        sx = 43 + step
        sy = 24 + step
        for sz in (12, 13):
            w.set(sx, sy, sz, "stone_brick_stairs", facing="east", half="bottom", shape="straight")
            if sy > 24:
                w.set(sx, sy - 1, sz, "stone_brick_stairs", facing="west", half="top", shape="straight")
            w.clear(sx, sy + 1, sz, sx, min(35, sy + 4), sz)
    # Cut out roof slab at Y=31 above climbing steps X=44..49, Z=12..13
    w.clear(44, 31, 12, 49, 34, 13)
    # Protective Roof Stairhouse (X=43..52, Z=11..14, Y=32..35) with framed door opening South at X=51, Z=14!
    w.fill(43, 32, 11, 52, 35, 14, w.stone_masonry)
    w.clear(44, 32, 12, 51, 34, 13)
    w.fill(43, 35, 11, 52, 35, 14, "deepslate_tile_slab", type="bottom", waterlogged="false")
    # Doorway opening South onto Keep Roof Battlement Walk (X=51, Z=14, Y=32..33)
    w.clear(51, 32, 14, 51, 33, 14)
    w.set(51, 31, 14, "polished_andesite")
    w.place_door(51, 32, 14, facing="south", hinge="left", door_id="spruce_door")
    w.place_lantern(49, 34, 13, hanging=True)
