import os
import sys
import time
from world import CastleWorld
from build_exterior import (
    build_terrain_and_moat,
    build_curtain_walls,
    build_corner_tower,
    build_gatehouse_and_bridge,
    build_courtyard,
)
from build_keep import (
    build_keep_shell_and_roof,
    build_dungeon,
    build_floor1_rooms,
    build_floor2_rooms,
    build_floor3_rooms,
)


def main():
    t0 = time.time()
    w = CastleWorld(width=81, height=44, depth=81, seed=42)

    print("1. Building terrain & moat...")
    build_terrain_and_moat(w)

    print("2. Building curtain walls...")
    build_curtain_walls(w)

    print("3. Building 4 circular corner towers...")
    build_corner_tower(w, 11, 69, "SW")
    build_corner_tower(w, 69, 69, "SE")
    build_corner_tower(w, 11, 11, "NW")
    build_corner_tower(w, 69, 11, "NE")

    print("4. Building South Gatehouse & Drawbridge...")
    build_gatehouse_and_bridge(w)

    print("5. Building Courtyard (Fountain, Forge, Archery, Stables, Garden, Rampart Stairs, Skybridges)...")
    build_courtyard(w)

    print("6. Building Grand Keep Shell, Roof Battlements, Turrets & Belfry Spire...")
    build_keep_shell_and_roof(w)

    print("7. Building Floor 0: Underground Dungeon & 6 Prison Cells...")
    build_dungeon(w)

    print("8. Building Floor 1: Great Hall, Kitchen, Pantry, Armory, Guard Barracks...")
    build_floor1_rooms(w)

    print("9. Building Floor 2: Throne Room, Royal Library, War Room, Treasury...")
    build_floor2_rooms(w)

    print("10. Building Floor 3: Royal Master Bedchamber, Chapel, Apothecary & Roof Access...")
    build_floor3_rooms(w)

    print("11. Applying medieval stone weathering to exposed surfaces...")
    w.apply_stone_weathering(water_y=5)

    print("12. Running geometry & blockstate validator...")
    errors, warnings = w.validate()
    print(f"    Validation errors: {len(errors)}, warnings: {len(warnings)}")
    for e in errors[:30]:
        print("    [ERROR]", e)
    if len(errors) > 30:
        print(f"    ... and {len(errors) - 30} more errors")

    print("13. Running 2-block-tall player BFS walkability check from South Drawbridge...")
    start = (40, 6, 78)
    reachable = w.bfs_reachable(start)
    print(f"    Total reachable walkable tiles from Drawbridge: {len(reachable)}")

    checkpoints = {
        "Drawbridge Entry": (40, 6, 78),
        "Gatehouse Passage": (40, 6, 70),
        "Courtyard Plaza": (40, 6, 60),
        "Blacksmith Forge": (21, 6, 57),
        "Royal Stables": (56, 6, 57),
        "Great Hall": (40, 7, 34),
        "Kitchen": (26, 7, 38),
        "Pantry": (27, 7, 28),
        "Armory": (52, 7, 38),
        "Guard Barracks": (53, 7, 29),
        "Dungeon Corridor": (40, 1, 30),
        "Dungeon Cell (West)": (30, 1, 26),
        "Dungeon Cell (East)": (50, 1, 32),
        "Dungeon Jailer Desk": (31, 1, 21),
        "Floor 2 North Gallery": (40, 15, 24),
        "Throne Room": (40, 15, 32),
        "Royal Library": (27, 15, 33),
        "War Room": (53, 15, 27),
        "Royal Treasury": (53, 15, 40),
        "Floor 3 Upper Gallery": (40, 23, 24),
        "Royal Master Bedchamber": (29, 23, 33),
        "Royal Chapel": (40, 23, 33),
        "Royal Apothecary": (50, 23, 33),
        "Keep Roof Terrace": (30, 30, 26),
        "West Curtain Rampart": (12, 15, 40),
        "East Curtain Rampart": (68, 15, 40),
        "North Curtain Rampart": (40, 15, 12),
        "South Gatehouse Winch Room": (40, 15, 70),
        "SW Corner Tower Watch": (11, 23, 71),
        "SE Corner Tower Watch": (69, 23, 71),
        "NW Corner Tower Watch": (11, 23, 13),
        "NE Corner Tower Watch": (69, 23, 13),
    }

    unreachable = []
    for name, pos in checkpoints.items():
        # Check exact pos or within 1 block horizontally
        found = pos in reachable
        if not found:
            px, py, pz = pos
            for dx in (-1, 0, 1):
                for dz in (-1, 0, 1):
                    if (px + dx, py, pz + dz) in reachable:
                        found = True
                        break
        status = "OK" if found else "UNREACHABLE"
        if not found:
            unreachable.append((name, pos))
        print(f"    [{status:11s}] {name:28s} {pos}")

    out_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "result.mcfunction")
    print(f"14. Exporting {out_path}...")
    stats = w.export_mcfunction(out_path)
    dt = time.time() - t0
    print(f"Done in {dt:.2f}s | Voxels: {stats['total_voxels']:,} | Commands: {stats['total_commands']:,} | Entities: {stats['entities']}")
    if errors or unreachable:
        sys.exit(1)


if __name__ == "__main__":
    main()
