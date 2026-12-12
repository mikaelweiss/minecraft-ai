import math
from castle_lib import CastleWorld, AIR, DIR_DELTA, OPPOSITE, block_hash


def build_terrain_and_moat(w: CastleWorld):
    # Base solid foundation across entire schematic
    w.fill(0, 0, 0, w.w - 1, 1, w.l - 1, "stone")
    w.fill(0, 2, 0, w.w - 1, 5, w.l - 1, "dirt")
    w.fill(0, 6, 0, w.w - 1, 6, w.l - 1, "grass_block")

    # Carve water moat channel around the outer fortress (walls at X=11..62, Z=9..63; towers bulge 5 blocks)
    towers = [(11.5, 11.5), (61.5, 11.5), (11.5, 62.5), (61.5, 62.5)]
    for x in range(w.w):
        for z in range(w.l):
            # Inside fortress footprint?
            in_main = (10 <= x <= 63) and (8 <= z <= 64)
            in_gate = (25 <= x <= 48) and (58 <= z <= 70)
            in_tower = any(math.hypot(x - cx, z - cz) <= 6.2 for cx, cz in towers)
            inside = in_main or in_gate or in_tower

            # Outer bank limit
            near_main = (3 <= x <= 70) and (2 <= z <= 73)
            near_tower = any(math.hypot(x - cx, z - cz) <= 9.4 for cx, cz in towers)
            in_moat = (near_main or near_tower) and not inside

            if in_moat:
                w.set(x, 2, z, w.courtyard_paving(x, 2, z))
                w.set(x, 3, z, "water", level="0")
                w.set(x, 4, z, "water", level="0")
                w.clear(x, 5, z, x, 6, z)
            elif inside:
                # Stone foundation beneath castle interior
                w.fill(x, 2, z, x, 5, z, w.stone_masonry)
                w.set(x, 6, z, w.courtyard_paving(x, 6, z))
            else:
                # Natural grass bank variation + occasional wildflowers
                h = block_hash(x, 6, z, 313) % 100
                if h < 12:
                    w.set(x, 6, z, "moss_block")
                if h < 9 and not (31 <= x <= 42 and z >= 73):
                    w.set(x, 7, z, "short_grass")
                elif h == 10 and not (31 <= x <= 42 and z >= 73):
                    w.set(x, 7, z, "poppy")
                elif h == 11 and not (31 <= x <= 42 and z >= 73):
                    w.set(x, 7, z, "dandelion")

    # Stone revetment edging on outer moat rim
    for x in range(2, w.w - 2):
        for z in range(1, w.l - 2):
            if w.get_id(x, 6, z) in ("minecraft:grass_block", "minecraft:moss_block"):
                adj_water = any(
                    w.get_id(x + dx, 4, z + dz) == "minecraft:water"
                    for dx, dz in [(-1, 0), (1, 0), (0, -1), (0, 1)]
                )
                if adj_water:
                    for y in range(2, 6):
                        w.set(x, y, z, w.stone_masonry(x, y, z, wet_y=7))

    # South approach cobblestone road (Z=74..78, X=34..39)
    for z in range(74, w.l):
        for x in range(34, 40):
            w.set(x, 6, z, w.courtyard_paving(x, 6, z))
            w.clear(x, 7, z, x, 10, z)
        w.set(33, 6, z, "stone_bricks")
        w.set(40, 6, z, "stone_bricks")

    # Grand Arched Stone Bridge over South Moat (Z=68..74, X=33..40)
    for z in range(68, 75):
        for x in range(34, 40):
            w.set(x, 6, z, w.courtyard_paving(x, 6, z))
            w.clear(x, 7, z, x, 12, z)
        # Bridge deck support & arch underside
        if z in (68, 74):
            w.fill(33, 2, z, 40, 6, z, w.stone_masonry)
        elif z in (69, 73):
            w.fill(33, 2, z, 33, 6, z, w.stone_masonry)
            w.fill(40, 2, z, 40, 6, z, w.stone_masonry)
            for x in range(34, 40):
                w.set(x, 5, z, "stone_brick_stairs", facing="north" if z == 69 else "south", half="top", shape="straight")
        else:
            for x in (33, 40):
                w.set(x, 6, z, "stone_bricks")
                w.set(x, 5, z, "deepslate_bricks")
            for x in range(34, 40):
                w.set(x, 5, z, "stone_brick_slab", type="top", waterlogged="false")

        # Parapet walls & lanterns along bridge edges
        for x in (33, 40):
            if z in (69, 71, 73):
                w.set(x, 7, z, "stone_bricks")
                w.set(x, 8, z, "stone_brick_slab", type="bottom", waterlogged="false")
                if z in (69, 73):
                    w.set(x, 8, z, "stone_brick_wall")
                    w.place_lantern(x, 9, z, hanging=False)
            else:
                w.set(x, 7, z, "stone_brick_wall")

    # Approach banners/pillars at bridge entrance (Z=76)
    for x in (32, 41):
        w.fill(x, 6, 76, x, 9, 76, "stone_bricks")
        w.set(x, 10, 76, "chiseled_stone_bricks")
        w.place_lantern(x, 11, 76, hanging=False)
        w.place_wall_banner(x, 9, 77, "south", "red")
        w.place_wall_banner(x, 8, 77, "south", "yellow")

    # Flanking custom medieval oak trees on the outer South approach banks
    for tx, tz in [(25, 76), (48, 76)]:
        w.fill(tx, 7, tz, tx, 10, tz, "oak_log", axis="y")
        for dx in range(-2, 3):
            for dz in range(-2, 3):
                for dy in (10, 11):
                    if abs(dx) + abs(dz) <= 3 and not (dx == 0 and dz == 0 and dy == 10):
                        w.set(tx + dx, dy, tz + dz, "oak_leaves", persistent="true", distance="1", waterlogged="false")
        for dx in range(-1, 2):
            for dz in range(-1, 2):
                if abs(dx) + abs(dz) <= 1:
                    w.set(tx + dx, 12, tz + dz, "oak_leaves", persistent="true", distance="1", waterlogged="false")
                    if dx == 0 and dz == 0:
                        w.set(tx, 13, tz, "oak_leaves", persistent="true", distance="1", waterlogged="false")


def _crenellate_segment(w: CastleWorld, coords: list[tuple[int, int]], wall_y: int, out_dir: str):
    """Build machicolations at wall_y-1, parapet floor at wall_y, crenellated merlons at wall_y+1..wall_y+3."""
    odx, _, odz = DIR_DELTA[out_dir]
    in_dir = OPPOSITE[out_dir]
    for i, (x, z) in enumerate(coords):
        # Overhanging machicolation corbels on outside face
        ox, oz = x + odx, z + odz
        if i % 2 == 0:
            w.place_corbel(ox, wall_y - 1, oz, in_dir, "deepslate_brick_stairs")
        else:
            w.set(ox, wall_y - 1, oz, "deepslate_brick_slab", type="top", waterlogged="false")
        # Parapet coping
        w.set(ox, wall_y, oz, "deepslate_bricks")
        if i % 2 == 0:
            w.set(ox, wall_y + 1, oz, w.stone_masonry(ox, wall_y + 1, oz))
            w.set(ox, wall_y + 2, oz, "stone_bricks")
            w.set(ox, wall_y + 3, oz, "polished_andesite_slab", type="bottom", waterlogged="false")
        else:
            # Embrasure waist wall
            w.set(ox, wall_y + 1, oz, "stone_brick_slab", type="bottom", waterlogged="false")
        # Torch/lantern stanchions every 8 blocks along inner guard rail (out of walkway!)
        if i % 8 == 4:
            ix, iz = x - odx * 3, z - odz * 3
            if w.get_id(ix, wall_y, iz) != "minecraft:air":
                w.set(ix, wall_y + 1, iz, "stone_brick_wall")
                w.place_lantern(ix, wall_y + 2, iz, hanging=False)


def build_curtain_walls(w: CastleWorld):
    # Four massive 4-block-thick curtain walls, walkway deck at Y=16
    # West wall: X=11..14, Z=15..58 (outer face X=11, inner face X=14)
    w.fill(11, 2, 15, 14, 16, 58, w.stone_masonry)
    # East wall: X=59..62, Z=15..58 (outer face X=62, inner face X=59)
    w.fill(59, 2, 15, 62, 16, 58, w.stone_masonry)
    # North wall: X=15..58, Z=9..12 (outer face Z=9, inner face Z=12)
    w.fill(15, 2, 9, 58, 16, 12, w.stone_masonry)
    # South wall: X=15..26 & X=47..58, Z=60..63 (outer face Z=63, inner face Z=60)
    w.fill(15, 2, 60, 26, 16, 63, w.stone_masonry)
    w.fill(47, 2, 60, 58, 16, 63, w.stone_masonry)

    # Deepslate plinth at Y=5..6 and horizontal stringcourse belt at Y=12 on exterior faces
    for z in range(16, 58):
        w.set(11, 5, z, "deepslate_bricks")
        w.set(11, 12, z, "polished_deepslate")
        w.set(62, 5, z, "deepslate_bricks")
        w.set(62, 12, z, "polished_deepslate")
    for x in range(16, 58):
        w.set(x, 5, 9, "deepslate_bricks")
        w.set(x, 12, 9, "polished_deepslate")
    for x in list(range(16, 26)) + list(range(48, 58)):
        w.set(x, 5, 63, "deepslate_bricks")
        w.set(x, 12, 63, "polished_deepslate")

    # External buttresses & arrow slits along West/East/North/South walls
    for z in range(20, 55, 6):
        for bx, out in [(10, "west"), (63, "east")]:
            w.fill(bx, 2, z, bx, 13, z + 1, w.stone_masonry)
            w.set(bx, 14, z, "deepslate_brick_stairs", facing=OPPOSITE[out], half="bottom", shape="straight")
            w.set(bx, 14, z + 1, "deepslate_brick_stairs", facing=OPPOSITE[out], half="bottom", shape="straight")
        # Recessed arrow slits between buttresses
        sz = z + 3
        if sz < 55:
            for wx in (11, 62):
                w.set(wx, 9, sz, "stone_brick_wall")
                w.set(wx, 10, sz, "stone_brick_wall")
                w.set(wx, 11, sz, "stone_brick_wall")

    for x in [19, 25, 48, 54]:
        w.fill(x, 2, 8, x + 1, 13, 8, w.stone_masonry)
        w.set(x, 14, 8, "deepslate_brick_stairs", facing="south", half="bottom", shape="straight")
        w.set(x + 1, 14, 8, "deepslate_brick_stairs", facing="south", half="bottom", shape="straight")

    for x in [20, 52]:
        w.fill(x, 2, 64, x + 1, 13, 64, w.stone_masonry)
        w.set(x, 14, 64, "deepslate_brick_stairs", facing="north", half="bottom", shape="straight")
        w.set(x + 1, 14, 64, "deepslate_brick_stairs", facing="north", half="bottom", shape="straight")

    # Walkways at Y=16 (paved with polished andesite + stone bricks) + inner low guard rail
    for z in range(16, 58):
        for x in (12, 13):
            w.set(x, 16, z, "polished_andesite" if (x + z) % 2 == 0 else "stone_bricks")
        w.set(14, 17, z, "stone_brick_wall")
        for x in (60, 61):
            w.set(x, 16, z, "polished_andesite" if (x + z) % 2 == 0 else "stone_bricks")
        w.set(59, 17, z, "stone_brick_wall")

    for x in range(16, 58):
        for z in (10, 11):
            w.set(x, 16, z, "polished_andesite" if (x + z) % 2 == 0 else "stone_bricks")
    for x in list(range(16, 26)) + list(range(48, 58)):
        for z in (61, 62):
            w.set(x, 16, z, "polished_andesite" if (x + z) % 2 == 0 else "stone_bricks")
        w.set(x, 17, 60, "stone_brick_wall")

    # Crenellations + machicolations
    _crenellate_segment(w, [(11, z) for z in range(17, 57)], 16, "west")
    _crenellate_segment(w, [(62, z) for z in range(17, 57)], 16, "east")
    _crenellate_segment(w, [(x, 9) for x in range(17, 57)], 16, "north")
    _crenellate_segment(w, [(x, 63) for x in range(17, 26)], 16, "south")
    _crenellate_segment(w, [(x, 63) for x in range(48, 57)], 16, "south")


def _build_single_corner_tower(w: CastleWorld, cx_lo: int, cz_lo: int, deck_y: int, roof_h: int, corner_name: str):
    """Build a rounded polygonal corner tower with interior spiral stair from Y=6 to deck_y."""
    cx = cx_lo + 0.5
    cz = cz_lo + 0.5
    outer_r = 5.4
    inner_r = 3.3

    # Clear tower interior & build stone drum from Y=2..deck_y
    for x in range(cx_lo - 6, cx_lo + 8):
        for z in range(cz_lo - 6, cz_lo + 8):
            d = math.hypot(x - cx, z - cz)
            if d <= outer_r:
                for y in range(2, deck_y + 1):
                    if d <= inner_r and y >= 7:
                        w.set(x, y, z, AIR)
                    else:
                        if y == 5 or y == 12 or y == deck_y - 2:
                            w.set(x, y, z, "deepslate_bricks")
                        else:
                            w.set(x, y, z, w.stone_masonry(x, y, z, wet_y=7))
                # Ground floor inside tower at Y=6
                if d <= inner_r:
                    w.set(x, 6, z, "polished_andesite" if (x + z) % 2 == 0 else "stone_bricks")

    # Arrow slits around outer drum at Y=9..11 and Y=18..20
    for wy in (9, 18):
        if wy + 2 >= deck_y - 1:
            continue
        for dx, dz in [(0, -5), (1, -5), (0, 5), (1, 5), (-5, 0), (-5, 1), (5, 0), (5, 1)]:
            # Put single centered arrow slit per face
            if (dx, dz) in [(0, -5), (0, 5), (-5, 0), (5, 0)]:
                tx, tz = cx_lo + dx, cz_lo + dz
                # Only carve on exterior-facing sides
                for sy in range(wy, wy + 3):
                    if math.hypot(tx - cx, tz - cz) <= outer_r:
                        w.set(tx, sy, tz, "stone_brick_wall")

    # Overhanging machicolated battlement ring at deck_y-1..deck_y+3
    for x in range(cx_lo - 7, cx_lo + 9):
        for z in range(cz_lo - 7, cz_lo + 9):
            d = math.hypot(x - cx, z - cz)
            if outer_r - 0.8 <= d <= outer_r + 1.0:
                ang_idx = int(round((math.atan2(z - cz, x - cx) + math.pi) / (math.pi / 8)))
                if d > outer_r - 0.1:
                    w.set(x, deck_y - 1, z, "deepslate_bricks")
                    w.set(x, deck_y, z, "deepslate_bricks")
                    if ang_idx % 2 == 0:
                        w.set(x, deck_y + 1, z, w.stone_masonry(x, deck_y + 1, z))
                        w.set(x, deck_y + 2, z, "stone_bricks")
                        w.set(x, deck_y + 3, z, "polished_andesite_slab", type="bottom", waterlogged="false")
                    else:
                        w.set(x, deck_y + 1, z, "stone_brick_slab", type="bottom", waterlogged="false")
            elif d <= outer_r - 0.8:
                # Battlement floor at deck_y (stairwell hole stays open)
                if d > 2.2:
                    w.set(x, deck_y, z, "polished_andesite" if (x + z) % 2 == 0 else "stone_bricks")
                # Clear battlement headroom
                w.clear(x, deck_y + 1, z, x, deck_y + 4, z)

    # Corner tower wall lanterns on battlement deck
    for dx, dz in [(-3, -3), (4, -3), (-3, 4), (4, 4)]:
        lx, lz = cx_lo + dx, cz_lo + dz
        if math.hypot(lx - cx, lz - cz) <= outer_r - 0.6:
            w.set(lx, deck_y + 1, lz, "stone_brick_wall")
            w.place_lantern(lx, deck_y + 2, lz, hanging=False)

    # Steep Conical Slate Roof perched on 4 stone pillars so battlement deck stays walkable!
    roof_base_y = deck_y + 4
    pillar_offsets = [(-2, -3), (3, -3), (-2, 4), (3, 4), (-3, -2), (-3, 3), (4, -2), (4, 3)]
    for dx, dz in pillar_offsets:
        px, pz = cx_lo + dx, cz_lo + dz
        if 3.2 <= math.hypot(px - cx, pz - cz) <= 4.8:
            w.fill(px, deck_y + 1, pz, px, roof_base_y, pz, "deepslate_bricks")

    for dy in range(roof_h + 1):
        ry = roof_base_y + dy
        if ry >= w.h - 2:
            break
        frac = dy / max(1, roof_h)
        r_curr = (outer_r + 0.9) * (1.0 - frac * 0.92)
        for x in range(cx_lo - 7, cx_lo + 9):
            for z in range(cz_lo - 7, cz_lo + 9):
                d = math.hypot(x - cx, z - cz)
                if d <= r_curr:
                    if d >= r_curr - 1.35 or dy >= roof_h - 1:
                        w.set(x, ry, z, w.slate_block(x, ry, z))
                    elif dy == 0:
                        w.set(x, ry, z, "dark_oak_planks")

    # Iron-bar spire & pennant finial at peak
    peak_y = min(w.h - 4, roof_base_y + roof_h + 1)
    for x in (cx_lo, cx_lo + 1):
        for z in (cz_lo, cz_lo + 1):
            w.set(x, peak_y - 1, z, "polished_deepslate")
    w.set(cx_lo, peak_y, cz_lo, "deepslate_brick_wall")
    w.set(cx_lo, peak_y + 1, cz_lo, "iron_bars")
    w.set(cx_lo, peak_y + 2, cz_lo, "iron_bars")
    w.set(cx_lo + 1, peak_y + 1, cz_lo, "red_wool")
    w.set(cx_lo + 2, peak_y + 1, cz_lo, "yellow_wool")

    # Central 2x2 stone pillar + walkable 12-step spiral staircase (Y=6 -> deck_y)
    w.fill(cx_lo, 6, cz_lo, cx_lo + 1, deck_y + 1, cz_lo + 1, "stone_bricks")
    # Decorative chiseled top on central pillar
    w.set(cx_lo, deck_y + 2, cz_lo, "chiseled_stone_bricks")
    w.set(cx_lo + 1, deck_y + 2, cz_lo, "chiseled_stone_bricks")
    w.set(cx_lo, deck_y + 2, cz_lo + 1, "chiseled_stone_bricks")
    w.set(cx_lo + 1, deck_y + 2, cz_lo + 1, "chiseled_stone_bricks")

    # 12-cell spiral path around 2x2 core: (dx, dz, facing_or_None_for_landing)
    ring = [
        (0, 2, "east"),
        (1, 2, "east"),
        (2, 2, None),
        (2, 1, "north"),
        (2, 0, "north"),
        (2, -1, None),
        (1, -1, "west"),
        (0, -1, "west"),
        (-1, -1, None),
        (-1, 0, "south"),
        (-1, 1, "south"),
        (-1, 2, None),
    ]
    cur_y = 6
    step_i = 0
    while cur_y < deck_y:
        dx, dz, facing = ring[step_i % 12]
        sx, sz = cx_lo + dx, cz_lo + dz
        if facing is not None:
            cur_y += 1
            w.set(sx, cur_y, sz, "stone_brick_stairs", facing=facing, half="bottom", shape="straight")
            w.clear(sx, cur_y + 1, sz, sx, min(deck_y + 3, cur_y + 4), sz)
        else:
            w.set(sx, cur_y, sz, "polished_andesite")
            w.clear(sx, cur_y + 1, sz, sx, min(deck_y + 3, cur_y + 4), sz)
        # Keep tower stair lit with occasional wall torches on central pillar
        if step_i % 6 == 2 and cur_y + 2 < deck_y:
            tx, tz = cx_lo + dx, cz_lo + dz
            # Place torch on pillar face
            if dx == 2 and dz == 2:
                w.set(cx_lo + 2, cur_y + 2, cz_lo + 1, "wall_torch", facing="east")
            elif dx == -1 and dz == -1:
                w.set(cx_lo - 1, cur_y + 2, cz_lo, "wall_torch", facing="west")
        step_i += 1

    # Add continuous walkable outer landing floor at Y=16 around the spiral stair ring (never overwrite spiral steps!)
    for dx in range(-3, 5):
        for dz in range(-3, 5):
            px, pz = cx_lo + dx, cz_lo + dz
            d = math.hypot(px - cx, pz - cz)
            in_spiral_ring = (-1 <= dx <= 2) and (-1 <= dz <= 2)
            if not in_spiral_ring and d <= inner_r + 0.35:
                w.set(px, 16, pz, "stone_bricks")
                w.clear(px, 17, pz, px, 19, pz)

    # Carve clean 3-tall arched doorways to Ground Courtyard and Curtain Wall-Walks!
    def carve_arch(x1, z1, x2, z2, floor_y):
        xa, xb = min(x1, x2), max(x1, x2)
        za, zb = min(z1, z2), max(z1, z2)
        for ax in range(xa, xb + 1):
            for az in range(za, zb + 1):
                w.set(ax, floor_y, az, "polished_andesite")
                w.clear(ax, floor_y + 1, az, ax, floor_y + 3, az)

    if corner_name == "SW":
        carve_arch(14, 58, 17, 59, 6)
        carve_arch(12, 56, 14, 60, 16)
        carve_arch(14, 60, 18, 62, 16)
    elif corner_name == "SE":
        carve_arch(56, 58, 59, 59, 6)
        carve_arch(59, 56, 61, 60, 16)
        carve_arch(55, 60, 59, 62, 16)
    elif corner_name == "NW":
        carve_arch(14, 14, 17, 15, 6)
        carve_arch(12, 13, 14, 18, 16)
        carve_arch(14, 10, 18, 12, 16)
    elif corner_name == "NE":
        carve_arch(56, 14, 59, 15, 6)
        carve_arch(59, 13, 61, 18, 16)
        carve_arch(55, 10, 59, 12, 16)

    # Hang decorative royal banners on exterior faces of corner towers
    if corner_name == "SW":
        w.place_wall_banner(cx_lo, 20, cz_lo + 6, "south", "red")
        w.place_wall_banner(cx_lo - 5, 20, cz_lo, "west", "yellow")
    elif corner_name == "SE":
        w.place_wall_banner(cx_lo + 1, 20, cz_lo + 6, "south", "red")
        w.place_wall_banner(cx_lo + 6, 20, cz_lo, "east", "yellow")
    elif corner_name == "NW":
        w.place_wall_banner(cx_lo, 22, cz_lo - 5, "north", "red")
        w.place_wall_banner(cx_lo - 5, 22, cz_lo, "west", "yellow")
    elif corner_name == "NE":
        w.place_wall_banner(cx_lo + 1, 22, cz_lo - 5, "north", "red")
        w.place_wall_banner(cx_lo + 6, 22, cz_lo, "east", "yellow")


def build_corner_towers(w: CastleWorld):
    _build_single_corner_tower(w, 11, 62, deck_y=23, roof_h=9, corner_name="SW")
    _build_single_corner_tower(w, 61, 62, deck_y=23, roof_h=9, corner_name="SE")
    _build_single_corner_tower(w, 11, 11, deck_y=26, roof_h=11, corner_name="NW")
    _build_single_corner_tower(w, 61, 11, deck_y=26, roof_h=11, corner_name="NE")


def build_gatehouse(w: CastleWorld):
    # Grand Twin-Towered Gatehouse: X=26..47, Z=58..69
    # West Gate Tower: X=26..33, East Gate Tower: X=40..47, Central Barbican: X=34..39
    w.fill(26, 2, 58, 47, 23, 69, w.stone_masonry)

    # Deepslate plinth & belt courses
    for x in range(26, 48):
        for z in (58, 69):
            w.set(x, 5, z, "deepslate_bricks")
            w.set(x, 12, z, "polished_deepslate")
            w.set(x, 16, z, "polished_deepslate")
    for z in range(58, 70):
        for x in (26, 47):
            w.set(x, 5, z, "deepslate_bricks")
            w.set(x, 12, z, "polished_deepslate")
            w.set(x, 16, z, "polished_deepslate")

    # Central Gate Passage (X=34..39, Z=58..69, floor Y=6, clear height Y=7..13)
    w.clear(34, 7, 58, 39, 13, 69)
    for x in range(34, 40):
        for z in range(58, 70):
            w.set(x, 6, z, w.courtyard_paving(x, 6, z))

    # Pointed stone arch framing at South outer portal (Z=68..69) and North inner portal (Z=58..59)
    for az in (58, 69):
        w.set(34, 12, az, "deepslate_brick_stairs", facing="west", half="top", shape="straight")
        w.set(39, 12, az, "deepslate_brick_stairs", facing="east", half="top", shape="straight")
        w.set(34, 13, az, "deepslate_bricks")
        w.set(39, 13, az, "deepslate_bricks")
        w.set(35, 13, az, "deepslate_brick_stairs", facing="west", half="top", shape="straight")
        w.set(38, 13, az, "deepslate_brick_stairs", facing="east", half="top", shape="straight")
        # Keystone
        w.set(36, 14, az, "chiseled_stone_bricks")
        w.set(37, 14, az, "chiseled_stone_bricks")

    # Stone vault ribs inside gate passage at Z=61, 65
    for rz in (61, 65):
        w.set(34, 13, rz, "stone_brick_stairs", facing="west", half="top", shape="straight")
        w.set(39, 13, rz, "stone_brick_stairs", facing="east", half="top", shape="straight")
        w.place_wall_torch(34, 10, rz, "east")
        w.place_wall_torch(39, 10, rz, "west")

    # Raised Iron-Bar Portcullis at Z=67 (teeth at Y=10..13, leaving 3 full blocks Y=7..9 clear!)
    for x in range(34, 40):
        for y in range(11, 14):
            w.set(x, y, 67, "iron_bars")
        if x % 2 == 0:
            w.set(x, 10, 67, "iron_bars")

    # Framed Dark Oak Double Doors at Z=63 (outer hinges!)
    # Solid jamb piers at X=34..35 and X=38..39, lintel at Y=9..13
    w.fill(34, 7, 63, 35, 13, 63, "deepslate_bricks")
    w.fill(38, 7, 63, 39, 13, 63, "deepslate_bricks")
    w.fill(36, 9, 63, 37, 13, 63, "deepslate_bricks")
    w.set(36, 9, 63, "chiseled_stone_bricks")
    w.set(37, 9, 63, "chiseled_stone_bricks")
    w.place_double_door(36, 7, 63, 37, 63, facing="north", door_id="dark_oak_door")

    # Flanking Ground Guardrooms inside Gate Towers (Y=6..11)
    # West Guardroom: X=28..32, Z=60..67; East Guardroom: X=41..45, Z=60..67
    for gx1, gx2, side in [(28, 32, "west"), (41, 45, "east")]:
        w.clear(gx1, 7, 60, gx2, 11, 67)
        for x in range(gx1, gx2 + 1):
            for z in range(60, 68):
                w.set(x, 6, z, "spruce_planks")
        # Framed door into courtyard on North face (Z=58..59)
        dx = 30 if side == "west" else 43
        w.clear(dx, 7, 58, dx, 8, 59)
        w.set(dx, 6, 58, "stone_bricks")
        w.set(dx, 6, 59, "stone_bricks")
        w.place_door(dx, 7, 59, facing="south", hinge="left", door_id="spruce_door")
        # Arrow slit looking South over moat (Z=68..69)
        w.set(dx, 8, 69, "stone_brick_wall")
        w.set(dx, 9, 69, "stone_brick_wall")
        w.clear(dx, 8, 68, dx, 9, 68)
        # Furnish guardroom: desk, chair facing desk, lantern, chest, barrel, weapon stand
        desk_x = gx1 if side == "west" else gx2
        chair_x = gx1 + 1 if side == "west" else gx2 - 1
        look = "west" if side == "west" else "east"
        w.set(desk_x, 7, 63, "spruce_slab", type="top", waterlogged="false")
        w.set(desk_x, 7, 64, "spruce_slab", type="top", waterlogged="false")
        w.place_lantern(desk_x, 8, 63, hanging=False)
        w.place_chair(chair_x, 7, 64, look, "spruce_stairs")
        w.set(desk_x, 7, 66, "barrel", facing="up", open="false")
        w.set(desk_x, 7, 61, "chest", facing=OPPOSITE[look], type="single", waterlogged="false")
        w.set(gx2 if side == "west" else gx1, 7, 66, "spruce_fence")
        w.set(gx2 if side == "west" else gx1, 8, 66, "spruce_fence")
        w.place_wall_torch(dx, 9, 60, "south")

    # 2nd Floor: Portcullis Winch & Murder-Hole Gallery (Floor Y=16, clear Y=17..21)
    w.clear(28, 17, 60, 45, 21, 67)
    w.fill(28, 16, 60, 45, 16, 67, "spruce_planks")
    # Arched walkways out to South Curtain Wall-Walk at X=26..27 and X=46..47, Z=61..62
    for ax in (26, 27, 46, 47):
        for az in (61, 62):
            w.set(ax, 16, az, "polished_andesite")
            w.clear(ax, 17, az, ax, 19, az)

    # Murder-hole iron-bar grates in floor over passage (X=35..38, Z=65)
    for x in (35, 38):
        w.set(x, 15, 65, "iron_bars")
        w.set(x, 14, 65, AIR)
        w.set(x, 16, 65, "iron_bars")
    # Portcullis Winch Windlass at Z=66..67
    for x in range(34, 40):
        w.set(x, 18, 67, "stripped_spruce_log", axis="x")
    w.set(33, 17, 67, "dark_oak_fence")
    w.set(33, 18, 67, "dark_oak_fence")
    w.set(40, 17, 67, "dark_oak_fence")
    w.set(40, 18, 67, "dark_oak_fence")
    w.set(33, 17, 66, "lever", face="floor", facing="north", powered="false")
    # Arrow slits overlooking South approach & North courtyard
    for x in (30, 35, 38, 43):
        w.set(x, 18, 69, "iron_bars")
        w.set(x, 19, 69, "iron_bars")
        w.clear(x, 18, 68, x, 19, 68)
        w.set(x, 18, 58, "iron_bars")
        w.set(x, 19, 58, "iron_bars")
        w.clear(x, 18, 59, x, 19, 59)
    # Lanterns & weapon chests in winch gallery
    w.place_lantern(31, 21, 63, hanging=True)
    w.place_lantern(42, 21, 63, hanging=True)
    w.place_lantern(36, 21, 63, hanging=True)
    w.set(29, 17, 65, "barrel", facing="up", open="false")
    w.set(44, 17, 65, "barrel", facing="up", open="false")

    # Staircase inside Gatehouse Winch Gallery from Y=16 up to Roof Battlement Y=23
    # Runs along North inner wall Z=60, X=30..36 (completely clear of X=26..27 and X=46..47 wall-walk arches!)
    for step in range(7):
        sy = 17 + step
        sx = 30 + step
        w.set(sx, sy, 60, "stone_brick_stairs", facing="east", half="bottom", shape="straight")
        w.clear(sx, sy + 1, 60, sx, min(26, sy + 4), 60)

    # Gatehouse Roof Battlement (Y=23) + Twin Peaked Gate Turrets!
    w.fill(26, 23, 58, 47, 23, 69, "stone_bricks")
    # Re-open stair hatch at Z=60, X=33..36
    w.clear(33, 23, 60, 36, 26, 60)
    w.set(36, 23, 60, "stone_brick_stairs", facing="east", half="bottom", shape="straight")
    # Protective railing around Gatehouse roof stair hatch
    for rx in range(32, 37):
        w.set(rx, 24, 61, "stone_brick_wall")

    # Crenellations around Gatehouse perimeter
    _crenellate_segment(w, [(x, 69) for x in range(26, 48)], 23, "south")
    _crenellate_segment(w, [(x, 58) for x in range(26, 48)], 23, "north")
    _crenellate_segment(w, [(26, z) for z in range(59, 69)], 23, "west")
    _crenellate_segment(w, [(47, z) for z in range(59, 69)], 23, "east")

    # Twin Gatehouse Roof Turrets on West (X=27..32, Z=60..67) & East (X=41..46, Z=60..67) flanks
    for tx1, tx2 in [(27, 32), (41, 46)]:
        # Corner piers up to Y=27 (open arcade below so roof deck stays walkable)
        for px in (tx1, tx2):
            for pz in (60, 67):
                w.fill(px, 24, pz, px, 27, pz, "deepslate_bricks")
        # Pyramidal slate cap Y=28..33
        for layer in range(6):
            ry = 28 + layer
            xa, xb = tx1 - 1 + layer // 2, tx2 + 1 - layer // 2
            za, zb = 59 + layer // 2, 68 - layer // 2
            if xa > xb or za > zb:
                break
            for x in range(xa, xb + 1):
                for z in range(za, zb + 1):
                    if x in (xa, xb) or z in (za, zb) or layer >= 4:
                        w.set(x, ry, z, w.slate_block(x, ry, z))
        # Spire finial
        mx = (tx1 + tx2) // 2
        w.set(mx, 34, 63, "iron_bars")
        w.set(mx, 35, 63, "iron_bars")
        w.set(mx + 1, 34, 63, "red_wool")

    # Royal banners & flanking lanterns on Gatehouse South facade
    for bx in (29, 32, 41, 44):
        w.place_wall_banner(bx, 20, 70, "south", "red" if bx in (29, 44) else "yellow")
        w.place_wall_banner(bx, 14, 70, "south", "yellow" if bx in (29, 44) else "red")
    # Twin lanterns flanking South portal arch
    for lx in (32, 41):
        w.set(lx, 10, 70, "deepslate_brick_wall")
        w.place_lantern(lx, 9, 70, hanging=True)
    # Lanterns on North inner gatehouse face
    for lx in (32, 41):
        w.set(lx, 10, 57, "deepslate_brick_wall")
        w.place_lantern(lx, 9, 57, hanging=True)


def build_courtyard(w: CastleWorld):
    # Courtyard bounds between wings: X=26..47, Z=35..57 (plus margins near towers)
    for x in range(15, 59):
        for z in range(35, 59):
            w.set(x, 6, z, w.courtyard_paving(x, 6, z))

    # Royal Avenue paving from Gatehouse (Z=57) to Keep Portal (Z=35)
    for z in range(35, 58):
        for x in range(34, 40):
            if x in (34, 39):
                w.set(x, 6, z, "stone_bricks")
            else:
                w.set(x, 6, z, "polished_andesite" if (x + z) % 2 == 0 else "stone_bricks")

    # Cross paths to West Wing doors (Z=39, 51) and East Wing doors (Z=39, 51)
    for pz in (39, 40, 51, 52):
        for x in range(26, 48):
            w.set(x, 6, pz, "polished_andesite" if (x + pz) % 2 == 0 else "stone_bricks")

    # Central Roofed Stone Castle Well (X=35..38, Z=45..48)
    for x in range(34, 40):
        for z in range(44, 50):
            w.set(x, 6, z, "stone_bricks")
    # Deep water shaft
    for x in (36, 37):
        for z in (46, 47):
            w.fill(x, 2, z, x, 2, z, "cobblestone")
            w.fill(x, 3, z, x, 6, z, "water", level="0")
    # Stone brick curb around water shaft
    for x in range(35, 39):
        for z in range(45, 49):
            if x in (35, 38) or z in (45, 48):
                w.set(x, 7, z, "mossy_stone_bricks" if (x + z) % 3 == 0 else "stone_bricks")
    # 4 corner posts & pitched canopy roof over well
    for px in (35, 38):
        for pz in (45, 48):
            w.set(px, 8, pz, "spruce_fence")
            w.set(px, 9, pz, "spruce_fence")
    for x in range(35, 39):
        for z in range(45, 49):
            w.set(x, 10, z, "deepslate_tile_slab", type="bottom", waterlogged="false")
    for x in (36, 37):
        for z in (46, 47):
            w.set(x, 10, z, "deepslate_tiles")
            w.set(x, 11, z, "deepslate_tile_slab", type="bottom", waterlogged="false")
    w.set(36, 9, 46, "iron_bars")
    w.place_lantern(36, 8, 46, hanging=True)

    # Symmetrical Flower Planters flanking Keep plaza (Z=37) & Gatehouse plaza (Z=54)
    for px1, px2 in [(29, 31), (42, 44)]:
        for pz in (37, 54):
            for x in range(px1, px2 + 1):
                w.set(x, 7, pz, "grass_block")
                if x == px1 + 1:
                    w.set(x, 8, pz, "flowering_azalea_leaves", persistent="true", distance="1", waterlogged="false")
                    w.set(x, 9, pz, "azalea_leaves", persistent="true", distance="1", waterlogged="false")
                else:
                    w.set(x, 8, pz, "poppy" if (x + pz) % 2 == 0 else "oxeye_daisy")
            w.set(px1 - 1, 7, pz, "stone_brick_stairs", facing="east", half="bottom", shape="straight")
            w.set(px2 + 1, 7, pz, "stone_brick_stairs", facing="west", half="bottom", shape="straight")
            w.set(px1 + 1, 7, pz - 1, "stone_brick_stairs", facing="south", half="bottom", shape="straight")
            w.set(px1 + 1, 7, pz + 1, "stone_brick_stairs", facing="north", half="bottom", shape="straight")

    # Courtyard Lamp Posts (4 corners of central plaza)
    for lx, lz in [(32, 43), (41, 43), (32, 50), (41, 50)]:
        w.set(lx, 7, lz, "stone_brick_wall")
        w.set(lx, 8, lz, "spruce_fence")
        w.set(lx, 9, lz, "spruce_fence")
        w.set(lx, 10, lz, "deepslate_brick_slab", type="bottom", waterlogged="false")
        in_dx = 1 if lx < 36 else -1
        w.set(lx + in_dx, 10, lz, "spruce_fence")
        w.place_lantern(lx + in_dx, 9, lz, hanging=True)

    # West Courtyard Props: Archery Target + Supply Wagon/Crates (X=27..30, Z=42..48)
    w.set(27, 7, 43, "oak_fence")
    w.set(27, 8, 43, "target")
    w.set(27, 7, 45, "hay_block", axis="y")
    w.set(27, 7, 46, "hay_block", axis="y")
    w.set(27, 8, 45, "hay_block", axis="y")
    w.set(28, 7, 46, "barrel", facing="up", open="false")
    w.set(28, 7, 47, "barrel", facing="east", open="false")

    # East Courtyard Props: Firewood Awning + Herb Planter (X=44..46, Z=42..48)
    w.set(46, 7, 43, "spruce_log", axis="z")
    w.set(46, 7, 44, "spruce_log", axis="z")
    w.set(46, 8, 43, "spruce_log", axis="z")
    w.set(45, 7, 43, "spruce_fence")
    w.set(45, 8, 43, "spruce_fence")
    w.set(45, 7, 45, "spruce_fence")
    w.set(45, 8, 45, "spruce_fence")
    for z in (43, 44, 45):
        w.set(45, 9, z, "spruce_slab", type="bottom", waterlogged="false")
        w.set(46, 9, z, "spruce_slab", type="bottom", waterlogged="false")
    w.set(46, 7, 47, "water_cauldron", level="3")
    w.set(45, 7, 47, "barrel", facing="up", open="false")
