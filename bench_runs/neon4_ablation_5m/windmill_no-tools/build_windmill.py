#!/usr/bin/env python3
"""Procedural Minecraft Java 26.4 Modern Windmill Generator."""

import math
from collections import defaultdict

# World dimensions: x in [0, 66], y in [0, 88], z in [0, 64]
W, H, D = 67, 89, 65
CX, CZ = 33, 31
HUB_Y = 55.0
BLADE_Z = 38.0
BLADE_R = 30.0

blocks = {}  # (x, y, z) -> block_string


def setb(x, y, z, block):
    x, y, z = int(round(x)), int(round(y)), int(round(z))
    if 0 <= x < W and 0 <= y < H and 0 <= z < D:
        if block is None or block == "minecraft:air":
            blocks.pop((x, y, z), None)
        else:
            blocks[(x, y, z)] = block


def getb(x, y, z):
    return blocks.get((int(x), int(y), int(z)))


def fill_box(x1, y1, z1, x2, y2, z2, block):
    xa, xb = min(x1, x2), max(x1, x2)
    ya, yb = min(y1, y2), max(y1, y2)
    za, zb = min(z1, z2), max(z1, z2)
    for x in range(xa, xb + 1):
        for y in range(ya, yb + 1):
            for z in range(za, zb + 1):
                setb(x, y, z, block)


def hash2d(x, z):
    n = (x * 374761393 + z * 668265263) ^ (x * z * 1274126177)
    n = (n ^ (n >> 13)) * 1274126177
    return ((n ^ (n >> 16)) & 0xFFFF) / 65535.0


def terrain_height(x, z):
    """Smooth modern hilltop terrain rising to a plateau around the turbine."""
    dx = (x - CX) / 28.0
    dz = (z - CZ) / 27.0
    r2 = dx * dx + dz * dz
    hill = 4.6 * math.exp(-0.92 * r2)
    wave = (
        0.55 * math.sin(x * 0.13 + 0.4) * math.cos(z * 0.12 - 0.3)
        + 0.35 * math.cos((x - z) * 0.10)
    )
    # Scenic elevated berm behind the turbine (-Z, -X)
    berm = 1.8 * math.exp(-(((x - 16) / 15.0) ** 2 + ((z - 12) / 13.0) ** 2))
    # Gentle valley slope toward front entry (+Z)
    entry_dip = -0.8 * math.exp(-(((x - 24) / 13.0) ** 2 + ((z - 58) / 10.0) ** 2))
    h = 1.2 + hill + wave + berm + entry_dip

    # Flatten plaza zone around turbine (r <= 11.5) to y = 5
    dist_center = math.hypot(x - CX, z - CZ)
    if dist_center <= 11.5:
        return 5
    elif dist_center <= 15.5:
        t = (dist_center - 11.5) / 4.0
        t = t * t * (3 - 2 * t)
        h = 5.0 * (1 - t) + h * t

    # Flatten pavilion pad (x in 45..60, z in 24..40) to y = 4
    px = max(0.0, max(45 - x, x - 60))
    pz = max(0.0, max(24 - z, z - 40))
    pdist = math.hypot(px, pz)
    if pdist <= 1.0:
        return 4
    elif pdist <= 4.5:
        t = (pdist - 1.0) / 3.5
        t = t * t * (3 - 2 * t)
        h = 4.0 * (1 - t) + h * t

    return max(1, min(7, int(round(h))))


def build_terrain():
    heights = {}
    for x in range(W):
        for z in range(D):
            h = terrain_height(x, z)
            heights[(x, z)] = h
            for y in range(0, h):
                if y == 0:
                    setb(x, y, z, "minecraft:stone")
                elif y < h - 1:
                    setb(x, y, z, "minecraft:stone" if y <= 1 else "minecraft:dirt")
                else:
                    setb(x, y, z, "minecraft:dirt")
            rnd = hash2d(x, z)
            if h >= 6 and z < 19 and rnd < 0.35:
                setb(x, h, z, "minecraft:andesite" if rnd < 0.2 else "minecraft:stone")
            elif rnd < 0.14:
                setb(x, h, z, "minecraft:moss_block")
            else:
                setb(x, h, z, "minecraft:grass_block")
    return heights


def build_plaza_and_paths(heights):
    # Circular architectural plaza around turbine at y = 5
    for x in range(CX - 12, CX + 13):
        for z in range(CZ - 12, CZ + 13):
            dist = math.hypot(x - CX, z - CZ)
            if dist <= 10.7:
                for y in range(6, 13):
                    setb(x, y, z, None)
                # Solid architectural retaining foundation down to y=1
                for y in range(1, 5):
                    if dist > 9.4:
                        setb(x, y, z, "minecraft:polished_deepslate" if y % 2 == 0 else "minecraft:smooth_stone")
                    else:
                        setb(x, y, z, "minecraft:stone")
                # Concentric architectural paving
                if dist >= 9.7:
                    setb(x, 5, z, "minecraft:polished_deepslate")
                elif 8.7 <= dist < 9.7:
                    ang = math.degrees(math.atan2(z - CZ, x - CX)) % 45
                    if ang < 5 or ang > 40:
                        setb(x, 4, z, "minecraft:sea_lantern")
                        setb(x, 5, z, "minecraft:light_gray_stained_glass")
                    else:
                        setb(x, 5, z, "minecraft:smooth_stone")
                elif dist >= 6.8:
                    setb(x, 5, z, "minecraft:polished_andesite" if (x + z) % 2 == 0 else "minecraft:smooth_stone")
                else:
                    setb(x, 5, z, "minecraft:polished_deepslate")

    # Modern frameless glass balustrade along plaza rim
    for x in range(CX - 11, CX + 12):
        for z in range(CZ - 11, CZ + 12):
            dist = math.hypot(x - CX, z - CZ)
            if 9.7 <= dist <= 10.7:
                ang = math.degrees(math.atan2(z - CZ, x - CX))  # -180..180
                in_south_gap = 64 <= ang <= 116
                in_east_gap = -25 <= ang <= 25
                in_balcony_gap = 126 <= ang <= 164
                if not in_south_gap and not in_east_gap and not in_balcony_gap:
                    if abs((ang % 30) - 15) > 12.5:
                        setb(x, 6, z, "minecraft:polished_deepslate_wall")
                    else:
                        setb(x, 6, z, "minecraft:light_gray_stained_glass_pane")

    # Cantilevered timber & glass viewing balcony on SW overlook (x=19..25, z=34..40)
    bx0, bx1, bz0, bz1 = 19, 25, 34, 40
    for x in range(bx0, bx1 + 1):
        for z in range(bz0, bz1 + 1):
            for y in range(6, 11):
                setb(x, y, z, None)
            is_edge = (x == bx0 or z == bz1 or (z == bz0 and x < 23))
            setb(x, 5, z, "minecraft:polished_deepslate" if is_edge else "minecraft:oak_planks")
            # Cantilevered steel beams underneath (y=4)
            if x in (bx0 + 1, bx1 - 1) or z in (bz0 + 1, bz1 - 1):
                setb(x, 4, z, "minecraft:polished_deepslate")
            # Glass railing around balcony perimeter
            if x == bx0 or z == bz1:
                if (x == bx0 and z in (bz0, bz1)) or (z == bz1 and x == bx1):
                    setb(x, 6, z, "minecraft:polished_deepslate_wall")
                else:
                    setb(x, 6, z, "minecraft:light_gray_stained_glass_pane")
    # Support piers under balcony back edge
    for y in range(1, 5):
        setb(21, y, 36, "minecraft:polished_deepslate")
        setb(21, y, 39, "minecraft:polished_deepslate")
    # Warm timber lounge bench on balcony
    for z in range(36, 39):
        setb(22, 6, z, "minecraft:oak_slab[type=bottom]")

    # Architectural timber seating benches on the NW plaza arc
    for bx, bz in [(26, 25), (27, 24), (28, 23)]:
        setb(bx, 6, bz, "minecraft:oak_slab[type=bottom]")

    # Illuminated modern energy telemetry stele/info monolith near south plaza entry
    mx, mz = 28, 42
    m_base = heights.get((mx, mz), 4)
    for y in range(1, m_base + 1):
        setb(mx, y, mz, "minecraft:polished_deepslate")
    setb(mx, m_base + 1, mz, "minecraft:polished_deepslate")
    setb(mx, m_base + 2, mz, "minecraft:sea_lantern")
    setb(mx, m_base + 3, mz, "minecraft:polished_deepslate_slab[type=bottom]")
    setb(mx, m_base + 2, mz + 1, "minecraft:cyan_stained_glass")

    # Winding architectural access path from front (+Z, x=24, z=63) to plaza south entrance (x=33, z=41)
    path_points = []
    for i in range(70):
        t = i / 69.0
        px = 23.0 + 10.0 * (t * t * (3 - 2 * t)) + 2.5 * math.sin(t * math.pi)
        pz = 63.0 - 22.0 * t
        path_points.append((px, pz))

    path_cells = set()
    for px, pz in path_points:
        for dx in range(-2, 3):
            for dz in range(-2, 3):
                if math.hypot(dx, dz) <= 2.25:
                    ix, iz = int(round(px + dx)), int(round(pz + dz))
                    if 1 <= ix < W - 1 and 1 <= iz < D - 1:
                        if math.hypot(ix - CX, iz - CZ) > 10.3:
                            path_cells.add((ix, iz))

    for ix, iz in path_cells:
        dist = math.hypot(ix - CX, iz - CZ)
        if dist < 13.5:
            py = 5
        elif dist < 17.5:
            py = 4
        elif dist < 23.0:
            py = 3
        else:
            py = max(2, heights[(ix, iz)])
        heights[(ix, iz)] = py
        for y in range(1, py):
            setb(ix, y, iz, "minecraft:stone")
        for y in range(py + 1, py + 6):
            setb(ix, y, iz, None)
        is_edge = any((ix + ox, iz + oz) not in path_cells for ox, oz in [(-1, 0), (1, 0), (0, -1), (0, 1)])
        if is_edge:
            setb(ix, py, iz, "minecraft:polished_deepslate")
        else:
            setb(ix, py, iz, "minecraft:smooth_stone" if (ix + iz) % 3 != 0 else "minecraft:polished_andesite")

    # Modern minimalist bollard lights lining the path
    for idx in (10, 26, 42, 56):
        px, pz = path_points[idx]
        side = 1 if (idx % 32 == 10) else -1
        bx = int(round(px + side * 3.1))
        bz = int(round(pz))
        by = heights.get((bx, bz), 3)
        setb(bx, by + 1, bz, "minecraft:polished_deepslate_wall")
        setb(bx, by + 2, bz, "minecraft:sea_lantern")
        setb(bx, by + 3, bz, "minecraft:polished_deepslate_slab[type=bottom]")

    # Timber & slate architectural bridge connecting turbine plaza (x=43) to pavilion deck (x=46)
    for x in range(42, 47):
        for z in range(29, 35):
            for y in range(1, 5):
                setb(x, y, z, "minecraft:polished_deepslate")
            setb(x, 5, z, "minecraft:oak_planks" if 30 <= z <= 33 else "minecraft:polished_deepslate")
            for y in range(6, 13):
                setb(x, y, z, None)
        setb(x, 6, 29, "minecraft:light_gray_stained_glass_pane")
        setb(x, 6, 34, "minecraft:light_gray_stained_glass_pane")


def build_pavilion():
    """Sleek contemporary glass, concrete, and timber control & visitor pavilion."""
    # Footprint: x in 46..59, z in 25..39, floor at y=5, cantilevered roof at y=10..11
    x0, x1 = 46, 59
    z0, z1 = 25, 39
    floor_y = 5
    roof_y = 10

    fill_box(x0 - 1, floor_y + 1, z0 - 1, x1 + 1, roof_y + 3, z1 + 1, None)

    # Plinth anchored into hillside
    fill_box(x0, 1, z0, x1, floor_y - 1, z1, "minecraft:polished_deepslate")
    fill_box(x0, floor_y, z0, x1, floor_y, z1, "minecraft:polished_deepslate")
    fill_box(x0 + 1, floor_y, z0 + 1, x1 - 1, floor_y, z1 - 1, "minecraft:dark_oak_planks")
    # Entry deck facing plaza
    fill_box(x0 - 1, floor_y, 29, x0, floor_y, 35, "minecraft:oak_planks")
    fill_box(x0 - 1, floor_y - 1, 29, x0, floor_y - 1, 35, "minecraft:polished_deepslate")

    # Crisp white concrete back & north structural walls
    fill_box(x1 - 1, floor_y + 1, z0 + 1, x1 - 1, roof_y - 1, z1 - 1, "minecraft:white_concrete")
    fill_box(x0 + 2, floor_y + 1, z0 + 1, x1 - 1, roof_y - 1, z0 + 1, "minecraft:white_concrete")

    # Exterior vertical timber architectural louvers on east & north-east facade
    for z in range(z0 + 2, z1 - 1, 2):
        for y in range(floor_y + 1, roof_y):
            setb(x1, y, z, "minecraft:stripped_oak_log[axis=y]")

    # Floor-to-ceiling glass curtain walls on west (x=47) and south (z=38)
    for y in range(floor_y + 1, roof_y):
        for z in range(z0 + 2, z1):
            if z in (31, 32) and y <= floor_y + 2:
                setb(x0 + 1, y, z, None)
            elif z in (26, 30, 33, 38):
                setb(x0 + 1, y, z, "minecraft:polished_deepslate")
            else:
                setb(x0 + 1, y, z, "minecraft:light_gray_stained_glass")

        for x in range(x0 + 2, x1 - 1):
            if x in (49, 53, 57):
                setb(x, y, z1 - 1, "minecraft:polished_deepslate")
            else:
                setb(x, y, z1 - 1, "minecraft:light_gray_stained_glass")

    # Illuminated entrance header
    setb(x0 + 1, floor_y + 3, 31, "minecraft:sea_lantern")
    setb(x0 + 1, floor_y + 3, 32, "minecraft:sea_lantern")

    # Cantilevered flat architectural roof with warm oak soffit & dark slate fascia
    fill_box(x0 - 1, roof_y, z0 - 1, x1 + 1, roof_y, z1 + 1, "minecraft:oak_planks")
    for x in range(x0 - 1, x1 + 2):
        setb(x, roof_y, z0 - 1, "minecraft:polished_deepslate")
        setb(x, roof_y, z1 + 1, "minecraft:polished_deepslate")
        setb(x, roof_y + 1, z0 - 1, "minecraft:polished_deepslate_slab[type=bottom]")
        setb(x, roof_y + 1, z1 + 1, "minecraft:polished_deepslate_slab[type=bottom]")
    for z in range(z0 - 1, z1 + 2):
        setb(x0 - 1, roof_y, z, "minecraft:polished_deepslate")
        setb(x1 + 1, roof_y, z, "minecraft:polished_deepslate")
        setb(x0 - 1, roof_y + 1, z, "minecraft:polished_deepslate_slab[type=bottom]")
        setb(x1 + 1, roof_y + 1, z, "minecraft:polished_deepslate_slab[type=bottom]")

    # Clean gravel membrane roof + dual photovoltaic solar arrays
    fill_box(x0, roof_y + 1, z0, x1, roof_y + 1, z1, "minecraft:smooth_stone_slab[type=bottom]")
    for rz in (28, 29, 33, 34):
        for rx in range(48, 57):
            if rz in (28, 33):
                setb(rx, roof_y + 1, rz, "minecraft:polished_deepslate")
                setb(rx, roof_y + 2, rz, "minecraft:polished_deepslate_slab[type=bottom]")
            else:
                setb(rx, roof_y + 1, rz, "minecraft:blue_concrete")

    # Interior: glowing telemetry screen wall, control console, recessed ceiling lights, indoor plant
    for z in range(29, 36):
        setb(56, floor_y + 2, z, "minecraft:cyan_stained_glass" if z % 2 == 0 else "minecraft:sea_lantern")
        setb(56, floor_y + 3, z, "minecraft:tinted_glass")
        setb(55, floor_y + 1, z, "minecraft:polished_deepslate_slab[type=top]")
    for lx in (50, 54):
        for lz in (29, 35):
            setb(lx, roof_y, lz, "minecraft:sea_lantern")
    setb(49, floor_y + 1, 28, "minecraft:polished_deepslate")
    setb(49, floor_y + 2, 28, "minecraft:flowering_azalea_leaves[persistent=true]")

    # Compact electrical substation & transformer bay behind pavilion (x=49..56, z=18..23)
    tx0, tx1, tz0, tz1 = 49, 56, 18, 23
    for x in range(tx0, tx1 + 1):
        for z in range(tz0, tz1 + 1):
            for y in range(1, 5):
                setb(x, y, z, "minecraft:stone")
            setb(x, 5, z, "minecraft:smooth_stone")
            for y in range(6, 10):
                setb(x, y, z, None)
    for x in range(tx0, tx1 + 1):
        setb(x, 6, tz0, "minecraft:iron_bars")
        setb(x, 6, tz1, "minecraft:iron_bars")
    for z in range(tz0, tz1 + 1):
        setb(tx0, 6, z, "minecraft:iron_bars")
        setb(tx1, 6, z, "minecraft:iron_bars")
    fill_box(51, 6, 20, 54, 7, 21, "minecraft:gray_concrete")
    for x in (51, 52, 53, 54):
        setb(x, 8, 20, "minecraft:lightning_rod[facing=up]")
        setb(x, 6, 19, "minecraft:iron_bars")
        setb(x, 6, 22, "minecraft:iron_bars")
    setb(52, 8, 21, "minecraft:polished_deepslate_slab[type=bottom]")
    setb(53, 8, 21, "minecraft:polished_deepslate_slab[type=bottom]")


def tower_radius(y):
    t = max(0.0, min(1.0, (y - 8) / 44.0))
    return 4.7 * (1.0 - t) + 2.45 * t


def build_tower():
    """Sculptural tapered tubular modern wind turbine mast with architectural base & interior."""
    # Foundation pedestal ring: y = 5..8
    for y in range(5, 9):
        r_out = 6.2 - (y - 5) * 0.35
        for x in range(CX - 7, CX + 8):
            for z in range(CZ - 7, CZ + 8):
                dist = math.hypot(x - CX, z - CZ)
                if dist <= r_out:
                    if y == 5:
                        setb(x, y, z, "minecraft:polished_deepslate")
                    elif dist >= r_out - 1.2:
                        setb(x, y, z, "minecraft:polished_deepslate" if y < 8 else "minecraft:gray_concrete")
                    else:
                        setb(x, y, z, "minecraft:smooth_stone" if y == 6 else None)

    # Radial architectural concrete buttress fins on pedestal (every 45 deg, except south entrance)
    for k in range(8):
        if k == 2:
            continue
        ang = math.radians(k * 45)
        for step in range(45, 72):
            r = step / 10.0
            fx = int(round(CX + r * math.cos(ang)))
            fz = int(round(CZ + r * math.sin(ang)))
            h_fin = 8 if r < 5.6 else (7 if r < 6.4 else 6)
            for y in range(6, h_fin + 1):
                setb(fx, y, fz, "minecraft:polished_andesite")

    # Main tapered tubular mast: y = 8..52
    for y in range(8, 53):
        r_out = tower_radius(y)
        r_in = max(0.0, r_out - 1.25)

        is_joint_ring = y in (18, 28, 38, 46)
        is_yaw_collar = y >= 50

        for x in range(CX - 6, CX + 7):
            for z in range(CZ - 6, CZ + 7):
                dist = math.hypot(x - CX, z - CZ)
                if dist <= r_out:
                    if dist >= r_in or y >= 49:
                        if is_yaw_collar:
                            blk = "minecraft:polished_deepslate" if y == 51 else "minecraft:gray_concrete"
                        elif y <= 10:
                            blk = "minecraft:light_gray_concrete" if y == 10 else "minecraft:gray_concrete"
                        elif is_joint_ring:
                            blk = "minecraft:light_gray_concrete"
                        else:
                            if x + z > CX + CZ + 2 and (y % 4 != 0):
                                blk = "minecraft:smooth_quartz"
                            else:
                                blk = "minecraft:white_concrete"
                        setb(x, y, z, blk)
                    else:
                        setb(x, y, z, None)

    # Interior floor & glowing central power conduit
    for x in range(CX - 3, CX + 4):
        for z in range(CZ - 3, CZ + 4):
            if math.hypot(x - CX, z - CZ) <= 3.3:
                setb(x, 6, z, "minecraft:polished_deepslate")
    for y in range(7, 25):
        setb(CX, y, CZ - 1, "minecraft:sea_lantern" if y % 3 == 0 else "minecraft:cyan_stained_glass")
        setb(CX - 1, y, CZ - 1, "minecraft:iron_bars")
        setb(CX + 1, y, CZ - 1, "minecraft:iron_bars")

    # Modern recessed service entrance on South side (+Z)
    for x in range(CX - 1, CX + 2):
        for y in range(7, 11):
            for z in range(CZ + 3, CZ + 7):
                setb(x, y, z, None)
    for x in range(CX - 2, CX + 3):
        setb(x, 6, CZ + 6, "minecraft:polished_deepslate_stairs[facing=north,half=bottom]")
        setb(x, 6, CZ + 5, "minecraft:polished_deepslate")
        setb(x, 7, CZ + 5, "minecraft:polished_deepslate_stairs[facing=north,half=bottom]")
        setb(x, 6, CZ + 4, "minecraft:polished_deepslate")
    # Dark steel portal frame + cantilevered glass/steel canopy
    for y in range(7, 11):
        setb(CX - 2, y, CZ + 4, "minecraft:polished_deepslate")
        setb(CX + 2, y, CZ + 4, "minecraft:polished_deepslate")
    for x in range(CX - 2, CX + 3):
        setb(x, 11, CZ + 4, "minecraft:polished_deepslate")
        setb(x, 11, CZ + 5, "minecraft:polished_deepslate_slab[type=top]")
        setb(x, 11, CZ + 6, "minecraft:polished_deepslate_slab[type=top]")
    setb(CX, 10, CZ + 4, "minecraft:sea_lantern")
    for sx in (-1, 1):
        for y in (7, 8, 9):
            setb(CX + sx, y, CZ + 4, "minecraft:tinted_glass")
    setb(CX, 7, CZ + 4, "minecraft:iron_door[facing=south,half=lower,hinge=left,open=false]")
    setb(CX, 8, CZ + 4, "minecraft:iron_door[facing=south,half=upper,hinge=left,open=false]")
    setb(CX, 9, CZ + 4, "minecraft:tinted_glass")

    # Flush vertical architectural glass slit above entrance (y = 13..24), following exact tower taper!
    for y in range(13, 25):
        r_out = tower_radius(y)
        z_surf = CZ + int(math.floor(r_out))
        setb(CX, y, z_surf, "minecraft:tinted_glass" if y % 2 == 0 else "minecraft:light_gray_stained_glass")
        if y % 3 == 0:
            setb(CX, y, z_surf - 1, "minecraft:sea_lantern")


def build_nacelle_and_spinner():
    """Aerodynamic modern turbine nacelle + paraboloid nose cone + beacons."""
    # Nacelle spans z = 20..36, centered at x = CX (33), y = HUB_Y (55)
    for z in range(20, 37):
        if z < 24:
            t = (z - 20) / 4.0
            rx = 1.4 + 2.15 * math.sin(t * math.pi * 0.5)
            ry = 1.4 + 1.95 * math.sin(t * math.pi * 0.5)
            yc = HUB_Y + 0.3 * (1 - t)
        elif z <= 33:
            rx = 3.55
            ry = 3.35
            yc = HUB_Y
        else:
            t = (z - 33) / 3.5
            rx = 3.55 - 0.65 * t
            ry = 3.35 - 0.55 * t
            yc = HUB_Y

        for x in range(CX - 4, CX + 5):
            for y in range(int(HUB_Y) - 4, int(HUB_Y) + 5):
                nx = abs(x - CX) / rx
                ny = abs(y - yc) / ry
                d = (nx ** 2.6 + ny ** 2.6) ** (1.0 / 2.6)
                if d <= 1.0:
                    is_side_louver = (
                        24 <= z <= 31
                        and abs(x - CX) >= rx - 0.85
                        and abs(y - yc) <= 1.15
                    )
                    is_front_gap = (z == 36 and d > 0.78)
                    is_rear_vent = (z == 20 and abs(y - yc) <= 1.2)
                    if is_front_gap:
                        blk = "minecraft:polished_deepslate"
                    elif is_side_louver:
                        blk = "minecraft:polished_deepslate" if z % 2 == 0 else "minecraft:gray_concrete"
                    elif is_rear_vent:
                        blk = "minecraft:iron_bars"
                    elif y >= HUB_Y + 2.5 and 25 <= z <= 32 and abs(x - CX) <= 1.2:
                        blk = "minecraft:light_gray_concrete"
                    elif y < HUB_Y - 2.3:
                        blk = "minecraft:light_gray_concrete"
                    else:
                        blk = "minecraft:smooth_quartz" if y >= HUB_Y else "minecraft:white_concrete"
                    setb(x, y, z, blk)

    # Aerodynamic stair/slab fairings along nacelle roof crown & chin bevels
    for z in range(25, 34):
        setb(CX - 3, int(HUB_Y) + 3, z, "minecraft:smooth_quartz_stairs[facing=east,half=bottom]")
        setb(CX + 3, int(HUB_Y) + 3, z, "minecraft:smooth_quartz_stairs[facing=west,half=bottom]")
        setb(CX - 3, int(HUB_Y) - 3, z, "minecraft:smooth_quartz_stairs[facing=east,half=top]")
        setb(CX + 3, int(HUB_Y) - 3, z, "minecraft:smooth_quartz_stairs[facing=west,half=top]")
    # Rear aerodynamic tail crown taper
    for x in range(CX - 1, CX + 2):
        setb(x, int(HUB_Y) + 3, 21, "minecraft:smooth_quartz_slab[type=bottom]")
        setb(x, int(HUB_Y) - 2, 20, "minecraft:smooth_quartz_slab[type=top]")

    # Glowing side telemetry accents inside nacelle louvers
    for z in (26, 28, 30):
        setb(CX - 3, int(HUB_Y), z, "minecraft:tinted_glass")
        setb(CX + 3, int(HUB_Y), z, "minecraft:tinted_glass")
        setb(CX - 2, int(HUB_Y), z, "minecraft:sea_lantern")
        setb(CX + 2, int(HUB_Y), z, "minecraft:sea_lantern")

    # Roof helipad/service safety rails, meteorological anemometer mast, and glowing red aviation beacons
    for z in range(24, 31):
        setb(CX - 2, int(HUB_Y) + 4, z, "minecraft:iron_bars")
        setb(CX + 2, int(HUB_Y) + 4, z, "minecraft:iron_bars")
    setb(CX, int(HUB_Y) + 4, 23, "minecraft:iron_bars")
    setb(CX, int(HUB_Y) + 5, 23, "minecraft:end_rod[facing=up]")
    setb(CX, int(HUB_Y) + 6, 23, "minecraft:lightning_rod[facing=up]")

    # Powered red aviation warning beacon cluster at rear roof
    setb(CX, int(HUB_Y) + 3, 25, "minecraft:redstone_block")
    setb(CX, int(HUB_Y) + 4, 25, "minecraft:redstone_lamp[lit=true]")
    setb(CX, int(HUB_Y) + 5, 25, "minecraft:red_stained_glass")
    for sx in (-1, 1):
        setb(CX + sx, int(HUB_Y) + 4, 25, "minecraft:polished_deepslate_wall")
        setb(CX + sx, int(HUB_Y) + 5, 25, "minecraft:red_stained_glass")

    # Aerodynamic Spinner / Nose Cone: z = 36..42 (parabolic ogive)
    for z in range(36, 43):
        t = (z - 36) / 6.6
        if t >= 1.0:
            continue
        r_cone = 2.9 * math.sqrt(max(0.0, 1.0 - t * t))
        for x in range(CX - 4, CX + 5):
            for y in range(int(HUB_Y) - 4, int(HUB_Y) + 5):
                dist = math.hypot(x - CX, y - HUB_Y)
                if dist <= r_cone:
                    if z == 36 and dist >= r_cone - 0.85:
                        blk = "minecraft:gray_concrete"
                    elif z >= 41:
                        blk = "minecraft:smooth_quartz"
                    else:
                        blk = "minecraft:smooth_quartz" if y >= HUB_Y else "minecraft:white_concrete"
                    setb(x, y, z, blk)
    setb(CX, int(HUB_Y), 42, "minecraft:smooth_quartz")


def build_rotor_blades():
    """Three sweeping, aerodynamically twisted, pre-bent composite blades with crisp aviation red tips."""
    # Golden-ratio diagonal counterweight to the east pavilion
    angles_deg = [-22.0, 98.0, 218.0]

    for deg in angles_deg:
        theta = math.radians(deg)
        rx_u = math.sin(theta)
        ry_u = math.cos(theta)
        cx_u = math.cos(theta)
        cy_u = -math.sin(theta)

        x_end = CX + BLADE_R * rx_u
        y_end = HUB_Y + BLADE_R * ry_u
        xmin = max(0, int(math.floor(min(CX, x_end) - 5)))
        xmax = min(W - 1, int(math.ceil(max(CX, x_end) + 5)))
        ymin = max(12, int(math.floor(min(HUB_Y, y_end) - 5)))
        ymax = min(H - 1, int(math.ceil(max(HUB_Y, y_end) + 5)))

        for x in range(xmin, xmax + 1):
            dx = x - CX
            for y in range(ymin, ymax + 1):
                dy = y - HUB_Y
                r = dx * rx_u + dy * ry_u
                # Embed smoothly into spinner from r=1.2
                if r < 1.2 or r > BLADE_R + 0.4:
                    continue
                c_inplane = dx * cx_u + dy * cy_u
                if abs(c_inplane) > 5.0:
                    continue

                t = max(0.0, min(1.0, (r - 1.2) / (BLADE_R - 1.2)))

                # Forward pre-bend in +Z (characteristic of modern composite blades)
                z_center = BLADE_Z + 1.8 * (t ** 1.55)

                if t < 0.16:
                    s = t / 0.16
                    s_smooth = s * s * (3 - 2 * s)
                    chord = 2.0 + 2.5 * s_smooth
                    half_thick = 1.1 - 0.18 * s_smooth
                else:
                    s = (t - 0.16) / 0.84
                    chord = 4.5 * (1.0 - 0.72 * (s ** 0.90))
                    if t > 0.94:
                        tip_s = (t - 0.94) / 0.06
                        chord *= math.sqrt(max(0.0, 1.0 - tip_s * tip_s))
                    half_thick = 0.92 * (1.0 - 0.28 * s)
                    half_thick = max(0.64, half_thick)

                c_lead = 0.34 * chord
                c_trail = -0.66 * chord
                c_mid = 0.5 * (c_lead + c_trail)
                half_chord = max(0.58, 0.5 * chord)

                # Aerodynamic pitch twist: 24 deg near root -> 6 deg near tip
                pitch = math.radians(24.0 * (1.0 - t) + 6.0 * t)
                cp, sp = math.cos(pitch), math.sin(pitch)

                for z in range(int(BLADE_Z) - 3, int(BLADE_Z) + 6):
                    dz = z - z_center
                    c_local = c_inplane * cp + dz * sp
                    t_local = -c_inplane * sp + dz * cp

                    u = (c_local - c_mid) / half_chord
                    if abs(u) > 1.0:
                        continue
                    airfoil_env = math.sqrt(max(0.0, 1.0 - u * u))
                    if u < 0:
                        airfoil_env *= (0.72 + 0.28 * (1.0 + u))
                    max_t = max(0.58, half_thick * airfoil_env)

                    if abs(t_local) <= max_t:
                        # Crisp twin aviation red tip stripes
                        if (24.0 <= r <= 26.0) or (27.6 <= r <= BLADE_R + 0.5):
                            blk = "minecraft:red_concrete"
                        elif r <= 3.2:
                            blk = "minecraft:light_gray_concrete"
                        elif u < -0.35:
                            blk = "minecraft:light_gray_concrete"
                        elif u > 0.45:
                            blk = "minecraft:smooth_quartz"
                        else:
                            blk = "minecraft:white_concrete"
                        setb(x, y, z, blk)


def build_tree(tx, tz, base_y, trunk_h, crown_r, wood="birch"):
    log = f"minecraft:{wood}_log[axis=y]"
    leaves = f"minecraft:{wood}_leaves[persistent=true]"
    for y in range(base_y + 1, base_y + trunk_h + 1):
        setb(tx, y, tz, log)
    cy = base_y + trunk_h + 1
    for dx in range(-crown_r - 1, crown_r + 2):
        for dy in range(-2, crown_r + 2):
            for dz in range(-crown_r - 1, crown_r + 2):
                d = math.sqrt((dx / crown_r) ** 2 + (dy / (crown_r * 1.15)) ** 2 + (dz / crown_r) ** 2)
                if d <= 1.05:
                    if d > 0.85 and hash2d(tx + dx * 7 + dy, tz + dz * 11) < 0.35:
                        continue
                    if getb(tx + dx, cy + dy, tz + dz) is None:
                        setb(tx + dx, cy + dy, tz + dz, leaves)


def build_landscaping(heights):
    """Minimalist Nordic hillside vegetation, trees, boulders, and wind-swept meadow."""
    # Carefully positioned framing trees so the pavilion facade & turbine plaza stay unobstructed
    trees = [
        (9, 13, 5, 3, "birch"),
        (15, 8, 4, 2, "oak"),
        (8, 38, 5, 3, "birch"),
        (13, 50, 4, 2, "oak"),
        (58, 10, 5, 3, "birch"),
        (61, 51, 4, 2, "oak"),
    ]
    for tx, tz, th, cr, wtype in trees:
        by = heights.get((tx, tz), 2)
        if getb(tx, by, tz) in ("minecraft:grass_block", "minecraft:moss_block"):
            build_tree(tx, tz, by, th, cr, wtype)

    # Sculptural stone boulders along rear berm
    for bx, bz in [(22, 13), (23, 13), (22, 14), (41, 13), (42, 14), (16, 25)]:
        by = heights.get((bx, bz), 3)
        setb(bx, by + 1, bz, "minecraft:andesite")
        if hash2d(bx, bz) > 0.4:
            setb(bx, by + 2, bz, "minecraft:andesite_slab[type=bottom]")

    flowers = [
        "minecraft:oxeye_daisy",
        "minecraft:azure_bluet",
        "minecraft:white_tulip",
    ]
    for x in range(1, W - 1):
        for z in range(1, D - 1):
            by = heights.get((x, z), 1)
            surf = getb(x, by, z)
            if surf not in ("minecraft:grass_block", "minecraft:moss_block"):
                continue
            if getb(x, by + 1, z) is not None:
                continue
            if math.hypot(x - CX, z - CZ) < 12.0:
                continue
            if 44 <= x <= 61 and 17 <= z <= 42:
                continue
            if 18 <= x <= 27 and 33 <= z <= 42:
                continue
            r = hash2d(x * 3 + 17, z * 5 + 31)
            if r < 0.24:
                setb(x, by + 1, z, "minecraft:short_grass")
            elif r < 0.29:
                setb(x, by + 1, z, "minecraft:fern")
            elif r < 0.325:
                setb(x, by + 1, z, flowers[int(r * 1000) % len(flowers)])
            elif r < 0.345:
                setb(x, by + 1, z, "minecraft:moss_carpet")


def greedy_mesh_commands(voxel_map):
    """Compress voxel map into minimal valid Minecraft fill/setblock commands."""
    by_block = defaultdict(set)
    for pos, blk in voxel_map.items():
        by_block[blk].add(pos)

    commands = []
    fragile_keywords = (
        "short_grass", "fern", "daisy", "bluet", "tulip", "carpet",
        "door", "rod", "bars", "pane", "wall", "stairs", "slab", "redstone_lamp",
    )

    def sort_key(blk):
        is_fragile = any(k in blk for k in fragile_keywords)
        return (1 if is_fragile else 0, blk)

    for blk in sorted(by_block.keys(), key=sort_key):
        pts = by_block[blk]
        if "door" in blk:
            for x, y, z in sorted(pts, key=lambda p: (p[1], p[0], p[2])):
                commands.append(f"setblock ~{x} ~{y} ~{z} {blk}")
            continue

        remaining = set(pts)
        ordered = sorted(remaining, key=lambda p: (p[1], p[0], p[2]))
        for x, y, z in ordered:
            if (x, y, z) not in remaining:
                continue
            x2 = x
            while (x2 + 1, y, z) in remaining and (x2 + 1 - x) < 31:
                x2 += 1
            z2 = z
            while (z2 + 1 - z) < 31 and all((ix, y, z2 + 1) in remaining for ix in range(x, x2 + 1)):
                z2 += 1
            y2 = y
            while (y2 + 1 - y) < 31 and all(
                (ix, y2 + 1, iz) in remaining
                for ix in range(x, x2 + 1)
                for iz in range(z, z2 + 1)
            ):
                y2 += 1
            for ix in range(x, x2 + 1):
                for iy in range(y, y2 + 1):
                    for iz in range(z, z2 + 1):
                        remaining.remove((ix, iy, iz))

            if x == x2 and y == y2 and z == z2:
                commands.append(f"setblock ~{x} ~{y} ~{z} {blk}")
            else:
                commands.append(f"fill ~{x} ~{y} ~{z} ~{x2} ~{y2} ~{z2} {blk}")

    return commands


def render_ascii_views(voxel_map):
    def sym(blk):
        if "red_concrete" in blk or "red_stained" in blk or "redstone" in blk:
            return "R"
        if "white_concrete" in blk or "smooth_quartz" in blk:
            return "#"
        if "light_gray_concrete" in blk:
            return "+"
        if "gray_concrete" in blk or "deepslate" in blk:
            return "="
        if "blue_concrete" in blk:
            return "B"
        if "glass" in blk:
            return "G"
        if "oak" in blk or "birch" in blk:
            return "T"
        if "leaves" in blk:
            return "*"
        if "sea_lantern" in blk:
            return "L"
        if "grass" in blk or "moss" in blk:
            return "."
        return ":"

    print("=== FRONT VIEW (+Z -> -Z, X=0..66, Y step 2) ===")
    for y in range(H - 1, -1, -2):
        row = []
        for x in range(0, W):
            ch = " "
            best_z = -1
            for yy in (y, max(0, y - 1)):
                for z in range(D - 1, -1, -1):
                    b = voxel_map.get((x, yy, z))
                    if b is not None and z > best_z:
                        best_z = z
                        ch = sym(b)
                        break
            row.append(ch)
        if any(c != " " for c in row):
            print(f"{y:2d} |{''.join(row)}|")

    print("\n=== SIDE VIEW (+X -> -X, Z=0..64, Y step 2) ===")
    for y in range(H - 1, -1, -2):
        row = []
        for z in range(0, D):
            ch = " "
            best_x = -1
            for yy in (y, max(0, y - 1)):
                for x in range(W - 1, -1, -1):
                    b = voxel_map.get((x, yy, z))
                    if b is not None and x > best_x:
                        best_x = x
                        ch = sym(b)
                        break
            row.append(ch)
        if any(c != " " for c in row):
            print(f"{y:2d} |{''.join(row)}|")

    print("\n=== TOP SITE PLAN (Y<=18, Z=0..64 step 2, X=0..66) ===")
    for z in range(0, D, 2):
        row = []
        for x in range(0, W):
            ch = " "
            for y in range(18, -1, -1):
                b = voxel_map.get((x, y, z))
                if b is not None:
                    ch = sym(b)
                    break
            row.append(ch)
        print(f"{z:2d} |{''.join(row)}|")


def main():
    heights = build_terrain()
    build_plaza_and_paths(heights)
    build_pavilion()
    build_tower()
    build_nacelle_and_spinner()
    build_rotor_blades()
    build_landscaping(heights)

    xs = [p[0] for p in blocks]
    ys = [p[1] for p in blocks]
    zs = [p[2] for p in blocks]
    assert min(xs) >= 0 and min(ys) >= 0 and min(zs) >= 0, "Negative coordinate found!"

    commands = greedy_mesh_commands(blocks)
    out_path = "/Volumes/The Vault/mcai-bench/runs/neon4_ablation_5m/windmill_no-tools/result.mcfunction"
    with open(out_path, "w", encoding="utf-8") as f:
        f.write("\n".join(commands) + "\n")

    print(f"Total blocks: {len(blocks)}")
    print(f"Total commands: {len(commands)}")
    print(f"Bounds: X=[{min(xs)}..{max(xs)}], Y=[{min(ys)}..{max(ys)}], Z=[{min(zs)}..{max(zs)}]")
    print("Unique block types:", len(set(blocks.values())))
    render_ascii_views(blocks)


if __name__ == "__main__":
    main()
