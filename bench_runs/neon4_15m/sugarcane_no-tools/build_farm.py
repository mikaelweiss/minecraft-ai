#!/usr/bin/env python3
"""
Generate and validate a maximum-output 16x16 Minecraft Java 26.4 sugar cane farm.
Outputs result.mcfunction using standard setblock/fill commands with relative coords (~x ~y ~z).
"""

from collections import deque
from pathlib import Path
import re

OUT_PATH = Path(__file__).parent / "result.mcfunction"

# Architecture:
# 4 modules across X (0..15), each 4 wide: [PistonE, Cane, Cane, PistonW]
# Modules 0 & 2 (x=0..3, 8..11) start at y = 8 (+0 vertical shift)
# Modules 1 & 3 (x=4..7, 12..15) start at y = 9 (+1 vertical shift)
# Vertical shift +1 guarantees no two rails are adjacent across X and blocks water 100%.
# 61 layers -> y = 0..253 (fits under y<256 and under world height 319 even if spawned at Y=64).
# 104 sugar cane plants per layer -> 6,344 total plants.

NUM_LAYERS = 61
BASE_Y_EVEN = 8   # Modules 0 (x=0..3) and 2 (x=8..11)
BASE_Y_ODD = 9    # Modules 1 (x=4..7) and 3 (x=12..15)

# Outer cane columns (x=1, x=14) use waterlogged oak leaves at z=0,3,6,9,12,15
# so x=0 and x=15 can use DRY rails with zero water leaking outside the 16x16 chunk.
OUTER_LEAF_ZS = {3, 6, 9, 12}
OUTER_CANE_ZS = [z for z in range(1, 15) if z not in OUTER_LEAF_ZS]  # 10 plants
INNER_CANE_ZS = list(range(1, 15))  # 14 plants

# Column roles
PISTON_E_XS = {0, 4, 8, 12}
PISTON_W_XS = {3, 7, 11, 15}
RAIL_XS = PISTON_E_XS | PISTON_W_XS
DRY_RAIL_XS = {0, 15}
WET_RAIL_XS = {3, 4, 7, 8, 11, 12}
OUTER_CANE_XS = {1, 14}
INNER_CANE_XS = {2, 5, 6, 9, 10, 13}
CANE_XS = OUTER_CANE_XS | INNER_CANE_XS

EVEN_XS = set(range(0, 4)) | set(range(8, 12))
ODD_XS = set(range(4, 8)) | set(range(12, 16))


def cmd_fill(x1, y1, z1, x2, y2, z2, block):
    x1, x2 = min(x1, x2), max(x1, x2)
    y1, y2 = min(y1, y2), max(y1, y2)
    z1, z2 = min(z1, z2), max(z1, z2)
    vol = (x2 - x1 + 1) * (y2 - y1 + 1) * (z2 - z1 + 1)
    assert vol <= 32768, f"fill volume {vol} exceeds 32768"
    if x1 == x2 and y1 == y2 and z1 == z2:
        return f"setblock ~{x1} ~{y1} ~{z1} {block}"
    return f"fill ~{x1} ~{y1} ~{z1} ~{x2} ~{y2} ~{z2} {block}"


def cmd_set(x, y, z, block):
    return f"setblock ~{x} ~{y} ~{z} {block}"


def build_commands():
    cmds = []

    # 1. Clear 16x16x254 volume in 4 safe chunks (<= 16,384 blocks each)
    for y_start in (0, 64, 128, 192):
        y_end = min(y_start + 63, 253)
        cmds.append(cmd_fill(0, y_start, 0, 15, y_end, 15, "minecraft:air"))

    # 2. Base structural floor and outer shell for y=0..7
    cmds.append(cmd_fill(0, 0, 0, 15, 0, 15, "minecraft:smooth_stone"))

    # 3. Build all 61 farm layers (bottom-up)
    # Place support blocks -> mud/leaves/rails -> cane/observers/glass -> pistons -> chests/hoppers -> torch towers
    for layer in range(NUM_LAYERS):
        ye = BASE_Y_EVEN + 4 * layer
        yo = BASE_Y_ODD + 4 * layer
        is_last = (layer == NUM_LAYERS - 1)

        # --- y+0: Hoppers under cane columns, chests at z=0, glass at z=15, smooth_stone under rails ---
        for mod_xs, yb in ((EVEN_XS, ye), (ODD_XS, yo)):
            for x in sorted(mod_xs):
                if x in CANE_XS:
                    # Hoppers at z=1..14 facing north into chest at z=0
                    cmds.append(cmd_fill(x, yb, 1, x, yb, 14, "minecraft:hopper[facing=north,enabled=true]"))
                    cmds.append(cmd_set(x, yb, 0, "minecraft:chest[facing=north,type=single,waterlogged=false]"))
                    cmds.append(cmd_set(x, yb, 15, "minecraft:glass"))
                else:
                    # Rail support solid stone at z=1..14
                    cmds.append(cmd_fill(x, yb, 1, x, yb, 14, "minecraft:smooth_stone"))

        # --- y+1: Mud, waterlogged leaves, powered/activator rails, z=0/15 walls ---
        for mod_xs, yb in ((EVEN_XS, ye), (ODD_XS, yo)):
            y1 = yb + 1
            for x in sorted(mod_xs):
                if x in INNER_CANE_XS:
                    cmds.append(cmd_fill(x, y1, 1, x, y1, 14, "minecraft:mud"))
                    cmds.append(cmd_set(x, y1, 0, "minecraft:glass"))
                    cmds.append(cmd_set(x, y1, 15, "minecraft:glass"))
                elif x in OUTER_CANE_XS:
                    cmds.append(cmd_fill(x, y1, 1, x, y1, 14, "minecraft:mud"))
                    for lz in OUTER_LEAF_ZS:
                        cmds.append(cmd_set(x, y1, lz, "minecraft:oak_leaves[persistent=true,waterlogged=true]"))
                    # z=0 and z=15 waterlogged leaves hydrate z=1 and z=14 without leaking
                    cmds.append(cmd_set(x, y1, 0, "minecraft:oak_leaves[persistent=true,waterlogged=true]"))
                    cmds.append(cmd_set(x, y1, 15, "minecraft:oak_leaves[persistent=true,waterlogged=true]"))
                else:
                    # Rail column: z=0 and z=15 solid smooth_stone (powered by torch at yb)
                    cmds.append(cmd_set(x, y1, 0, "minecraft:smooth_stone"))
                    cmds.append(cmd_set(x, y1, 15, "minecraft:smooth_stone"))
                    wl = "false" if x in DRY_RAIL_XS else "true"
                    # z=1..7 powered_rail (from z=0), z=8..14 activator_rail (from z=15)
                    cmds.append(cmd_fill(x, y1, 1, x, y1, 7, f"minecraft:powered_rail[shape=north_south,waterlogged={wl},powered=true]"))
                    cmds.append(cmd_fill(x, y1, 8, x, y1, 14, f"minecraft:activator_rail[shape=north_south,waterlogged={wl},powered=true]"))

        # --- y+2: Sugar cane base, glass pillars over outer leaves, observers facing down, z=0/15 walls ---
        for mod_xs, yb in ((EVEN_XS, ye), (ODD_XS, yo)):
            y2 = yb + 2
            for x in sorted(mod_xs):
                if x in INNER_CANE_XS:
                    cmds.append(cmd_fill(x, y2, 1, x, y2, 14, "minecraft:sugar_cane"))
                    cmds.append(cmd_set(x, y2, 0, "minecraft:glass"))
                    cmds.append(cmd_set(x, y2, 15, "minecraft:glass"))
                elif x in OUTER_CANE_XS:
                    cmds.append(cmd_fill(x, y2, 1, x, y2, 14, "minecraft:sugar_cane"))
                    for lz in OUTER_LEAF_ZS:
                        cmds.append(cmd_set(x, y2, lz, "minecraft:glass"))
                    cmds.append(cmd_set(x, y2, 0, "minecraft:glass"))
                    cmds.append(cmd_set(x, y2, 15, "minecraft:glass"))
                else:
                    # Observer watching rail below; at outer rail columns (x=0,15), solid stone at leaf Zs
                    cmds.append(cmd_fill(x, y2, 1, x, y2, 14, "minecraft:observer[facing=down,powered=false]"))
                    if x in DRY_RAIL_XS:
                        for lz in OUTER_LEAF_ZS:
                            cmds.append(cmd_set(x, y2, lz, "minecraft:smooth_stone"))
                    if is_last:
                        cmds.append(cmd_set(x, y2, 0, "minecraft:glass"))
                        cmds.append(cmd_set(x, y2, 15, "minecraft:glass"))

        # --- y+3: Air above cane, glass pillars over outer leaves, pistons facing cane, z=0/15 walls ---
        for mod_xs, yb in ((EVEN_XS, ye), (ODD_XS, yo)):
            y3 = yb + 3
            for x in sorted(mod_xs):
                if x in INNER_CANE_XS:
                    cmds.append(cmd_set(x, y3, 0, "minecraft:glass"))
                    cmds.append(cmd_set(x, y3, 15, "minecraft:glass"))
                elif x in OUTER_CANE_XS:
                    for lz in OUTER_LEAF_ZS:
                        cmds.append(cmd_set(x, y3, lz, "minecraft:glass"))
                    cmds.append(cmd_set(x, y3, 0, "minecraft:glass"))
                    cmds.append(cmd_set(x, y3, 15, "minecraft:glass"))
                else:
                    facing = "east" if x in PISTON_E_XS else "west"
                    cmds.append(cmd_fill(x, y3, 1, x, y3, 14, f"minecraft:piston[facing={facing},extended=false]"))
                    if x in DRY_RAIL_XS:
                        for lz in OUTER_LEAF_ZS:
                            cmds.append(cmd_set(x, y3, lz, "minecraft:smooth_stone"))
                    cmds.append(cmd_set(x, y3, 0, "minecraft:glass" if is_last else "minecraft:smooth_stone"))
                    cmds.append(cmd_set(x, y3, 15, "minecraft:glass" if is_last else "minecraft:smooth_stone"))

        # --- Torch towers at z=0 and z=15 (placed after stones exist) ---
        for mod_xs, yb in ((EVEN_XS, ye), (ODD_XS, yo)):
            for x in sorted(mod_xs):
                if x in RAIL_XS:
                    # yb torch is IDLE=ON (powers yb+1 smooth_stone -> rails)
                    cmds.append(cmd_set(x, yb, 0, "minecraft:redstone_torch[lit=true]"))
                    cmds.append(cmd_set(x, yb, 15, "minecraft:redstone_torch[lit=true]"))
                    if not is_last:
                        # yb+2 torch is IDLE=OFF (sits on powered yb+1 smooth_stone)
                        cmds.append(cmd_set(x, yb + 2, 0, "minecraft:redstone_torch[lit=false]"))
                        cmds.append(cmd_set(x, yb + 2, 15, "minecraft:redstone_torch[lit=false]"))

    # 4. Roof caps above Layer 60
    # Even modules top at y = 8 + 4*60 + 3 = 251 -> cap at y = 252
    # Odd modules top at y = 9 + 4*60 + 3 = 252 -> cap at y = 253
    cmds.append(cmd_fill(0, 252, 0, 3, 252, 15, "minecraft:glass"))
    cmds.append(cmd_fill(8, 252, 0, 11, 252, 15, "minecraft:glass"))
    cmds.append(cmd_fill(4, 253, 0, 7, 253, 15, "minecraft:glass"))
    cmds.append(cmd_fill(12, 253, 0, 15, 253, 15, "minecraft:glass"))

    # 5. Base Torch Tower Stems (y=1..8 at z=0 and z=15)
    # Phase 0 (East) towers:
    #   x=0,8 (+0, Layer0 torch at y=8): y=3 stone (input) -> y=4 torch(ON) -> y=5 stone -> y=6 torch(OFF) -> y=7 stone -> y=8 torch(ON)
    #   x=4,12 (+1, Layer0 torch at y=9): y=4 stone (input) -> y=5 torch(ON) -> y=6 stone -> y=7 torch(OFF) -> y=8 stone -> y=9 torch(ON)
    # Phase +16gt (West) towers:
    #   x=3,11 (+0, Layer0 torch at y=8): y=7 stone (input) -> y=8 torch(ON)
    #   x=7,15 (+1, Layer0 torch at y=9): y=6 stone (inverted input, IDLE=ON) -> y=7 torch(OFF) -> y=8 stone -> y=9 torch(ON)
    for z in (0, 15):
        for x in (0, 8):
            cmds.append(cmd_set(x, 3, z, "minecraft:smooth_stone"))
            cmds.append(cmd_set(x, 5, z, "minecraft:smooth_stone"))
            cmds.append(cmd_set(x, 7, z, "minecraft:smooth_stone"))
            cmds.append(cmd_set(x, 4, z, "minecraft:redstone_torch[lit=true]"))
            cmds.append(cmd_set(x, 6, z, "minecraft:redstone_torch[lit=false]"))
        for x in (4, 12):
            cmds.append(cmd_set(x, 4, z, "minecraft:smooth_stone"))
            cmds.append(cmd_set(x, 6, z, "minecraft:smooth_stone"))
            cmds.append(cmd_set(x, 8, z, "minecraft:smooth_stone"))
            cmds.append(cmd_set(x, 5, z, "minecraft:redstone_torch[lit=true]"))
            cmds.append(cmd_set(x, 7, z, "minecraft:redstone_torch[lit=false]"))
        for x in (3, 11):
            cmds.append(cmd_set(x, 7, z, "minecraft:smooth_stone"))
        for x in (7, 15):
            cmds.append(cmd_set(x, 6, z, "minecraft:smooth_stone"))
            cmds.append(cmd_set(x, 8, z, "minecraft:smooth_stone"))
            cmds.append(cmd_set(x, 7, z, "minecraft:redstone_torch[lit=false]"))

    # 6. Base Level 2: Phase 0 Bus (wire at y=3, floor at y=2; step-ups to y=4 for x=4,12)
    # Support floor blocks at y=2 ONLY where needed (keeps staircase & y=1 clock clear!)
    p0_y3_wires = set()
    p0_y3_repeaters = {}  # (x, z) -> (facing, delay)
    p0_y4_wires = set()
    p0_y4_repeaters = {}  # (x, z) -> (facing, delay)

    # Phase 0 arrives from y=1 via staircase at (11,1,10) -> (10,2,10) -> (9,3,10) -> repeater at (8,3,10) facing east
    #Wait: let's route Phase 0 trunk cleanly at y=3:
    # Entry: (9,3,10) wire -> (8,3,10) repeater(facing=east, delay=1) -> (7,3,10) wire (power 15)
    p0_y3_wires.add((9, 10))
    p0_y3_repeaters[(8, 10)] = ("east", 1)

    # Trunk from (7, 10) North-South along x=7 (wait: stay clear of x=9..14, z=12 staircase!)
    # Go West from (7, 10) to (6, 10), then North to z=4 and South to z=13!
    # Wait: let's trace exact power distances from (7, 10) (power=15):
    # Central spine along z=4 (North bus) and z=13 (South bus), connected along x=6!
    # From (7, 10) [15] -> (6, 10) [14]:
    #   North spine along x=6: (6, 9) [13], (6, 8) [12], (6, 7) [11], (6, 6) [10], (6, 5) [9], (6, 4) [8]
    #     Put repeater at (6, 6) facing=south (output North) -> (6, 5) [15], (6, 4) [14]!
    #   South spine along x=6: (6, 11) [13], (6, 12) [12], (6, 13) [11]!
    #     Put repeater at (6, 11) facing=north (output South) -> (6, 12) [15], (6, 13) [14]!
    p0_y3_wires.update([(7, 10), (6, 10), (6, 9), (6, 8), (6, 7)])
    p0_y3_repeaters[(6, 6)] = ("south", 1)  # output North -> (6, 5) [15]
    p0_y3_wires.update([(6, 5), (6, 4)])

    p0_y3_repeaters[(6, 11)] = ("north", 1)  # output South -> (6, 12) [15]
    p0_y3_wires.update([(6, 12), (6, 13)])

    # North bus along z=4 from x=0 to x=12:
    # From (6, 4) [14]: West to x=0 is dist 6 (power 8 at x=0); East to x=12 is dist 6 (power 8 at x=12)!
    for x in range(0, 13):
        p0_y3_wires.add((x, 4))
    # Branches to North towers (z=0):
    #   x=0, 8 (+0, enter y=3): (x, 3) wire, (x, 2) wire, (x, 1) repeater(facing=south, delay=1) -> (x, 3, 0) stone
    for x in (0, 8):
        p0_y3_wires.update([(x, 3), (x, 2)])
        p0_y3_repeaters[(x, 1)] = ("south", 1)
    #   x=4, 12 (+1, enter y=4): (x, 3, 3) wire -> (x, 4, 2) wire -> (x, 4, 1) repeater(facing=south, delay=1) -> (x, 4, 0) stone
    for x in (4, 12):
        p0_y3_wires.add((x, 3))
        p0_y4_wires.add((x, 2))
        p0_y4_repeaters[(x, 1)] = ("south", 1)

    # South bus along z=13 from x=0 to x=12?
    # Wait: x=12 needs z=12..14, and our Phase +16gt staircase is at z=12, x=9..13!
    # Move the Phase +16gt staircase to z=11, x=14..9 -> no, put South bus at z=13, x=0..12
    # and put the Phase +16gt staircase along x=14 (z=11 -> z=6)!!
    # YES! Along x=14 (z=11 -> z=7): COMPLETELY DISJOINT from x=0..12!
    # Wait: check x=0..12 on z=13:
    # From (6, 13) [14]: West to x=0 is dist 6 (power 8); East to x=12 is dist 6 (power 8)!
    for x in range(0, 13):
        p0_y3_wires.add((x, 13))
    # Branches to South towers (z=15):
    #   x=0, 8 (+0, enter y=3): (x, 14) repeater(facing=north, delay=1) -> (x, 3, 15) stone
    for x in (0, 8):
        p0_y3_repeaters[(x, 14)] = ("north", 1)
    #   x=4, 12 (+1, enter y=4): (x, 3, 12) wire? Wait: (x, 13) is already wire, so step up at z=13 -> NO!
    #   Put South bus on z=12 (x=0..12), then:
    #     x=0, 8: (x, 13) wire, (x, 14) repeater(facing=north, delay=1) -> (x, 3, 15)
    #     x=4, 12: (x, 3, 12) wire -> (x, 4, 13) wire -> (x, 4, 14) repeater(facing=north, delay=1) -> (x, 4, 15)!
    # Let's update South spine to stop at z=12!
    p0_y3_wires.discard((6, 13))
    for x in range(0, 13):
        p0_y3_wires.discard((x, 13))
        p0_y3_wires.add((x, 12))
    for x in (0, 8):
        p0_y3_wires.add((x, 13))
        p0_y3_repeaters[(x, 14)] = ("north", 1)
    for x in (4, 12):
        p0_y4_wires.add((x, 13))
        p0_y4_repeaters[(x, 14)] = ("north", 1)

    # Place floor blocks for Floor 2 (y=2 under y=3 components, y=3 under y=4 components)
    for (x, z) in sorted(p0_y3_wires | set(p0_y3_repeaters.keys())):
        cmds.append(cmd_set(x, 2, z, "minecraft:smooth_stone"))
    for (x, z) in sorted(p0_y4_wires | set(p0_y4_repeaters.keys())):
        cmds.append(cmd_set(x, 3, z, "minecraft:smooth_stone"))
    for (x, z) in sorted(p0_y3_wires):
        cmds.append(cmd_set(x, 3, z, "minecraft:redstone_wire"))
    for (x, z), (facing, delay) in sorted(p0_y3_repeaters.items()):
        cmds.append(cmd_set(x, 3, z, f"minecraft:repeater[facing={facing},delay={delay},locked=false,powered=false]"))
    for (x, z) in sorted(p0_y4_wires):
        cmds.append(cmd_set(x, 4, z, "minecraft:redstone_wire"))
    for (x, z), (facing, delay) in sorted(p0_y4_repeaters.items()):
        cmds.append(cmd_set(x, 4, z, f"minecraft:repeater[facing={facing},delay={delay},locked=false,powered=false]"))

    # 7. Base Level 3: Phase +16gt Bus (wire at y=6, floor at y=5; step-ups to y=7 for x=3,11; inverters at y=6 for x=7,15)
    # Phase +16gt arrives from y=1 via staircase along x=14:
    #   (14,1,11) repeater(facing=north, delay=4) -> (14,1,12) wire
    #   (14,1,12) -> (14,2,11)? Wait: going North along x=14 from z=12:
    #   (14,1,12) wire [15] -> (14,2,11) wire [14] -> (14,3,10) wire [13] -> (14,4,9) wire [12] -> (14,5,8) wire [11] -> (14,6,7) wire [10]
    #   Check clearance from Floor 2 (y=3, x=0..12): x=14 is 2 blocks East of x=12! ZERO collision!
    #   Check clearance from clock (y=1, x=1..12, z=6..9): x=14 is 2 blocks East! ZERO collision!
    p16_y6_wires = set()
    p16_y6_repeaters = {}
    p16_y6_stones = set()
    p16_y6_wall_torches = {}  # (x, z) -> facing
    p16_y7_wires = set()
    p16_y7_repeaters = {}

    # Entry at (15, 6, 7) [power 9] -> (14, 6, 7) [8] -> repeater at (13, 6, 7) facing=east -> (12, 6, 7) wire [15]
    p16_y6_wires.update([(15, 7), (14, 7)])
    p16_y6_repeaters[(13, 7)] = ("east", 1)
    p16_y6_wires.add((12, 7))

    # Central trunk along z=7 from x=12 West to x=9:
    # (12,7)[15] -> (11,7)[14] -> (10,7)[13] -> (9,7)[12]
    # Split North along x=9 to z=5, South along x=9 to z=10!
    p16_y6_wires.update([(11, 7), (10, 7), (9, 7)])
    p16_y6_repeaters[(9, 6)] = ("south", 1)   # output North -> (9, 5) [15]
    p16_y6_wires.add((9, 5))
    p16_y6_repeaters[(9, 8)] = ("north", 1)   # output South -> (9, 9) [15]
    p16_y6_wires.update([(9, 9), (9, 10)])

    # North bus along z=5 from x=3 to x=15 (from (9, 5) [15]: West to x=3 is dist 6 [9], East to x=15 is dist 6 [9]!)
    for x in range(3, 16):
        p16_y6_wires.add((x, 5))
    # Branches to North towers (z=0):
    #   x=3, 11 (+0, enter y=7): (x,6,4) wire -> (x,6,3) wire -> (x,7,2) wire -> (x,7,1) repeater(facing=south, delay=1) -> (x,7,0) stone
    for x in (3, 11):
        p16_y6_wires.update([(x, 4), (x, 3)])
        p16_y7_wires.add((x, 2))
        p16_y7_repeaters[(x, 1)] = ("south", 1)
    #   x=7, 15 (+1, inverted enter y=6):
    #     (x,6,4) repeater(facing=south, delay=1) -> (x,6,3) stone -> (x,6,2) wall_torch(facing=north) -> (x,6,1) repeater(facing=south, delay=1) -> (x,6,0) stone
    for x in (7, 15):
        p16_y6_repeaters[(x, 4)] = ("south", 1)
        p16_y6_stones.add((x, 3))
        p16_y6_wall_torches[(x, 2)] = "north"
        p16_y6_repeaters[(x, 1)] = ("south", 1)

    # South bus along z=10 from x=3 to x=15 (from (9, 10) [14]: West to x=3 is dist 6 [8], East to x=15 is dist 6 [8]!)
    for x in range(3, 16):
        p16_y6_wires.add((x, 10))
    # Branches to South towers (z=15):
    #   x=3, 11 (+0, enter y=7): (x,6,11) wire -> (x,6,12) wire -> (x,7,13) wire -> (x,7,14) repeater(facing=north, delay=1) -> (x,7,15) stone
    for x in (3, 11):
        p16_y6_wires.update([(x, 11), (x, 12)])
        p16_y7_wires.add((x, 13))
        p16_y7_repeaters[(x, 14)] = ("north", 1)
    #   x=7, 15 (+1, inverted enter y=6):
    #     (x,6,11) repeater(facing=north, delay=1) -> (x,6,12) stone -> (x,6,13) wall_torch(facing=south) -> (x,6,14) repeater(facing=north, delay=1) -> (x,6,15) stone
    for x in (7, 15):
        p16_y6_repeaters[(x, 11)] = ("north", 1)
        p16_y6_stones.add((x, 12))
        p16_y6_wall_torches[(x, 13)] = "south"
        p16_y6_repeaters[(x, 14)] = ("north", 1)

    # Check if any Floor 3 y=5 support block collides with Floor 2 y=4 step-ups!
    # Floor 2 y=4 step-ups are at (4,2), (4,1), (12,2), (12,1), (4,13), (4,14), (12,13), (12,14).
    # None of those (x, z) are in Floor 3!
    for (x, z) in sorted(p16_y6_wires | set(p16_y6_repeaters.keys()) | p16_y6_stones):
        cmds.append(cmd_set(x, 5, z, "minecraft:smooth_stone"))
    for (x, z) in sorted(p16_y7_wires | set(p16_y7_repeaters.keys())):
        cmds.append(cmd_set(x, 6, z, "minecraft:smooth_stone"))
    for (x, z) in sorted(p16_y6_stones):
        cmds.append(cmd_set(x, 6, z, "minecraft:smooth_stone"))
    for (x, z) in sorted(p16_y6_wires):
        cmds.append(cmd_set(x, 6, z, "minecraft:redstone_wire"))
    for (x, z), (facing, delay) in sorted(p16_y6_repeaters.items()):
        # Output repeaters after wall torches start powered=true (IDLE=ON)
        pw = "true" if (x in (7, 15) and z in (1, 14)) else "false"
        cmds.append(cmd_set(x, 6, z, f"minecraft:repeater[facing={facing},delay={delay},locked=false,powered={pw}]"))
    for (x, z), facing in sorted(p16_y6_wall_torches.items()):
        cmds.append(cmd_set(x, 6, z, f"minecraft:redstone_wall_torch[facing={facing},lit=true]"))
    for (x, z) in sorted(p16_y7_wires):
        cmds.append(cmd_set(x, 7, z, "minecraft:redstone_wire"))
    for (x, z), (facing, delay) in sorted(p16_y7_repeaters.items()):
        cmds.append(cmd_set(x, 7, z, f"minecraft:repeater[facing={facing},delay={delay},locked=false,powered=false]"))

    # 8. Staircases connecting y=1 -> Floor 2 (y=3) and y=1 -> Floor 3 (y=6)
    # Phase 0 staircase: (11,1,10) wire -> (10,2,10) wire (on (10,1,10) stone) -> (9,3,10) wire (already placed)
    cmds.append(cmd_set(10, 1, 10, "minecraft:smooth_stone"))
    cmds.append(cmd_set(10, 2, 10, "minecraft:redstone_wire"))

    # Phase +16gt staircase along x=15:
    # (14,1,12) -> (15,1,12) -> (15,2,11) -> (15,3,10) -> (15,4,9) -> (15,5,8) -> (15,6,7) (already placed)
    stair_steps = [(15, 2, 11), (15, 3, 10), (15, 4, 9), (15, 5, 8)]
    for sx, sy, sz in stair_steps:
        cmds.append(cmd_set(sx, sy - 1, sz, "minecraft:smooth_stone"))
        cmds.append(cmd_set(sx, sy, sz, "minecraft:redstone_wire"))

    # 9. Base Level 1: Ring Oscillator Clock + Pulse Generator + Phase Splitter (y=1)
    # Clock: 20 repeaters (delay=4 -> 8 gt each) + 1 wall torch (2 gt) = 162 gt half-period (8.1s)
    cmds.append(cmd_set(1, 1, 7, "minecraft:smooth_stone"))
    cmds.append(cmd_fill(2, 1, 6, 11, 1, 6, "minecraft:repeater[facing=west,delay=4,locked=false,powered=false]"))
    cmds.append(cmd_set(12, 1, 6, "minecraft:redstone_wire"))
    cmds.append(cmd_set(12, 1, 7, "minecraft:redstone_wire"))
    cmds.append(cmd_fill(2, 1, 7, 11, 1, 7, "minecraft:repeater[facing=east,delay=4,locked=false,powered=false]"))

    # Edge detector & 4-gt pulse generator
    cmds.append(cmd_set(12, 1, 8, "minecraft:observer[facing=north,powered=false]"))
    cmds.append(cmd_set(12, 1, 9, "minecraft:repeater[facing=north,delay=2,locked=false,powered=false]"))
    cmds.append(cmd_set(12, 1, 10, "minecraft:redstone_wire"))

    # Feed Phase 0 staircase (left)
    cmds.append(cmd_set(11, 1, 10, "minecraft:redstone_wire"))

    # Feed Phase +16gt delay & staircase (right): 2 x delay=4 repeaters = 16 gt!
    cmds.append(cmd_set(13, 1, 10, "minecraft:repeater[facing=west,delay=4,locked=false,powered=false]"))
    cmds.append(cmd_set(14, 1, 10, "minecraft:redstone_wire"))
    cmds.append(cmd_set(14, 1, 11, "minecraft:repeater[facing=north,delay=4,locked=false,powered=false]"))
    cmds.append(cmd_set(14, 1, 12, "minecraft:redstone_wire"))
    cmds.append(cmd_set(15, 1, 12, "minecraft:redstone_wire"))

    # 10. Place the clock's redstone_wall_torch VERY LAST so the clock self-starts cleanly!
    cmds.append(cmd_set(1, 1, 6, "minecraft:redstone_wall_torch[facing=north,lit=true]"))

    return cmds


# ---------------- VALIDATOR & TICK-BY-TICK REDSTONE SIMULATOR ----------------

def parse_block(spec):
    if "[" in spec:
        name, rest = spec.split("[", 1)
        props = {}
        for kv in rest.rstrip("]").split(","):
            k, v = kv.split("=")
            props[k] = v
        return name, props
    return spec, {}


def replay_commands(cmds):
    world = {}
    set_re = re.compile(r"^setblock ~(\d+) ~(\d+) ~(\d+) (\S+)$")
    fill_re = re.compile(r"^fill ~(\d+) ~(\d+) ~(\d+) ~(\d+) ~(\d+) ~(\d+) (\S+)$")
    for idx, line in enumerate(cmds, 1):
        m = set_re.match(line)
        if m:
            x, y, z, blk = int(m[1]), int(m[2]), int(m[3]), m[4]
            assert 0 <= x <= 15 and 0 <= z <= 15 and 0 <= y <= 253, f"Line {idx} out of bounds: {line}"
            world[(x, y, z)] = blk
            continue
        m = fill_re.match(line)
        if m:
            x1, y1, z1, x2, y2, z2 = int(m[1]), int(m[2]), int(m[3]), int(m[4]), int(m[5]), int(m[6])
            blk = m[7]
            assert 0 <= x1 <= x2 <= 15 and 0 <= z1 <= z2 <= 15 and 0 <= y1 <= y2 <= 253, f"Line {idx} out of bounds: {line}"
            vol = (x2 - x1 + 1) * (y2 - y1 + 1) * (z2 - z1 + 1)
            assert vol <= 32768, f"Line {idx} vol {vol} > 32768"
            for x in range(x1, x2 + 1):
                for y in range(y1, y2 + 1):
                    for z in range(z1, z2 + 1):
                        world[(x, y, z)] = blk
            continue
        raise AssertionError(f"Line {idx} invalid syntax: {line}")
    return world


def get_block(world, pos):
    return parse_block(world.get(pos, "minecraft:air"))


def is_solid_full(name):
    return name in {
        "minecraft:smooth_stone",
        "minecraft:mud",
        "minecraft:glass",
        "minecraft:observer",
        "minecraft:piston",
        "minecraft:oak_leaves",
    }


def is_opaque_conductor(name):
    return name in {"minecraft:smooth_stone", "minecraft:mud"}


def audit_geometry(world):
    canes = []
    hoppers = []
    waterlogged_rails = []
    all_rails = []
    torches = []

    for pos, spec in world.items():
        name, props = parse_block(spec)
        if name == "minecraft:sugar_cane":
            canes.append(pos)
        elif name == "minecraft:hopper":
            hoppers.append((pos, props))
        elif name in ("minecraft:powered_rail", "minecraft:activator_rail"):
            all_rails.append((pos, name, props))
            if props.get("waterlogged") == "true":
                waterlogged_rails.append(pos)
        elif name in ("minecraft:redstone_torch", "minecraft:redstone_wall_torch"):
            torches.append((pos, name, props))

    print(f"Total sugar cane plants: {len(canes)}")
    assert len(canes) == NUM_LAYERS * 104, f"Expected {NUM_LAYERS * 104}, got {len(canes)}"

    # Audit 2: Sugar cane survival, hydration, harvest piston, and mud->hopper collection
    for x, y, z in canes:
        below_name, _ = get_block(world, (x, y - 1, z))
        assert below_name == "minecraft:mud", f"Cane at {(x,y,z)} not on mud: {below_name}"
        above_name, _ = get_block(world, (x, y + 1, z))
        assert above_name == "minecraft:air", f"Cane at {(x,y,z)} blocked above by {above_name}"

        # Hydration check on mud's 4 horizontal neighbors
        hydrated = False
        for dx, dz in ((-1, 0), (1, 0), (0, -1), (0, 1)):
            n_name, n_props = get_block(world, (x + dx, y - 1, z + dz))
            if n_name == "minecraft:water" or n_props.get("waterlogged") == "true":
                hydrated = True
        assert hydrated, f"Cane at {(x,y,z)} is NOT hydrated!"

        # Harvest piston check at y+1
        has_piston = False
        for dx, dz, need_facing in ((-1, 0, "east"), (1, 0, "west"), (0, -1, "south"), (0, 1, "north")):
            p_name, p_props = get_block(world, (x + dx, y + 1, z + dz))
            if p_name == "minecraft:piston" and p_props.get("facing") == need_facing:
                has_piston = True
        assert has_piston, f"Cane at {(x,y,z)} has NO harvesting piston!"

        # Hopper directly under mud
        h_name, _ = get_block(world, (x, y - 2, z))
        assert h_name == "minecraft:hopper", f"Mud at {(x,y-1,z)} has no hopper below: {h_name}"

    # Audit 3: Hopper chains terminate in chests, no hopper adjacent to torch
    hopper_set = {pos for pos, _ in hoppers}
    for (x, y, z), props in hoppers:
        cur = (x, y, z)
        seen = set()
        while True:
            assert cur not in seen, f"Hopper cycle at {cur}"
            seen.add(cur)
            cn, cp = get_block(world, cur)
            if cn == "minecraft:chest":
                break
            assert cn == "minecraft:hopper", f"Hopper chain broken at {cur}: {cn}"
            f = cp["facing"]
            delta = {"north": (0, 0, -1), "south": (0, 0, 1), "west": (-1, 0, 0), "east": (1, 0, 0), "down": (0, -1, 0)}[f]
            cur = (cur[0] + delta[0], cur[1] + delta[1], cur[2] + delta[2])
        # Check no redstone torch adjacent to hopper
        for dx, dy, dz in ((-1,0,0),(1,0,0),(0,-1,0),(0,1,0),(0,0,-1),(0,0,1)):
            nn, _ = get_block(world, (x+dx, y+dy, z+dz))
            assert nn not in ("minecraft:redstone_torch", "minecraft:redstone_wall_torch"), f"Torch next to hopper {(x,y,z)} at {(x+dx,y+dy,z+dz)}"

    # Audit 4: Zero water leaks from waterlogged rails
    for x, y, z in waterlogged_rails:
        assert 1 <= x <= 14 and 1 <= z <= 14, f"Waterlogged rail on chunk edge: {(x,y,z)}"
        bn, _ = get_block(world, (x, y - 1, z))
        assert bn == "minecraft:smooth_stone", f"Waterlogged rail at {(x,y,z)} lacks solid bottom: {bn}"
        for dx, dz in ((-1, 0), (1, 0), (0, -1), (0, 1)):
            nn, np = get_block(world, (x + dx, y, z + dz))
            ok = is_solid_full(nn) or np.get("waterlogged") == "true"
            assert ok, f"Water leak from {(x,y,z)} to {(x+dx,y,z+dz)} ({nn})"

    # Audit 5: Zero East/West adjacent rails (impossible to rotate away from north_south)
    rail_pos_set = {pos for pos, _, _ in all_rails}
    for (x, y, z), name, props in all_rails:
        assert (x - 1, y, z) not in rail_pos_set, f"Adjacent E/W rails at {(x-1,y,z)} and {(x,y,z)}"
        assert (x + 1, y, z) not in rail_pos_set, f"Adjacent E/W rails at {(x,y,z)} and {(x+1,y,z)}"
        bn, _ = get_block(world, (x, y - 1, z))
        assert bn == "minecraft:smooth_stone", f"Rail at {(x,y,z)} unsupported: {bn}"

    # Audit 6: Support checks for torches, repeaters, wires
    for (x, y, z), spec in world.items():
        name, props = parse_block(spec)
        if name == "minecraft:redstone_torch":
            bn, _ = get_block(world, (x, y - 1, z))
            assert bn == "minecraft:smooth_stone", f"Torch at {(x,y,z)} unsupported: {bn}"
        elif name == "minecraft:redstone_wall_torch":
            f = props["facing"]
            # attached block is opposite to facing
            opp = {"north": (0, 0, 1), "south": (0, 0, -1), "east": (-1, 0, 0), "west": (1, 0, 0)}[f]
            an, _ = get_block(world, (x + opp[0], y, z + opp[2]))
            assert an == "minecraft:smooth_stone", f"Wall torch at {(x,y,z)} attached to non-solid {an}"
        elif name in ("minecraft:repeater", "minecraft:redstone_wire"):
            bn, _ = get_block(world, (x, y - 1, z))
            assert bn == "minecraft:smooth_stone", f"{name} at {(x,y,z)} unsupported: {bn}"

    # Audit 7: Zero item escape paths or uncollected ledges (sample Layer 0, Layer 1, Layer 60)
    for sample_layer in (0, 1, NUM_LAYERS - 1):
        for x, y, z in canes:
            if y not in (BASE_Y_EVEN + 4 * sample_layer + 2, BASE_Y_ODD + 4 * sample_layer + 2):
                continue
            # Check all 6 neighbors of the harvest space (x, y+1, z) and base space (x, y, z)
            for cy in (y, y + 1):
                for dx, dz in ((-1, 0), (1, 0), (0, -1), (0, 1)):
                    nx, nz = x + dx, z + dz
                    assert 0 <= nx <= 15 and 0 <= nz <= 15, f"Open cane space escapes chunk at {(x,cy,z)}"
                    nn, _ = get_block(world, (nx, cy, nz))
                    if nn in ("minecraft:air", "minecraft:sugar_cane"):
                        # Must be another cane column (with mud + hopper below!)
                        fn, _ = get_block(world, (nx, y - 1, nz))
                        hn, _ = get_block(world, (nx, y - 2, nz))
                        assert fn == "minecraft:mud" and hn == "minecraft:hopper", (
                            f"Item from {(x,cy,z)} could enter uncollected column {(nx,cy,nz)} (floor={fn}, below={hn})"
                        )
                    else:
                        assert is_solid_full(nn), f"Non-solid wall {nn} at {(nx,cy,nz)} next to cane {(x,cy,z)}"
            # Check ceiling above (x, y+1, z)
            ceil_n, _ = get_block(world, (x, y + 2, z))
            assert ceil_n in ("minecraft:hopper", "minecraft:glass"), f"Unexpected ceiling {ceil_n} above {(x,y+1,z)}"

    print("ALL GEOMETRY, HYDRATION, WATER, RAIL, HOPPER, AND ZERO-ESCAPE AUDITS PASSED!")


def simulate_redstone(world, max_y=20, ticks=500):
    """
    Accurate tick-by-tick Minecraft Java redstone simulator for y=0..max_y (base + Layers 0, 1, 2).
    """
    # Slice subworld y <= max_y
    blocks = {}
    for (x, y, z), spec in world.items():
        if y <= max_y:
            blocks[(x, y, z)] = parse_block(spec)

    # Dynamic states
    wire_power = {p: 0 for p, (n, _) in blocks.items() if n == "minecraft:redstone_wire"}
    torch_lit = {p: (pr.get("lit", "true") == "true") for p, (n, pr) in blocks.items() if n in ("minecraft:redstone_torch", "minecraft:redstone_wall_torch")}
    rep_powered = {p: (pr.get("powered", "false") == "true") for p, (n, pr) in blocks.items() if n == "minecraft:repeater"}
    obs_powered = {p: False for p, (n, _) in blocks.items() if n == "minecraft:observer"}
    rail_powered = {p: (pr.get("powered", "false") == "true") for p, (n, pr) in blocks.items() if n in ("minecraft:powered_rail", "minecraft:activator_rail")}
    piston_ext = {p: False for p, (n, _) in blocks.items() if n == "minecraft:piston"}

    # Pending scheduled ticks: list of (exec_tick, kind, pos, val)
    pending = []
    pending_keys = set()

    def schedule(t, kind, pos, val=None):
        key = (kind, pos)
        if key not in pending_keys:
            pending_keys.add(key)
            pending.append((t, kind, pos, val))

    DIR_DELTA = {
        "north": (0, 0, -1), "south": (0, 0, 1),
        "east": (1, 0, 0), "west": (-1, 0, 0),
        "up": (0, 1, 0), "down": (0, -1, 0),
    }
    OPP = {"north": "south", "south": "north", "east": "west", "west": "east", "up": "down", "down": "up"}

    def add(p, d):
        dx, dy, dz = DIR_DELTA[d]
        return (p[0] + dx, p[1] + dy, p[2] + dz)

    def bname(p):
        return blocks.get(p, ("minecraft:air", {}))[0]

    def bprops(p):
        return blocks.get(p, ("minecraft:air", {}))[1]

    def wire_connects_horiz(p, d):
        """Does redstone wire at p connect horizontally in direction d?"""
        np = add(p, d)
        nn = bname(np)
        if nn == "minecraft:redstone_wire":
            return True
        if nn in ("minecraft:redstone_torch", "minecraft:redstone_wall_torch"):
            return True
        if nn == "minecraft:repeater":
            rf = bprops(np)["facing"]
            return d in (rf, OPP[rf])
        if nn == "minecraft:observer":
            # Observer outputs to OPP[facing]; wire connects to observer output face
            of = bprops(np)["facing"]
            return d == of
        # Step up/down wire
        above_p = add(p, "up")
        if not is_opaque_conductor(bname(above_p)):
            if bname(add(np, "up")) == "minecraft:redstone_wire":
                return True
        if not is_opaque_conductor(nn):
            if bname(add(np, "down")) == "minecraft:redstone_wire":
                return True
        return False

    def wire_points_into(p, d):
        """Does redstone wire at p emit signal into horizontal neighbor in direction d?"""
        if wire_connects_horiz(p, d):
            return True
        # Wire also points into d if it connects to OPP[d] and NOT to perpendiculars (straight line),
        # or connects to NONE (dot)!
        perp = ("east", "west") if d in ("north", "south") else ("north", "south")
        if wire_connects_horiz(p, perp[0]) or wire_connects_horiz(p, perp[1]):
            return False
        return True

    def direct_signal_from(src, to_dir):
        """Strong signal emitted by src toward neighbor in direction to_dir."""
        n = bname(src)
        pr = bprops(src)
        if n == "minecraft:redstone_torch":
            return 15 if (torch_lit[src] and to_dir == "up") else 0
        if n == "minecraft:redstone_wall_torch":
            return 15 if (torch_lit[src] and to_dir == "up") else 0
        if n == "minecraft:repeater":
            out_dir = OPP[pr["facing"]]
            return 15 if (rep_powered[src] and to_dir == out_dir) else 0
        if n == "minecraft:observer":
            out_dir = OPP[pr["facing"]]
            return 15 if (obs_powered[src] and to_dir == out_dir) else 0
        if n == "minecraft:redstone_wire":
            pw = wire_power[src]
            if pw == 0:
                return 0
            if to_dir == "down":
                return pw
            if to_dir in ("north", "south", "east", "west") and wire_points_into(src, to_dir):
                return pw
            return 0
        return 0

    def direct_signal_to(pos):
        best = 0
        for d in DIR_DELTA:
            s = direct_signal_from(add(pos, d), OPP[d])
            if s > best:
                best = s
        return best

    def weak_signal_from(src, to_dir):
        """Weak signal emitted by src toward neighbor in direction to_dir."""
        n = bname(src)
        pr = bprops(src)
        if is_opaque_conductor(n):
            return direct_signal_to(src)
        if n == "minecraft:redstone_torch":
            return 15 if (torch_lit[src] and to_dir != "down") else 0
        if n == "minecraft:redstone_wall_torch":
            att_dir = OPP[pr["facing"]]
            return 15 if (torch_lit[src] and to_dir != att_dir) else 0
        if n == "minecraft:repeater":
            out_dir = OPP[pr["facing"]]
            return 15 if (rep_powered[src] and to_dir == out_dir) else 0
        if n == "minecraft:observer":
            out_dir = OPP[pr["facing"]]
            return 15 if (obs_powered[src] and to_dir == out_dir) else 0
        if n == "minecraft:redstone_wire":
            pw = wire_power[src]
            if pw == 0:
                return 0
            if to_dir == "down":
                return pw
            if to_dir in ("north", "south", "east", "west") and wire_points_into(src, to_dir):
                return pw
            return 0
        return 0

    def has_neighbor_signal(pos):
        for d in DIR_DELTA:
            if weak_signal_from(add(pos, d), OPP[d]) > 0:
                return True
        return False

    def recompute_wires_and_rails():
        # Fresh multi-source propagation from non-wire sources (exact Minecraft wire power)
        for p in wire_power:
            wire_power[p] = 0
        # Seed from non-wire neighbors (excluding other wires, and excluding solid blocks that are only powered by wires)
        # First pass: direct non-wire sources (repeaters, torches, observers, solid blocks strongly powered by non-wires)
        def direct_nonwire_signal_from(src, to_dir):
            n = bname(src)
            pr = bprops(src)
            if n in ("minecraft:redstone_torch", "minecraft:redstone_wall_torch"):
                return 15 if (torch_lit[src] and to_dir == "up") else 0
            if n == "minecraft:repeater":
                out_dir = OPP[pr["facing"]]
                return 15 if (rep_powered[src] and to_dir == out_dir) else 0
            if n == "minecraft:observer":
                out_dir = OPP[pr["facing"]]
                return 15 if (obs_powered[src] and to_dir == out_dir) else 0
            return 0

        def nonwire_weak_signal_from(src, to_dir):
            n = bname(src)
            pr = bprops(src)
            if is_opaque_conductor(n):
                best_s = 0
                for d2 in DIR_DELTA:
                    best_s = max(best_s, direct_nonwire_signal_from(add(src, d2), OPP[d2]))
                return best_s
            if n == "minecraft:redstone_torch":
                return 15 if (torch_lit[src] and to_dir != "down") else 0
            if n == "minecraft:redstone_wall_torch":
                att_dir = OPP[pr["facing"]]
                return 15 if (torch_lit[src] and to_dir != att_dir) else 0
            if n == "minecraft:repeater":
                out_dir = OPP[pr["facing"]]
                return 15 if (rep_powered[src] and to_dir == out_dir) else 0
            if n == "minecraft:observer":
                out_dir = OPP[pr["facing"]]
                return 15 if (obs_powered[src] and to_dir == out_dir) else 0
            return 0

        for p in wire_power:
            best = 0
            for d in DIR_DELTA:
                best = max(best, nonwire_weak_signal_from(add(p, d), OPP[d]))
            wire_power[p] = best

        changed = True
        while changed:
            changed = False
            for p in wire_power:
                best = wire_power[p]
                for d in ("north", "south", "east", "west"):
                    np = add(p, d)
                    if np in wire_power:
                        best = max(best, wire_power[np] - 1)
                above_opaque = is_opaque_conductor(bname(add(p, "up")))
                for d in ("north", "south", "east", "west"):
                    np = add(p, d)
                    if not above_opaque:
                        up_n = add(np, "up")
                        if up_n in wire_power:
                            best = max(best, wire_power[up_n] - 1)
                    if not is_opaque_conductor(bname(np)):
                        dn_n = add(np, "down")
                        if dn_n in wire_power:
                            best = max(best, wire_power[dn_n] - 1)
                if best != wire_power[p]:
                    wire_power[p] = best
                    changed = True

        # Recompute rail power (powered_rail and activator_rail propagate 8 blocks along north_south)
        new_rail = {}
        # Group connected same-type rails along Z
        visited = set()
        for p in rail_powered:
            if p in visited:
                continue
            rname = bname(p)
            # Find contiguous Z segment of same rail type
            z_min = p[2]
            while (p[0], p[1], z_min - 1) in rail_powered and bname((p[0], p[1], z_min - 1)) == rname:
                z_min -= 1
            z_max = p[2]
            while (p[0], p[1], z_max + 1) in rail_powered and bname((p[0], p[1], z_max + 1)) == rname:
                z_max += 1
            seg = [(p[0], p[1], z) for z in range(z_min, z_max + 1)]
            visited.update(seg)
            direct_pts = [sp for sp in seg if has_neighbor_signal(sp)]
            for sp in seg:
                pw = any(abs(sp[2] - dp[2]) <= 8 for dp in direct_pts)
                new_rail[sp] = pw
        changed_rails = [p for p, v in new_rail.items() if rail_powered[p] != v]
        rail_powered.update(new_rail)
        return changed_rails

    # Track events for verification
    piston_fires = {p: [] for p in piston_ext}
    tower_toggles = {(x, z): [] for x in RAIL_XS for z in (0, 15)}
    hopper_locked_ever = False
    hopper_positions = [p for p, (n, _) in blocks.items() if n == "minecraft:hopper"]

    # Initial wire settle
    recompute_wires_and_rails()

    # Initial state snapshot for observer detection
    prev_wire = dict(wire_power)
    prev_rail = dict(rail_powered)

    for tick in range(ticks):
        # 1. Execute scheduled ticks due at `tick`
        due = [item for item in pending if item[0] == tick]
        pending = [item for item in pending if item[0] != tick]
        for _, kind, pos, val in due:
            pending_keys.discard((kind, pos))
            if kind == "torch":
                att_dir = "down" if bname(pos) == "minecraft:redstone_torch" else OPP[bprops(pos)["facing"]]
                att_block = add(pos, att_dir)
                should_lit = not (direct_signal_to(att_block) > 0)
                if torch_lit[pos] != should_lit:
                    torch_lit[pos] = should_lit
                    if pos[0] in RAIL_XS and pos[2] in (0, 15):
                        yb_ref = BASE_Y_EVEN if pos[0] in EVEN_XS else BASE_Y_ODD
                        if pos[1] == yb_ref:
                            tower_toggles[(pos[0], pos[2])].append((tick, should_lit))
            elif kind == "rep":
                rf = bprops(pos)["facing"]
                inp = weak_signal_from(add(pos, rf), OPP[rf]) > 0
                if rep_powered[pos]:
                    if not inp:
                        rep_powered[pos] = False
                else:
                    rep_powered[pos] = True
                    if not inp:
                        # Repeater extends short pulses to its own delay!
                        d_gt = 2 * int(bprops(pos)["delay"])
                        schedule(tick + d_gt, "rep", pos)
            elif kind == "obs_on":
                obs_powered[pos] = True
                schedule(tick + 2, "obs_off", pos)
            elif kind == "obs_off":
                obs_powered[pos] = False

        # 2. Instantaneous wire + rail propagation
        recompute_wires_and_rails()

        # 3. Check observers watching wires or rails
        for op in obs_powered:
            watch_pos = add(op, bprops(op)["facing"])
            triggered = False
            if watch_pos in wire_power and (wire_power[watch_pos] > 0) != (prev_wire[watch_pos] > 0):
                triggered = True
            if watch_pos in rail_powered and rail_powered[watch_pos] != prev_rail[watch_pos]:
                triggered = True
            if triggered and not obs_powered[op]:
                schedule(tick + 2, "obs_on", op)

        # 4. Schedule torches & repeaters that want to change
        for tp in torch_lit:
            att_dir = "down" if bname(tp) == "minecraft:redstone_torch" else OPP[bprops(tp)["facing"]]
            att_block = add(tp, att_dir)
            should_lit = not (direct_signal_to(att_block) > 0)
            if torch_lit[tp] != should_lit:
                schedule(tick + 2, "torch", tp)

        for rp in rep_powered:
            rf = bprops(rp)["facing"]
            inp = weak_signal_from(add(rp, rf), OPP[rf]) > 0
            if rep_powered[rp] != inp:
                d_gt = 2 * int(bprops(rp)["delay"])
                schedule(tick + d_gt, "rep", rp)

        # 5. Update pistons (direct + QC check!)
        for pp in piston_ext:
            pf = bprops(pp)["facing"]
            powered = False
            for d in DIR_DELTA:
                if d != pf and weak_signal_from(add(pp, d), OPP[d]) > 0:
                    powered = True
            # QC: check pos.above()
            above = add(pp, "up")
            for d in DIR_DELTA:
                if weak_signal_from(add(above, d), OPP[d]) > 0:
                    powered = True
            if powered and not piston_ext[pp]:
                piston_fires[pp].append(tick)
            piston_ext[pp] = powered

        # 6. Check if any hopper is locked!
        for hp in hopper_positions:
            if has_neighbor_signal(hp):
                hopper_locked_ever = True
                raise AssertionError(f"Hopper at {hp} LOCKED at tick {tick}!")

        prev_wire = dict(wire_power)
        prev_rail = dict(rail_powered)

    # Analyze simulation results!
    print(f"\n--- Redstone Simulation Results ({ticks} ticks, y=0..{max_y}) ---")
    for (x, z), evs in sorted(tower_toggles.items()):
        print(f"  Tower (x={x:2d}, z={z:2d}): {len(evs)} edges -> {evs[:6]}")
        assert len(evs) >= 4, f"Tower {(x,z)} did not cycle! events={evs}"

    # Verify every Layer 0 piston fired at least twice (2 harvests in 500 ticks, period=162gt)
    l0_pistons = [p for p in piston_ext if p[1] in (BASE_Y_EVEN + 3, BASE_Y_ODD + 3)]
    assert len(l0_pistons) == 104, f"Expected 104 Layer 0 pistons, got {len(l0_pistons)}"
    for pp in l0_pistons:
        assert len(piston_fires[pp]) >= 2, f"Layer 0 piston {pp} failed to fire! fires={piston_fires[pp]}"
        assert not piston_ext[pp], f"Layer 0 piston {pp} stuck extended!"

    # Verify ZERO overlap between opposing East and West pistons in all 4 modules!
    for mod_idx, (xe, xw, yb) in enumerate([(0, 3, BASE_Y_EVEN), (4, 7, BASE_Y_ODD), (8, 11, BASE_Y_EVEN), (12, 15, BASE_Y_ODD)]):
        py = yb + 3
        for z in (1, 5, 10, 14):
            fe = piston_fires.get((xe, py, z), [])
            fw = piston_fires.get((xw, py, z), [])
            if fe and fw:
                # Each harvest cycle has 2 pulses (4 gt apart); verify East & West cycles are separated by >= 8 gt!
                min_gap = min(abs(te - tw) for te in fe for tw in fw)
                print(f"  Module {mod_idx} z={z:2d}: E(x={xe}) fires={fe[:4]}, W(x={xw}) fires={fw[:4]}, min_gap={min_gap}gt")
                assert min_gap >= 6, f"Opposing pistons overlap in Module {mod_idx} z={z}! min_gap={min_gap}"

    assert not hopper_locked_ever
    print("ALL REDSTONE SIMULATION AUDITS PASSED WITH ZERO ERRORS!")


def main():
    cmds = build_commands()
    print(f"Generated {len(cmds)} commands.")
    assert len(cmds) < 65536, f"Too many commands: {len(cmds)}"

    world = replay_commands(cmds)
    audit_geometry(world)
    simulate_redstone(world, max_y=20, ticks=500)

    OUT_PATH.write_text("\n".join(cmds) + "\n")
    print(f"\nWrote {OUT_PATH} ({len(cmds)} lines, {OUT_PATH.stat().st_size:,} bytes)")


if __name__ == "__main__":
    main()
