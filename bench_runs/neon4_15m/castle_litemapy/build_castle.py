from __future__ import annotations

import os
import time
from castle_core import CastleBuilder
from castle_exterior import (
    build_terrain_and_moat,
    build_south_bridge,
    build_curtain_walls,
    build_corner_tower,
    build_gatehouse,
    build_courtyard,
)
from castle_wings import build_west_wing, build_east_wing
from castle_keep import (
    build_keep_shell_and_roof,
    build_dungeon,
    build_keep_floor1_great_hall,
    build_keep_floor2_throne_library_council,
    build_keep_floor3_royal_quarters_chapel,
)

OUT_DIR = "/Volumes/The Vault/mcai-bench/runs/neon4_15m/castle_litemapy"
OUT_PATH = os.path.join(OUT_DIR, "result.litematic")


def build() -> CastleBuilder:
    t0 = time.time()
    b = CastleBuilder()

    build_terrain_and_moat(b)
    build_south_bridge(b)
    build_curtain_walls(b)

    # 4 Massive Corner Drum Towers
    build_corner_tower(b, 10, 74, ("north", "east"), "ne")   # SW
    build_corner_tower(b, 74, 74, ("north", "west"), "nw")   # SE
    build_corner_tower(b, 10, 10, ("south", "east"), "se")   # NW
    build_corner_tower(b, 74, 10, ("south", "west"), "sw")   # NE

    build_gatehouse(b)
    build_keep_shell_and_roof(b)
    build_west_wing(b)
    build_east_wing(b)
    build_dungeon(b)
    build_keep_floor1_great_hall(b)
    build_keep_floor2_throne_library_council(b)
    build_keep_floor3_royal_quarters_chapel(b)
    build_courtyard(b)

    t1 = time.time()
    b.auto_connect()
    t2 = time.time()
    issues = b.validate()
    t3 = time.time()

    b.save(OUT_PATH)
    t4 = time.time()

    # Count non-air blocks & unique block IDs
    non_air = 0
    block_ids: set[str] = set()
    for x in range(b.w):
        for y in range(b.h):
            for z in range(b.l):
                bid = b.reg[x, y, z].id
                if bid != "minecraft:air":
                    non_air += 1
                    block_ids.add(bid)

    print(f"Saved: {OUT_PATH} ({os.path.getsize(OUT_PATH):,} bytes)")
    print(f"Dimensions: {b.w} x {b.h} x {b.l} | Non-air blocks: {non_air:,} | Unique block types: {len(block_ids)}")
    print(f"Timing: build={t1-t0:.2f}s, connect={t2-t1:.2f}s, validate={t3-t2:.2f}s, save={t4-t3:.2f}s")
    print(f"Validation issues: {len(issues)}")
    for msg in issues[:40]:
        print("  ISSUE:", msg)
    if len(issues) > 40:
        print(f"  ... and {len(issues) - 40} more")
    return b


if __name__ == "__main__":
    build()
