from collections import deque
from litemapy import Schematic
from castle_lib import DIR_DELTA, OPPOSITE, LEFT_OF, RIGHT_OF, NON_SOLID_IDS

PATH = "/Volumes/The Vault/mcai-bench/runs/neon4_16cube_15m/castle_litemapy/result.litematic"

PASSABLE = {
    "minecraft:air",
    "minecraft:torch",
    "minecraft:wall_torch",
    "minecraft:red_carpet",
    "minecraft:yellow_carpet",
    "minecraft:white_carpet",
    "minecraft:brown_carpet",
    "minecraft:green_carpet",
    "minecraft:blue_carpet",
    "minecraft:gray_carpet",
    "minecraft:light_gray_carpet",
    "minecraft:oak_pressure_plate",
    "minecraft:stone_pressure_plate",
    "minecraft:red_wall_banner",
    "minecraft:yellow_wall_banner",
    "minecraft:blue_wall_banner",
    "minecraft:lever",
    "minecraft:short_grass",
    "minecraft:poppy",
    "minecraft:dandelion",
    "minecraft:oxeye_daisy",
}


def is_full_solid(reg, x, y, z):
    if not (0 <= x < reg.width and 0 <= y < reg.height and 0 <= z < reg.length):
        return False
    bid = reg[x, y, z].id
    if bid in NON_SOLID_IDS:
        return False
    for suf in ("_stairs", "_slab", "_door", "_trapdoor", "_bed", "_wall", "_pane", "_fence", "_banner", "_carpet", "_candle"):
        if bid.endswith(suf):
            return False
    return True


def is_passable(reg, x, y, z):
    if not (0 <= x < reg.width and 0 <= y < reg.height and 0 <= z < reg.length):
        return False
    bid = reg[x, y, z].id
    if bid in PASSABLE or bid.endswith("_door"):
        return True
    return False


def is_walkable_surface(reg, x, y, z):
    if not (0 <= x < reg.width and 0 <= y < reg.height and 0 <= z < reg.length):
        return False
    bid = reg[x, y, z].id
    if bid in ("minecraft:air", "minecraft:water", "minecraft:campfire") or bid in PASSABLE:
        return False
    if bid.endswith("_fence") or bid.endswith("_wall") or bid == "minecraft:iron_bars" or bid.endswith("_glass_pane") or bid.endswith("_door"):
        return False
    return True


def audit():
    schem = Schematic.load(PATH)
    reg = next(iter(schem.regions.values()))
    W, H, L = reg.width, reg.height, reg.length
    print(f"Loaded schematic: {W}x{H}x{L}, palette={len(reg.palette)}")

    errors = []
    warnings = []
    doors_lower = {}
    beds_foot = {}
    beds_head = {}

    ground_supported = {
        "minecraft:cake",
        "minecraft:flower_pot",
        "minecraft:potted_fern",
        "minecraft:potted_red_tulip",
        "minecraft:potted_oxeye_daisy",
        "minecraft:potted_spruce_sapling",
        "minecraft:potted_azalea_bush",
        "minecraft:oak_pressure_plate",
        "minecraft:stone_pressure_plate",
        "minecraft:poppy",
        "minecraft:dandelion",
        "minecraft:oxeye_daisy",
        "minecraft:short_grass",
        "minecraft:chest",
        "minecraft:anvil",
        "minecraft:lectern",
        "minecraft:enchanting_table",
        "minecraft:cauldron",
        "minecraft:water_cauldron",
        "minecraft:campfire",
        "minecraft:grindstone",
    }

    non_air = 0
    for x in range(W):
        for y in range(H):
            for z in range(L):
                b = reg[x, y, z]
                bid = b.id
                if bid == "minecraft:air":
                    continue
                non_air += 1

                # Doors
                if bid.endswith("_door"):
                    half = b["half"]
                    if half == "lower":
                        doors_lower[(x, y, z)] = b
                        if y == 0 or reg[x, y - 1, z].id == "minecraft:air":
                            errors.append(f"Floating door lower at ({x},{y},{z})")
                        if y + 1 >= H or reg[x, y + 1, z].id != bid or reg[x, y + 1, z]["half"] != "upper":
                            errors.append(f"Door lower missing matching upper at ({x},{y},{z})")
                        else:
                            up = reg[x, y + 1, z]
                            if up["facing"] != b["facing"] or up["hinge"] != b["hinge"]:
                                errors.append(f"Door lower/upper mismatch at ({x},{y},{z})")
                    else:
                        if y == 0 or reg[x, y - 1, z].id != bid or reg[x, y - 1, z]["half"] != "lower":
                            errors.append(f"Orphan door upper at ({x},{y},{z})")

                # Beds
                elif bid.endswith("_bed"):
                    part = b["part"]
                    facing = b["facing"]
                    if part == "foot":
                        beds_foot[(x, y, z)] = b
                        dx, _, dz = DIR_DELTA[facing]
                        hx, hz = x + dx, z + dz
                        if not (0 <= hx < W and 0 <= hz < L) or reg[hx, y, hz].id != bid or reg[hx, y, hz]["part"] != "head" or reg[hx, y, hz]["facing"] != facing:
                            errors.append(f"Broken bed foot at ({x},{y},{z})")
                    else:
                        beds_head[(x, y, z)] = b
                    if y == 0 or reg[x, y - 1, z].id == "minecraft:air":
                        errors.append(f"Floating bed at ({x},{y},{z})")

                # Wall torches & wall banners
                elif bid == "minecraft:wall_torch" or bid.endswith("_wall_banner"):
                    out_dir = b["facing"]
                    dx, _, dz = DIR_DELTA[OPPOSITE[out_dir]]
                    if not is_full_solid(reg, x + dx, y, z + dz):
                        errors.append(f"Unsupported {bid} at ({x},{y},{z}) facing={out_dir} behind={reg[x+dx,y,z+dz].id}")

                # Lanterns
                elif bid in ("minecraft:lantern", "minecraft:soul_lantern"):
                    if b["hanging"] == "true":
                        if y + 1 >= H or reg[x, y + 1, z].id == "minecraft:air":
                            errors.append(f"Floating hanging {bid} at ({x},{y},{z})")
                    else:
                        if y == 0 or reg[x, y - 1, z].id == "minecraft:air":
                            errors.append(f"Floating standing {bid} at ({x},{y},{z})")

                # Carpets, candles, ground-supported items
                elif bid.endswith("_carpet") or bid.endswith("_candle") or bid in ground_supported:
                    if y == 0 or reg[x, y - 1, z].id == "minecraft:air":
                        # Exception: hanging cauldron in kitchen over campfire?
                        if bid == "minecraft:cauldron" and y + 1 < H and reg[x, y + 1, z].id == "minecraft:iron_bars":
                            pass
                        else:
                            errors.append(f"Floating {bid} at ({x},{y},{z}) above {reg[x,y-1,z].id if y>0 else 'void'}")

                # Levers
                elif bid == "minecraft:lever":
                    face = b["face"]
                    if face == "wall":
                        dx, _, dz = DIR_DELTA[OPPOSITE[b["facing"]]]
                        if not is_full_solid(reg, x + dx, y, z + dz):
                            errors.append(f"Unsupported wall lever at ({x},{y},{z})")
                    elif face == "floor":
                        if y == 0 or not is_full_solid(reg, x, y - 1, z):
                            errors.append(f"Unsupported floor lever at ({x},{y},{z})")

    # Check Double Door outer hinges!
    checked_pairs = set()
    for (x, y, z), b in doors_lower.items():
        facing = b["facing"]
        ldx, _, ldz = DIR_DELTA[LEFT_OF[facing]]
        rdx, _, rdz = DIR_DELTA[RIGHT_OF[facing]]
        # Check if there's an adjacent door to the right
        rx, rz = x + rdx, z + rdz
        if (rx, y, rz) in doors_lower and doors_lower[(rx, y, rz)]["facing"] == facing:
            rb = doors_lower[(rx, y, rz)]
            checked_pairs.add(((x, y, z), (rx, y, rz)))
            if b["hinge"] != "left" or rb["hinge"] != "right":
                errors.append(f"BACKWARDS DOUBLE DOOR at ({x},{y},{z}) [{b['hinge']}] + ({rx},{y},{rz}) [{rb['hinge']}] facing={facing}")

    print(f"Non-air blocks: {non_air:,} | Doors: {len(doors_lower)} ({len(checked_pairs)} double pairs) | Beds: {len(beds_foot)}")
    print(f"Errors: {len(errors)} | Warnings: {len(warnings)}")
    for e in errors[:30]:
        print("  ERROR:", e)

    # 3D Walkability BFS from South Bridge Entrance (36, 7, 77)
    # State = (x, feet_y, z) where feet_y and feet_y+1 are passable and feet_y-1 is walkable surface
    start = (36, 7, 77)
    def valid_stand(x, fy, z):
        if not (0 <= x < W and 1 <= fy < H - 1 and 0 <= z < L):
            return False
        return is_walkable_surface(reg, x, fy - 1, z) and is_passable(reg, x, fy, z) and is_passable(reg, x, fy + 1, z)

    visited = set()
    q = deque()
    if valid_stand(*start):
        visited.add(start)
        q.append(start)
    else:
        print("START NOT STANDABLE!", start)

    while q:
        cx, cy, cz = q.popleft()
        for dx, dz in [(-1, 0), (1, 0), (0, -1), (0, 1)]:
            nx, nz = cx + dx, cz + dz
            for dy in (0, 1, -1):
                ny = cy + dy
                if (nx, ny, nz) in visited:
                    continue
                if not valid_stand(nx, ny, nz):
                    continue
                # Stepping up requires head clearance at current (cx, cy+2, cz)
                if dy == 1 and not is_passable(reg, cx, cy + 2, cz):
                    continue
                # Stepping down requires head clearance at target (nx, cy+1, nz)
                if dy == -1 and not is_passable(reg, nx, cy + 1, nz):
                    continue
                visited.add((nx, ny, nz))
                q.append((nx, ny, nz))

    targets = [
        ("Bridge Approach", (36, 7, 72)),
        ("Gatehouse Passage", (36, 7, 65)),
        ("Courtyard Center", (36, 7, 52)),
        ("West Gate Guardroom", (30, 7, 62)),
        ("East Gate Guardroom", (43, 7, 62)),
        ("Armory", (20, 7, 40)),
        ("Guard Barracks", (20, 7, 48)),
        ("Kitchen", (52, 7, 42)),
        ("Pantry", (52, 7, 50)),
        ("Great Hall", (36, 7, 25)),
        ("Dungeon Corridor", (36, 2, 22)),
        ("Dungeon Cell N1", (25, 2, 15)),
        ("Dungeon Cell N2", (36, 2, 15)),
        ("Dungeon Cell S2", (36, 2, 28)),
        ("Dungeon SW Storage", (27, 2, 28)),
        ("Royal Throne Room", (36, 15, 22)),
        ("Royal Throne Dais", (36, 17, 14)),
        ("Royal Library", (29, 24, 22)),
        ("War Council Chamber", (43, 24, 19)),
        ("Royal Bedchamber", (45, 24, 28)),
        ("Keep Roof Battlement", (36, 32, 32)),
        ("West Curtain Wall-Walk", (12, 17, 36)),
        ("East Curtain Wall-Walk", (60, 17, 36)),
        ("Gatehouse Winch Room", (36, 17, 63)),
        ("Gatehouse Roof Battlement", (36, 24, 63)),
        ("SW Tower Battlement", (10, 24, 65)),
        ("SE Tower Battlement", (62, 24, 65)),
        ("NW Tower Battlement", (10, 27, 14)),
        ("NE Tower Battlement", (62, 27, 14)),
    ]
    print(f"\nWalkable cells reached: {len(visited):,}")
    unreachable = []
    for name, (tx, ty, tz) in targets:
        # Allow +/- 1 block neighborhood in case exact tile has furniture
        found = any(
            (tx + dx, ty + dy, tz + dz) in visited
            for dx in (-1, 0, 1) for dy in (0, 1, -1) for dz in (-1, 0, 1)
        )
        status = "OK" if found else "UNREACHABLE!"
        if not found:
            unreachable.append((name, (tx, ty, tz)))
        print(f"  [{status:12s}] {name:26s} near ({tx},{ty},{tz})")

    # Render Front South Elevation Silhouette (X vs Y, looking North from Z=78..0)
    print("\n=== SOUTH ELEVATION SILHOUETTE (Front View, X=0..73, Y=47..0) ===")
    for y in range(H - 1, 1, -2):
        row = []
        for x in range(W):
            ch = " "
            for z in range(L - 1, -1, -1):
                bid = reg[x, y, z].id
                if bid != "minecraft:air":
                    if "water" in bid:
                        ch = "~"
                    elif "tile" in bid or "deepslate" in bid:
                        ch = "^"
                    elif "wool" in bid or "banner" in bid or "gold" in bid:
                        ch = "!"
                    elif "glass" in bid:
                        ch = ":"
                    elif "bars" in bid or "fence" in bid:
                        ch = "|"
                    elif "grass" in bid or "leaves" in bid:
                        ch = ","
                    else:
                        ch = "#"
                    break
            row.append(ch)
        print(f"Y={y:2d} |" + "".join(row) + "|")


if __name__ == "__main__":
    audit()
