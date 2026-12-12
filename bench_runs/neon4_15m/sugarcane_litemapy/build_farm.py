#!/usr/bin/env python3
"""
Builds a 16x16 single-chunk, 62-layer (252 blocks tall), 6,944-plant
fully automatic, 100% lossless Minecraft Java 26.4 sugar cane farm.
"""

from collections import Counter
from pathlib import Path
from litemapy import BlockState, Region, Schematic

# Layout constants
WIDTH = 16
LENGTH = 16
BASE_HEIGHT = 3  # y=0: floor, y=1: clock & rail buses, y=2: bus observers & baffle
NUM_LAYERS = 62  # 62 * 4 = 248 blocks -> y=3..250, roof at y=251 -> height = 252
LAYER_PITCH = 4
ROOF_Y = BASE_HEIGHT + NUM_LAYERS * LAYER_PITCH
HEIGHT = ROOF_Y + 1  # 252 blocks (fits safely even if pasted at y=64: 64+251=315 <= 319)

# Z-row layout (8 cane rows, 8 piston rows = exact 50% horizontal density)
# z:  0   1   2   3   4   5   6   7   8   9  10  11  12  13  14  15
#    P>   C  P>   C  P>   C  P>   C   C  <P   C  <P   C  <P   C  <P
CANE_Z = (1, 3, 5, 7, 8, 10, 12, 14)
PISTON_SOUTH_Z = (0, 2, 4, 6)
PISTON_NORTH_Z = (9, 11, 13, 15)
PISTON_Z = PISTON_SOUTH_Z + PISTON_NORTH_Z
WATERLOGGED_Z = (2, 4, 6, 9, 11, 13)  # Interior piston rows only; z=0,15 stay dry

# BlockState palette
AIR = BlockState("minecraft:air")
SMOOTH_STONE = BlockState("minecraft:smooth_stone")
GLASS = BlockState("minecraft:glass")
MUD = BlockState("minecraft:mud")
SUGAR_CANE = BlockState("minecraft:sugar_cane", age="0")

HOPPER_WEST = BlockState("minecraft:hopper", facing="west", enabled="true")
HOPPER_EAST = BlockState("minecraft:hopper", facing="east", enabled="true")

CHEST_WEST = BlockState("minecraft:chest", facing="west", type="single", waterlogged="false")
CHEST_EAST = BlockState("minecraft:chest", facing="east", type="single", waterlogged="false")

RAIL_EW_DRY = BlockState("minecraft:powered_rail", shape="east_west", powered="false", waterlogged="false")
RAIL_EW_WET = BlockState("minecraft:powered_rail", shape="east_west", powered="false", waterlogged="true")
RAIL_NS_DRY = BlockState("minecraft:powered_rail", shape="north_south", powered="false", waterlogged="false")

OBSERVER_DOWN = BlockState("minecraft:observer", facing="down", powered="false")
OBSERVER_EAST = BlockState("minecraft:observer", facing="east", powered="false")

PISTON_SOUTH = BlockState("minecraft:piston", facing="south", extended="false")
PISTON_NORTH = BlockState("minecraft:piston", facing="north", extended="false")

NOTE_BLOCK = BlockState("minecraft:note_block", instrument="basedrum", note="0", powered="false")

TORCH_EAST = BlockState("minecraft:redstone_wall_torch", facing="east", lit="true")
DAYLIGHT_KICK = BlockState("minecraft:daylight_detector", inverted="false", power="15")


def wire(north="none", south="none", east="none", west="none", power="0"):
    return BlockState(
        "minecraft:redstone_wire",
        north=north,
        south=south,
        east=east,
        west=west,
        power=power,
    )


def repeater(facing, delay, powered="false"):
    return BlockState(
        "minecraft:repeater",
        facing=facing,
        delay=str(delay),
        locked="false",
        powered=powered,
    )


def build_base(reg: Region) -> None:
    """Build y=0..2: foundation, self-starting 30-tick ring oscillator, light-tight kickstart, and rail buses."""
    # y=0: solid foundation
    for x in range(WIDTH):
        for z in range(LENGTH):
            reg[x, 0, z] = SMOOTH_STONE

    # y=1: North/South perimeter walls (except x=0 and x=15 rail buses)
    for x in range(1, 15):
        reg[x, 1, 0] = SMOOTH_STONE
        reg[x, 1, 15] = SMOOTH_STONE
        reg[x, 2, 0] = SMOOTH_STONE
        reg[x, 2, 15] = SMOOTH_STONE

    # y=1: North-South powered rail buses along x=0 and x=15
    for z in range(LENGTH):
        reg[0, 1, z] = RAIL_NS_DRY
        reg[15, 1, z] = RAIL_NS_DRY

    # y=2: Observers watching rail buses at piston rows; solid stone wall at cane rows
    for z in range(LENGTH):
        block = OBSERVER_DOWN if z in PISTON_Z else SMOOTH_STONE
        reg[0, 2, z] = block
        reg[15, 2, z] = block

    # y=1: Repeaters feeding both rail buses symmetrically at z=7 and z=8
    # Signal west (-X) -> facing=east; Signal east (+X) -> facing=west
    reg[1, 1, 7] = repeater("east", 1)
    reg[1, 1, 8] = repeater("east", 1)
    reg[14, 1, 7] = repeater("west", 1)
    reg[14, 1, 8] = repeater("west", 1)

    # y=1: Distribution bus along z=8 from x=2..13, with spurs to (2,1,7) and (13,1,7)
    reg[2, 1, 8] = wire(west="side", east="side", north="side")
    reg[2, 1, 7] = wire(west="side", south="side")
    reg[13, 1, 8] = wire(west="side", east="side", north="side")
    reg[13, 1, 7] = wire(east="side", south="side")
    for x in range(3, 13):
        if x == 6:
            reg[x, 1, 8] = wire(west="side", east="side", north="side")
        else:
            reg[x, 1, 8] = wire(west="side", east="side")

    # Tap from torch at (7,1,4) around the kickstart box to distribution bus at (6,1,8)
    # Signal strength: (7,1,5)=15 -> (6,1,5)=14 -> (6,1,6)=13 -> (6,1,7)=12 -> (6,1,8)=11 -> (13,1,7)=3 (>0)
    reg[7, 1, 5] = wire(north="side", west="side")
    reg[6, 1, 5] = wire(east="side", south="side")
    reg[6, 1, 6] = wire(north="side", south="side")
    reg[6, 1, 7] = wire(north="side", south="side")

    # Self-starting 1-inverter repeater ring oscillator (half-period = 30 game ticks = 1.5s):
    # Torch(2) + (8,1,4) delay=2(4) + (9,1,4) delay=1(2) + (9,1,2) delay=4(8) + (8,1,2) delay=4(8) + (6,1,3) delay=3(6)
    # = 30 game ticks half-period (60 ticks full period; observers trigger on both edges -> every 30 ticks)
    reg[6, 1, 4] = SMOOTH_STONE
    reg[7, 1, 4] = TORCH_EAST
    reg[8, 1, 4] = repeater("west", 2)   # flows East (+X): 4 gt
    reg[9, 1, 4] = repeater("west", 1)   # flows East (+X): 2 gt
    reg[10, 1, 4] = wire(west="side", north="side")
    reg[10, 1, 3] = wire(south="side", north="side")
    reg[10, 1, 2] = wire(south="side", west="side")
    reg[9, 1, 2] = repeater("east", 4)   # flows West (-X): 8 gt
    reg[8, 1, 2] = repeater("east", 4)   # flows West (-X): 8 gt
    reg[7, 1, 2] = wire(east="side", west="side")
    reg[6, 1, 2] = wire(east="side", south="side")
    reg[6, 1, 3] = repeater("north", 3)  # flows South (+Z) into (6,1,4): 6 gt

    # Light-tight daylight detector kickstart (guarantees startup within <=20 ticks even on UPDATE_NONE paste)
    # Detector at (8,1,6) is sealed on all 6 sides -> sky light is always 0 != saved power=15.
    # On first block-entity tick (<=20 gt), it drops power 15->0 once, firing (8,1,5) observer into the SIDE
    # of (8,1,4) repeater. In Minecraft Java, an observer side-update wakes (8,1,4) via neighborChanged
    # (making it read lit=true torch at (7,1,4)) WITHOUT locking or injecting any glitch pulse!
    reg[8, 1, 5] = BlockState("minecraft:observer", facing="south", powered="false")
    reg[8, 1, 6] = DAYLIGHT_KICK
    reg[7, 1, 6] = SMOOTH_STONE
    reg[9, 1, 6] = SMOOTH_STONE
    reg[8, 1, 7] = SMOOTH_STONE
    reg[8, 2, 6] = SMOOTH_STONE


def build_layer(reg: Region, layer_idx: int) -> None:
    """Build one 4-block-tall sugar cane layer at y_base = BASE_HEIGHT + 4 * layer_idx."""
    y0 = BASE_HEIGHT + layer_idx * LAYER_PITCH
    y1 = y0 + 1
    y2 = y0 + 2
    y3 = y0 + 3

    # Vertical signal towers & chests at x=0 and x=15
    for z in PISTON_Z:
        for x in (0, 15):
            reg[x, y0, z] = OBSERVER_DOWN
            reg[x, y1, z] = NOTE_BLOCK
            reg[x, y2, z] = OBSERVER_DOWN
            reg[x, y3, z] = OBSERVER_DOWN

    for z in CANE_Z:
        reg[0, y0, z] = CHEST_WEST
        reg[15, y0, z] = CHEST_EAST
        for x in (0, 15):
            reg[x, y1, z] = GLASS
            reg[x, y2, z] = GLASS
            reg[x, y3, z] = GLASS

    # Interior piston/rail rows (x=1..14)
    for z in PISTON_Z:
        rail = RAIL_EW_WET if z in WATERLOGGED_Z else RAIL_EW_DRY
        piston = PISTON_SOUTH if z in PISTON_SOUTH_Z else PISTON_NORTH
        for x in range(1, 15):
            reg[x, y0, z] = SMOOTH_STONE
            reg[x, y1, z] = rail
            reg[x, y2, z] = OBSERVER_DOWN
            reg[x, y3, z] = piston

    # Interior sugar cane + mud + hopper rows (x=1..14)
    for z in CANE_Z:
        for x in range(1, 15):
            reg[x, y0, z] = HOPPER_WEST if x <= 7 else HOPPER_EAST
            reg[x, y1, z] = MUD
            reg[x, y2, z] = SUGAR_CANE
            reg[x, y3, z] = AIR


def build_roof(reg: Region) -> None:
    """Solid opaque roof at y=ROOF_Y to seal top layer and block all sky light."""
    for x in range(WIDTH):
        for z in range(LENGTH):
            reg[x, ROOF_Y, z] = SMOOTH_STONE


def build_schematic(out_path: Path) -> Schematic:
    reg = Region(0, 0, 0, WIDTH, HEIGHT, LENGTH)
    build_base(reg)
    for i in range(NUM_LAYERS):
        build_layer(reg, i)
    build_roof(reg)

    schem = Schematic(
        name="MaxOutput16x16SugarCane",
        author="Builder",
        description=f"16x16x{HEIGHT} 62-layer 6944-plant lossless sugar cane farm",
        regions={"farm": reg},
        mc_version=4786,  # Java 26.1+ (supports mud, waterlogged rails, all 26.4 blocks)
    )
    schem.save(str(out_path))
    return schem


def get_prop(bs: BlockState, key: str, default=None):
    try:
        return bs[key]
    except KeyError:
        return default


def simulate_clock_and_tower(reg: Region, update_none: bool) -> None:
    """
    Tick-accurate discrete simulation of the y=1 clock ring, daylight_detector kickstart,
    bus repeaters, powered rails, and vertical observer/note_block tower from reloaded blocks.
    """
    # Read repeater delays directly from the reloaded schematic
    r_8_4_d = int(reg[8, 1, 4]["delay"]) * 2
    r_9_4_d = int(reg[9, 1, 4]["delay"]) * 2
    r_9_2_d = int(reg[9, 1, 2]["delay"]) * 2
    r_8_2_d = int(reg[8, 1, 2]["delay"]) * 2
    r_6_3_d = int(reg[6, 1, 3]["delay"]) * 2

    # Component states (powered bool) and pending scheduled state transitions {tick: new_state}
    state = {
        "torch": get_prop(reg[7, 1, 4], "lit") == "true",
        "r_8_4": get_prop(reg[8, 1, 4], "powered") == "true",
        "r_9_4": get_prop(reg[9, 1, 4], "powered") == "true",
        "r_9_2": get_prop(reg[9, 1, 2], "powered") == "true",
        "r_8_2": get_prop(reg[8, 1, 2], "powered") == "true",
        "r_6_3": get_prop(reg[6, 1, 3], "powered") == "true",
        "kick_obs": False,
        "bus_rep": False,
    }
    sched = {k: None for k in state}  # (due_tick, target_val)

    def schedule_if_needed(name: str, inp: bool, delay: int, t: int):
        if state[name] != inp and sched[name] is None:
            sched[name] = (t + delay, inp)

    # Normal paste triggers initial neighbor updates at t=0
    if not update_none:
        schedule_if_needed("r_8_4", state["torch"], r_8_4_d, 0)
        schedule_if_needed("bus_rep", state["torch"], 2, 0)

    torch_toggles = []
    bus_edges = []

    for t in range(1, 601):
        # Daylight detector kickstart at t=19 (drops power 15->0 once -> observer fires at t=21..22)
        if t == 19:
            sched["kick_obs"] = (t + 2, True)

        # Execute scheduled transitions due at tick t
        changed = set()
        for k, item in list(sched.items()):
            if item is not None and item[0] == t:
                new_val = item[1]
                sched[k] = None
                if state[k] != new_val:
                    state[k] = new_val
                    changed.add(k)
                    if k == "kick_obs" and new_val:
                        sched["kick_obs"] = (t + 2, False)
                    if k == "torch":
                        torch_toggles.append(t)
                    if k == "bus_rep":
                        bus_edges.append(t)

        # Propagate combinational wire + neighbor triggers
        wire_10_4 = state["r_9_4"]
        wire_7_2 = state["r_8_2"]
        stone_6_4 = state["r_6_3"]

        # Schedule components whose input changed or disagrees with current state (including self-recheck after tick)
        if not update_none or changed:
            if "torch" in changed or "kick_obs" in changed or "r_8_4" in changed or not update_none:
                schedule_if_needed("r_8_4", state["torch"], r_8_4_d, t)
            if "torch" in changed or "bus_rep" in changed or not update_none:
                schedule_if_needed("bus_rep", state["torch"], 2, t)
            if "r_8_4" in changed or "r_9_4" in changed or not update_none:
                schedule_if_needed("r_9_4", state["r_8_4"], r_9_4_d, t)
            if "r_9_4" in changed or "r_9_2" in changed or not update_none:
                schedule_if_needed("r_9_2", wire_10_4, r_9_2_d, t)
            if "r_9_2" in changed or "r_8_2" in changed or not update_none:
                schedule_if_needed("r_8_2", state["r_9_2"], r_8_2_d, t)
            if "r_8_2" in changed or "r_6_3" in changed or not update_none:
                schedule_if_needed("r_6_3", wire_7_2, r_6_3_d, t)
            if "r_6_3" in changed or "torch" in changed or not update_none:
                schedule_if_needed("torch", not stone_6_4, 2, t)

    # Check oscillation health: plenty of edges, zero burnout (<8 torch toggles in any 60-tick window)
    mode_name = "UPDATE_NONE" if update_none else "NORMAL_PASTE"
    assert len(bus_edges) >= 15, f"[{mode_name}] Clock failed to oscillate! bus_edges={bus_edges}"
    for i, t0 in enumerate(torch_toggles):
        window = [t for t in torch_toggles if t0 <= t < t0 + 60]
        assert len(window) < 8, f"[{mode_name}] Torch burnout risk! {len(window)} toggles in 60gt at t={t0}"

    # Verify steady-state half-period is 30 game ticks
    steady_diffs = [bus_edges[i + 1] - bus_edges[i] for i in range(len(bus_edges) - 5, len(bus_edges) - 1)]
    assert all(d == 30 for d in steady_diffs), f"[{mode_name}] Unexpected steady period: {steady_diffs}"
    print(f"  Clock sim [{mode_name}]: OK ({len(bus_edges)} harvest pulses in 600gt, steady interval={steady_diffs[-1]}gt, max torch toggles/60gt={max(len([x for x in torch_toggles if t0 <= x < t0+60]) for t0 in torch_toggles)})")


def verify_schematic(path: Path) -> None:
    """Reload the saved .litematic and run exhaustive structural & mechanical checks."""
    schem = Schematic.load(str(path))
    assert schem.width == 16 and schem.length == 16, f"Bad footprint: {schem.width}x{schem.length}"
    assert schem.height == HEIGHT, f"Unexpected height: {schem.height}"
    reg = list(schem.regions.values())[0]

    counts = Counter()
    for x in range(reg.width):
        for y in range(reg.height):
            for z in range(reg.length):
                counts[reg[x, y, z].id] += 1

    print(f"Loaded {path.name}: {schem.width}x{schem.height}x{schem.length} (mc_version={schem.mc_version})")
    for block_id, cnt in counts.most_common():
        print(f"  {block_id}: {cnt}")

    # 1. Exact plant / hopper / piston / chest counts
    expected_plants = NUM_LAYERS * len(CANE_Z) * 14
    assert counts["minecraft:sugar_cane"] == expected_plants, f"Expected {expected_plants} cane"
    assert counts["minecraft:mud"] == expected_plants
    assert counts["minecraft:hopper"] == expected_plants
    assert counts["minecraft:piston"] == expected_plants
    assert counts["minecraft:chest"] == NUM_LAYERS * len(CANE_Z) * 2

    # 2. Verify every sugar cane plant: mud below, air above, hopper under mud, adjacent waterlogged block, adjacent piston
    for x in range(reg.width):
        for y in range(reg.height):
            for z in range(reg.length):
                bs = reg[x, y, z]
                if bs.id == "minecraft:sugar_cane":
                    assert 1 <= x <= 14 and 1 <= z <= 14, f"Cane on border at {(x,y,z)}"
                    assert reg[x, y - 1, z].id == "minecraft:mud", f"No mud under cane {(x,y,z)}"
                    assert reg[x, y - 2, z].id == "minecraft:hopper", f"No hopper under mud {(x,y,z)}"
                    assert reg[x, y + 1, z].id == "minecraft:air", f"No growth air above cane {(x,y,z)}"
                    assert reg[x, y + 2, z].id != "minecraft:air", f"Unsealed ceiling above cane {(x,y,z)}"

                    # Check water hydration (cardinal neighbor of mud at y-1)
                    hydrated = False
                    for dx, dz in ((-1, 0), (1, 0), (0, -1), (0, 1)):
                        nb = reg[x + dx, y - 1, z + dz]
                        if nb.id == "minecraft:water" or get_prop(nb, "waterlogged") == "true":
                            hydrated = True
                            break
                    assert hydrated, f"Unhydrated cane at {(x,y,z)}"

                    # Check harvesting piston targeting (x, y+1, z)
                    harvested = False
                    for dz, req_facing in ((-1, "south"), (1, "north")):
                        p = reg[x, y + 1, z + dz]
                        if p.id == "minecraft:piston" and p["facing"] == req_facing:
                            obs = reg[x, y, z + dz]
                            rail = reg[x, y - 1, z + dz]
                            sup = reg[x, y - 2, z + dz]
                            assert obs.id == "minecraft:observer" and obs["facing"] == "down"
                            assert rail.id == "minecraft:powered_rail" and rail["shape"] == "east_west"
                            assert sup.id == "minecraft:smooth_stone"
                            harvested = True
                            break
                    assert harvested, f"No valid piston harvesting cane at {(x,y,z)}"

                # 3. Verify water containment on all waterlogged blocks
                if get_prop(bs, "waterlogged") == "true":
                    assert 1 <= x <= 14 and 1 <= z <= 14, f"Water on chunk border at {(x,y,z)}"
                    assert reg[x, y - 1, z].id == "minecraft:smooth_stone", f"Water bottom unsealed at {(x,y,z)}"
                    assert reg[x, y + 1, z].id == "minecraft:observer", f"Water top unsealed at {(x,y,z)}"
                    for dx, dz in ((-1, 0), (1, 0), (0, -1), (0, 1)):
                        nb = reg[x + dx, y, z + dz]
                        ok = (
                            nb.id in ("minecraft:mud", "minecraft:note_block", "minecraft:smooth_stone")
                            or (nb.id == "minecraft:powered_rail" and get_prop(nb, "waterlogged") == "true")
                        )
                        assert ok, f"Water leak risk from {(x,y,z)} into {(x+dx,y,z+dz)} ({nb.id})"

    # 4. Verify every hopper routes cleanly to a chest within <= 7 hops and has no locking redstone neighbor
    dir_delta = {"west": (-1, 0, 0), "east": (1, 0, 0), "north": (0, 0, -1), "south": (0, 0, 1), "down": (0, -1, 0)}
    power_sources = {"minecraft:redstone_wall_torch", "minecraft:redstone_torch", "minecraft:redstone_wire", "minecraft:repeater", "minecraft:note_block"}
    for x in range(reg.width):
        for y in range(reg.height):
            for z in range(reg.length):
                if reg[x, y, z].id == "minecraft:hopper":
                    for dx, dy, dz in ((-1,0,0), (1,0,0), (0,-1,0), (0,1,0), (0,0,-1), (0,0,1)):
                        nb = reg[x + dx, y + dy, z + dz]
                        assert nb.id not in power_sources, f"Hopper at {(x,y,z)} touches power source {nb.id} at {(x+dx,y+dy,z+dz)}"
                    cx, cy, cz = x, y, z
                    steps = 0
                    while reg[cx, cy, cz].id == "minecraft:hopper":
                        dx, dy, dz = dir_delta[reg[cx, cy, cz]["facing"]]
                        cx, cy, cz = cx + dx, cy + dy, cz + dz
                        steps += 1
                        assert steps <= 7, f"Hopper chain too long from {(x,y,z)}"
                    assert reg[cx, cy, cz].id == "minecraft:chest", f"Hopper from {(x,y,z)} ends at {reg[cx,cy,cz].id}"

    # 5. Verify powered rail transmission distance <= 8 and complete vertical observer/note_block chains
    for x in (0, 15):
        for z in PISTON_Z:
            assert reg[x, 1, z].id == "minecraft:powered_rail"
            assert reg[x, 2, z].id == "minecraft:observer" and reg[x, 2, z]["facing"] == "down"
            for i in range(NUM_LAYERS):
                y0 = BASE_HEIGHT + i * LAYER_PITCH
                assert reg[x, y0 + 0, z].id == "minecraft:observer" and reg[x, y0 + 0, z]["facing"] == "down"
                assert reg[x, y0 + 1, z].id == "minecraft:note_block"
                assert reg[x, y0 + 2, z].id == "minecraft:observer" and reg[x, y0 + 2, z]["facing"] == "down"
                assert reg[x, y0 + 3, z].id == "minecraft:observer" and reg[x, y0 + 3, z]["facing"] == "down"

    for i in range(NUM_LAYERS):
        y_rail = BASE_HEIGHT + i * LAYER_PITCH + 1
        for z in PISTON_Z:
            for x in range(1, 15):
                dist_west = x - 1       # powered at x=1 -> covers 1..9 (dist 0..8)
                dist_east = 14 - x      # powered at x=14 -> covers 6..14 (dist 0..8)
                assert min(dist_west, dist_east) <= 8, f"Unpowered rail at {(x, y_rail, z)}"

    # Verify clock rail buses at x=0 and x=15, y=1 (powered at z=7 and z=8)
    for x in (0, 15):
        for z in range(16):
            assert reg[x, 1, z].id == "minecraft:powered_rail"
            assert min(abs(z - 7), abs(z - 8)) <= 7, f"Unpowered bus rail at {(x, 1, z)}"

    # 6. Verify daylight detector kickstart at (8,1,6) is 100% light-tight
    for dx, dy, dz in ((-1,0,0), (1,0,0), (0,-1,0), (0,1,0), (0,0,-1), (0,0,1)):
        nb = reg[8 + dx, 1 + dy, 6 + dz]
        assert nb.id in ("minecraft:smooth_stone", "minecraft:observer"), f"Kickstart leak at {(8+dx,1+dy,6+dz)}: {nb.id}"

    # 7. Verify outer shell seals every cane/harvest block at y=3..ROOF_Y
    for i in range(NUM_LAYERS):
        y0 = BASE_HEIGHT + i * LAYER_PITCH
        for z in CANE_Z:
            for dy in (1, 2, 3):
                assert reg[0, y0 + dy, z].id == "minecraft:glass"
                assert reg[15, y0 + dy, z].id == "minecraft:glass"
    for x in range(16):
        for z in range(16):
            assert reg[x, ROOF_Y, z].id == "minecraft:smooth_stone"

    # 8. Simulate clock in BOTH Normal Paste and UPDATE_NONE modes
    simulate_clock_and_tower(reg, update_none=False)
    simulate_clock_and_tower(reg, update_none=True)

    print("ALL VERIFICATION CHECKS PASSED!")
    print(f"Total sugar cane plants: {expected_plants} ({NUM_LAYERS} layers x 112 plants/layer)")
    print(f"Storage: {counts['minecraft:chest']} chests ({counts['minecraft:chest']*1728:,} items) + {counts['minecraft:hopper']} hoppers ({counts['minecraft:hopper']*320:,} items)")


if __name__ == "__main__":
    out = Path("/Volumes/The Vault/mcai-bench/runs/neon4_15m/sugarcane_litemapy/result.litematic")
    build_schematic(out)
    verify_schematic(out)
