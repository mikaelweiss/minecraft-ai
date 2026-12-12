import os
import time
from castle_lib import CastleWorld
from castle_exterior import (
    build_terrain_and_moat,
    build_curtain_walls,
    build_corner_towers,
    build_gatehouse,
    build_courtyard,
)
from castle_interior import (
    build_courtyard_wings,
    build_keep_shell_and_roof,
    build_dungeon,
    build_great_hall,
    build_throne_room,
    build_third_floor,
)

OUT_PATH = "/Volumes/The Vault/mcai-bench/runs/neon4_16cube_15m/castle_litemapy/result.litematic"


def build_all() -> CastleWorld:
    t0 = time.time()
    w = CastleWorld()

    # 1. Exterior foundation, moat, bridge, curtain walls, towers, gatehouse
    build_terrain_and_moat(w)
    build_curtain_walls(w)
    build_corner_towers(w)
    build_gatehouse(w)

    # 2. Courtyard & ground-level wings (Armory, Barracks, Kitchen, Pantry)
    build_courtyard(w)
    build_courtyard_wings(w)

    # 3. Royal Keep shell, windows, bridges to curtain walls, roof, turrets, spire
    build_keep_shell_and_roof(w)

    # 4. Keep interiors (Dungeon, Great Hall, Throne Room, Library, War Council, Bedchamber)
    build_dungeon(w)
    build_great_hall(w)
    build_throne_room(w)
    build_third_floor(w)

    # 5. Auto-connect fences, iron bars, glass panes, walls, and corner stairs
    w.connect_all_blocks()

    w.save(OUT_PATH)
    dt = time.time() - t0
    size_kb = os.path.getsize(OUT_PATH) / 1024.0
    print(f"Saved {OUT_PATH} ({size_kb:.1f} KB) in {dt:.2f}s | dims={w.w}x{w.h}x{w.l} | palette={len(w.reg.palette)} states")
    return w


if __name__ == "__main__":
    build_all()
