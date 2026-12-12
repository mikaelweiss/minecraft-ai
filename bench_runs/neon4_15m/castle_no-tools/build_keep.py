import math
from world import CastleWorld

ROYAL_BANNER_NBT = '{patterns:[{pattern:"minecraft:border",color:"yellow"},{pattern:"minecraft:rhombus",color:"yellow"}]}'
BLUE_BANNER_NBT = '{patterns:[{pattern:"minecraft:border",color:"white"},{pattern:"minecraft:cross",color:"yellow"}]}'


def _place_chandelier(w: CastleWorld, cx: int, top_y: int, cz: int, drop: int = 2):
    """Hang an ornate iron-bar & dark-oak lantern chandelier from ceiling block at top_y+1."""
    for dy in range(drop):
        w.set(cx, top_y - dy, cz, "iron_bars")
    hub_y = top_y - drop
    w.set(cx, hub_y, cz, "dark_oak_fence")
    for dx, dz in ((1, 0), (-1, 0), (0, 1), (0, -1)):
        w.set(cx + dx, hub_y, cz + dz, "dark_oak_fence")
        w.place_lantern(cx + dx, hub_y - 1, cz + dz, hanging=True)
    w.place_lantern(cx, hub_y - 1, cz, hanging=True)


def _carve_arch_doorway_z(w: CastleWorld, x1: int, x2: int, y_floor: int, z1: int, z2: int, height: int = 3):
    """Carve an arched doorway through a Z-spanning wall (east-west wall)."""
    w.clear(x1, y_floor + 1, z1, x2, y_floor + height, z2)
    if x2 - x1 >= 2 and height >= 3:
        for z in range(z1, z2 + 1):
            w.set(x1, y_floor + height, z, "stone_brick_stairs[facing=west,half=top]")
            w.set(x2, y_floor + height, z, "stone_brick_stairs[facing=east,half=top]")


def _carve_arch_doorway_x(w: CastleWorld, x1: int, x2: int, y_floor: int, z1: int, z2: int, height: int = 3):
    """Carve an arched doorway through an X-spanning wall (north-south wall)."""
    w.clear(x1, y_floor + 1, z1, x2, y_floor + height, z2)
    if z2 - z1 >= 2 and height >= 3:
        for x in range(x1, x2 + 1):
            w.set(x, y_floor + height, z1, "stone_brick_stairs[facing=north,half=top]")
            w.set(x, y_floor + height, z2, "stone_brick_stairs[facing=south,half=top]")


def build_keep_shell_and_roof(w: CastleWorld):
    """
    Grand Keep Exterior Shell: x=21..59 (39w), z=18..44 (27d), y=0..42
    Exterior walls are 2 blocks thick (x=21..22, x=58..59, z=18..19, z=43..44).
    Interior volume: x=23..57, z=20..42.
    Floors:
      - Dungeon: floor y=0, ceiling y=6
      - Ground Floor (Level 1): floor y=6, ceiling y=14
      - State Floor (Level 2): floor y=14, ceiling y=22
      - Royal Wing (Level 3): floor y=22, ceiling y=29
      - Roof Terrace: y=29, battlements y=30..32, 4 corner turrets y=29..38, central belfry/spire y=29..42
    """
    # 1. Solid outer masonry shell y=0..29
    w.fill(21, 0, 18, 59, 6, 44, "deepslate_bricks")
    w.fill_masonry(21, 7, 18, 59, 29, 44)

    # Carve main interior air volume for Floors 1, 2, 3 (Dungeon carved separately)
    w.clear(23, 7, 20, 57, 13, 42)
    w.clear(23, 15, 20, 57, 21, 42)
    w.clear(23, 23, 20, 57, 28, 42)

    # Structural floor slabs at y=6, y=14, y=22, y=29
    w.fill(23, 6, 20, 57, 6, 42, "stone_bricks")
    w.fill(23, 14, 20, 57, 14, 42, "spruce_planks")
    w.fill(23, 22, 20, 57, 22, 42, "spruce_planks")
    w.fill(21, 29, 18, 59, 29, 44, "polished_andesite")

    # Deepslate architectural stringcourses around Keep exterior
    for sy in (6, 14, 22, 28):
        w.fill(21, sy, 18, 59, sy, 18, "deepslate_bricks")
        w.fill(21, sy, 44, 59, sy, 44, "deepslate_bricks")
        w.fill(21, sy, 18, 21, sy, 44, "deepslate_bricks")
        w.fill(59, sy, 18, 59, sy, 44, "deepslate_bricks")

    # Stepped Exterior Buttresses along South (z=45), North (z=17), West (x=20), East (x=60)
    for bx in (21, 27, 33, 47, 53, 59):
        # South buttresses
        w.fill(bx, 5, 45, bx, 27, 45, "stone_bricks")
        w.fill(bx, 5, 45, bx, 8, 45, "deepslate_bricks")
        w.set(bx, 28, 45, "deepslate_brick_stairs[facing=north,half=bottom]")
        # North buttresses
        w.fill(bx, 5, 17, bx, 27, 17, "stone_bricks")
        w.fill(bx, 5, 17, bx, 8, 17, "deepslate_bricks")
        w.set(bx, 28, 17, "deepslate_brick_stairs[facing=south,half=bottom]")
    for bz in (18, 25, 32, 38, 44):
        # West buttresses (avoid skybridge at z=21..23)
        w.fill(20, 5, bz, 20, 27, bz, "stone_bricks")
        w.fill(20, 5, bz, 20, 8, bz, "deepslate_bricks")
        w.set(20, 28, bz, "deepslate_brick_stairs[facing=east,half=bottom]")
        # East buttresses
        w.fill(60, 5, bz, 60, 27, bz, "stone_bricks")
        w.fill(60, 5, bz, 60, 8, bz, "deepslate_bricks")
        w.set(60, 28, bz, "deepslate_brick_stairs[facing=west,half=bottom]")

    # Grand South Portal Staircase & Vaulted Archway (x=37..43, z=43..46)
    w.fill(36, 5, 45, 44, 5, 46, "stone_bricks")
    w.fill(37, 6, 45, 43, 6, 45, "stone_brick_stairs[facing=north,half=bottom]")
    # Portal flanking pillars & lanterns
    for px in (36, 44):
        w.fill(px, 6, 45, px, 13, 45, "deepslate_bricks")
        w.set(px, 9, 46, "stone_brick_wall")
        w.set(px, 10, 46, "lantern[hanging=false]")
    # Carve Grand Portal Entry into Great Hall (x=38..42, y=7..11, z=43..44) with double dark oak doors at x=39..40, z=43!
    w.fill(38, 6, 43, 42, 6, 44, "polished_andesite")
    w.clear(38, 7, 43, 42, 11, 44)
    # Recessed stone portal frame around double doors (x=38 & x=41..42 at z=43? Better: doors at x=39..40, z=43, stone piers at 38 & 41..42!)
    w.fill(38, 7, 43, 38, 10, 43, "chiseled_stone_bricks")
    w.fill(41, 7, 43, 41, 10, 43, "chiseled_stone_bricks")
    w.fill(42, 7, 43, 42, 10, 43, "stone_bricks")
    w.fill(38, 9, 43, 41, 10, 43, "stone_bricks")
    w.set(39, 9, 43, "red_stained_glass_pane")
    w.set(40, 9, 43, "yellow_stained_glass_pane")
    # Arch top at z=44
    w.set(38, 10, 44, "stone_brick_stairs[facing=west,half=top]")
    w.set(42, 10, 44, "stone_brick_stairs[facing=east,half=top]")
    w.fill(38, 11, 44, 42, 11, 44, "deepslate_bricks")
    w.set(40, 11, 44, "chiseled_stone_bricks")
    # Functional Dark Oak Double Doors at x=39..40, y=7..8, z=43!
    w.place_double_door(39, 7, 43, "dark_oak_door", "north")
    # Royal Banners flanking South Keep Facade
    for bx in (35, 45):
        w.place_wall_banner(bx, 12, 45, "red", "south", ROYAL_BANNER_NBT)
        w.place_wall_banner(bx, 20, 45, "red", "south", ROYAL_BANNER_NBT)
    # Central Crest Banner anchored cleanly to solid deepslate stringcourse at (40, 28, 44)!
    w.place_wall_banner(40, 28, 45, "red", "south", ROYAL_BANNER_NBT)

    # Tall Gothic Lancet & Stained-Glass Windows on all 4 facades
    # South Facade (z=43..44):
    # Level 1 side windows (Kitchen x=24..25,29..30; Armory x=50..51,55..56)
    for wx in (24, 30, 50, 56):
        for y in (8, 9, 10, 11):
            w.set(wx, y, 43, "light_gray_stained_glass_pane")
            w.set(wx, y, 44, "air")
        w.set(wx, 11, 44, "stone_brick_stairs[facing=north,half=top]")
    # Level 2 Grand Throne Room Rose/Stained-Glass Window (x=37..43, y=16..20, z=43..44)
    for wx in range(37, 44):
        for y in range(16, 21):
            if (wx in (37, 43) and y in (16, 20)):
                continue
            color = "yellow_stained_glass_pane" if (wx == 40 or y == 18) else (
                "red_stained_glass_pane" if (wx + y) % 2 == 0 else "blue_stained_glass_pane"
            )
            w.set(wx, y, 43, color)
            w.set(wx, y, 44, "air")
    # Level 2 Side windows (Library & Treasury)
    for wx in (25, 29, 51, 55):
        for y in (16, 17, 18, 19):
            w.set(wx, y, 43, "yellow_stained_glass_pane" if y == 19 else "light_gray_stained_glass_pane")
            w.set(wx, y, 44, "air")
    # Level 3 Chapel Stained Glass (x=38..42, y=24..27) + Bedchamber/Apothecary windows
    for wx in range(38, 43):
        for y in (24, 25, 26, 27):
            if wx in (38, 42) and y == 27:
                continue
            c = "blue_stained_glass_pane" if wx in (38, 42) else ("yellow_stained_glass_pane" if wx == 40 else "red_stained_glass_pane")
            w.set(wx, y, 43, c)
            w.set(wx, y, 44, "air")
    for wx in (25, 30, 50, 55):
        for y in (24, 25, 26):
            w.set(wx, y, 43, "light_gray_stained_glass_pane")
            w.set(wx, y, 44, "air")

    # West & East Facade Windows (x=21..22 and x=58..59)
    for wz in (28, 35, 40):
        for y_base in (8, 16, 24):
            h = 3 if y_base == 24 else 4
            for dy in range(h):
                w.set(22, y_base + dy, wz, "light_gray_stained_glass_pane")
                w.set(21, y_base + dy, wz, "air")
                w.set(58, y_base + dy, wz, "light_gray_stained_glass_pane")
                w.set(59, y_base + dy, wz, "air")

    # North Facade Windows (z=18..19)
    for wx in (26, 34, 46, 54):
        for y_base in (16, 24):
            for dy in range(3):
                w.set(wx, y_base + dy, 19, "light_gray_stained_glass_pane")
                w.set(wx, y_base + dy, 18, "air")

    # Keep Side Service Doors (Ground Floor to West & East Courtyards, and North Postern Door)
    # West Courtyard service door (Kitchen -> West lane at x=21..22, z=38)
    w.fill(20, 6, 38, 22, 6, 38, "stone_brick_stairs[facing=east,half=bottom]")
    w.fill(21, 6, 38, 22, 6, 38, "stone_bricks")
    w.clear(21, 7, 38, 22, 9, 38)
    w.place_door(22, 7, 38, "spruce_door", "east", "left")
    # East Courtyard service door (Armory -> East lane at x=58..59, z=38)
    w.set(60, 6, 38, "stone_brick_stairs[facing=west,half=bottom]")
    w.fill(58, 6, 38, 59, 6, 38, "stone_bricks")
    w.clear(58, 7, 38, 59, 9, 38)
    w.place_door(58, 7, 38, "spruce_door", "west", "right")
    # North Postern Courtyard Door (North Corridor -> North lane at x=40, z=18..19) -> wait: dungeon stair is at x=38..43, z=20..21!
    # Put North Postern Door cleanly at x=34, z=18..19 (opens right into North Corridor between West Stair and Dungeon Stair!)
    w.set(34, 6, 17, "stone_brick_stairs[facing=south,half=bottom]")
    w.fill(34, 6, 18, 34, 6, 19, "stone_bricks")
    w.clear(34, 7, 18, 34, 9, 19)
    w.place_door(34, 7, 19, "spruce_door", "south", "left")

    # Twin Skybridge Doorways on Floor 2 (x=21..22 and x=58..59, z=21..22, y=15..17) connecting directly to West & East Skybridges!
    w.fill(21, 14, 21, 22, 14, 22, "polished_andesite")
    w.clear(21, 15, 21, 22, 17, 22)
    w.place_double_door(22, 15, 21, "spruce_door", "east")
    w.fill(58, 14, 21, 59, 14, 22, "polished_andesite")
    w.clear(58, 15, 21, 59, 17, 22)
    w.place_double_door(58, 15, 21, "spruce_door", "west")

    # KEEP ROOF BATTLEMENTS (y=29..32), 4 CORNER TURRETS (y=29..38), & CENTRAL BELFRY/DONJON SPIRE (y=29..42)!
    # Outer crenellations around Keep roof perimeter (x=21..59, z=18..44)
    for x in range(21, 60):
        for z in (18, 44):
            w.set(x, 30, z, "stone_bricks")
            if x % 2 == 0:
                w.set(x, 31, z, "stone_bricks")
                w.set(x, 32, z, "deepslate_brick_slab[type=bottom]")
            else:
                w.set(x, 31, z, "stone_brick_slab[type=bottom]")
    for z in range(19, 44):
        for x in (21, 59):
            w.set(x, 30, z, "stone_bricks")
            if z % 2 == 0:
                w.set(x, 31, z, "stone_bricks")
                w.set(x, 32, z, "deepslate_brick_slab[type=bottom]")
            else:
                w.set(x, 31, z, "stone_brick_slab[type=bottom]")

    # 4 Keep Corner Turrets centered at (22, 19), (58, 19), (22, 43), (58, 43)
    for tcx, tcz in ((22, 19), (58, 19), (22, 43), (58, 43)):
        for y in range(29, 34):
            for dx in range(-2, 3):
                for dz in range(-2, 3):
                    if abs(dx) == 2 and abs(dz) == 2:
                        continue
                    if abs(dx) == 2 or abs(dz) == 2:
                        w.set(tcx + dx, y, tcz + dz, "deepslate_bricks" if y == 33 else "stone_bricks")
                    else:
                        w.set(tcx + dx, y, tcz + dz, "air" if y > 29 else "polished_andesite")
        # Conical deepslate-tile spire on each Keep turret (y=34..38)
        for step, r in enumerate((2.6, 2.0, 1.5, 1.0, 0.5)):
            y = 34 + step
            for dx in range(-3, 4):
                for dz in range(-3, 4):
                    if math.hypot(dx, dz) <= r:
                        w.set(tcx + dx, y, tcz + dz, "deepslate_tiles")
        w.set(tcx, 39, tcz, "iron_bars")
        w.set(tcx, 40, tcz, "lantern[hanging=false]")

    # Central Donjon Belfry & Tall Royal Spire over Keep Center (x=36..44, z=27..35, y=29..42)
    w.fill(36, 29, 27, 44, 30, 35, "stone_bricks")
    # Belfry corner pillars (y=30..35) with open arched windows on all 4 sides
    for px in (36, 37, 43, 44):
        for pz in (27, 28, 34, 35):
            if (px in (36, 44) and pz in (27, 35)) or (px in (36, 44) and pz in (28, 34)) or (px in (37, 43) and pz in (27, 35)):
                w.fill(px, 30, pz, px, 35, pz, "stone_bricks")
    w.fill(36, 35, 27, 44, 35, 35, "deepslate_bricks")
    # Hanging Royal Bell inside Belfry
    w.fill(38, 34, 31, 42, 34, 31, "stripped_dark_oak_log[axis=x]")
    w.set(40, 33, 31, "bell[attachment=ceiling,facing=south]")
    w.place_lantern(38, 34, 29, hanging=True)
    w.place_lantern(42, 34, 29, hanging=True)
    w.place_lantern(38, 34, 33, hanging=True)
    w.place_lantern(42, 34, 33, hanging=True)
    # Steep Stepped Pyramid Deepslate Tile Spire (y=36..41) + Golden Finial (y=42)
    for step in range(5):
        y = 36 + step
        w.fill(36 + step, y, 27 + step, 44 - step, y, 35 - step, "deepslate_tiles")
    w.set(40, 41, 31, "gold_block")
    w.set(40, 42, 31, "iron_bars")
    w.set(41, 42, 31, "red_wool")
    w.set(42, 42, 31, "yellow_wool")

    # Lanterns along Keep Roof Terrace
    for lx in (28, 34, 46, 52):
        w.set(lx, 31, 18, "lantern[hanging=false]")
        w.set(lx, 31, 44, "lantern[hanging=false]")

    # Sculpted Stepped Royal Gable Crest rising over Keep South Entrance Facade (x=35..45, z=44, y=30..35)
    for step, span in enumerate((5, 4, 3, 2, 1)):
        y = 30 + step
        w.fill(40 - span, y, 44, 40 + span, y, 44, "stone_bricks")
        w.set(40 - span, y, 44, "deepslate_bricks")
        w.set(40 + span, y, 44, "deepslate_bricks")
    w.set(40, 32, 44, "gold_block")
    w.set(40, 33, 44, "chiseled_stone_bricks")
    w.set(40, 35, 44, "gold_block")
    w.set(40, 36, 44, "lantern[hanging=false]")
    w.place_wall_banner(40, 32, 45, "red", "south", ROYAL_BANNER_NBT)


def build_dungeon(w: CastleWorld):
    """
    Floor 0: Underground Dungeon & Cells beneath Keep (x=24..56, z=20..41, floor y=0, ceiling y=6).
    - Central vaulted stone corridor: x=37..43, z=20..41
    - Dungeon Staircase up to Floor 1: x=38..43, z=20..21 (ascending east from y=1 to y=6!)
    - 6 Prison Cells: 3 West (x=24..36) & 3 East (x=44..56), z bands: 24..29, 30..35, 36..41
    - Jailer's Office / Guard Station at North-West Dungeon alcove (x=24..35, z=20..23)
    """
    # Hollow out Dungeon volume (y=1..5)
    w.fill(24, 0, 20, 56, 0, 41, "cobbled_deepslate")
    w.clear(24, 1, 20, 56, 5, 41)
    # Solid dungeon walls enclosing perimeter
    w.fill(23, 0, 19, 57, 5, 19, "deepslate_bricks")
    w.fill(23, 0, 42, 57, 5, 42, "deepslate_bricks")
    w.fill(23, 0, 19, 23, 5, 42, "deepslate_bricks")
    w.fill(57, 0, 19, 57, 5, 42, "deepslate_bricks")

    # Central Corridor stone paving & vaulted ceiling ribs
    w.fill(38, 0, 20, 42, 0, 41, "deepslate_bricks")
    for rz in (24, 29, 35, 40):
        w.fill(37, 5, rz, 43, 5, rz, "deepslate_bricks")
        w.set(37, 4, rz, "deepslate_brick_stairs[facing=west,half=top]")
        w.set(43, 4, rz, "deepslate_brick_stairs[facing=east,half=top]")

    # Hanging soul lanterns along dungeon corridor
    for lz in (26, 32, 38):
        w.place_lantern(40, 5, lz, hanging=True, soul=True)

    # Cell Partition Walls (z=23, 29, 35, 41) and Iron Bar Front Walls (x=36 and x=44)
    for wz in (23, 29, 35):
        w.fill(24, 1, wz, 36, 5, wz, "deepslate_bricks")
        w.fill(44, 1, wz, 56, 5, wz, "deepslate_bricks")
    # Also wall off North-East storage room (x=44..56, z=20..22)
    w.fill(44, 1, 20, 44, 5, 22, "deepslate_bricks")
    w.clear(44, 1, 21, 44, 2, 21)
    w.place_door(44, 1, 21, "spruce_door", "east", "left")
    # Jailer's Storage / Armory Vault (NE Dungeon x=45..56, z=20..22)
    for bx in (47, 49, 51, 53):
        w.set(bx, 1, 20, "barrel[facing=up]")
    w.set(55, 1, 21, "chest[facing=west,type=single]")
    w.place_lantern(50, 5, 21, hanging=True)

    # Jailer's Desk & Watch Station (NW Dungeon x=24..35, z=20..22)
    w.fill(36, 1, 20, 36, 5, 22, "deepslate_bricks")
    w.clear(36, 1, 21, 36, 3, 21)
    w.set(28, 1, 21, "spruce_stairs[facing=south,half=top]")
    w.set(29, 1, 21, "spruce_slab[type=top]")
    w.set(30, 1, 21, "spruce_stairs[facing=north,half=top]")
    w.set(29, 2, 21, "lantern[hanging=false]")
    w.set(29, 1, 20, "spruce_stairs[facing=north,half=bottom]")
    w.set(25, 1, 20, "lectern[facing=east]")
    w.set(25, 1, 22, "chest[facing=east,type=single]")
    w.set(26, 1, 22, "barrel[facing=up]")
    w.add_armor_stand(33.5, 1.0, 21.5, -90.0, "chainmail", "iron_sword")

    # 6 Iron-Barred Prison Cells (3 West: x=24..35, 3 East: x=45..56)
    cell_z_ranges = [(24, 28), (30, 34), (36, 40)]
    for idx, (z1, z2) in enumerate(cell_z_ranges):
        door_z = z1 + 2
        # West Cell front wall (x=36)
        w.fill(36, 1, z1, 36, 5, z2, "iron_bars")
        w.fill(36, 4, z1, 36, 5, z2, "deepslate_bricks")
        w.fill(36, 1, z1, 36, 3, z1, "deepslate_bricks")
        w.fill(36, 1, z2, 36, 3, z2, "deepslate_bricks")
        w.clear(36, 1, door_z, 36, 2, door_z)
        w.place_door(36, 1, door_z, "iron_door", "west", "left")
        w.set(37, 2, z1, "lever[face=wall,facing=east,powered=false]")
        # Furnish West Cell
        w.set(25, 1, z1 + 1, "hay_block[axis=x]")
        w.set(26, 1, z1 + 1, "hay_block[axis=x]")
        w.set(25, 1, z2, "cauldron")
        w.set(24, 5, z1, "cobweb")
        if idx == 1:
            w.set(28, 1, z2, "barrel[facing=up]")
        w.place_wall_torch(24, 3, door_z, "east", soul=True)

        # East Cell front wall (x=44)
        w.fill(44, 1, z1, 44, 5, z2, "iron_bars")
        w.fill(44, 4, z1, 44, 5, z2, "deepslate_bricks")
        w.fill(44, 1, z1, 44, 3, z1, "deepslate_bricks")
        w.fill(44, 1, z2, 44, 3, z2, "deepslate_bricks")
        w.clear(44, 1, door_z, 44, 2, door_z)
        w.place_door(44, 1, door_z, "iron_door", "east", "right")
        w.set(43, 2, z1, "lever[face=wall,facing=west,powered=false]")
        # Furnish East Cell
        w.set(55, 1, z1 + 1, "hay_block[axis=x]")
        w.set(54, 1, z1 + 1, "hay_block[axis=x]")
        w.set(55, 1, z2, "cauldron")
        w.set(56, 5, z2, "cobweb")
        if idx == 0:
            w.set(52, 1, z2, "bone_block[axis=y]")
        w.place_wall_torch(56, 3, door_z, "west", soul=True)

    # Dungeon Staircase up to Floor 1: x=38..43, z=20..21 (6 steps ascending East from y=1 to y=6)
    for i in range(6):
        sx = 38 + i
        sy = 1 + i
        for sz in (20, 21):
            if sy > 1:
                w.fill(sx, 1, sz, sx, sy - 1, sz, "deepslate_bricks")
            w.set(sx, sy, sz, "stone_brick_stairs[facing=east,half=bottom]")
            # Clear full headroom up through Floor 1 slab (y=6)!
            w.clear(sx, sy + 1, sz, sx, 9, sz)
    # Stone safety wall along south edge of stairwell on Floor 1 (z=22, x=38..43, y=7)
    w.fill(38, 7, 22, 43, 7, 22, "stone_brick_wall")
    w.set(38, 7, 22, "stone_bricks")
    w.set(38, 8, 22, "lantern[hanging=false]")
    w.set(43, 7, 22, "stone_bricks")
    w.set(43, 8, 22, "lantern[hanging=false]")


def build_floor1_rooms(w: CastleWorld):
    """
    Floor 1: Ground Floor (y=6 floor, y=7..13 interior, y=14 ceiling)
    - North Grand Staircase Hall: x=23..57, z=20..24
    - Great Hall (Center): x=33..47, z=25..42
    - West Wing: Kitchen (x=23..31, z=32..42) & Pantry (x=23..31, z=26..31)
    - East Wing: Armory (x=49..57, z=34..42) & Guard Barracks (x=49..57, z=26..33)
    """
    # Interior partition walls on Floor 1 (y=7..13)
    # North Corridor divider wall at z=25 (separating Corridor from Great Hall, Pantry, Barracks)
    w.fill(23, 7, 25, 57, 13, 25, "stone_bricks")
    # Great Hall West wall (x=32, z=25..42) & East wall (x=48, z=25..42)
    w.fill(32, 7, 25, 32, 13, 42, "stone_bricks")
    w.fill(48, 7, 25, 48, 13, 42, "stone_bricks")
    # Kitchen / Pantry divider (z=32, x=23..31)
    w.fill(23, 7, 32, 31, 13, 32, "stone_bricks")
    # Armory / Barracks divider (z=33, x=49..57)
    w.fill(49, 7, 33, 57, 13, 33, "stone_bricks")

    # Carve Walkable Arched Doorways connecting ALL Floor 1 rooms!
    # Corridor <-> Great Hall (x=38..42, z=25) -> grand open arch
    _carve_arch_doorway_z(w, 38, 42, 6, 25, 25, height=4)
    # Corridor <-> Pantry (x=27..28, z=25)
    _carve_arch_doorway_z(w, 27, 28, 6, 25, 25, height=3)
    w.place_double_door(27, 7, 25, "spruce_door", "south")
    # Pantry <-> Kitchen (x=27..28, z=32)
    _carve_arch_doorway_z(w, 27, 28, 6, 32, 32, height=3)
    # Kitchen <-> Great Hall serving arch (x=32, z=35..36)
    _carve_arch_doorway_x(w, 32, 32, 6, 35, 36, height=3)
    w.place_double_door(32, 7, 35, "spruce_door", "east")
    # Corridor <-> Guard Barracks (x=53..54, z=25)
    _carve_arch_doorway_z(w, 53, 54, 6, 25, 25, height=3)
    w.place_double_door(53, 7, 25, "spruce_door", "south")
    # Barracks <-> Armory (x=53..54, z=33)
    _carve_arch_doorway_z(w, 53, 54, 6, 33, 33, height=3)
    # Armory <-> Great Hall (x=48, z=36..37)
    _carve_arch_doorway_x(w, 48, 48, 6, 36, 37, height=3)
    w.place_double_door(48, 7, 36, "spruce_door", "west")

    # ---- NORTH STAIRCASE HALL & TWIN GRAND STAIRCASES (Floor 1 -> Floor 2) ----
    w.fill(23, 6, 20, 37, 6, 24, "polished_andesite")
    w.fill(44, 6, 20, 57, 6, 24, "polished_andesite")
    w.fill(38, 6, 22, 43, 6, 24, "polished_andesite")
    # West Grand Staircase: x=31 (y=7) -> x=24 (y=14), width z=20..22, facing=west
    for i in range(8):
        sx = 31 - i
        sy = 7 + i
        for sz in (20, 21, 22):
            if sy > 7:
                w.fill(sx, 7, sz, sx, sy - 1, sz, "stone_bricks")
            w.set(sx, sy, sz, "spruce_stairs[facing=west,half=bottom]")
            # Cut Floor 2 slab cleanly above steps
            if sy < 14:
                w.clear(sx, sy + 1, sz, sx, 16, sz)
            else:
                w.clear(sx, 15, sz, sx, 17, sz)
    # East Grand Staircase: x=49 (y=7) -> x=56 (y=14), width z=20..22, facing=east
    for i in range(8):
        sx = 49 + i
        sy = 7 + i
        for sz in (20, 21, 22):
            if sy > 7:
                w.fill(sx, 7, sz, sx, sy - 1, sz, "stone_bricks")
            w.set(sx, sy, sz, "spruce_stairs[facing=east,half=bottom]")
            if sy < 14:
                w.clear(sx, sy + 1, sz, sx, 16, sz)
            else:
                w.clear(sx, 15, sz, sx, 17, sz)
    # Corridor lighting
    w.place_lantern(35, 13, 23, hanging=True)
    w.place_lantern(45, 13, 23, hanging=True)

    # ---- GREAT HALL (x=33..47, z=26..42) ----
    # Checkered stone brick & polished andesite floor
    for x in range(33, 48):
        for z in range(26, 43):
            w.set(x, 6, z, "polished_andesite" if (x + z) % 2 == 0 else "stone_bricks")
    # Crimson & Gold Royal Carpet Runner down the center (x=39..41, z=28..42)
    for z in range(28, 43):
        w.set(40, 7, z, "yellow_carpet" if z % 3 == 0 else "red_carpet")
        w.set(39, 7, z, "red_carpet")
        w.set(41, 7, z, "red_carpet")

    # Dark Oak Ceiling Timber Beams & Stone Pilasters along Great Hall walls
    for z in (28, 32, 36, 40):
        w.fill(33, 13, z, 47, 13, z, "stripped_dark_oak_log[axis=x]")
        w.fill(33, 7, z, 33, 12, z, "deepslate_bricks")
        w.fill(47, 7, z, 47, 12, z, "deepslate_bricks")
        w.set(34, 12, z, "dark_oak_stairs[facing=west,half=top]")
        w.set(46, 12, z, "dark_oak_stairs[facing=east,half=top]")
        # Royal banners hanging between pilasters
        if z in (28, 36):
            w.place_wall_banner(34, 10, z, "red", "east", ROYAL_BANNER_NBT)
            w.place_wall_banner(46, 10, z, "red", "west", ROYAL_BANNER_NBT)

    # Two Long Medieval Banquet Tables (West: x=35..36, z=30..39; East: x=44..45, z=30..39)
    for tx, chair_x, chair_facing in ((35, 37, "west"), (45, 43, "east")):
        for z in range(30, 40):
            # Table legs at ends & middle, spruce top slabs across
            if z in (30, 35, 39):
                w.set(tx, 7, z, "dark_oak_fence")
                w.set(tx + (1 if tx == 35 else -1), 7, z, "dark_oak_fence")
            else:
                w.set(tx, 7, z, "spruce_slab[type=top]")
                w.set(tx + (1 if tx == 35 else -1), 7, z, "spruce_slab[type=top]")
            # Chairs facing the table
            if z in (31, 33, 36, 38):
                w.set(chair_x, 7, z, f"dark_oak_stairs[facing={chair_facing},half=bottom]")
        # Tabletop feast settings (candles, cakes, goblets/flower pots, gold/iron platters)
        inner_tx = tx + (1 if tx == 35 else -1)
        w.set(tx, 8, 31, "candle[candles=3,lit=true]")
        w.set(tx, 8, 34, "cake")
        w.set(tx, 8, 37, "flower_pot")
        w.set(tx, 8, 39, "candle[candles=2,lit=true]")
        for pz in (31, 33, 36, 38):
            w.set(inner_tx, 8, pz, "light_weighted_pressure_plate" if pz % 2 == 1 else "heavy_weighted_pressure_plate")

    # Decorative Timber Minstrel's Overhang above Great Hall South Portal (x=37..43, z=42, y=11..12)
    w.fill(37, 11, 42, 43, 11, 42, "spruce_planks")
    w.fill(37, 12, 42, 43, 12, 42, "dark_oak_fence")
    w.set(40, 12, 42, "lectern[facing=north]")

    # High Lord's Feast Table along North Alcove (z=26..27, flanking the central arch at x=34..37 and x=43..46)
    for bx in (34, 35, 36, 44, 45, 46):
        w.set(bx, 7, 26, "dark_oak_stairs[facing=north,half=top]" if bx in (35, 45) else "dark_oak_fence")
        w.set(bx, 8, 26, "candle[candles=3,lit=true]" if bx in (35, 45) else "flower_pot")

    # Roaring Stone Great Hearths recessed on West (x=33, z=29..31) & East (x=47, z=29..31) -> put on South corners x=34..36, z=42 & x=44..46, z=42 so they don't collide with pilasters!
    for hx in (35, 45):
        w.fill(hx - 1, 7, 42, hx + 1, 10, 42, "deepslate_bricks")
        w.set(hx, 7, 42, "campfire[lit=true]")
        w.set(hx, 8, 42, "air")
        w.set(hx, 9, 42, "iron_bars")
        w.set(hx - 1, 10, 42, "stone_brick_stairs[facing=west,half=bottom]")
        w.set(hx + 1, 10, 42, "stone_brick_stairs[facing=east,half=bottom]")
        w.set(hx, 10, 42, "chiseled_stone_bricks")

    # 2 Grand Hanging Iron-Bar Chandeliers in the Great Hall!
    _place_chandelier(w, 40, 13, 31, drop=2)
    _place_chandelier(w, 40, 13, 38, drop=2)

    # ---- WEST WING: KITCHEN (x=23..31, z=33..42) & PANTRY (x=23..31, z=26..31) ----
    w.fill(23, 6, 26, 31, 6, 42, "cobblestone")
    # Kitchen Stone Cooking Hearth along West wall (x=23..24, z=34..36)
    w.fill(23, 7, 34, 24, 11, 36, "bricks")
    w.set(23, 7, 35, "campfire[lit=true]")
    w.set(24, 7, 35, "iron_bars")
    w.clear(23, 8, 35, 24, 9, 35)
    w.set(23, 7, 34, "smoker[facing=east,lit=true]")
    w.set(23, 7, 36, "furnace[facing=east,lit=true]")
    w.set(24, 10, 34, "brick_stairs[facing=west,half=top]")
    w.set(24, 10, 35, "brick_stairs[facing=west,half=top]")
    w.set(24, 10, 36, "brick_stairs[facing=west,half=top]")
    # Central Butcher & Prep Island (x=27..28, z=36..39)
    w.fill(27, 7, 36, 28, 7, 39, "stripped_spruce_log[axis=y]")
    w.set(27, 7, 37, "crafting_table")
    w.set(28, 8, 36, "cake")
    w.set(27, 8, 38, "flower_pot")
    w.set(28, 8, 39, "candle[candles=2,lit=true]")
    # South Kitchen Counter & Water Sink (z=42, x=24..30)
    w.set(25, 7, 42, "spruce_planks")
    w.set(26, 7, 42, "water_cauldron[level=3]")
    w.set(26, 8, 42, "tripwire_hook[facing=north]")
    w.set(27, 7, 42, "spruce_planks")
    w.set(28, 7, 42, "barrel[facing=up]")
    w.set(29, 7, 42, "barrel[facing=up]")
    w.set(30, 7, 42, "chest[facing=north,type=single]")
    # Kitchen hanging pot rack & lanterns over prep island
    for rz in (36, 39):
        w.set(27, 13, rz, "iron_bars")
        w.set(27, 12, rz, "iron_bars")
        w.set(28, 13, rz, "iron_bars")
        w.set(28, 12, rz, "iron_bars")
    w.fill(27, 11, 36, 28, 11, 39, "dark_oak_trapdoor[facing=north,half=top,open=false]")
    w.place_lantern(27, 10, 36, hanging=True)
    w.place_lantern(28, 10, 39, hanging=True)

    # Pantry / Larder (x=23..31, z=26..31) — stacked shelves of provisions!
    for pz in (26, 27, 29, 30, 31):
        w.set(23, 7, pz, "barrel[facing=east]")
        w.set(23, 8, pz, "spruce_slab[type=top]")
        w.set(23, 9, pz, "barrel[facing=east]" if pz % 2 == 0 else "hay_block[axis=y]")
    w.set(24, 7, 26, "pumpkin")
    w.set(25, 7, 26, "melon")
    w.set(24, 7, 31, "hay_block[axis=y]")
    w.set(25, 7, 31, "hay_block[axis=y]")
    w.set(31, 7, 27, "chest[facing=west,type=single]")
    w.set(31, 7, 28, "chest[facing=west,type=single]")
    w.set(31, 7, 30, "barrel[facing=west]")
    w.set(31, 8, 30, "barrel[facing=west]")
    w.place_lantern(27, 13, 28, hanging=True)

    # ---- EAST WING: ARMORY (x=49..57, z=34..42) & GUARD BARRACKS (x=49..57, z=26..32) ----
    w.fill(49, 6, 34, 57, 6, 42, "deepslate_bricks")
    w.fill(50, 6, 35, 56, 6, 41, "polished_andesite")
    # Armory: 6 Equipped Knight Armor Stands on deepslate pedestals!
    pedestal_spots = [
        (50, 41, 180.0, "iron", "iron_sword"),
        (53, 41, 180.0, "diamond", "diamond_sword"),
        (56, 41, 180.0, "golden", "golden_sword"),
        (57, 35, 90.0, "iron", "iron_axe"),
        (57, 39, 90.0, "chainmail", "iron_sword"),
        (50, 34, 0.0, "iron", "iron_sword"),
    ]
    for px, pz, yaw, tier, wep in pedestal_spots:
        w.set(px, 7, pz, "polished_deepslate_slab[type=bottom]")
        w.add_armor_stand(px + 0.5, 7.5, pz + 0.5, yaw, tier, wep)
    # Armory workbenches & weapon storage
    w.set(53, 7, 37, "anvil[facing=north]")
    w.set(54, 7, 37, "grindstone[face=floor,facing=west]")
    w.set(53, 7, 38, "smithing_table")
    w.set(56, 7, 34, "chest[facing=south,type=single]")
    w.set(55, 7, 34, "barrel[facing=up]")
    w.set(50, 7, 39, "iron_block")
    w.place_lantern(53, 13, 38, hanging=True)
    w.place_wall_banner(49, 10, 39, "blue", "east", BLUE_BANNER_NBT)

    # Guard Barracks (x=49..57, z=26..32)
    w.fill(49, 6, 26, 57, 6, 32, "spruce_planks")
    # 4 Neat Guard Beds (proper foot+head!) + Footlocker Chests
    # West side of barracks (heads against x=49 wall -> facing=west, foot at x=50, head at x=49)
    w.place_bed(50, 7, 27, "blue", "west")
    w.set(50, 7, 28, "chest[facing=east,type=single]")
    w.place_bed(50, 7, 30, "blue", "west")
    w.set(50, 7, 31, "chest[facing=east,type=single]")
    # East side of barracks (heads against x=57 wall -> facing=east, foot at x=56, head at x=57)
    w.place_bed(56, 7, 27, "red", "east")
    w.set(56, 7, 28, "chest[facing=west,type=single]")
    w.place_bed(56, 7, 30, "red", "east")
    w.set(56, 7, 31, "chest[facing=west,type=single]")
    # Guard Duty Desk & Roster at North-East corner (x=56..57, z=26)
    w.set(57, 7, 26, "barrel[facing=up]")
    w.set(57, 8, 26, "lantern[hanging=false]")
    w.set(49, 7, 26, "lectern[facing=east]")
    # Central carpet runner
    for z in range(26, 33):
        w.set(53, 7, z, "gray_carpet")
    w.place_lantern(53, 13, 29, hanging=True)


def build_floor2_rooms(w: CastleWorld):
    """
    Floor 2: State Floor (y=14 floor, y=15..21 interior, y=22 ceiling)
    - North Gallery: x=23..57, z=20..24 (links Twin Staircases, Twin Rampart Skybridges, & Central Stair up to Floor 3!)
    - Grand Throne Room (Center): x=33..47, z=25..42
    - Grand Royal Library (West Wing): x=23..31, z=25..42
    - War Room & Royal Treasury (East Wing): x=49..57, z=25..42
    """
    # Partition walls on Floor 2 (y=15..21)
    w.fill(23, 15, 25, 57, 21, 25, "stone_bricks")
    w.fill(32, 15, 25, 32, 21, 42, "stone_bricks")
    w.fill(48, 15, 25, 48, 21, 42, "stone_bricks")

    # Doorways on Floor 2
    # North Gallery <-> Grand Throne Room (x=39..40, z=25 double dark oak doors inside vaulted arch!)
    _carve_arch_doorway_z(w, 38, 41, 14, 25, 25, height=4)
    w.fill(38, 15, 25, 38, 17, 25, "chiseled_stone_bricks")
    w.fill(41, 15, 25, 41, 17, 25, "chiseled_stone_bricks")
    w.fill(39, 17, 25, 40, 17, 25, "stone_bricks")
    w.place_double_door(39, 15, 25, "dark_oak_door", "south")
    # North Gallery <-> Royal Library (x=27..28, z=25)
    _carve_arch_doorway_z(w, 27, 28, 14, 25, 25, height=3)
    w.place_double_door(27, 15, 25, "spruce_door", "south")
    # Throne Room <-> Royal Library (x=32, z=34..35)
    _carve_arch_doorway_x(w, 32, 32, 14, 34, 35, height=3)
    # North Gallery <-> War Room (x=52..53, z=25)
    _carve_arch_doorway_z(w, 52, 53, 14, 25, 25, height=3)
    w.place_double_door(52, 15, 25, "spruce_door", "south")
    # Throne Room <-> War Room (x=48, z=33..34)
    _carve_arch_doorway_x(w, 48, 48, 14, 33, 34, height=3)

    # ---- NORTH GALLERY & CENTRAL STAIRCASE UP TO FLOOR 3 ----
    # Balustrades around West & East Floor 1->2 stairwell openings (z=23)
    for x in range(25, 32):
        w.set(x, 15, 23, "dark_oak_fence")
    for x in range(49, 56):
        w.set(x, 15, 23, "dark_oak_fence")
    # Central Staircase UP to Floor 3: x=36 (y=15) -> x=43 (y=22), width z=20..21, facing=east
    for i in range(8):
        sx = 36 + i
        sy = 15 + i
        for sz in (20, 21):
            if sy > 15:
                w.fill(sx, 15, sz, sx, sy - 1, sz, "stone_bricks")
            w.set(sx, sy, sz, "spruce_stairs[facing=east,half=bottom]")
            if sy < 22:
                w.clear(sx, sy + 1, sz, sx, 24, sz)
            else:
                w.clear(sx, 23, sz, sx, 25, sz)
    # Gallery carpet & lighting
    for x in range(24, 57):
        if w.get(x, 15, 24) == "minecraft:air":
            w.set(x, 15, 24, "red_carpet")
    w.place_lantern(28, 21, 24, hanging=True)
    w.place_lantern(40, 21, 24, hanging=True)
    w.place_lantern(52, 21, 24, hanging=True)

    # ---- GRAND THRONE ROOM (x=33..47, z=26..42) ----
    # Elegant Quartz/Polished Andesite & Deepslate Tile Checkered Floor
    for x in range(33, 48):
        for z in range(26, 43):
            if x in (33, 47) or z in (26, 42):
                w.set(x, 14, z, "deepslate_tiles")
            else:
                w.set(x, 14, z, "smooth_quartz" if (x + z) % 2 == 0 else "polished_andesite")

    # Plush Red & Gold Processional Carpet Runner (x=39..41, z=26..36)
    for z in range(26, 37):
        w.set(39, 15, z, "yellow_carpet")
        w.set(40, 15, z, "red_carpet")
        w.set(41, 15, z, "yellow_carpet")

    # Grand 2-Tier Royal Dais at South End (facing North toward entrants, illuminated by the South Rose Window!)
    # Wait: putting the Throne at the South end (z=38..41) backlit by the towering South Stained-Glass Rose Window is SO dramatic!
    # Tier 1 Dais (y=15): x=36..44, z=37..42
    w.fill(36, 15, 38, 44, 15, 42, "polished_andesite")
    w.fill(36, 15, 37, 44, 15, 37, "stone_brick_stairs[facing=south,half=bottom]")
    # Tier 2 Dais (y=16): x=37..43, z=39..42
    w.fill(37, 16, 40, 43, 16, 42, "smooth_quartz")
    w.fill(37, 16, 39, 43, 16, 39, "quartz_stairs[facing=south,half=bottom]")
    # Gold border inlay on Dais
    w.set(37, 16, 40, "gold_block")
    w.set(43, 16, 40, "gold_block")
    w.set(38, 17, 40, "red_carpet")
    w.set(39, 17, 40, "red_carpet")
    w.set(40, 17, 40, "red_carpet")
    w.set(41, 17, 40, "red_carpet")
    w.set(42, 17, 40, "red_carpet")

    # Ornate Sovereign's Throne (x=39..41, z=41, y=17..20) facing North!
    w.set(40, 17, 41, "dark_oak_stairs[facing=south,half=bottom]")  # Seat facing north!
    w.set(39, 17, 41, "gold_block")  # Armrest
    w.set(41, 17, 41, "gold_block")  # Armrest
    w.set(39, 18, 41, "spruce_slab[type=bottom]")
    w.set(41, 18, 41, "spruce_slab[type=bottom]")
    w.fill(39, 17, 42, 41, 19, 42, "red_wool")
    w.set(40, 18, 42, "gold_block")
    w.set(40, 19, 42, "gold_block")
    # Royal Canopy above Throne (y=20)
    w.fill(38, 20, 40, 42, 20, 42, "red_wool")
    w.set(38, 20, 40, "gold_block")
    w.set(42, 20, 40, "gold_block")
    w.fill(38, 17, 40, 38, 19, 40, "dark_oak_fence")
    w.fill(42, 17, 40, 42, 19, 40, "dark_oak_fence")
    w.place_lantern(38, 19, 39, hanging=False) if False else None  # keep clean
    w.set(36, 16, 38, "lantern[hanging=false]")
    w.set(44, 16, 38, "lantern[hanging=false]")

    # Throne Room Colonnade Pillars, Vaulted Ceiling Ribs, Banners & 4 Royal Guard Armor Stands!
    for pz in (28, 32, 36):
        w.fill(35, 15, pz, 35, 21, pz, "quartz_pillar")
        w.fill(45, 15, pz, 45, 21, pz, "quartz_pillar")
        w.fill(33, 21, pz, 47, 21, pz, "stripped_dark_oak_log[axis=x]")
        w.set(36, 20, pz, "dark_oak_stairs[facing=west,half=top]")
        w.set(44, 20, pz, "dark_oak_stairs[facing=east,half=top]")
        w.set(35, 20, pz, "chiseled_stone_bricks")
        w.set(45, 20, pz, "chiseled_stone_bricks")
        w.place_wall_banner(36, 18, pz, "red", "east", ROYAL_BANNER_NBT)
        w.place_wall_banner(44, 18, pz, "red", "west", ROYAL_BANNER_NBT)
    for gz in (30, 34):
        w.add_armor_stand(35.5, 15.0, gz + 0.5, -90.0, "golden", "golden_sword")
        w.add_armor_stand(45.5, 15.0, gz + 0.5, 90.0, "golden", "golden_sword")

    # 2 Grand Throne Room Chandeliers!
    _place_chandelier(w, 40, 21, 30, drop=2)
    _place_chandelier(w, 40, 21, 35, drop=2)

    # ---- GRAND ROYAL LIBRARY (West Wing: x=23..31, z=26..42) ----
    w.fill(23, 14, 26, 31, 14, 42, "dark_oak_planks")
    # Floor-to-ceiling Bookshelves along West wall (x=23, avoiding windows at z=28,35,40) & East wall (x=31, avoiding arch at z=34..35)
    for z in range(26, 42):
        if z not in (28, 35, 40):
            for y in range(15, 21):
                w.set(23, y, z, "chiseled_bookshelf[facing=east]" if (y == 16 and z % 2 == 0) else "bookshelf")
        if z not in (34, 35, 36):
            for y in range(15, 21):
                w.set(31, y, z, "chiseled_bookshelf[facing=west]" if (y == 16 and z % 2 == 1) else "bookshelf")
    # Dark oak pilasters framing library bays
    for z in (29, 33, 37, 41):
        w.fill(23, 15, z, 23, 21, z, "stripped_dark_oak_log[axis=y]")
        if z != 33:
            w.fill(31, 15, z, 31, 21, z, "stripped_dark_oak_log[axis=y]")

    # Upper Mezzanine Book Balcony (y=18, x=24..25 along West wall, x=24..30 along South wall z=41) with Oak Ladder!
    w.fill(24, 18, 26, 25, 18, 41, "spruce_slab[type=top]")
    w.fill(24, 18, 41, 30, 18, 41, "spruce_slab[type=top]")
    for z in range(26, 41):
        if z != 27:
            w.set(25, 19, z, "spruce_fence")
    for x in range(25, 31):
        w.set(x, 19, 40, "spruce_fence")
    # Ladder up to mezzanine at x=25, z=27 (backed by spruce pillar at x=24, z=27)
    w.fill(24, 15, 27, 24, 18, 27, "stripped_dark_oak_log[axis=y]")
    for y in range(15, 19):
        w.set(25, y, 27, "ladder[facing=east]")

    # Enchanting & Arcane Study Nook in South-Center (x=27..29, z=38..40)
    w.set(28, 15, 39, "enchanting_table")
    w.set(26, 15, 39, "bookshelf")
    w.set(30, 15, 39, "bookshelf")
    # Scholar's Reading Tables, Lecterns & Chairs (z=28..35)
    w.set(27, 15, 30, "spruce_stairs[facing=east,half=top]")
    w.set(28, 15, 30, "spruce_stairs[facing=west,half=top]")
    w.set(27, 16, 30, "lantern[hanging=false]")
    w.set(28, 16, 30, "flower_pot")
    w.set(27, 15, 29, "dark_oak_stairs[facing=north,half=bottom]")
    w.set(28, 15, 31, "dark_oak_stairs[facing=south,half=bottom]")
    w.set(29, 15, 33, "lectern[facing=west]")
    w.set(29, 15, 27, "lectern[facing=south]")
    # Plush blue library carpet & hanging lanterns
    for z in range(26, 38):
        if w.get(27, 15, z) == "minecraft:air":
            w.set(27, 15, z, "blue_carpet")
    w.place_lantern(27, 21, 29, hanging=True)
    w.place_lantern(27, 21, 36, hanging=True)

    # ---- EAST WING: WAR ROOM (z=26..36) & ROYAL TREASURY VAULT (z=37..42) ----
    w.fill(49, 14, 26, 57, 14, 42, "dark_oak_planks")
    # Divider wall between War Room and Royal Treasury at z=37 (iron bars + functional iron door with lever!)
    w.fill(49, 15, 37, 57, 21, 37, "deepslate_bricks")
    w.fill(50, 16, 37, 52, 18, 37, "iron_bars")
    w.fill(54, 16, 37, 56, 18, 37, "iron_bars")
    w.clear(53, 15, 37, 53, 16, 37)
    w.place_door(53, 15, 37, "iron_door", "south", "left")
    w.set(52, 16, 36, "lever[face=wall,facing=north,powered=false]")

    # War Room: Giant Tactical Map Table (x=52..54, z=29..33)
    for x in range(52, 55):
        for z in range(29, 34):
            w.set(x, 15, z, "cartography_table" if (x == 53 and z == 31) else "spruce_planks")
            # Map terrain carpets & miniature fortress pieces on table!
            if (x, z) in ((52, 29), (53, 29), (52, 30), (54, 32), (54, 33)):
                w.set(x, 16, z, "green_carpet")
            elif (x, z) in ((54, 29), (54, 30), (53, 30)):
                w.set(x, 16, z, "blue_carpet")
            elif (x, z) == (53, 31):
                w.set(x, 16, z, "flower_pot")
            elif (x, z) == (52, 33):
                w.set(x, 16, z, "candle[candles=3,lit=true]")
            else:
                w.set(x, 16, z, "brown_carpet")
    # Council Chairs around the War Table
    for cz in (30, 32):
        w.set(51, 15, cz, "dark_oak_stairs[facing=west,half=bottom]")
        w.set(55, 15, cz, "dark_oak_stairs[facing=east,half=bottom]")
    w.set(53, 15, 28, "dark_oak_stairs[facing=north,half=bottom]")
    w.set(53, 15, 34, "dark_oak_stairs[facing=south,half=bottom]")
    # War Room bookshelves, banners, lectern & lantern
    w.fill(57, 15, 26, 57, 18, 27, "bookshelf")
    w.fill(57, 15, 30, 57, 18, 32, "bookshelf")
    w.set(50, 15, 26, "lectern[facing=south]")
    w.place_wall_banner(49, 18, 28, "red", "east", ROYAL_BANNER_NBT)
    w.place_lantern(53, 21, 31, hanging=True)

    # Royal Treasury Vault (x=49..57, z=38..42)
    w.fill(49, 14, 38, 57, 14, 42, "deepslate_tiles")
    # Piles of Gold, Emerald, Iron & Treasure Chests!
    w.fill(49, 15, 41, 51, 16, 42, "gold_block")
    w.set(50, 17, 42, "gold_block")
    w.set(49, 15, 40, "emerald_block")
    w.set(50, 15, 40, "gold_block")
    w.fill(55, 15, 41, 57, 15, 42, "iron_block")
    w.set(56, 16, 42, "gold_block")
    w.set(57, 16, 42, "emerald_block")
    for cx in (50, 51, 55, 56):
        w.set(cx, 15, 39, "chest[facing=north,type=single]")
    w.set(53, 15, 41, "red_carpet")
    w.set(53, 15, 40, "red_carpet")
    w.set(53, 15, 39, "red_carpet")
    w.set(53, 15, 38, "red_carpet")
    w.add_armor_stand(53.5, 15.0, 42.2, 180.0, "diamond", "diamond_sword")
    w.place_lantern(53, 21, 40, hanging=True)


def build_floor3_rooms(w: CastleWorld):
    """
    Floor 3: Royal Wing (y=22 floor, y=23..28 interior, y=29 roof)
    - Upper Gallery: x=23..57, z=20..24 + Roof Staircase (x=25..31, z=20..21) up to Keep Roof Penthouse (y=29)!
    - Royal Master Bedchamber (West Wing): x=23..35, z=25..42
    - Royal Chapel / Oratory (Center): x=36..44, z=25..42
    - Royal Apothecary & Solar Study (East Wing): x=45..57, z=25..42
    """
    # Partition walls on Floor 3 (y=23..28)
    w.fill(23, 23, 25, 57, 28, 25, "stone_bricks")
    w.fill(35, 23, 25, 35, 28, 42, "stone_bricks")
    w.fill(45, 23, 25, 45, 28, 42, "stone_bricks")

    # Doorways on Floor 3
    # Upper Gallery <-> Royal Bedchamber (x=28..29, z=25)
    _carve_arch_doorway_z(w, 28, 29, 22, 25, 25, height=3)
    w.place_double_door(28, 23, 25, "dark_oak_door", "south")
    # Upper Gallery <-> Royal Chapel (x=39..40, z=25)
    _carve_arch_doorway_z(w, 39, 40, 22, 25, 25, height=3)
    w.place_double_door(39, 23, 25, "spruce_door", "south")
    # Upper Gallery <-> Apothecary & Study (x=50..51, z=25)
    _carve_arch_doorway_z(w, 50, 51, 22, 25, 25, height=3)
    w.place_double_door(50, 23, 25, "spruce_door", "south")

    # ---- UPPER GALLERY & ROOF ACCESS STAIRCASE (y=22 -> y=29) ----
    # Balustrade around Floor 2->3 staircase opening (x=36..43, z=22)
    for x in range(36, 44):
        w.set(x, 23, 22, "dark_oak_fence")
    # Roof Staircase: x=31 (y=23) -> x=25 (y=29), width z=20..21, facing=west (7 steps!)
    for i in range(7):
        sx = 31 - i
        sy = 23 + i
        for sz in (20, 21):
            if sy > 23:
                w.fill(sx, 23, sz, sx, sy - 1, sz, "stone_bricks")
            w.set(sx, sy, sz, "stone_brick_stairs[facing=west,half=bottom]")
            # Cut Keep Roof slab cleanly above steps!
            if sy < 29:
                w.clear(sx, sy + 1, sz, sx, 31, sz)
            else:
                w.clear(sx, 30, sz, sx, 32, sz)

    # Covered Stone Roof Stair Penthouse on Keep Roof (x=23..32, z=19..23, y=29..33)
    w.fill(23, 30, 19, 32, 33, 23, "stone_bricks")
    w.clear(24, 30, 20, 31, 32, 22)
    w.fill(23, 33, 19, 32, 33, 23, "deepslate_tiles")
    # Clear doorway south out onto Keep Roof Battlement Terrace (x=24..25, z=23, y=30..31)
    w.clear(24, 30, 23, 25, 31, 23)
    w.place_double_door(24, 30, 23, "spruce_door", "south")
    w.place_lantern(27, 32, 21, hanging=True)
    # Gallery lighting & carpet
    for x in range(24, 57):
        if w.get(x, 23, 24) == "minecraft:air":
            w.set(x, 23, 24, "red_carpet")
    w.place_lantern(34, 28, 24, hanging=True)
    w.place_lantern(47, 28, 24, hanging=True)

    # ---- ROYAL MASTER BEDCHAMBER (West Wing: x=23..34, z=26..42) ----
    w.fill(23, 22, 26, 34, 22, 42, "spruce_planks")
    # Plush royal rug in center (x=26..32, z=30..37)
    for x in range(26, 33):
        for z in range(30, 38):
            border = (x in (26, 32) or z in (30, 37))
            w.set(x, 23, z, "yellow_carpet" if border else "red_carpet")
    # Grand Four-Poster Canopied Double Royal Bed against East partition wall (x=32..34, z=32..35)
    # Two adjacent red beds facing east (foot at x=33, head at x=34)
    w.place_bed(33, 23, 33, "red", "east")
    w.place_bed(33, 23, 34, "red", "east")
    # Nightstands with lanterns
    w.set(34, 23, 32, "dark_oak_planks")
    w.set(34, 24, 32, "lantern[hanging=false]")
    w.set(34, 23, 35, "dark_oak_planks")
    w.set(34, 24, 35, "potted_red_tulip")
    # Four-poster canopy posts & crimson wool drapes (y=23..26)
    for px, pz in ((32, 32), (32, 35), (34, 32), (34, 35)):
        if px == 32:
            w.fill(px, 23, pz, px, 26, pz, "dark_oak_fence")
        else:
            w.fill(px, 25, pz, px, 26, pz, "dark_oak_fence")
    w.fill(32, 26, 32, 34, 26, 35, "red_wool")
    # Cozy Royal Fireplace along South-West wall (x=26..28, z=42)
    w.fill(26, 23, 42, 28, 26, 42, "stone_bricks")
    w.set(27, 23, 42, "campfire[lit=true]")
    w.set(27, 24, 42, "iron_bars")
    w.set(27, 25, 42, "chiseled_stone_bricks")
    # Fireside Armchairs & Tea Table
    w.set(26, 23, 39, "dark_oak_stairs[facing=north,half=bottom]")
    w.set(28, 23, 39, "dark_oak_stairs[facing=north,half=bottom]")
    w.set(27, 23, 39, "spruce_fence")
    w.set(27, 24, 39, "candle[candles=2,lit=true]")
    # Royal Wardrobe & Bookshelf (x=23, z=30..33) + Vanity Desk (x=31..33, z=41)
    w.fill(23, 23, 30, 23, 25, 32, "dark_oak_planks")
    w.set(23, 23, 31, "barrel[facing=east]")
    w.set(23, 24, 31, "barrel[facing=east]")
    w.set(24, 23, 26, "bookshelf")
    w.set(25, 23, 26, "bookshelf")
    w.set(24, 24, 26, "bookshelf")
    w.set(25, 24, 26, "bookshelf")
    w.set(32, 23, 41, "spruce_stairs[facing=north,half=top]")
    w.set(33, 23, 41, "spruce_stairs[facing=north,half=top]")
    w.set(32, 24, 41, "potted_blue_orchid")
    w.set(33, 24, 41, "candle[candles=1,lit=true]")
    w.place_wall_banner(34, 26, 28, "red", "west", ROYAL_BANNER_NBT)
    w.place_lantern(28, 28, 33, hanging=True)

    # ---- CASTLE CHAPEL / ROYAL ORATORY (Center: x=36..44, z=26..42) ----
    w.fill(36, 22, 26, 44, 22, 42, "polished_andesite")
    # Blue & Gold Chapel Aisle Carpet (x=40, z=26..38)
    for z in range(26, 39):
        w.set(40, 23, z, "yellow_carpet" if z % 3 == 0 else "blue_carpet")
    # Rows of Spruce Pews facing South toward the Altar (z=29, 31, 33, 35)
    for pz in (29, 31, 33, 35):
        for px in (37, 38, 42, 43):
            w.set(px, 23, pz, "spruce_stairs[facing=north,half=bottom]")
    # Raised Stone & Gold Altar at South End (z=39..41, beneath the stained-glass window!)
    w.fill(37, 23, 40, 43, 23, 42, "smooth_quartz")
    w.fill(37, 23, 39, 43, 23, 39, "quartz_stairs[facing=south,half=bottom]")
    w.set(39, 24, 41, "gold_block")
    w.set(40, 24, 41, "chiseled_stone_bricks")
    w.set(41, 24, 41, "gold_block")
    w.set(39, 25, 41, "candle[candles=3,lit=true]")
    w.set(41, 25, 41, "candle[candles=3,lit=true]")
    w.set(40, 24, 40, "lectern[facing=north]")
    w.set(37, 24, 41, "potted_white_tulip")
    w.set(43, 24, 41, "potted_white_tulip")
    w.place_wall_banner(36, 26, 32, "blue", "east", BLUE_BANNER_NBT)
    w.place_wall_banner(44, 26, 32, "blue", "west", BLUE_BANNER_NBT)
    _place_chandelier(w, 40, 28, 33, drop=1)

    # ---- ROYAL APOTHECARY & SOLAR STUDY (East Wing: x=46..57, z=26..42) ----
    w.fill(46, 22, 26, 57, 22, 42, "spruce_planks")
    # Alchemy Brewing Bench along West wall (x=46, z=28..37)
    for z in range(28, 38):
        w.set(46, 23, z, "polished_deepslate")
    w.set(46, 24, 29, "brewing_stand")
    w.set(46, 24, 31, "flower_pot")
    w.set(46, 24, 33, "brewing_stand")
    w.set(46, 24, 35, "candle[candles=3,lit=true]")
    w.set(46, 24, 37, "brewing_stand")
    w.set(46, 23, 39, "water_cauldron[level=3]")
    w.set(46, 23, 40, "water_cauldron[level=2]")
    # Scholar's Bookshelves & Reagent Storage along East wall (x=57, avoiding windows at 28,35,40)
    for z in (26, 27, 29, 30, 31, 32, 33, 34, 36, 37, 38, 39):
        w.set(57, 23, z, "barrel[facing=west]" if z % 3 == 0 else "bookshelf")
        w.set(57, 24, z, "bookshelf")
        w.set(57, 25, z, "bookshelf" if z % 2 == 0 else "chiseled_bookshelf[facing=west]")
    # Central Study & Herb Table (x=51..53, z=31..35)
    w.fill(51, 23, 32, 53, 23, 34, "dark_oak_planks")
    w.set(52, 24, 33, "lantern[hanging=false]")
    w.set(51, 24, 32, "potted_fern")
    w.set(53, 24, 34, "potted_allium")
    w.set(52, 23, 31, "spruce_stairs[facing=north,half=bottom]")
    w.set(52, 23, 35, "spruce_stairs[facing=south,half=bottom]")
    w.set(52, 23, 39, "lectern[facing=north]")
    w.set(54, 23, 41, "chest[facing=north,type=single]")
    w.set(55, 23, 41, "crafting_table")
    # Green study carpet & hanging lanterns
    for x in range(49, 55):
        for z in range(29, 37):
            if w.get(x, 23, z) == "minecraft:air":
                w.set(x, 23, z, "green_carpet")
    w.place_lantern(51, 28, 30, hanging=True)
    w.place_lantern(51, 28, 38, hanging=True)
