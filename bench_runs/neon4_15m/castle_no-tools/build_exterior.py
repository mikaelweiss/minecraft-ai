import math
from world import CastleWorld, is_air

ROYAL_BANNER_NBT = '{patterns:[{pattern:"minecraft:border",color:"yellow"},{pattern:"minecraft:rhombus",color:"yellow"}]}'
BLUE_BANNER_NBT = '{patterns:[{pattern:"minecraft:border",color:"white"},{pattern:"minecraft:cross",color:"yellow"}]}'


def build_terrain_and_moat(w: CastleWorld):
    # Solid foundation bedrock/stone base at y=0
    w.fill(0, 0, 0, 80, 0, 80, "deepslate")
    w.fill(0, 1, 0, 80, 4, 80, "stone")

    # Outer grassy meadow border (x: 0..3, 77..80, z: 0..3, 77..80)
    w.fill(0, 3, 0, 80, 3, 80, "dirt")
    w.fill(0, 4, 0, 80, 4, 80, "grass_block")

    # Carve Moat channel: x in [4..76], z in [4..76] outside the inner castle island [10..70]
    # Moat bed at y=0 (gravel/cobble), water at y=1..3 (enclosed by stone banks at 3 & 77 and castle base at 10 & 70)
    # Stone retaining wall lining the outer edge of the moat (x=3, x=77, z=3, z=77)
    for y in range(1, 5):
        w.fill(3, y, 3, 77, y, 3, "deepslate_bricks" if y <= 3 else "stone_bricks")
        w.fill(3, y, 77, 77, y, 77, "deepslate_bricks" if y <= 3 else "stone_bricks")
        w.fill(3, y, 3, 3, y, 77, "deepslate_bricks" if y <= 3 else "stone_bricks")
        w.fill(77, y, 3, 77, y, 77, "deepslate_bricks" if y <= 3 else "stone_bricks")

    # Carve moat water basin (4..76) then refill castle island (10..70)
    w.fill(4, 0, 4, 76, 0, 76, "cobblestone")
    w.fill(4, 1, 4, 76, 3, 76, "water")
    w.clear(4, 4, 4, 76, 4, 76)

    # Inner castle plateau / island (x: 10..70, z: 10..70, y: 0..5)
    w.fill(10, 0, 10, 70, 0, 70, "deepslate")
    w.fill(10, 1, 10, 70, 4, 70, "stone")
    w.fill(10, 5, 10, 70, 5, 70, "cobblestone")

    # Outer stone border curb & occasional lantern posts along outer moat bank
    for x in range(3, 78, 8):
        if 34 <= x <= 46:
            continue
        for z in (3, 77):
            w.set(x, 5, z, "stone_brick_wall")
            w.set(x, 6, z, "lantern[hanging=false]")
    for z in range(11, 70, 8):
        for x in (3, 77):
            w.set(x, 5, z, "stone_brick_wall")
            w.set(x, 6, z, "lantern[hanging=false]")

    # Decorative lily pads on the moat surface (away from towers and bridge)
    for (lx, lz) in [(6, 25), (7, 27), (6, 42), (7, 55), (73, 25), (74, 40), (73, 54),
                     (22, 6), (35, 7), (52, 6), (22, 74), (58, 74)]:
        if w.get(lx, 3, lz) == "minecraft:water":
            w.set(lx, 4, lz, "lily_pad")

    # Scatter subtle wildflowers & tall grass on outer meadow corners
    flowers = ["red_tulip", "dandelion", "poppy", "cornflower", "short_grass", "short_grass", "short_grass"]
    for x in range(0, 81):
        for z in range(0, 81):
            if (x <= 2 or x >= 78 or z <= 2 or z >= 78) and not (35 <= x <= 45 and z >= 77):
                if w.get(x, 4, z) == "minecraft:grass_block" and w.rng.random() < 0.08:
                    w.set(x, 5, z, w.rng.choice(flowers))


def build_curtain_walls(w: CastleWorld):
    # Curtain walls enclose x=10..70, z=10..70, 5 blocks thick (outer face 10/70, inner face 14/66)
    # Wall walk floor at y=14 (player stands at y=15)
    # North Wall (z=10..14), South Wall (z=66..70), West Wall (x=10..14), East Wall (x=66..70)
    wall_boxes = [
        (10, 10, 70, 14),  # North
        (10, 66, 70, 70),  # South
        (10, 10, 14, 70),  # West
        (66, 10, 70, 70),  # East
    ]
    for x1, z1, x2, z2 in wall_boxes:
        # Heavy deepslate waterline base
        w.fill(x1, 0, z1, x2, 5, z2, "deepslate_bricks")
        # Stone brick body up to y=13
        w.fill_masonry(x1, 6, z1, x2, 13, z2)
        # Walkable rampart floor at y=14
        w.fill(x1, 14, z1, x2, 14, z2, "polished_andesite")

    # Battered talus skirting along outer waterline (y=0..4, 1 block outward into moat)
    # North outer z=9, South outer z=71, West outer x=9, East outer x=71
    w.fill(10, 0, 9, 70, 4, 9, "cobbled_deepslate")
    w.fill(10, 5, 9, 70, 5, 9, "deepslate_brick_stairs[facing=south,half=bottom]")
    w.fill(10, 0, 71, 70, 4, 71, "cobbled_deepslate")
    w.fill(10, 5, 71, 70, 5, 71, "deepslate_brick_stairs[facing=north,half=bottom]")
    w.fill(9, 0, 10, 9, 4, 70, "cobbled_deepslate")
    w.fill(9, 5, 10, 9, 5, 70, "deepslate_brick_stairs[facing=east,half=bottom]")
    w.fill(71, 0, 10, 71, 4, 70, "cobbled_deepslate")
    w.fill(71, 5, 10, 71, 5, 70, "deepslate_brick_stairs[facing=west,half=bottom]")

    # Deepslate decorative stringcourse band at y=12 on exterior & interior
    w.fill(10, 12, 10, 70, 12, 10, "deepslate_bricks")
    w.fill(10, 12, 70, 70, 12, 70, "deepslate_bricks")
    w.fill(10, 12, 10, 10, 12, 70, "deepslate_bricks")
    w.fill(70, 12, 10, 70, 12, 70, "deepslate_bricks")

    # Exterior Machicolation corbels (y=13) + Outer Crenellated Battlements (y=15..17) + Inner Curb (y=15)
    # North Wall (outer z=10, inner z=14)
    for x in range(18, 63):
        # Corbel brackets every 2 blocks on outer face z=9 at y=13, topped by parapet overhanging at z=9?
        # Keeping battlements at z=10 with corbel accents at z=9 y=13 looks super sculptural!
        if x % 2 == 0:
            w.set(x, 13, 9, "stone_brick_stairs[facing=south,half=top]")
            w.set(x, 14, 9, "deepslate_bricks")
        else:
            w.set(x, 14, 9, "deepslate_brick_slab[type=top]")
        # Crenellations at z=10 (y=15 solid parapet, y=16..17 merlons)
        w.set(x, 15, 10, "stone_bricks")
        if (x % 3) != 1:
            w.set(x, 16, 10, "stone_bricks")
            w.set(x, 17, 10, "deepslate_brick_slab[type=bottom]")
        else:
            w.set(x, 16, 10, "stone_brick_slab[type=bottom]")
        # Inner low wall at z=14
        w.set(x, 15, 14, "stone_brick_wall")
        if x % 8 == 0:
            w.set(x, 16, 14, "lantern[hanging=false]")

    # South Wall (outer z=70, inner z=66) - leave gap for Gatehouse (x=30..50)
    for x in list(range(18, 30)) + list(range(51, 63)):
        if x % 2 == 0:
            w.set(x, 13, 71, "stone_brick_stairs[facing=north,half=top]")
            w.set(x, 14, 71, "deepslate_bricks")
        else:
            w.set(x, 14, 71, "deepslate_brick_slab[type=top]")
        w.set(x, 15, 70, "stone_bricks")
        if (x % 3) != 1:
            w.set(x, 16, 70, "stone_bricks")
            w.set(x, 17, 70, "deepslate_brick_slab[type=bottom]")
        else:
            w.set(x, 16, 70, "stone_brick_slab[type=bottom]")
        w.set(x, 15, 66, "stone_brick_wall")
        if x % 6 == 0:
            w.set(x, 16, 66, "lantern[hanging=false]")

    # West Wall (outer x=10, inner x=14)
    for z in range(18, 63):
        if z % 2 == 0:
            w.set(9, 13, z, "stone_brick_stairs[facing=east,half=top]")
            w.set(9, 14, z, "deepslate_bricks")
        else:
            w.set(9, 14, z, "deepslate_brick_slab[type=top]")
        w.set(10, 15, z, "stone_bricks")
        if (z % 3) != 1:
            w.set(10, 16, z, "stone_bricks")
            w.set(10, 17, z, "deepslate_brick_slab[type=bottom]")
        else:
            w.set(10, 16, z, "stone_brick_slab[type=bottom]")
        # Leave gaps in inner curb for skybridge (z=21..23) and courtyard stair landing (z=34..36)
        if not (21 <= z <= 23 or 34 <= z <= 36):
            w.set(14, 15, z, "stone_brick_wall")
            if z % 8 == 0:
                w.set(14, 16, z, "lantern[hanging=false]")

    # East Wall (outer x=70, inner x=66)
    for z in range(18, 63):
        if z % 2 == 0:
            w.set(71, 13, z, "stone_brick_stairs[facing=west,half=top]")
            w.set(71, 14, z, "deepslate_bricks")
        else:
            w.set(71, 14, z, "deepslate_brick_slab[type=top]")
        w.set(70, 15, z, "stone_bricks")
        if (z % 3) != 1:
            w.set(70, 16, z, "stone_bricks")
            w.set(70, 17, z, "deepslate_brick_slab[type=bottom]")
        else:
            w.set(70, 16, z, "stone_brick_slab[type=bottom]")
        if not (21 <= z <= 23 or 34 <= z <= 36):
            w.set(66, 15, z, "stone_brick_wall")
            if z % 8 == 0:
                w.set(66, 16, z, "lantern[hanging=false]")

    # Exterior Stone Buttresses & Royal Banners along Curtain Walls
    for x in (24, 32, 40, 48, 56):
        # North wall buttresses
        w.fill(x - 1, 0, 9, x + 1, 12, 9, "deepslate_bricks")
        w.fill(x - 1, 6, 9, x + 1, 11, 9, "stone_bricks")
        w.set(x, 12, 9, "chiseled_stone_bricks")
        w.place_wall_banner(x, 10, 8, "red", "north", ROYAL_BANNER_NBT)
        # Wait: banner at z=8 needs solid support at z=9! That's right on the buttress!
    for x in (23, 57):
        # South wall buttresses flanking gatehouse
        w.fill(x - 1, 0, 71, x + 1, 12, 71, "deepslate_bricks")
        w.fill(x - 1, 6, 71, x + 1, 11, 71, "stone_bricks")
        w.set(x, 12, 71, "chiseled_stone_bricks")
        w.place_wall_banner(x, 10, 72, "red", "south", ROYAL_BANNER_NBT)
    for z in (24, 34, 46, 56):
        # West wall buttresses
        w.fill(9, 0, z - 1, 9, 12, z + 1, "deepslate_bricks")
        w.fill(9, 6, z - 1, 9, 11, z + 1, "stone_bricks")
        w.set(9, 12, z, "chiseled_stone_bricks")
        w.place_wall_banner(8, 10, z, "red", "west", ROYAL_BANNER_NBT)
        # East wall buttresses
        w.fill(71, 0, z - 1, 71, 12, z + 1, "deepslate_bricks")
        w.fill(71, 6, z - 1, 71, 11, z + 1, "stone_bricks")
        w.set(71, 12, z, "chiseled_stone_bricks")
        w.place_wall_banner(72, 10, z, "red", "east", ROYAL_BANNER_NBT)

    # Recessed Arrow Slits along exterior walls between buttresses
    for x in (28, 36, 44, 52):
        for y in (8, 9, 10):
            w.set(x, y, 10, "deepslate_brick_wall")
    for z in (29, 40, 51):
        for y in (8, 9, 10):
            w.set(10, y, z, "deepslate_brick_wall")
            w.set(70, y, z, "deepslate_brick_wall")

    # Interior Curtain Wall Stone Arcades, Wall Lanterns & Banners facing into the Courtyard!
    for z in (27, 47, 57):
        # West inner wall face (x=14 -> accent pier at x=15, y=6..13)
        w.fill(15, 6, z, 15, 13, z, "stone_bricks")
        w.set(15, 13, z - 1, "stone_brick_stairs[facing=south,half=top]")
        w.set(15, 13, z + 1, "stone_brick_stairs[facing=north,half=top]")
        if z in (47, 57):
            w.place_wall_banner(16, 11, z, "red", "east", ROYAL_BANNER_NBT)
        # East inner wall face (x=66 -> accent pier at x=65, y=6..13)
        w.fill(65, 6, z, 65, 13, z, "stone_bricks")
        w.set(65, 13, z - 1, "stone_brick_stairs[facing=south,half=top]")
        w.set(65, 13, z + 1, "stone_brick_stairs[facing=north,half=top]")
        if z in (47, 57):
            w.place_wall_banner(64, 11, z, "red", "west", ROYAL_BANNER_NBT)
    # Courtyard-facing South Curtain Wall banners & sconces
    for x in (23, 57):
        w.place_wall_banner(x, 11, 65, "red", "north", ROYAL_BANNER_NBT)
        w.set(x, 9, 65, "stone_brick_wall")
        w.set(x, 10, 65, "lantern[hanging=false]")


def build_corner_tower(w: CastleWorld, cx: int, cz: int, corner_name: str):
    """
    Build a grand cylindrical medieval drum tower with:
    - Battered deepslate base rising from moat (y=0..6)
    - Cylindrical stone shaft (y=6..21, outer r=5.6, inner r=3.4)
    - Corbelled machicolation crown & battlements (y=21..25)
    - Tall conical deepslate-tile spire roof (y=25..35) with flagpole & banner
    - Interior floors at y=5 (ground), y=14 (rampart level), y=22 (watch chamber)
    - Winding staircase connecting y=5 -> y=14 -> y=22
    - Walkable doorways to Courtyard (y=6..8) and BOTH adjacent curtain wall ramparts (y=15..17)!
    """
    # 1. Battered foundation (y=0..5)
    for y in range(0, 6):
        r_out = 6.6 - (y * 0.16)
        for dx in range(-7, 8):
            for dz in range(-7, 8):
                dist = math.hypot(dx, dz)
                if dist <= r_out:
                    b = "deepslate_bricks" if dist > 4.2 or y < 5 else "stone_bricks"
                    w.set(cx + dx, y, cz + dz, b)

    # 2. Main cylindrical tower shell (y=6..22)
    for y in range(6, 23):
        r_out = 5.6
        r_in = 3.5
        for dx in range(-6, 7):
            for dz in range(-6, 7):
                dist = math.hypot(dx, dz)
                if dist <= r_out:
                    if dist <= r_in:
                        w.set(cx + dx, y, cz + dz, "air")
                    else:
                        if y in (12, 20):
                            w.set(cx + dx, y, cz + dz, "deepslate_bricks")
                        else:
                            w.set(cx + dx, y, cz + dz, "stone_bricks")

    # 3. Solid floors inside tower at y=5, y=14, y=22
    for fy, mat in ((5, "stone_bricks"), (14, "spruce_planks"), (22, "spruce_planks")):
        for dx in range(-4, 5):
            for dz in range(-4, 5):
                if math.hypot(dx, dz) <= 3.8:
                    w.set(cx + dx, fy, cz + dz, mat)

    # 4. Corbelled upper parapet & crenellations (y=22..25)
    for dx in range(-7, 8):
        for dz in range(-7, 8):
            dist = math.hypot(dx, dz)
            if 5.2 < dist <= 6.4:
                w.set(cx + dx, 21, cz + dz, "deepslate_bricks")
                w.set(cx + dx, 22, cz + dz, "stone_bricks")
                w.set(cx + dx, 23, cz + dz, "stone_bricks")
                # Crenellations around perimeter
                angle = math.degrees(math.atan2(dz, dx)) % 360
                if int(angle / 22.5) % 2 == 0:
                    w.set(cx + dx, 24, cz + dz, "stone_bricks")
                    w.set(cx + dx, 25, cz + dz, "deepslate_brick_slab[type=bottom]")
                else:
                    w.set(cx + dx, 24, cz + dz, "stone_brick_slab[type=bottom]")
            elif dist <= 5.2:
                # Watch chamber floor & interior clearance y=23..26
                w.set(cx + dx, 22, cz + dz, "spruce_planks")
                for y in range(23, 27):
                    w.set(cx + dx, y, cz + dz, "air")

    # 5. Tall Watch Chamber pillars & windows (y=23..26) supporting the conical spire
    for angle_deg in range(0, 360, 45):
        rad = math.radians(angle_deg)
        px = cx + round(4.8 * math.cos(rad))
        pz = cz + round(4.8 * math.sin(rad))
        for y in range(23, 27):
            w.set(px, y, pz, "dark_oak_log")

    # 6. Conical Deepslate Tile Spire Roof (y=26..35)
    for step in range(0, 10):
        y = 26 + step
        r = max(0.5, 6.2 - step * 0.62)
        r_inner = -1.0 if step >= 7 else max(0.0, r - 1.35)
        for dx in range(-7, 8):
            for dz in range(-7, 8):
                dist = math.hypot(dx, dz)
                if r_inner < dist <= r:
                    if step == 0:
                        w.set(cx + dx, y, cz + dz, "dark_oak_planks")
                    elif step >= 8:
                        w.set(cx + dx, y, cz + dz, "polished_deepslate")
                    else:
                        w.set(cx + dx, y, cz + dz, "deepslate_tiles")
                elif dist <= r_inner and y <= 27:
                    w.set(cx + dx, y, cz + dz, "air")

    # Spire Finial & Flagpole (y=36..39)
    w.set(cx, 35, cz, "polished_deepslate")
    w.set(cx, 36, cz, "gold_block")
    w.set(cx, 37, cz, "iron_bars")
    w.set(cx, 38, cz, "iron_bars")
    w.set(cx, 39, cz, "lantern[hanging=false]")
    # Fluttering crimson banner flag on spire
    w.set(cx + 1, 38, cz, "red_wool")
    w.set(cx + 2, 38, cz, "yellow_wool")

    # 7. Exterior Arrow Slit Windows at y=9..11 and y=17..19
    for ddx, ddz in ((5, 0), (-5, 0), (0, 5), (0, -5)):
        wx, wz = cx + ddx, cz + ddz
        for y in (9, 10, 11, 17, 18, 19):
            if w.in_bounds(wx, y, wz):
                # Only carve if facing outside or clear
                w.set(wx, y, wz, "deepslate_brick_wall")

    # 8. Interior Winding Staircase from y=5 -> y=14 -> y=22 around central stone pillar (cx, cz)!
    # Central support pillar (cx, cz) from y=6..21
    w.fill(cx, 6, cz, cx, 21, cz, "stone_bricks")

    # 12-step perimeter ring around center (radius ~2) so stairs wrap smoothly without clipping!
    ring = [
        (0, -2, "east"), (1, -2, "east"), (2, -2, "south"),
        (2, -1, "south"), (2, 0, "south"), (2, 1, "south"), (2, 2, "west"),
        (1, 2, "west"), (0, 2, "west"), (-1, 2, "west"), (-2, 2, "north"),
        (-2, 1, "north"), (-2, 0, "north"), (-2, -1, "north"), (-2, -2, "east"),
        (-1, -2, "east"),
    ]
    # Ascend from y=6 to y=22 (17 steps = ~1 full wrap + 1 step)
    for i in range(17):
        dx, dz, facing = ring[i % len(ring)]
        sy = 6 + i
        sx, sz = cx + dx, cz + dz
        # Clear 3 blocks of headroom above each stair step!
        for hy in range(sy + 1, min(sy + 4, 26)):
            w.set(sx, hy, sz, "air")
        # Place stair step (full solid block underneath if needed so no floating)
        w.set(sx, sy, sz, f"stone_brick_stairs[facing={facing},half=bottom]")
        if sy > 6 and is_air(w.get(sx, sy - 1, sz)):
            w.set(sx, sy - 1, sz, "stone_bricks")
        # At y=14 landing (i==8), make a wide solid plank landing right beside the rampart doors
        if sy == 14:
            w.set(sx, sy, sz, "spruce_planks")
        if sy == 22:
            w.set(sx, sy, sz, "spruce_planks")

    # Cut clean stairwell openings in y=14 and y=22 floors right over the stair path (i=6..9 for y=14, i=14..16 for y=22)
    for i in range(5, 8):
        dx, dz, _ = ring[i % len(ring)]
        w.set(cx + dx, 14, cz + dz, "air")
    for i in range(13, 16):
        dx, dz, _ = ring[i % len(ring)]
        w.set(cx + dx, 22, cz + dz, "air")

    # 9. Cut Walkable Doorways connecting Courtyard (y=6..8) and Ramparts (y=15..17)!
    # Determine directions toward courtyard and toward the two curtain walls
    in_x = 1 if cx < 40 else -1
    in_z = 1 if cz < 40 else -1

    # Ground-floor courtyard doorway: diagonal/cardinal tunnel out to courtyard at y=6..8
    # Open along x-axis toward courtyard (e.g. for SW tower (11,69), +X is into South wall, -Z is into West wall;
    # the courtyard corner is at (15, 65)! So cut a diagonal/L passage to (cx + 4*in_x, cz + 4*in_z)!)
    # Even cleaner: cut straight through at (cx + 4*in_x..6*in_x, cz + 2*in_z) OR straight to (15, 65) etc.
    # Let's compute exact courtyard tile just outside the tower:
    # SW (11,69): inner corner of curtain walls is (15, 65). Tower wall at x=15, z=65 has dist=hypot(4,-4)=5.65!
    # So cutting a 2-wide diagonal tunnel from (cx + 2*in_x, cz + 2*in_z) to (cx + 5*in_x, cz + 5*in_z) hits the courtyard cleanly!
    for step in range(2, 7):
        tx = cx + step * in_x
        tz = cz + step * in_z
        for ox, oz in ((0, 0), (in_x, 0), (0, in_z)):
            w.set(tx + ox, 5, tz + oz, "stone_bricks")
            for y in (6, 7, 8):
                w.set(tx + ox, y, tz + oz, "air")
            w.set(tx + ox, 9, tz + oz, "stone_bricks")

    # Rampart-level doorways at y=15..17 opening onto BOTH adjacent curtain wall walks!
    # Cut ONLY through the outer masonry ring (dist > 3.0) so we NEVER clip the interior spiral staircase!
    for step in range(3, 8):
        tx = cx + step * in_x
        tz = cz + in_z
        for dz_off in (-1, 0, 1):
            if math.hypot(tx - cx, (tz + dz_off) - cz) > 3.0:
                w.set(tx, 14, tz + dz_off, "polished_andesite")
                for y in (15, 16, 17):
                    w.set(tx, y, tz + dz_off, "air")
    for step in range(3, 8):
        tx = cx + in_x
        tz = cz + step * in_z
        for dx_off in (-1, 0, 1):
            if math.hypot((tx + dx_off) - cx, tz - cz) > 3.0:
                w.set(tx + dx_off, 14, tz, "polished_andesite")
                for y in (15, 16, 17):
                    w.set(tx + dx_off, y, tz, "air")

    # 10. Tower Interior Furnishings & Lighting!
    # Ground floor (y=6): supply barrel, weapon rack, hanging lantern
    w.set(cx - in_x * 2, 6, cz - in_z * 2, "barrel[facing=up]")
    w.set(cx - in_x * 2, 6, cz - in_z, "chest[facing=north,type=single]")
    w.set(cx, 13, cz + in_z * 2, "lantern[hanging=true]")
    # Rampart floor (y=15): lantern + watch barrel
    w.set(cx - in_x * 2, 15, cz - in_z * 2, "barrel[facing=up]")
    w.set(cx, 21, cz + in_z * 2, "lantern[hanging=true]")
    # Watch Chamber (y=23): central watch table, lantern, chest, chair, hanging lanterns
    w.set(cx, 23, cz, "spruce_fence")
    w.set(cx, 24, cz, "lantern[hanging=false]")
    w.set(cx - in_x * 2, 23, cz, "chest[facing=east,type=single]")
    w.set(cx + in_x * 2, 23, cz, "barrel[facing=up]")
    w.set(cx, 23, cz - in_z * 2, "spruce_stairs[facing=north,half=bottom]")


def build_gatehouse_and_bridge(w: CastleWorld):
    """
    Grand South Gatehouse centered at x=40, z=65..76:
    - Twin Flanking Gate Towers: West (x=30..36, z=65..75) & East (x=44..50, z=65..75), height up to y=32
    - Vaulted Central Gate Archway: x=37..43, z=65..75, passage floor y=5, vaulted clearance y=6..12
    - Raised Iron-Bar Portcullis at z=74 (y=10..12, leaving clear 4-block walkable passage y=6..9!)
    - Gatehouse Winch & Guard Room above archway (x=31..49, y=14..20), directly connected to South Ramparts (y=14)!
    - Stone Arched Drawbridge & Causeway spanning the moat (x=36..44, z=76..80)
    """
    # 1. Twin Gate Towers solid base & shafts (y=0..25)
    for tx1, tx2 in ((30, 36), (44, 50)):
        w.fill(tx1, 0, 65, tx2, 5, 75, "deepslate_bricks")
        w.fill_masonry(tx1, 6, 65, tx2, 24, 75)
        # Battered front talus into moat (z=76, y=0..4)
        w.fill(tx1, 0, 76, tx2, 4, 76, "cobbled_deepslate")
        w.fill(tx1, 5, 76, tx2, 5, 76, "deepslate_brick_stairs[facing=north,half=bottom]")
        # Deepslate trim courses
        w.fill(tx1, 12, 65, tx2, 12, 75, "deepslate_bricks")
        w.fill(tx1, 21, 65, tx2, 21, 75, "deepslate_bricks")

        # Hollow Tower Interior Ground Guardrooms (y=6..13) & Upper Winch Rooms (y=15..20)
        w.clear(tx1 + 1, 6, 66, tx2 - 1, 13, 74)
        w.fill(tx1 + 1, 5, 66, tx2 - 1, 5, 74, "stone_bricks")
        w.fill(tx1 + 1, 14, 66, tx2 - 1, 14, 74, "spruce_planks")
        w.clear(tx1 + 1, 15, 66, tx2 - 1, 20, 74)
        w.fill(tx1 + 1, 21, 66, tx2 - 1, 21, 74, "spruce_planks")
        w.clear(tx1 + 1, 22, 66, tx2 - 1, 25, 74)

        # Crenellated Battlement Crown on Gate Towers (y=25..27) + Machicolation Corbels (y=24) + Steep Pitched Deepslate Roof (y=27..32)
        for x in range(tx1, tx2 + 1):
            if x % 2 == 0:
                w.set(x, 24, 76, "stone_brick_stairs[facing=north,half=top]")
                w.set(x, 25, 76, "deepslate_bricks")
                w.set(x, 24, 64, "stone_brick_stairs[facing=south,half=top]")
                w.set(x, 25, 64, "deepslate_bricks")
        for x in range(tx1, tx2 + 1):
            for z in range(65, 76):
                if x in (tx1, tx2) or z in (65, 75):
                    w.set(x, 25, z, "stone_bricks")
                    if (x + z) % 2 == 0:
                        w.set(x, 26, z, "stone_bricks")
                        w.set(x, 27, z, "deepslate_brick_slab[type=bottom]")
        # Pitched hip/gable spire over each gate tower (y=26..30)
        w.fill(tx1 + 1, 26, 66, tx2 - 1, 26, 74, "deepslate_tiles")
        w.fill(tx1 + 1, 27, 66, tx2 - 1, 27, 74, "deepslate_tiles")
        w.fill(tx1 + 2, 28, 67, tx2 - 2, 28, 73, "deepslate_tiles")
        w.fill(tx1 + 3, 29, 68, tx2 - 3, 29, 72, "deepslate_tiles")
        # Spire finial & lantern on each gate tower (resting solidly on y=29 ridge!)
        tcx = (tx1 + tx2) // 2
        w.set(tcx, 30, 70, "polished_deepslate")
        w.set(tcx, 31, 70, "gold_block")
        w.set(tcx, 32, 70, "iron_bars")
        w.set(tcx, 33, 70, "lantern[hanging=false]")

        # Exterior Arrow Slits & Royal Banners on South Face (z=75 / z=76)
        for y in (9, 10, 11, 17, 18, 19):
            w.set(tcx, y, 75, "deepslate_brick_wall")
        w.place_wall_banner(tcx, 15, 76, "red", "south", ROYAL_BANNER_NBT)
        w.place_wall_banner(tcx, 23, 76, "red", "south", ROYAL_BANNER_NBT)

        # Ground floor Guardhouse Door facing Courtyard (z=65)
        w.clear(tcx, 6, 65, tcx, 7, 65)
        w.place_door(tcx, 6, 65, "spruce_door", "south", "left")
        # Furnish ground guardrooms
        w.set(tx1 + 1, 6, 73, "barrel[facing=up]")
        w.set(tx2 - 1, 6, 73, "chest[facing=north,type=single]")
        w.set(tcx, 13, 70, "lantern[hanging=true]")

    # 2. Central Gatehouse Bridge & Winch Chamber spanning x=37..43, z=66..75
    w.fill(37, 0, 65, 43, 5, 75, "stone_bricks")
    # Paved stone road through the gatehouse
    w.fill(38, 5, 65, 42, 5, 75, "polished_andesite")
    # Solid masonry above arch (y=13..22)
    w.fill_masonry(37, 13, 66, 43, 22, 75)
    # Carve Central Archway Passage (x=37..43, y=6..12, z=65..75)
    w.clear(37, 6, 65, 43, 12, 75)
    # Sculpted vaulted stone arch ribs at z=66, 69, 72, 75
    for az in (66, 69, 72, 75):
        # Arch shoulders
        w.set(37, 10, az, "stone_brick_stairs[facing=west,half=top]")
        w.set(43, 10, az, "stone_brick_stairs[facing=east,half=top]")
        w.set(37, 11, az, "stone_bricks")
        w.set(43, 11, az, "stone_bricks")
        w.set(38, 11, az, "stone_brick_stairs[facing=west,half=top]")
        w.set(42, 11, az, "stone_brick_stairs[facing=east,half=top]")
        w.fill(37, 12, az, 39, 12, az, "stone_bricks")
        w.fill(41, 12, az, 43, 12, az, "stone_bricks")
        w.set(40, 12, az, "chiseled_stone_bricks")
    # Vaulted arch ceiling between ribs
    for az in range(66, 76):
        w.set(37, 12, az, "stone_bricks")
        w.set(43, 12, az, "stone_bricks")
        w.set(38, 12, az, "stone_brick_stairs[facing=west,half=top]")
        w.set(42, 12, az, "stone_brick_stairs[facing=east,half=top]")
    # Hanging lanterns inside the gate passage
    w.place_lantern(40, 12, 68, hanging=True)
    w.place_lantern(40, 12, 71, hanging=True)

    # Raised Iron-Bar Portcullis at z=74 (y=10..12, leaving y=6..9 completely open & walkable!)
    for px in range(38, 43):
        w.set(px, 11, 74, "iron_bars")
        w.set(px, 10, 74, "iron_bars")
        if px % 2 == 0:
            w.set(px, 9, 74, "dark_oak_fence")
    # Flanking decorative open heavy oak gate panels recessed at z=67
    for y in (6, 7, 8, 9):
        w.set(37, y, 67, "dark_oak_planks")
        w.set(43, y, 67, "dark_oak_planks")
    # Glowing lantern sconces flanking the outer gate arch (z=76)
    w.set(36, 9, 76, "stone_brick_wall")
    w.set(36, 10, 76, "lantern[hanging=false]")
    w.set(44, 9, 76, "stone_brick_wall")
    w.set(44, 10, 76, "lantern[hanging=false]")
    # Crest shield above central gate arch (z=76, y=15..19)
    w.set(40, 16, 75, "gold_block")
    w.place_wall_banner(40, 16, 76, "red", "south", ROYAL_BANNER_NBT)
    w.place_wall_banner(39, 16, 76, "yellow", "south")
    w.place_wall_banner(41, 16, 76, "yellow", "south")

    # 3. Gatehouse Winch & Guard Room (y=14 floor, y=15..20 interior) connecting South Curtain Walls!
    w.fill(36, 14, 67, 44, 14, 74, "spruce_planks")
    w.clear(36, 15, 67, 44, 20, 74)
    # Walkable arched doorways connecting West Rampart (x=29->31, z=67..69) & East Rampart (x=49->51, z=67..69)!
    for ax in (30, 50):
        w.fill(ax, 14, 67, ax, 14, 69, "polished_andesite")
        w.clear(ax, 15, 67, ax, 17, 69)
    # Interior connections between central winch room and flanking gate towers (x=36 and x=44)
    for ax in (36, 44):
        w.fill(ax, 14, 68, ax, 14, 70, "spruce_planks")
        w.clear(ax, 15, 68, ax, 17, 70)
    # Portcullis Winch Mechanism inside Winch Room (dark oak axle + iron bars + levers)
    w.fill(38, 16, 73, 42, 16, 73, "stripped_dark_oak_log[axis=x]")
    w.set(38, 15, 73, "stone_bricks")
    w.set(42, 15, 73, "stone_bricks")
    w.set(40, 15, 73, "iron_bars")
    w.set(39, 15, 72, "lever[face=floor,facing=north,powered=false]")
    w.set(41, 15, 72, "barrel[facing=up]")
    w.place_lantern(40, 20, 70, hanging=True)
    # Crenellated Bridge Battlement across top of Gatehouse (y=21..24)
    w.fill(37, 21, 66, 43, 21, 75, "polished_andesite")
    for x in range(37, 44):
        w.set(x, 22, 75, "stone_bricks")
        if x % 2 == 0:
            w.set(x, 23, 75, "stone_bricks")
            w.set(x, 24, 75, "deepslate_brick_slab[type=bottom]")
        w.set(x, 22, 66, "stone_brick_wall")
    # Ladder inside West Gate Tower from Rampart Winch Floor (y=15) up to Tower Roof (y=22)
    # Anchored to solid North Tower Wall at z=65 -> ladder placed at z=66 facing=south!
    w.clear(32, 21, 66, 32, 21, 66)
    for y in range(15, 22):
        w.set(32, y, 66, "ladder[facing=south]")

    # Twin Armored Gate Sentries standing guard flanking the inner Gatehouse archway!
    w.add_armor_stand(37.5, 6.0, 68.5, -90.0, "iron", "iron_sword")
    w.add_armor_stand(43.5, 6.0, 68.5, 90.0, "iron", "iron_sword")

    # 4. Grand South Stone Bridge & Timber Drawbridge (x=36..44, z=76..80)
    # Stone bridge piers rising cleanly from moat bed (y=0..4)
    for bx in (36, 44):
        w.fill(bx, 0, 76, bx, 5, 80, "deepslate_bricks")
    w.fill(37, 4, 76, 43, 4, 80, "stone_bricks")
    # Arched opening under bridge for moat water continuity at z=76 (wait: moat is z=71..76, bank is z=77..80!)
    # Drawbridge timber deck at y=5 across z=76..78, stone ramp/step down to meadow y=4 at z=79..80!
    w.fill(37, 5, 76, 43, 5, 78, "dark_oak_planks")
    w.fill(37, 5, 79, 43, 5, 79, "stone_brick_stairs[facing=north,half=bottom]")
    w.fill(37, 4, 79, 43, 4, 80, "polished_andesite")
    # Clear headroom over drawbridge
    w.clear(37, 6, 76, 43, 10, 80)
    # Low crenellated bridge parapets & lantern pedestals
    for bx in (36, 44):
        w.fill(bx, 6, 76, bx, 6, 79, "stone_brick_wall")
        w.set(bx, 5, 80, "stone_bricks")
        w.set(bx, 6, 80, "chiseled_stone_bricks")
        w.set(bx, 7, 80, "lantern[hanging=false]")
    # Drawbridge iron-bar lifting chains angling up into the gatehouse wall at x=37 & x=43
    for bx in (37, 43):
        w.set(bx, 6, 77, "iron_bars")
        w.set(bx, 7, 77, "iron_bars")
        w.set(bx, 8, 76, "iron_bars")
        w.set(bx, 9, 76, "iron_bars")


def build_courtyard(w: CastleWorld):
    """
    Richly detailed medieval bailey/courtyard (y=5 ground):
    - Textured cobblestone & stone path paving
    - Grand central royal processional road from Gatehouse (z=65) to Keep Entrance (z=44)
    - Central Octagonal Stone Fountain & Well at (40, 54)
    - West Courtyard: Blacksmith Forge (x=16..24, z=52..60) + Archery Range (x=18..31, z=46..50)
    - East Courtyard: Royal Stables (x=55..64, z=51..61) + Herb & Flower Garden (x=47..53, z=47..52)
    - Courtyard-to-Rampart Stone Staircases along inner West & East Curtain Walls
    - Twin Arched Stone Skybridges at y=14 linking Keep Floor 2 directly to West & East Curtain Walls!
    """
    # 1. Courtyard base textured pavement (x=15..65, z=15..65, y=5)
    w.fill_mix(15, 5, 15, 65, 5, 65, [
        ("cobblestone", 48),
        ("stone_bricks", 24),
        ("andesite", 16),
        ("mossy_cobblestone", 8),
        ("gravel", 4),
    ])

    # Grand Royal Processional Avenue (x=37..43, z=45..65)
    w.fill(37, 5, 45, 43, 5, 65, "polished_andesite")
    for z in range(45, 66):
        w.set(37, 5, z, "deepslate_bricks")
        w.set(43, 5, z, "deepslate_bricks")
    # Cross avenue connecting West & East yards (z=53..55, x=17..63)
    w.fill(17, 5, 53, 63, 5, 55, "polished_andesite")

    # 2. Central Octagonal Stone Fountain at (40, 54)
    fcx, fcz = 40, 54
    for dx in range(-3, 4):
        for dz in range(-3, 4):
            dist = math.hypot(dx, dz)
            if 2.3 < dist <= 3.3:
                w.set(fcx + dx, 5, fcz + dz, "stone_bricks")
                w.set(fcx + dx, 6, fcz + dz, "stone_brick_stairs[facing=north,half=bottom]" if dz == 3 else
                      ("stone_brick_stairs[facing=south,half=bottom]" if dz == -3 else
                       ("stone_brick_stairs[facing=west,half=bottom]" if dx == 3 else
                        ("stone_brick_stairs[facing=east,half=bottom]" if dx == -3 else "stone_bricks"))))
            elif dist <= 2.3:
                w.set(fcx + dx, 5, fcz + dz, "deepslate_bricks")
                w.set(fcx + dx, 6, fcz + dz, "water")
    # Ensure basin corners are solid so water is 100% enclosed!
    for dx in range(-3, 4):
        for dz in range(-3, 4):
            if w.get(fcx + dx, 6, fcz + dz) == "minecraft:water":
                for nx, nz in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    if is_air(w.get(fcx + dx + nx, 6, fcz + dz + nz)):
                        w.set(fcx + dx + nx, 6, fcz + dz + nz, "stone_bricks")
    # Central fountain spire
    w.set(fcx, 6, fcz, "chiseled_stone_bricks")
    w.set(fcx, 7, fcz, "stone_brick_wall")
    w.set(fcx, 8, fcz, "chiseled_stone_bricks")
    w.set(fcx, 9, fcz, "lantern[hanging=false]")

    # Flanking Courtyard Lantern Posts along Processional Road
    for lx in (35, 45):
        for lz in (48, 61):
            w.set(lx, 6, lz, "deepslate_bricks")
            w.set(lx, 7, lz, "spruce_fence")
            w.set(lx, 8, lz, "spruce_fence")
            w.set(lx, 9, lz, "lantern[hanging=false]")

    # Cozy Spruce Courtyard Benches facing the Central Fountain
    for bx, bf in ((36, "west"), (44, "east")):
        for bz in (51, 57):
            w.set(bx, 6, bz, f"spruce_stairs[facing={bf},half=bottom]")
    for bz, bf in ((50, "north"), (58, "south")):
        w.set(39, 6, bz, f"spruce_stairs[facing={bf},half=bottom]")
        w.set(41, 6, bz, f"spruce_stairs[facing={bf},half=bottom]")

    # Medieval Market / Provision Stall in SW Courtyard (x=27..32, z=58..61)
    for px, pz in ((27, 58), (32, 58), (27, 61), (32, 61)):
        w.fill(px, 6, pz, px, 8, pz, "spruce_fence")
    # Red & white striped wool market awning (y=9)
    for x in range(27, 33):
        wool = "red_wool" if x % 2 == 0 else "white_wool"
        for z in range(58, 62):
            w.set(x, 9, z, wool)
    # Market counter & wares
    w.fill(28, 6, 60, 31, 6, 60, "spruce_planks")
    w.set(28, 7, 60, "cake")
    w.set(29, 7, 60, "pumpkin")
    w.set(30, 7, 60, "melon")
    w.set(31, 7, 60, "flower_pot")
    w.set(28, 6, 59, "barrel[facing=up]")
    w.set(31, 6, 59, "chest[facing=north,type=single]")
    w.place_lantern(29, 8, 59, hanging=True)

    # Lush Custom Courtyard Oak Tree in SE Courtyard Plaza (centered at x=50, z=60)
    w.fill(49, 5, 59, 51, 5, 61, "grass_block")
    for x in (48, 52):
        for z in range(59, 62):
            w.set(x, 6, z, "stone_brick_slab[type=bottom]")
    for z in (58, 62):
        for x in range(49, 52):
            w.set(x, 6, z, "stone_brick_slab[type=bottom]")
    w.fill(50, 6, 60, 50, 9, 60, "oak_log")
    for dy, rad in ((0, 2.4), (1, 2.6), (2, 1.8), (3, 1.1)):
        ty = 9 + dy
        for dx in range(-3, 4):
            for dz in range(-3, 4):
                if math.hypot(dx, dz) <= rad and not (dx == 0 and dz == 0 and dy == 0):
                    w.set(50 + dx, ty, 60 + dz, "oak_leaves[persistent=true]")
    w.place_lantern(50, 8, 58, hanging=True)
    w.set(49, 6, 60, "red_tulip")
    w.set(51, 6, 60, "cornflower")

    # 3. WEST COURTYARD: Blacksmith Forge & Timber Awning (x=16..24, z=54..61)
    w.fill(16, 5, 54, 24, 5, 61, "cobblestone")
    # Forge back stone hearth & chimney (x=16..18, z=56..59)
    w.fill(16, 6, 56, 18, 9, 59, "cobblestone")
    w.fill(16, 10, 57, 17, 12, 58, "cobblestone")
    w.set(16, 13, 57, "campfire[lit=true]")  # Chimney smoke!
    # Hearth opening facing east (x=18, z=57..58)
    w.set(17, 6, 57, "campfire[lit=true]")
    w.set(17, 6, 58, "blast_furnace[facing=east,lit=true]")
    w.set(18, 6, 57, "iron_bars")
    w.clear(18, 7, 57, 18, 8, 58)
    w.set(17, 7, 57, "air")
    w.set(17, 7, 58, "air")
    # Timber awning posts & sloped spruce roof (y=9..10)
    for px, pz in ((16, 54), (24, 54), (16, 61), (24, 61)):
        w.fill(px, 6, pz, px, 9, pz, "dark_oak_log")
    for x in range(16, 25):
        for z in range(54, 62):
            if not (16 <= x <= 17 and 57 <= z <= 58):
                w.set(x, 10, z, "spruce_slab[type=bottom]" if x >= 21 else "spruce_planks")
    # Forge furnishings: anvil, grindstone, water cauldron, crafting table, coal/iron crates, lantern
    w.set(20, 6, 57, "anvil[facing=north]")
    w.set(20, 6, 59, "water_cauldron[level=3]")
    w.set(22, 6, 59, "grindstone[face=floor,facing=west]")
    w.set(22, 6, 56, "smithing_table")
    w.set(19, 6, 60, "barrel[facing=up]")
    w.set(20, 6, 60, "coal_block")
    w.set(21, 6, 60, "iron_block")
    w.place_lantern(21, 9, 57, hanging=True)
    w.add_armor_stand(23.5, 6.0, 55.5, 90.0, "iron", "iron_sword")

    # 4. WEST COURTYARD: Archery Range & Training Yard (x=17..32, z=46..51)
    w.fill(17, 5, 46, 32, 5, 51, "coarse_dirt")
    # Two archery targets at West end (x=17..18, z=47 & z=50)
    for tz in (47, 50):
        w.set(17, 6, tz, "hay_block[axis=y]")
        w.set(17, 7, tz, "target")
        w.set(17, 6, tz + 1, "hay_block[axis=y]")
    # Shooting fence line at x=29 & training dummy armor stand
    for tz in (47, 48, 49, 50):
        w.set(29, 6, tz, "spruce_slab[type=bottom]")
    w.set(31, 6, 47, "barrel[facing=up]")
    w.set(31, 6, 50, "chest[facing=west,type=single]")
    w.add_armor_stand(25.5, 6.0, 49.5, -90.0, "leather", "wooden_sword")

    # 5. EAST COURTYARD: Royal Stables (x=55..64, z=52..62)
    w.fill(55, 5, 52, 64, 5, 62, "coarse_dirt")
    # Back & side walls
    w.fill(64, 6, 52, 64, 9, 62, "spruce_planks")
    w.fill(55, 6, 52, 64, 9, 52, "spruce_planks")
    w.fill(55, 6, 62, 64, 9, 62, "spruce_planks")
    # Dark oak timber frame posts
    for px in (55, 60, 64):
        for pz in (52, 55, 59, 62):
            if px == 55 or px == 64 or pz in (52, 62):
                w.fill(px, 6, pz, px, 9, pz, "dark_oak_log")
    # 3 Horse Stall Dividers & Gates (open on West side x=55..56)
    for dz in (55, 59):
        w.fill(58, 6, dz, 63, 7, dz, "spruce_fence")
    for sz in (53, 54, 56, 57, 58, 60, 61):
        w.set(58, 6, sz, "spruce_fence_gate[facing=west,open=false]" if sz in (54, 57, 60) else "spruce_fence")
    # Hay bales, water troughs, barrels inside stalls
    for sz in (53, 56, 61):
        w.set(63, 6, sz, "hay_block[axis=y]")
        w.set(62, 6, sz, "water_cauldron[level=3]")
    w.set(63, 6, 58, "hay_block[axis=y]")
    w.set(63, 7, 58, "hay_block[axis=y]")
    w.set(56, 6, 53, "barrel[facing=up]")
    w.set(56, 6, 61, "barrel[facing=up]")
    # Sloped dark-oak & spruce pitched roof over stables (y=10..12) resting solidly on gable walls
    w.fill(55, 10, 52, 64, 10, 62, "spruce_planks")
    w.fill(58, 11, 52, 64, 11, 62, "dark_oak_planks")
    w.fill(61, 12, 52, 64, 12, 62, "dark_oak_planks")
    # Sloped eave stairs along front edge
    for z in range(52, 63):
        w.set(55, 10, z, "dark_oak_stairs[facing=east,half=bottom]")
        w.set(58, 11, z, "dark_oak_stairs[facing=east,half=bottom]")
        w.set(61, 12, z, "dark_oak_stairs[facing=east,half=bottom]")
    # Hang lanterns under stable eaves
    w.place_lantern(57, 9, 54, hanging=True)
    w.place_lantern(57, 9, 60, hanging=True)

    # 6. EAST COURTYARD: Herb & Royal Flower Garden (x=47..53, z=46..51)
    w.fill(47, 5, 46, 53, 5, 51, "grass_block")
    # Stone brick edging around garden
    for x in range(47, 54):
        w.set(x, 6, 46, "stone_brick_slab[type=bottom]")
        w.set(x, 6, 51, "stone_brick_slab[type=bottom]")
    for z in range(47, 51):
        w.set(47, 6, z, "stone_brick_slab[type=bottom]")
        w.set(53, 6, z, "stone_brick_slab[type=bottom]")
    # Walkable central stone cross-path & flowers
    w.set(50, 6, 46, "air")
    w.set(50, 6, 51, "air")
    w.fill(50, 5, 46, 50, 5, 51, "polished_andesite")
    garden_flowers = [
        (48, 47, "red_tulip"), (49, 47, "allium"), (48, 48, "blue_orchid"), (49, 48, "poppy"),
        (48, 49, "cornflower"), (49, 49, "white_tulip"), (48, 50, "red_tulip"), (49, 50, "oxeye_daisy"),
        (51, 47, "blue_orchid"), (52, 47, "red_tulip"), (51, 48, "allium"), (52, 48, "dandelion"),
        (51, 49, "white_tulip"), (52, 49, "cornflower"), (51, 50, "poppy"), (52, 50, "red_tulip"),
    ]
    for fx, fz, fl in garden_flowers:
        w.set(fx, 6, fz, fl)
    # Small manicured oak topiary tree at garden corner (52, 47 -> put at 53, 46 pedestal? No, at (48, 48) replace flower)
    w.set(52, 6, 48, "oak_fence")
    w.set(52, 7, 48, "oak_leaves[persistent=true]")
    w.set(52, 8, 48, "oak_leaves[persistent=true]")
    w.set(48, 6, 48, "oak_fence")
    w.set(48, 7, 48, "oak_leaves[persistent=true]")
    w.set(48, 8, 48, "oak_leaves[persistent=true]")

    # 7. COURTYARD-TO-RAMPART STONE STAIRCASES (West x=15..16, East x=64..65, z=35..44)
    # Ascending South-to-North from Courtyard (y=5, z=45) up to Rampart Walk (y=14, z=36)!
    # 9 steps: z=44 (y=6) -> z=36 (y=14), landing at z=35 (y=14) connecting directly onto the curtain wall walk!
    for sx1, sx2, rail_x, wall_x in ((15, 16, 17, 14), (64, 65, 63, 66)):
        for i in range(9):
            sz = 44 - i
            sy = 6 + i
            # Solid masonry support beneath stairs
            w.fill(sx1, 5, sz, sx2, sy - 1, sz, "stone_bricks")
            w.fill(sx1, sy, sz, sx2, sy, sz, "stone_brick_stairs[facing=north,half=bottom]")
            # Clear headroom above stairs
            w.clear(sx1, sy + 1, sz, sx2, sy + 4, sz)
            # Stone railing on inner side
            w.fill(rail_x, 5, sz, rail_x, sy - 1, sz, "stone_bricks")
            w.set(rail_x, sy, sz, "stone_brick_wall")
        # Landing at z=34..35 connecting to rampart at y=14
        w.fill(sx1, 5, 34, sx2, 13, 35, "stone_bricks")
        w.fill(sx1, 14, 34, sx2, 14, 35, "polished_andesite")
        w.clear(sx1, 15, 34, sx2, 18, 35)
        w.fill(wall_x, 14, 34, wall_x, 14, 36, "polished_andesite")
        w.clear(wall_x, 15, 34, wall_x, 18, 36)
        w.set(rail_x, 14, 35, "stone_bricks")
        w.set(rail_x, 15, 35, "stone_brick_wall")
        w.set(rail_x, 16, 35, "lantern[hanging=false]")

    # 8. TWIN ARCHED STONE SKYBRIDGES (y=14) connecting Keep Floor 2 directly to West & East Curtain Walls!
    # West Skybridge: x=14..21, z=21..23; East Skybridge: x=59..66, z=21..23
    for bx1, bx2 in ((14, 21), (59, 66)):
        # Walkable bridge deck at y=14
        w.fill(bx1, 14, 21, bx2, 14, 23, "polished_andesite")
        w.clear(bx1, 15, 21, bx2, 18, 23)
        # Parapet railings on north (z=21) and south (z=23) sides? Wait: make deck z=20..24 so z=21..23 is 3 wide walkable!
        w.fill(bx1, 14, 20, bx2, 14, 24, "stone_bricks")
        w.fill(bx1, 14, 21, bx2, 14, 23, "polished_andesite")
        w.fill(bx1, 15, 20, bx2, 15, 20, "stone_brick_wall")
        w.fill(bx1, 15, 24, bx2, 15, 24, "stone_brick_wall")
        # Sculpted stone arch beneath bridge (y=11..13) leaving full walkable clearance in side lanes (y=6..10)!
        w.fill(bx1, 13, 20, bx2, 13, 24, "stone_bricks")
        w.clear(bx1 + 1, 13, 21, bx2 - 1, 13, 23)
        # Corbel arch ends
        w.fill(bx1 + 1, 12, 20, bx1 + 1, 12, 24, "stone_brick_stairs[facing=west,half=top]")
        w.fill(bx2 - 1, 12, 20, bx2 - 1, 12, 24, "stone_brick_stairs[facing=east,half=top]")
        w.fill(bx1 + 2, 13, 20, bx1 + 2, 13, 24, "stone_brick_stairs[facing=west,half=top]")
        w.fill(bx2 - 2, 13, 20, bx2 - 2, 13, 24, "stone_brick_stairs[facing=east,half=top]")
        # Lanterns on bridge parapet center
        midx = (bx1 + bx2) // 2
        w.set(midx, 16, 20, "lantern[hanging=false]")
        w.set(midx, 16, 24, "lantern[hanging=false]")
