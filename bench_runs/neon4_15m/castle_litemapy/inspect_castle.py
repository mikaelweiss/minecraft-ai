from __future__ import annotations

from collections import deque
from litemapy import Schematic
from castle_core import (
    W, H, L,
    is_air_id,
    is_full_solid,
    is_support_below,
    DIR_DELTA,
    OPPOSITE,
)

SCHEM_PATH = "/Volumes/The Vault/mcai-bench/runs/neon4_15m/castle_litemapy/result.litematic"


def is_passable(bid: str) -> bool:
    if is_air_id(bid):
        return True
    if bid.endswith("_door") or bid.endswith("_carpet") or bid.endswith("_pressure_plate") or bid.endswith("_torch") or bid.endswith("_banner") or bid.endswith("_fence_gate") or bid in (
        "minecraft:torch", "minecraft:soul_torch", "minecraft:wall_torch", "minecraft:soul_wall_torch",
        "minecraft:lever", "minecraft:ladder", "minecraft:cobweb", "minecraft:poppy", "minecraft:dandelion",
        "minecraft:cornflower", "minecraft:oxeye_daisy", "minecraft:fern",
    ):
        return True
    return False


def is_walkable_floor(st) -> bool:
    bid = st.id
    if bid in ("minecraft:air", "minecraft:water", "minecraft:campfire", "minecraft:soul_campfire"):
        return False
    if is_support_below(st):
        return True
    if bid.endswith("_stairs") or bid.endswith("_slab"):
        return True
    return False


def inspect() -> None:
    schem = Schematic.load(SCHEM_PATH)
    reg = next(iter(schem.regions.values()))

    def get(x, y, z):
        if 0 <= x < W and 0 <= y < H and 0 <= z < L:
            return reg[x, y, z]
        return None

    # 1. Check ALL doors for clear walkable sides (both front & back)
    print("=== DOOR WALKABILITY AUDIT ===")
    door_issues = 0
    door_count = 0
    for x in range(W):
        for y in range(H):
            for z in range(L):
                st = reg[x, y, z]
                if st.id.endswith("_door") and st["half"] == "lower":
                    door_count += 1
                    f = st["facing"]
                    dx, _, dz = DIR_DELTA[f]
                    for side_name, sgn in [("front", 1), ("back", -1)]:
                        nx, nz = x + dx * sgn, z + dz * sgn
                        b0 = get(nx, y, nz)
                        b1 = get(nx, y + 1, nz)
                        fl = get(nx, y - 1, nz)
                        if b0 is None or not is_passable(b0.id) or b1 is None or not is_passable(b1.id):
                            print(f"  BLOCKED DOOR ({st.id}) at ({x},{y},{z}) facing={f} {side_name}=({nx},{y},{nz}): [{b0.id if b0 else 'OOB'}, {b1.id if b1 else 'OOB'}]")
                            door_issues += 1
                        if fl is None or not is_walkable_floor(fl):
                            print(f"  NO FLOOR AT DOOR ({st.id}) at ({x},{y},{z}) {side_name}=({nx},{y-1},{nz}): {fl.id if fl else 'OOB'}")
                            door_issues += 1
    print(f"Total doors checked: {door_count}, doorway issues: {door_issues}")

    # 2. 3D Connected Components check for ANY floating structures
    print("\n=== FLOATING COMPONENT CHECK ===")
    visited = bytearray(W * H * L)
    def idx(x, y, z):
        return (x * H + y) * L + z

    # Seed from y=0 non-air
    q = deque()
    for x in range(W):
        for z in range(L):
            if not is_air_id(reg[x, 0, z].id):
                visited[idx(x, 0, z)] = 1
                q.append((x, 0, z))
    while q:
        cx, cy, cz = q.popleft()
        for dx, dy, dz in ((1,0,0),(-1,0,0),(0,1,0),(0,-1,0),(0,0,1),(0,0,-1)):
            nx, ny, nz = cx + dx, cy + dy, cz + dz
            if 0 <= nx < W and 0 <= ny < H and 0 <= nz < L:
                ii = idx(nx, ny, nz)
                if not visited[ii] and not is_air_id(reg[nx, ny, nz].id):
                    visited[ii] = 1
                    q.append((nx, ny, nz))

    floating = []
    for x in range(W):
        for y in range(H):
            for z in range(L):
                if not is_air_id(reg[x, y, z].id) and not visited[idx(x, y, z)]:
                    floating.append((x, y, z, reg[x, y, z].id))
    print(f"Floating blocks disconnected from ground: {len(floating)}")
    for f in floating[:20]:
        print("  FLOATING:", f)

    # 3. Player Walkability BFS from South Bridge Entrance (42, 8, 84)
    print("\n=== ROOM REACHABILITY BFS FROM SOUTH BRIDGE (42, 8, 84) ===")
    walk_vis = set()
    wq = deque()

    def can_stand(x, y, z) -> bool:
        if not (0 <= x < W and 1 <= y < H - 1 and 0 <= z < L):
            return False
        feet = reg[x, y, z]
        head = reg[x, y + 1, z]
        below = reg[x, y - 1, z]
        # Can stand on a slab/stair occupying y itself (if head at y+1 and y+2 are passable) OR stand on solid below
        if is_passable(feet.id) and is_passable(head.id) and is_walkable_floor(below):
            return True
        if (feet.id.endswith("_stairs") or feet.id.endswith("_slab")) and is_passable(head.id) and (y + 2 < H and is_passable(reg[x, y + 2, z].id)):
            return True
        return False

    start = (42, 8, 84)
    if can_stand(*start):
        walk_vis.add(start)
        wq.append(start)
    while wq:
        cx, cy, cz = wq.popleft()
        for dx, dz in ((1,0),(-1,0),(0,1),(0,-1)):
            for dy in (-1, 0, 1):
                nx, ny, nz = cx + dx, cy + dy, cz + dz
                if (nx, ny, nz) not in walk_vis and can_stand(nx, ny, nz):
                    # Ensure step-up doesn't hit head
                    if dy == 1 and (cy + 2 >= H or not is_passable(reg[cx, cy + 2, cz].id)):
                        continue
                    walk_vis.add((nx, ny, nz))
                    wq.append((nx, ny, nz))

    targets = {
        "South Bridge": (42, 8, 82),
        "Gatehouse Passage": (42, 8, 74),
        "Courtyard Fountain": (42, 8, 60),
        "Great Hall Center": (42, 8, 32),
        "Kitchen": (17, 8, 32),
        "Pantry": (17, 8, 21),
        "Stables": (17, 8, 50),
        "West Wing Upper": (17, 14, 48),
        "Armory / Forge": (66, 8, 32),
        "Apothecary": (67, 8, 21),
        "Guard Barracks Ground": (66, 8, 50),
        "Guard Barracks Upper": (66, 14, 48),
        "Captain's Quarters": (66, 14, 26),
        "Dungeon Corridor": (42, 2, 28),
        "Dungeon Cell W2": (32, 2, 26),
        "Dungeon Warden Room": (42, 2, 37),
        "Dungeon Vault": (42, 2, 17),
        "Keep F2 Landing": (46, 16, 19),
        "Throne Room": (42, 16, 28),
        "Royal Library": (30, 16, 28),
        "War Council Room": (54, 16, 22),
        "Keep F3 Bedchamber": (34, 24, 30),
        "Keep F3 Chapel": (50, 24, 30),
        "Keep F3 Treasury": (48, 24, 19),
        "Keep Roof Terrace": (42, 31, 18),
        "North Wall-Walk": (42, 20, 10),
        "West Wall-Walk": (10, 20, 40),
        "East Wall-Walk": (74, 20, 40),
        "South Wall-Walk W": (24, 20, 74),
        "South Wall-Walk E": (60, 20, 74),
        "Gatehouse Winch Room": (42, 16, 74),
        "SW Tower Roof": (10, 27, 72),
        "SE Tower Roof": (74, 27, 72),
        "NW Tower Roof": (10, 27, 12),
        "NE Tower Roof": (74, 27, 12),
    }
    reachable = 0
    for name, (tx, ty, tz) in targets.items():
        # Check within 1-block radius in case exact point is furniture
        found = any((tx + dx, ty + dy, tz + dz) in walk_vis for dx in (-1, 0, 1) for dy in (0, 1) for dz in (-1, 0, 1))
        status = "OK" if found else "UNREACHABLE"
        if found:
            reachable += 1
        print(f"  {status:12s} | {name:24s} ({tx},{ty},{tz})")
    print(f"Reachable rooms/areas: {reachable}/{len(targets)} (total walkable cells: {len(walk_vis):,})")

    # 4. ASCII Cross-section at X=42 (North-South Center Profile, Z=0..84, Y=55..0 step 2)
    print("\n=== VERTICAL PROFILE AT X=42 (Z=0..84 left-to-right, Y=54..0 top-to-bottom) ===")
    for y in range(54, -1, -2):
        row = []
        for z in range(0, L):
            bid = reg[42, y, z].id
            if bid == "minecraft:air":
                ch = " "
            elif "water" in bid:
                ch = "~"
            elif "glass" in bid or "iron_bars" in bid:
                ch = "|"
            elif "deepslate_tile" in bid:
                ch = "^"
            elif "wool" in bid or "banner" in bid:
                ch = "F"
            elif "gold" in bid or "bell" in bid:
                ch = "*"
            elif "lantern" in bid or "campfire" in bid or "torch" in bid:
                ch = "o"
            elif "door" in bid:
                ch = "D"
            elif "stair" in bid or "slab" in bid:
                ch = "/"
            else:
                ch = "#"
            row.append(ch)
        print(f"Y={y:2d}|" + "".join(row))


if __name__ == "__main__":
    inspect()
