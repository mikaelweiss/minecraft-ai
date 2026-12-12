from __future__ import annotations

import math
from typing import Iterable
from litemapy import Region, BlockState, Schematic

W = 85
H = 56
L = 85

_BS_CACHE: dict[tuple[str, tuple[tuple[str, str], ...]], BlockState] = {}


def bs(name: str, **props: str) -> BlockState:
    if ":" not in name:
        name = f"minecraft:{name}"
    key = (name, tuple(sorted((k, str(v)) for k, v in props.items())))
    state = _BS_CACHE.get(key)
    if state is None:
        state = BlockState(name, **{k: str(v) for k, v in props.items()})
        _BS_CACHE[key] = state
    return state


AIR = bs("air")
WATER = bs("water", level="0")

DIR_DELTA = {
    "north": (0, 0, -1),
    "south": (0, 0, 1),
    "east": (1, 0, 0),
    "west": (-1, 0, 0),
}

OPPOSITE = {
    "north": "south",
    "south": "north",
    "east": "west",
    "west": "east",
    "up": "down",
    "down": "up",
}


def pos_hash(x: int, y: int, z: int, salt: int = 0) -> int:
    h = (x * 374761393 + y * 668265263 + z * 2147483647 + salt * 1274126177) & 0xFFFFFFFF
    h = ((h ^ (h >> 13)) * 1274126177) & 0xFFFFFFFF
    return (h ^ (h >> 16)) & 0xFFFFFFFF


def stone_masonry(x: int, y: int, z: int, mossy_base_y: int = 10) -> BlockState:
    h = pos_hash(x, y, z, 11) % 100
    if y <= mossy_base_y:
        if h < 18:
            return bs("mossy_stone_bricks")
        if h < 30:
            return bs("cracked_stone_bricks")
        if h < 42:
            return bs("mossy_cobblestone")
        if h < 54:
            return bs("cobblestone")
        return bs("stone_bricks")
    if h < 14:
        return bs("cracked_stone_bricks")
    if h < 22:
        return bs("andesite")
    if h < 27:
        return bs("cobblestone")
    return bs("stone_bricks")


def deepslate_masonry(x: int, y: int, z: int) -> BlockState:
    h = pos_hash(x, y, z, 23) % 100
    if h < 16:
        return bs("cracked_deepslate_bricks")
    if h < 26:
        return bs("polished_deepslate")
    return bs("deepslate_bricks")


def deepslate_roof(x: int, y: int, z: int) -> BlockState:
    h = pos_hash(x, y, z, 37) % 100
    if h < 14:
        return bs("cracked_deepslate_tiles")
    return bs("deepslate_tiles")


def dungeon_stone(x: int, y: int, z: int) -> BlockState:
    h = pos_hash(x, y, z, 41) % 100
    if h < 22:
        return bs("cracked_stone_bricks")
    if h < 38:
        return bs("mossy_stone_bricks")
    if h < 54:
        return bs("cobbled_deepslate")
    if h < 66:
        return bs("cobblestone")
    return bs("stone_bricks")


def courtyard_paving(x: int, y: int, z: int) -> BlockState:
    h = pos_hash(x, y, z, 59) % 100
    if h < 35:
        return bs("cobblestone")
    if h < 60:
        return bs("stone_bricks")
    if h < 78:
        return bs("andesite")
    if h < 88:
        return bs("gravel")
    return bs("mossy_cobblestone")


NON_FULL_SUFFIXES = (
    "_stairs", "_slab", "_wall", "_fence", "_fence_gate", "_door", "_trapdoor",
    "_torch", "_lantern", "_banner", "_carpet", "_bed", "_candle", "_button",
    "_pressure_plate", "_sign", "_pane", "_leaves", "_skull", "_head", "_cauldron",
)
NON_FULL_EXACT = {
    "minecraft:air", "minecraft:cave_air", "minecraft:void_air", "minecraft:water",
    "minecraft:torch", "minecraft:wall_torch", "minecraft:soul_torch", "minecraft:soul_wall_torch",
    "minecraft:lantern", "minecraft:soul_lantern", "minecraft:iron_bars", "minecraft:glass_pane",
    "minecraft:campfire", "minecraft:soul_campfire", "minecraft:brewing_stand", "minecraft:anvil",
    "minecraft:grindstone", "minecraft:lectern", "minecraft:enchanting_table", "minecraft:cauldron",
    "minecraft:bell", "minecraft:cake", "minecraft:cobweb", "minecraft:ladder", "minecraft:lever",
    "minecraft:tripwire_hook", "minecraft:chest", "minecraft:trapped_chest", "minecraft:ender_chest",
    "minecraft:flower_pot", "minecraft:poppy", "minecraft:dandelion", "minecraft:cornflower",
    "minecraft:blue_orchid", "minecraft:azure_bluet", "minecraft:oxeye_daisy", "minecraft:fern",
    "minecraft:vine", "minecraft:candle", "minecraft:moss_carpet",
}


def is_air_id(bid: str) -> bool:
    return bid in ("minecraft:air", "minecraft:cave_air", "minecraft:void_air")


def is_full_solid(state: BlockState) -> bool:
    bid = state.id
    if bid in NON_FULL_EXACT:
        return False
    if bid.startswith("minecraft:potted_"):
        return False
    for suf in NON_FULL_SUFFIXES:
        if bid.endswith(suf):
            return False
    return True


def is_support_below(state: BlockState) -> bool:
    if is_full_solid(state):
        return True
    bid = state.id
    if bid.endswith("_slab") and state["type"] in ("top", "double"):
        return True
    if bid.endswith("_stairs") and state["half"] == "top":
        return True
    if bid.endswith("_trapdoor") and state["open"] == "false" and state["half"] == "top":
        return True
    if bid.endswith("_wall") or bid.endswith("_fence") or bid == "minecraft:iron_bars":
        return True
    return False


def is_support_above(state: BlockState) -> bool:
    if is_full_solid(state):
        return True
    bid = state.id
    if bid.endswith("_slab") and state["type"] in ("bottom", "double"):
        return True
    if bid.endswith("_stairs") and state["half"] == "bottom":
        return True
    if bid.endswith("_wall") or bid.endswith("_fence") or bid == "minecraft:iron_bars":
        return True
    if bid.endswith("_trapdoor") and state["open"] == "false":
        return True
    return False


class CastleBuilder:
    def __init__(self, width: int = W, height: int = H, length: int = L):
        self.w = width
        self.h = height
        self.l = length
        self.reg = Region(0, 0, 0, width, height, length)

    def in_bounds(self, x: int, y: int, z: int) -> bool:
        return 0 <= x < self.w and 0 <= y < self.h and 0 <= z < self.l

    def get(self, x: int, y: int, z: int) -> BlockState:
        if not self.in_bounds(x, y, z):
            return AIR
        return self.reg[x, y, z]

    def set(self, x: int, y: int, z: int, state: BlockState) -> None:
        if self.in_bounds(x, y, z):
            self.reg[x, y, z] = state

    def fill(self, x1: int, y1: int, z1: int, x2: int, y2: int, z2: int, state_or_fn) -> None:
        xa, xb = min(x1, x2), max(x1, x2)
        ya, yb = min(y1, y2), max(y1, y2)
        za, zb = min(z1, z2), max(z1, z2)
        is_fn = callable(state_or_fn)
        for x in range(max(0, xa), min(self.w, xb + 1)):
            for y in range(max(0, ya), min(self.h, yb + 1)):
                for z in range(max(0, za), min(self.l, zb + 1)):
                    self.reg[x, y, z] = state_or_fn(x, y, z) if is_fn else state_or_fn

    def clear(self, x1: int, y1: int, z1: int, x2: int, y2: int, z2: int) -> None:
        self.fill(x1, y1, z1, x2, y2, z2, AIR)

    def hollow_box(self, x1: int, y1: int, z1: int, x2: int, y2: int, z2: int, wall_fn, floor_fn=None, ceil_fn=None) -> None:
        xa, xb = min(x1, x2), max(x1, x2)
        ya, yb = min(y1, y2), max(y1, y2)
        za, zb = min(z1, z2), max(z1, z2)
        for x in range(xa, xb + 1):
            for y in range(ya, yb + 1):
                for z in range(za, zb + 1):
                    on_x = (x == xa or x == xb)
                    on_y_bot = (y == ya)
                    on_y_top = (y == yb)
                    on_z = (z == za or z == zb)
                    if on_y_bot and floor_fn is not None:
                        self.set(x, y, z, floor_fn(x, y, z) if callable(floor_fn) else floor_fn)
                    elif on_y_top and ceil_fn is not None:
                        self.set(x, y, z, ceil_fn(x, y, z) if callable(ceil_fn) else ceil_fn)
                    elif on_x or on_z:
                        self.set(x, y, z, wall_fn(x, y, z) if callable(wall_fn) else wall_fn)
                    else:
                        self.set(x, y, z, AIR)

    def stair(self, x: int, y: int, z: int, mat: str, facing: str, half: str = "bottom", shape: str = "straight") -> None:
        self.set(x, y, z, bs(f"{mat}_stairs", facing=facing, half=half, shape=shape, waterlogged="false"))

    def slab(self, x: int, y: int, z: int, mat: str, slab_type: str = "bottom") -> None:
        self.set(x, y, z, bs(f"{mat}_slab", type=slab_type, waterlogged="false"))

    def door(self, x: int, y: int, z: int, mat: str, facing: str, hinge: str = "left", open_state: str = "false") -> None:
        self.set(x, y, z, bs(f"{mat}_door", facing=facing, half="lower", hinge=hinge, open=open_state, powered="false"))
        self.set(x, y + 1, z, bs(f"{mat}_door", facing=facing, half="upper", hinge=hinge, open=open_state, powered="false"))

    def double_door_z(self, x_west: int, y: int, z: int, mat: str, facing: str = "north", open_state: str = "false") -> None:
        if facing == "north":
            self.door(x_west, y, z, mat, "north", "left", open_state)
            self.door(x_west + 1, y, z, mat, "north", "right", open_state)
        else:
            self.door(x_west, y, z, mat, "south", "right", open_state)
            self.door(x_west + 1, y, z, mat, "south", "left", open_state)

    def double_door_x(self, x: int, y: int, z_north: int, mat: str, facing: str = "east", open_state: str = "false") -> None:
        if facing == "east":
            self.door(x, y, z_north, mat, "east", "left", open_state)
            self.door(x, y, z_north + 1, mat, "east", "right", open_state)
        else:
            self.door(x, y, z_north, mat, "west", "right", open_state)
            self.door(x, y, z_north + 1, mat, "west", "left", open_state)

    def bed(self, foot_x: int, y: int, foot_z: int, facing: str, color: str = "red") -> None:
        dx, _, dz = DIR_DELTA[facing]
        hx, hz = foot_x + dx, foot_z + dz
        self.set(foot_x, y, foot_z, bs(f"{color}_bed", facing=facing, part="foot", occupied="false"))
        self.set(hx, y, hz, bs(f"{color}_bed", facing=facing, part="head", occupied="false"))

    def wall_torch(self, x: int, y: int, z: int, facing: str, soul: bool = False) -> None:
        dx, _, dz = DIR_DELTA[OPPOSITE[facing]]
        if not is_full_solid(self.get(x + dx, y, z + dz)):
            return
        name = "soul_wall_torch" if soul else "wall_torch"
        self.set(x, y, z, bs(name, facing=facing))

    def wall_banner(self, x: int, y: int, z: int, facing: str, color: str = "red") -> None:
        dx, _, dz = DIR_DELTA[OPPOSITE[facing]]
        if not is_full_solid(self.get(x + dx, y, z + dz)):
            return
        self.set(x, y, z, bs(f"{color}_wall_banner", facing=facing))

    def lantern(self, x: int, y: int, z: int, hanging: bool = False, soul: bool = False) -> None:
        name = "soul_lantern" if soul else "lantern"
        if hanging:
            if not is_support_above(self.get(x, y + 1, z)):
                return
            self.set(x, y, z, bs(name, hanging="true", waterlogged="false"))
        else:
            if not is_support_below(self.get(x, y - 1, z)):
                return
            self.set(x, y, z, bs(name, hanging="false", waterlogged="false"))

    def ladder(self, x: int, y1: int, y2: int, z: int, facing: str) -> None:
        dx, _, dz = DIR_DELTA[OPPOSITE[facing]]
        for y in range(min(y1, y2), max(y1, y2) + 1):
            if is_full_solid(self.get(x + dx, y, z + dz)):
                self.set(x, y, z, bs("ladder", facing=facing, waterlogged="false"))

    def arch_doorway_z(self, cx: int, y_floor: int, z1: int, z2: int, half_w: int, clear_h: int, mat: str = "stone_brick") -> None:
        # Cuts an arched opening along Z (passage running north-south)
        self.clear(cx - half_w, y_floor, z1, cx + half_w, y_floor + clear_h - 1, z2)
        for z in range(min(z1, z2), max(z1, z2) + 1):
            if half_w >= 1:
                self.stair(cx - half_w, y_floor + clear_h - 1, z, mat, "west", "top")
                self.stair(cx + half_w, y_floor + clear_h - 1, z, mat, "east", "top")
            if half_w >= 2:
                self.stair(cx - half_w, y_floor + clear_h - 2, z, mat, "west", "top")
                self.stair(cx + half_w, y_floor + clear_h - 2, z, mat, "east", "top")
                self.set(cx - half_w, y_floor + clear_h - 1, z, bs(f"{mat}s" if mat != "cobblestone" else "cobblestone"))
                self.set(cx + half_w, y_floor + clear_h - 1, z, bs(f"{mat}s" if mat != "cobblestone" else "cobblestone"))
                self.stair(cx - half_w + 1, y_floor + clear_h - 1, z, mat, "west", "top")
                self.stair(cx + half_w - 1, y_floor + clear_h - 1, z, mat, "east", "top")

    def arch_doorway_x(self, x1: int, x2: int, y_floor: int, cz: int, half_w: int, clear_h: int, mat: str = "stone_brick") -> None:
        # Cuts an arched opening along X (passage running east-west)
        self.clear(x1, y_floor, cz - half_w, x2, y_floor + clear_h - 1, cz + half_w)
        for x in range(min(x1, x2), max(x1, x2) + 1):
            if half_w >= 1:
                self.stair(x, y_floor + clear_h - 1, cz - half_w, mat, "north", "top")
                self.stair(x, y_floor + clear_h - 1, cz + half_w, mat, "south", "top")
            if half_w >= 2:
                self.stair(x, y_floor + clear_h - 2, cz - half_w, mat, "north", "top")
                self.stair(x, y_floor + clear_h - 2, cz + half_w, mat, "south", "top")
                self.set(x, y_floor + clear_h - 1, cz - half_w, bs(f"{mat}s" if mat != "cobblestone" else "cobblestone"))
                self.set(x, y_floor + clear_h - 1, cz + half_w, bs(f"{mat}s" if mat != "cobblestone" else "cobblestone"))
                self.stair(x, y_floor + clear_h - 1, cz - half_w + 1, mat, "north", "top")
                self.stair(x, y_floor + clear_h - 1, cz + half_w - 1, mat, "south", "top")

    def chandelier(self, cx: int, y_ceil: int, cz: int, drop: int = 2, radius: int = 1, soul: bool = False) -> None:
        # Hangs from y_ceil (ceiling block is at y_ceil)
        for dy in range(1, drop + 1):
            self.set(cx, y_ceil - dy, cz, bs("iron_bars", north="false", south="false", east="false", west="false", waterlogged="false"))
        y_ring = y_ceil - drop
        self.set(cx, y_ring, cz, bs("dark_oak_fence", north="false", south="false", east="false", west="false", waterlogged="false"))
        for dx, dz in [(-radius, 0), (radius, 0), (0, -radius), (0, radius)]:
            for step in range(1, radius + 1):
                sx = cx + (1 if dx > 0 else (-1 if dx < 0 else 0)) * step
                sz = cz + (1 if dz > 0 else (-1 if dz < 0 else 0)) * step
                self.set(sx, y_ring, sz, bs("dark_oak_fence", north="false", south="false", east="false", west="false", waterlogged="false"))
            self.lantern(cx + dx, y_ring - 1, cz + dz, hanging=True, soul=soul)
        self.lantern(cx, y_ring - 1, cz, hanging=True, soul=soul)

    def place_spiral_stair(self, cx: int, cz: int, y_start: int, y_end: int, mat: str = "stone_brick", pillar_mat: str = "stone_bricks") -> None:
        # 3x3 interior spiral stair around central pillar (cx, cz), walkable from y_start up to y_end
        # Steps cycle clockwise around the 8 ring cells; 1 block rise per 2 cells (half-slab + full slab/block)
        ring = [
            (0, 1),   # S
            (-1, 1),  # SW
            (-1, 0),  # W
            (-1, -1), # NW
            (0, -1),  # N
            (1, -1),  # NE
            (1, 0),   # E
            (1, 1),   # SE
        ]
        # Clear shaft headroom first
        for y in range(y_start, y_end + 3):
            for dx in (-1, 0, 1):
                for dz in (-1, 0, 1):
                    if dx == 0 and dz == 0:
                        self.set(cx, y, cz, bs(pillar_mat))
                    else:
                        self.set(cx + dx, y, cz + dz, AIR)
        # Place steps: every y level uses 2 ring cells (bottom slab then top slab) so it rises cleanly by 1 block every 2 steps (4 blocks per full turn)
        step_idx = 0
        for y in range(y_start, y_end):
            dx1, dz1 = ring[step_idx % 8]
            dx2, dz2 = ring[(step_idx + 1) % 8]
            self.slab(cx + dx1, y, cz + dz1, mat, "bottom")
            self.slab(cx + dx2, y, cz + dz2, mat, "top")
            step_idx += 2

    def auto_connect(self) -> None:
        # Post-processes all walls, fences, iron bars, and glass panes for exact blockstate connections
        for x in range(self.w):
            for y in range(self.h):
                for z in range(self.l):
                    st = self.reg[x, y, z]
                    bid = st.id
                    if bid == "minecraft:air":
                        continue
                    if bid.endswith("_wall"):
                        conns = {}
                        above = self.get(x, y + 1, z)
                        above_solid = is_full_solid(above) or above.id.endswith("_wall") or above.id.endswith("_slab")
                        for d, (dx, _, dz) in DIR_DELTA.items():
                            nb = self.get(x + dx, y, z + dz)
                            nb_id = nb.id
                            connects = (
                                is_full_solid(nb)
                                or nb_id.endswith("_wall")
                                or nb_id == "minecraft:iron_bars"
                                or nb_id.endswith("_glass_pane")
                                or nb_id == "minecraft:glass_pane"
                                or nb_id.endswith("_fence_gate")
                            )
                            if connects:
                                nb_above = self.get(x + dx, y + 1, z + dz)
                                is_tall = above_solid and (is_full_solid(nb_above) or nb_above.id.endswith("_wall"))
                                conns[d] = "tall" if is_tall else "low"
                            else:
                                conns[d] = "none"
                        active = [d for d, v in conns.items() if v != "none"]
                        straight_ns = set(active) == {"north", "south"} and conns["north"] == conns["south"]
                        straight_ew = set(active) == {"east", "west"} and conns["east"] == conns["west"]
                        has_top_obj = not is_air_id(above.id)
                        up_post = "false" if ((straight_ns or straight_ew) and not has_top_obj) else "true"
                        self.reg[x, y, z] = bs(
                            bid,
                            north=conns["north"],
                            south=conns["south"],
                            east=conns["east"],
                            west=conns["west"],
                            up=up_post,
                            waterlogged=st["waterlogged"] if "waterlogged" in st.properties() else "false",
                        )
                    elif bid.endswith("_fence"):
                        conns = {}
                        for d, (dx, _, dz) in DIR_DELTA.items():
                            nb = self.get(x + dx, y, z + dz)
                            nb_id = nb.id
                            connects = (
                                is_full_solid(nb)
                                or nb_id.endswith("_fence")
                                or nb_id.endswith("_fence_gate")
                            )
                            conns[d] = "true" if connects else "false"
                        self.reg[x, y, z] = bs(
                            bid,
                            north=conns["north"],
                            south=conns["south"],
                            east=conns["east"],
                            west=conns["west"],
                            waterlogged="false",
                        )
                    elif bid == "minecraft:iron_bars" or bid.endswith("_glass_pane") or bid == "minecraft:glass_pane":
                        conns = {}
                        for d, (dx, _, dz) in DIR_DELTA.items():
                            nb = self.get(x + dx, y, z + dz)
                            nb_id = nb.id
                            connects = (
                                is_full_solid(nb)
                                or nb_id == "minecraft:iron_bars"
                                or nb_id.endswith("_glass_pane")
                                or nb_id == "minecraft:glass_pane"
                                or nb_id.endswith("_wall")
                            )
                            conns[d] = "true" if connects else "false"
                        self.reg[x, y, z] = bs(
                            bid,
                            north=conns["north"],
                            south=conns["south"],
                            east=conns["east"],
                            west=conns["west"],
                            waterlogged="false",
                        )

    def validate(self) -> list[str]:
        issues: list[str] = []
        counts: dict[str, int] = {}
        for x in range(self.w):
            for y in range(self.h):
                for z in range(self.l):
                    st = self.reg[x, y, z]
                    bid = st.id
                    if bid == "minecraft:air":
                        continue
                    counts[bid] = counts.get(bid, 0) + 1
                    # 1. Door integrity
                    if bid.endswith("_door"):
                        half = st["half"]
                        if half == "lower":
                            up = self.get(x, y + 1, z)
                            if up.id != bid or up["half"] != "upper" or up["facing"] != st["facing"] or up["hinge"] != st["hinge"]:
                                issues.append(f"Invalid door upper at ({x},{y},{z})")
                            if not is_support_below(self.get(x, y - 1, z)):
                                issues.append(f"Floating door at ({x},{y},{z})")
                        elif half == "upper":
                            dn = self.get(x, y - 1, z)
                            if dn.id != bid or dn["half"] != "lower":
                                issues.append(f"Orphan upper door at ({x},{y},{z})")
                    # 2. Bed integrity
                    elif bid.endswith("_bed"):
                        part = st["part"]
                        facing = st["facing"]
                        dx, _, dz = DIR_DELTA[facing]
                        if part == "foot":
                            hd = self.get(x + dx, y, z + dz)
                            if hd.id != bid or hd["part"] != "head" or hd["facing"] != facing:
                                issues.append(f"Invalid bed head for foot at ({x},{y},{z})")
                        elif part == "head":
                            ft = self.get(x - dx, y, z - dz)
                            if ft.id != bid or ft["part"] != "foot" or ft["facing"] != facing:
                                issues.append(f"Invalid bed foot for head at ({x},{y},{z})")
                        if not is_support_below(self.get(x, y - 1, z)):
                            issues.append(f"Floating bed at ({x},{y},{z})")
                    # 3. Lantern support
                    elif bid in ("minecraft:lantern", "minecraft:soul_lantern"):
                        if st["hanging"] == "true":
                            if not is_support_above(self.get(x, y + 1, z)):
                                issues.append(f"Floating hanging lantern at ({x},{y},{z})")
                        else:
                            if not is_support_below(self.get(x, y - 1, z)):
                                issues.append(f"Floating standing lantern at ({x},{y},{z})")
                    # 4. Wall torch / banner / ladder support
                    elif bid in ("minecraft:wall_torch", "minecraft:soul_wall_torch", "minecraft:ladder") or bid.endswith("_wall_banner"):
                        facing = st["facing"]
                        dx, _, dz = DIR_DELTA[OPPOSITE[facing]]
                        if not is_full_solid(self.get(x + dx, y, z + dz)):
                            issues.append(f"Unsupported {bid} at ({x},{y},{z}) facing {facing}")
                    # 5. Floor-dependent decor
                    elif (
                        bid.endswith("_carpet")
                        or bid.endswith("_candle")
                        or bid == "minecraft:candle"
                        or bid.endswith("_pressure_plate")
                        or bid in ("minecraft:torch", "minecraft:soul_torch", "minecraft:flower_pot", "minecraft:cake", "minecraft:poppy", "minecraft:dandelion", "minecraft:cornflower", "minecraft:fern")
                        or bid.startswith("minecraft:potted_")
                    ):
                        if not is_support_below(self.get(x, y - 1, z)):
                            issues.append(f"Floating {bid} at ({x},{y},{z})")
        # 6. Check completely isolated single floating blocks (6 air neighbors)
        for x in range(1, self.w - 1):
            for y in range(1, self.h - 1):
                for z in range(1, self.l - 1):
                    bid = self.reg[x, y, z].id
                    if bid == "minecraft:air":
                        continue
                    has_nb = False
                    for dx, dy, dz in ((1,0,0),(-1,0,0),(0,1,0),(0,-1,0),(0,0,1),(0,0,-1)):
                        if not is_air_id(self.reg[x + dx, y + dy, z + dz].id):
                            has_nb = True
                            break
                    if not has_nb:
                        issues.append(f"Isolated floating block {bid} at ({x},{y},{z})")
        return issues

    def save(self, path: str, name: str = "Citadel of Ironcrest") -> None:
        schem = self.reg.as_schematic(
            name=name,
            author="CastleArchitect",
            description="Large intricate medieval castle with furnished interior rooms and fortifications",
        )
        schem.save(path)
