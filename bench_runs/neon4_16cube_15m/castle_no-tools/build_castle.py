#!/usr/bin/env python3
"""
Procedural Minecraft Java 26.4 Castle Generator (Castle Valenstone).
Outputs relative-coordinate Minecraft commands to result.mcfunction.
Pure Python standard library; zero external dependencies.
"""

import math
import os
from collections import deque

W, H, D = 65, 40, 65
CX = 32

DIRS = {
    "north": (0, -1),
    "south": (0, 1),
    "west": (-1, 0),
    "east": (1, 0),
}

OPPOSITE = {
    "north": "south",
    "south": "north",
    "west": "east",
    "east": "west",
}

# Left side when facing <dir>
LEFT_OF = {
    "north": "west",
    "south": "east",
    "west": "south",
    "east": "north",
}

# Entity yaw (degrees) for facing <dir>
YAW_FOR = {
    "south": 0.0,
    "west": 90.0,
    "north": 180.0,
    "east": 270.0,
}

# Non-solid / passable or fragile blocks (placed in Phase 2)
PHASE2_PREFIXES = (
    "minecraft:oak_door",
    "minecraft:spruce_door",
    "minecraft:dark_oak_door",
    "minecraft:iron_door",
    "minecraft:red_bed",
    "minecraft:blue_bed",
    "minecraft:white_bed",
    "minecraft:brown_bed",
    "minecraft:torch",
    "minecraft:wall_torch",
    "minecraft:soul_torch",
    "minecraft:soul_wall_torch",
    "minecraft:lantern",
    "minecraft:soul_lantern",
    "minecraft:red_wall_banner",
    "minecraft:yellow_wall_banner",
    "minecraft:blue_wall_banner",
    "minecraft:white_wall_banner",
    "minecraft:purple_wall_banner",
    "minecraft:black_wall_banner",
    "minecraft:red_banner",
    "minecraft:yellow_banner",
    "minecraft:blue_banner",
    "minecraft:ladder",
    "minecraft:lever",
    "minecraft:iron_chain",
    "minecraft:iron_bars",
    "minecraft:candle",
    "minecraft:white_candle",
    "minecraft:red_candle",
    "minecraft:cake",
    "minecraft:flower_pot",
    "minecraft:potted_",
    "minecraft:campfire",
    "minecraft:soul_campfire",
    "minecraft:red_carpet",
    "minecraft:yellow_carpet",
    "minecraft:blue_carpet",
    "minecraft:white_carpet",
    "minecraft:brown_carpet",
    "minecraft:green_carpet",
    "minecraft:light_blue_carpet",
    "minecraft:gray_carpet",
    "minecraft:heavy_weighted_pressure_plate",
    "minecraft:light_weighted_pressure_plate",
    "minecraft:oak_pressure_plate",
    "minecraft:spruce_pressure_plate",
    "minecraft:stone_button",
    "minecraft:oak_button",
    "minecraft:spruce_trapdoor",
    "minecraft:oak_trapdoor",
    "minecraft:dark_oak_trapdoor",
    "minecraft:iron_trapdoor",
    "minecraft:oak_fence",
    "minecraft:spruce_fence",
    "minecraft:dark_oak_fence",
    "minecraft:nether_brick_fence",
    "minecraft:stone_brick_wall",
    "minecraft:cobblestone_wall",
    "minecraft:mossy_stone_brick_wall",
    "minecraft:deepslate_brick_wall",
    "minecraft:andesite_wall",
    "minecraft:glass_pane",
    "minecraft:red_stained_glass_pane",
    "minecraft:blue_stained_glass_pane",
    "minecraft:yellow_stained_glass_pane",
    "minecraft:light_gray_stained_glass_pane",
    "minecraft:white_stained_glass_pane",
    "minecraft:purple_stained_glass_pane",
    "minecraft:chest",
    "minecraft:lectern",
    "minecraft:anvil",
    "minecraft:grindstone",
    "minecraft:cauldron",
    "minecraft:water_cauldron",
    "minecraft:brewing_stand",
    "minecraft:enchanting_table",
    "minecraft:bell",
)

NON_FULL_SOLID_KEYS = (
    "air", "water", "door", "bed", "torch", "lantern", "banner", "ladder",
    "lever", "chain", "iron_bars", "candle", "cake", "flower_pot", "potted_",
    "campfire", "carpet", "pressure_plate", "button", "trapdoor", "fence",
    "wall", "glass_pane", "stairs", "slab", "chest", "lectern", "anvil",
    "grindstone", "cauldron", "brewing_stand", "enchanting_table", "bell",
    "composter",
)

PASSABLE_KEYS = (
    "air", "torch", "wall_torch", "soul_torch", "soul_wall_banner", "banner",
    "carpet", "pressure_plate", "button", "lever", "door", "ladder",
)


def base_id(block_str: str) -> str:
    b = block_str.split("[", 1)[0]
    if not b.startswith("minecraft:"):
        b = "minecraft:" + b
    return b


def normalize_block(block_str: str) -> str:
    if not block_str.startswith("minecraft:"):
        return "minecraft:" + block_str
    return block_str


def hash3(x: int, y: int, z: int) -> int:
    n = (x * 73856093) ^ (y * 19349663) ^ (z * 83492791)
    n = ((n >> 16) ^ n) * 0x45D9F3B
    n = ((n >> 16) ^ n) * 0x45D9F3B
    return ((n >> 16) ^ n) & 0xFFFFFFFF


def stone_tex(x: int, y: int, z: int, mossy_bias: int = 0) -> str:
    h = hash3(x, y, z) % 100
    moss_cut = (18 if y <= 4 else 8) + mossy_bias
    if h < moss_cut:
        return "minecraft:mossy_stone_bricks"
    if h < moss_cut + 15:
        return "minecraft:cracked_stone_bricks"
    if h < moss_cut + 23:
        return "minecraft:andesite"
    if h < moss_cut + 28:
        return "minecraft:cobblestone"
    return "minecraft:stone_bricks"


def deepslate_tex(x: int, y: int, z: int) -> str:
    h = hash3(x, y, z) % 100
    if h < 18:
        return "minecraft:cracked_deepslate_bricks"
    if h < 32:
        return "minecraft:polished_deepslate"
    return "minecraft:deepslate_bricks"


def courtyard_tex(x: int, y: int, z: int) -> str:
    h = hash3(x, y, z) % 100
    if h < 35:
        return "minecraft:cobblestone"
    if h < 62:
        return "minecraft:andesite"
    if h < 76:
        return "minecraft:gravel"
    if h < 88:
        return "minecraft:stone_bricks"
    return "minecraft:mossy_cobblestone"


def roof_slate_tex(x: int, y: int, z: int) -> str:
    h = hash3(x, y, z) % 100
    if h < 20:
        return "minecraft:cracked_deepslate_tiles"
    return "minecraft:deepslate_tiles"


class World:
    def __init__(self, w=W, h=H, d=D):
        self.w = w
        self.h = h
        self.d = d
        self.grid = {}
        self.entities = []

    def in_bounds(self, x: int, y: int, z: int) -> bool:
        return 0 <= x < self.w and 0 <= y < self.h and 0 <= z < self.d

    def set(self, x: int, y: int, z: int, block: str):
        if not self.in_bounds(x, y, z):
            raise ValueError(f"Out of bounds: ({x}, {y}, {z})")
        b = normalize_block(block)
        if b == "minecraft:air":
            self.grid.pop((x, y, z), None)
        else:
            self.grid[(x, y, z)] = b

    def get(self, x: int, y: int, z: int) -> str:
        return self.grid.get((x, y, z), "minecraft:air")

    def is_air(self, x: int, y: int, z: int) -> bool:
        return self.get(x, y, z) == "minecraft:air"

    def is_full_solid(self, x: int, y: int, z: int) -> bool:
        b = self.get(x, y, z)
        bid = base_id(b)[10:]  # strip minecraft:
        if bid == "air" or bid == "water":
            return False
        for k in NON_FULL_SOLID_KEYS:
            if k in bid:
                if "slab" in bid and "type=double" in b:
                    return True
                return False
        return True

    def is_support_below(self, x: int, y: int, z: int) -> bool:
        b = self.get(x, y, z)
        if self.is_full_solid(x, y, z):
            return True
        if "slab" in b and ("type=top" in b or "type=double" in b):
            return True
        if "stairs" in b and "half=top" in b:
            return True
        if "trapdoor" in b and "open=false" in b and "half=top" in b:
            return True
        if "fence" in b or "wall" in b:
            return True
        return False

    def is_support_above(self, x: int, y: int, z: int) -> bool:
        b = self.get(x, y, z)
        if self.is_full_solid(x, y, z):
            return True
        if "chain" in b or "fence" in b or "wall" in b:
            return True
        if "slab" in b and ("type=bottom" in b or "type=double" in b or "type=top" in b):
            return True
        if "stairs" in b:
            return True
        if "trapdoor" in b and "open=false" in b:
            return True
        return False

    def fill(self, x1: int, y1: int, z1: int, x2: int, y2: int, z2: int, block: str):
        xa, xb = min(x1, x2), max(x1, x2)
        ya, yb = min(y1, y2), max(y1, y2)
        za, zb = min(z1, z2), max(z1, z2)
        for y in range(ya, yb + 1):
            for z in range(za, zb + 1):
                for x in range(xa, xb + 1):
                    self.set(x, y, z, block)

    def fill_fn(self, x1: int, y1: int, z1: int, x2: int, y2: int, z2: int, fn):
        xa, xb = min(x1, x2), max(x1, x2)
        ya, yb = min(y1, y2), max(y1, y2)
        za, zb = min(z1, z2), max(z1, z2)
        for y in range(ya, yb + 1):
            for z in range(za, zb + 1):
                for x in range(xa, xb + 1):
                    self.set(x, y, z, fn(x, y, z))

    def clear(self, x1: int, y1: int, z1: int, x2: int, y2: int, z2: int):
        self.fill(x1, y1, z1, x2, y2, z2, "minecraft:air")

    # ---- Architectural Helpers ----

    def place_door(self, x: int, y: int, z: int, door_type: str, facing: str, hinge: str = "left", open_state: str = "false"):
        dt = normalize_block(door_type)
        if not self.is_full_solid(x, y - 1, z):
            self.set(x, y - 1, z, "minecraft:stone_bricks")
        self.set(x, y, z, f"{dt}[facing={facing},half=lower,hinge={hinge},open={open_state}]")
        self.set(x, y + 1, z, f"{dt}[facing={facing},half=upper,hinge={hinge},open={open_state}]")
        # Clear approach in front and behind the door
        dx, dz = DIRS[facing]
        for yy in (y, y + 1):
            if not self.is_air(x + dx, yy, z + dz) and "carpet" not in self.get(x + dx, yy, z + dz):
                pass  # leave carpets/lanterns; callers clear doorways

    def place_double_door(self, x1: int, z1: int, x2: int, z2: int, y: int, door_type: str, facing: str):
        """
        Places a properly oriented double door with OUTER hinges.
        (x1, z1) and (x2, z2) must be adjacent perpendicular to `facing`.
        """
        assert abs(x1 - x2) + abs(z1 - z2) == 1, "Double door positions must be adjacent"
        lx, lz = DIRS[LEFT_OF[facing]]
        # Determine which coordinate is on the LEFT when looking in `facing`
        dot1 = (x1 - x2) * lx + (z1 - z2) * lz
        if dot1 > 0:
            left_pos, right_pos = (x1, z1), (x2, z2)
        else:
            left_pos, right_pos = (x2, z2), (x1, z1)
        self.place_door(left_pos[0], y, left_pos[1], door_type, facing, hinge="left")
        self.place_door(right_pos[0], y, right_pos[1], door_type, facing, hinge="right")

    def place_bed(self, hx: int, y: int, hz: int, color: str, facing: str):
        """
        Places a 2-block bed with pillow/head at (hx, y, hz) and foot at head - DIRS[facing].
        `facing` points from foot toward head (so head rests against wall in direction `facing`).
        """
        dx, dz = DIRS[facing]
        fx, fz = hx - dx, hz - dz
        bt = f"minecraft:{color}_bed"
        self.set(hx, y, hz, f"{bt}[facing={facing},part=head]")
        self.set(fx, y, fz, f"{bt}[facing={facing},part=foot]")

    def place_chair(self, x: int, y: int, z: int, stair_type: str, face_into: str):
        """Places a stair block acting as a chair facing `face_into`."""
        st = normalize_block(stair_type)
        back_dir = OPPOSITE[face_into]
        self.set(x, y, z, f"{st}[facing={back_dir},half=bottom]")

    def place_wall_torch(self, x: int, y: int, z: int, facing: str, soul: bool = False):
        dx, dz = DIRS[facing]
        bx, bz = x - dx, z - dz
        if not self.is_full_solid(bx, y, bz):
            raise ValueError(f"Wall torch at ({x},{y},{z}) facing {facing} lacks solid block at ({bx},{y},{bz}): {self.get(bx,y,bz)}")
        t = "minecraft:soul_wall_torch" if soul else "minecraft:wall_torch"
        self.set(x, y, z, f"{t}[facing={facing}]")

    def place_wall_banner(self, x: int, y: int, z: int, color: str, facing: str):
        dx, dz = DIRS[facing]
        bx, bz = x - dx, z - dz
        if not self.is_full_solid(bx, y, bz):
            raise ValueError(f"Wall banner at ({x},{y},{z}) facing {facing} lacks solid block at ({bx},{y},{bz})")
        self.set(x, y, z, f"minecraft:{color}_wall_banner[facing={facing}]")

    def place_lantern(self, x: int, y: int, z: int, hanging: bool = False, soul: bool = False):
        t = "minecraft:soul_lantern" if soul else "minecraft:lantern"
        h_str = "true" if hanging else "false"
        self.set(x, y, z, f"{t}[hanging={h_str}]")

    def place_chandelier(self, x: int, top_y: int, z: int, chain_len: int = 1, wide: bool = True):
        """Places a hanging medieval iron-and-lantern chandelier."""
        for i in range(chain_len):
            self.set(x, top_y - i, z, "minecraft:iron_chain[axis=y]")
        hub_y = top_y - chain_len
        if wide:
            self.set(x, hub_y, z, "minecraft:dark_oak_fence")
            for dx, dz in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                self.set(x + dx, hub_y, z + dz, "minecraft:dark_oak_fence")
                self.place_lantern(x + dx, hub_y - 1, z + dz, hanging=True)
            self.place_lantern(x, hub_y - 1, z, hanging=True)
        else:
            self.place_lantern(x, hub_y, z, hanging=True)

    def place_armor_stand(self, x: int, y: int, z: int, face_into: str, armor_tier: str = "iron", weapon: str = "iron_sword", shield: bool = True):
        yaw = YAW_FOR[face_into]
        eq = {
            "head": f"minecraft:{armor_tier}_helmet",
            "chest": f"minecraft:{armor_tier}_chestplate",
            "legs": f"minecraft:{armor_tier}_leggings",
            "feet": f"minecraft:{armor_tier}_boots",
            "mainhand": f"minecraft:{weapon}",
        }
        if shield:
            eq["offhand"] = "minecraft:shield"
        eq_str = ",".join(f'{k}:{{id:"{v}",count:1}}' for k, v in eq.items())
        nbt = f"{{ShowArms:1b,NoGravity:1b,Rotation:[{yaw:.1f}f,0.0f],equipment:{{{eq_str}}}}}"
        self.entities.append((x, y, z, f"summon minecraft:armor_stand ~{x}.5 ~{y} ~{z}.5 {nbt}"))

    def build_straight_stairs(self, x0: int, y0: int, z0: int, climb_dir: str, steps: int, width: int,
                              stair_block: str, fill_under: bool = True, clear_headroom: int = 4):
        """
        Builds a straight staircase starting at (x0, y0, z0) climbing in `climb_dir` for `steps` blocks.
        Width expands perpendicular to `climb_dir` in +x (for N/S) or +z (for E/W).
        """
        dx, dz = DIRS[climb_dir]
        wx, wz = (1, 0) if dz != 0 else (0, 1)
        st = normalize_block(stair_block)
        for i in range(steps):
            for w in range(width):
                sx = x0 + dx * i + wx * w
                sy = y0 + i
                sz = z0 + dz * i + wz * w
                self.set(sx, sy, sz, f"{st}[facing={climb_dir},half=bottom]")
                if fill_under:
                    for uy in range(max(2, y0 - 1), sy):
                        if self.is_air(sx, uy, sz):
                            self.set(sx, uy, sz, stone_tex(sx, uy, sz))
                for hy in range(sy + 1, min(self.h, sy + 1 + clear_headroom)):
                    self.set(sx, hy, sz, "minecraft:air")

    def auto_connect_blocks(self):
        """Computes exact neighbor connection states for iron_bars, fences, walls, and glass panes."""
        # Identify blocks that need state computation
        to_update = []
        for (x, y, z), b in self.grid.items():
            bid = base_id(b)
            if bid == "minecraft:iron_bars" or bid.endswith("_fence") or bid.endswith("_wall") or bid.endswith("_glass_pane") or bid == "minecraft:glass_pane":
                to_update.append((x, y, z, bid))

        def connects_to(nx: int, ny: int, nz: int, my_bid: str) -> bool:
            nb = self.get(nx, ny, nz)
            nbid = base_id(nb)
            if nbid == "minecraft:air" or nbid == "minecraft:water":
                return False
            if self.is_full_solid(nx, ny, nz):
                return True
            if my_bid == nbid:
                return True
            if my_bid.endswith("_wall") and (nbid.endswith("_wall") or nbid.endswith("_fence_gate") or nbid == "minecraft:iron_bars"):
                return True
            if my_bid.endswith("_fence") and (nbid.endswith("_fence") or nbid.endswith("_fence_gate")):
                return True
            if (my_bid == "minecraft:iron_bars" or "glass_pane" in my_bid) and (nbid == "minecraft:iron_bars" or "glass_pane" in nbid or nbid.endswith("_wall")):
                return True
            return False

        for x, y, z, bid in to_update:
            conns = {}
            for dname, (dx, dz) in DIRS.items():
                conns[dname] = connects_to(x + dx, y, z + dz, bid)

            if bid.endswith("_wall"):
                above_solid = self.is_full_solid(x, y + 1, z) or base_id(self.get(x, y + 1, z)).endswith("_wall")
                parts = []
                for dname in ("east", "north", "south", "west"):
                    if conns[dname]:
                        parts.append(f"{dname}={'tall' if above_solid else 'low'}")
                    else:
                        parts.append(f"{dname}=none")
                # Center post 'up' is false only if straight line with nothing above
                straight_ns = conns["north"] and conns["south"] and not conns["east"] and not conns["west"]
                straight_ew = conns["east"] and conns["west"] and not conns["north"] and not conns["south"]
                has_above = not self.is_air(x, y + 1, z)
                up_flag = "true" if (has_above or not (straight_ns or straight_ew)) else "false"
                parts.append(f"up={up_flag}")
                self.grid[(x, y, z)] = f"{bid}[{','.join(parts)}]"
            else:
                parts = [f"{dname}={'true' if conns[dname] else 'false'}" for dname in ("east", "north", "south", "west")]
                self.grid[(x, y, z)] = f"{bid}[{','.join(parts)}]"


# =============================================================================
# CASTLE BUILDER MODULES
# =============================================================================

def build_ground_and_moat(w: World):
    """Builds y=0..2 terrain, outer embankment, 4-wide water moat, and inner courtyard base."""
    # Base floor y=0 across full footprint
    w.fill_fn(0, 0, 0, 64, 0, 64, lambda x, y, z: "minecraft:stone" if (2 <= x <= 62 and 2 <= z <= 62) else "minecraft:dirt")
    # Outer bank (2 blocks thick around perimeter so water never leaks outside 0..64)
    for y in (0, 1):
        block = "minecraft:grass_block" if y == 1 else "minecraft:dirt"
        w.fill(0, y, 0, 64, y, 1, block)
        w.fill(0, y, 63, 64, y, 64, block)
        w.fill(0, y, 2, 1, y, 62, block)
        w.fill(63, y, 2, 64, y, 62, block)
    # Decorative mossy cobblestone retaining rim on inner edge of outer bank
    w.fill_fn(1, 1, 1, 63, 1, 1, lambda x, y, z: "minecraft:mossy_cobblestone" if x % 2 == 0 else "minecraft:cobblestone")
    w.fill_fn(1, 1, 63, 63, 1, 63, lambda x, y, z: "minecraft:mossy_cobblestone" if x % 2 == 0 else "minecraft:cobblestone")
    w.fill_fn(1, 1, 2, 1, 1, 62, lambda x, y, z: "minecraft:mossy_cobblestone" if z % 2 == 0 else "minecraft:cobblestone")
    w.fill_fn(63, 1, 2, 63, 1, 62, lambda x, y, z: "minecraft:mossy_cobblestone" if z % 2 == 0 else "minecraft:cobblestone")

    # Moat bed y=0 textured gravel/mossy cobble, water y=1
    w.fill_fn(2, 0, 2, 62, 0, 62, lambda x, y, z: "minecraft:gravel" if hash3(x, 0, z) % 3 == 0 else "minecraft:mossy_cobblestone")
    w.fill(2, 1, 2, 62, 1, 62, "minecraft:water")

    # Solid earth/stone castle island inside curtain walls (x=6..58, z=6..56, y=0..2)
    w.fill(6, 0, 6, 58, 1, 56, "minecraft:cobblestone")
    w.fill_fn(6, 2, 6, 58, 2, 56, courtyard_tex)

    # Outer South road approach (x=29..35, z=63..64)
    w.fill_fn(29, 1, 63, 35, 1, 64, courtyard_tex)
    w.fill(28, 1, 63, 28, 1, 64, "minecraft:stone_bricks")
    w.fill(36, 1, 63, 36, 1, 64, "minecraft:stone_bricks")
    # Approach gate bollards with lanterns
    for bx in (28, 36):
        w.set(bx, 2, 64, "minecraft:chiseled_stone_bricks")
        w.set(bx, 3, 64, "minecraft:stone_brick_wall")
        w.place_lantern(bx, 4, 64, hanging=False)


def build_curtain_walls(w: World):
    """Builds 4-thick textured curtain walls with plinths, buttresses, arrow slits, machicolations, and crenellations."""
    # Base wall rectangles:
    # West: x=6..9, z=6..56
    # East: x=55..58, z=6..56
    # North: z=6..9, x=6..58
    # South: z=53..56, x=6..58
    segments = [
        (6, 9, 6, 56, "west"),
        (55, 58, 6, 56, "east"),
        (6, 58, 6, 9, "north"),
        (6, 58, 53, 56, "south"),
    ]
    for x1, x2, z1, z2, side in segments:
        # Solid wall core y=0..12
        w.fill_fn(x1, 0, z1, x2, 3, z2, deepslate_tex)
        w.fill_fn(x1, 4, z1, x2, 12, z2, stone_tex)

        # Clean walkable stone-brick wall-walk surface at y=12 (inner 2 blocks)
        if side == "west":
            w.fill(7, 12, z1, 8, 12, z2, "minecraft:polished_andesite")
            # Inner safety wall
            w.fill(9, 13, z1 + 4, 9, 13, z2 - 4, "minecraft:stone_brick_wall")
            # Outer parapet & crenellations at x=6, machicolations at x=5, y=11
            for z in range(z1 + 5, z2 - 4):
                w.set(5, 11, z, "minecraft:stone_brick_stairs[facing=east,half=top]")
                w.set(5, 12, z, "minecraft:stone_bricks")
                if z % 3 != 0:
                    w.set(5, 13, z, stone_tex(5, 13, z))
                    w.set(5, 14, z, "minecraft:deepslate_brick_slab[type=bottom]")
                else:
                    w.set(5, 13, z, "minecraft:stone_brick_slab[type=bottom]")
                # Clear wall-walk height y=13..15
                w.clear(6, 13, z, 8, 15, z)
                # Buttresses every 8 blocks
                if (z - 15) % 8 == 0 and 15 <= z <= 47:
                    w.fill_fn(5, 0, z, 5, 10, z, deepslate_tex if True else stone_tex)
                    w.fill_fn(5, 4, z, 5, 10, z, stone_tex)
                    w.set(4, 0, z, "minecraft:deepslate_bricks")
                    w.set(4, 1, z, "minecraft:deepslate_bricks")
                    w.set(4, 2, z, "minecraft:deepslate_bricks")
                    w.set(4, 3, z, "minecraft:deepslate_brick_stairs[facing=east,half=bottom]")
                # Wall-walk torches every 8 blocks
                if (z - 19) % 8 == 0 and 15 <= z <= 47:
                    w.set(9, 13, z, "minecraft:stone_bricks")
                    w.set(9, 14, z, "minecraft:stone_brick_wall")
                    w.place_lantern(9, 15, z, hanging=False)
                # Exterior banners between buttresses
                if (z - 19) % 8 == 0 and 19 <= z <= 43:
                    color = "red" if ((z // 8) % 2 == 0) else "yellow"
                    w.place_wall_banner(5, 9, z, color, "west")

        elif side == "east":
            w.fill(56, 12, z1, 57, 12, z2, "minecraft:polished_andesite")
            w.fill(55, 13, z1 + 4, 55, 13, z2 - 4, "minecraft:stone_brick_wall")
            for z in range(z1 + 5, z2 - 4):
                w.set(59, 11, z, "minecraft:stone_brick_stairs[facing=west,half=top]")
                w.set(59, 12, z, "minecraft:stone_bricks")
                if z % 3 != 0:
                    w.set(59, 13, z, stone_tex(59, 13, z))
                    w.set(59, 14, z, "minecraft:deepslate_brick_slab[type=bottom]")
                else:
                    w.set(59, 13, z, "minecraft:stone_brick_slab[type=bottom]")
                w.clear(56, 13, z, 58, 15, z)
                if (z - 15) % 8 == 0 and 15 <= z <= 47:
                    w.fill_fn(59, 0, z, 59, 3, z, deepslate_tex)
                    w.fill_fn(59, 4, z, 59, 10, z, stone_tex)
                    w.set(60, 0, z, "minecraft:deepslate_bricks")
                    w.set(60, 1, z, "minecraft:deepslate_bricks")
                    w.set(60, 2, z, "minecraft:deepslate_bricks")
                    w.set(60, 3, z, "minecraft:deepslate_brick_stairs[facing=west,half=bottom]")
                if (z - 19) % 8 == 0 and 15 <= z <= 47:
                    w.set(55, 13, z, "minecraft:stone_bricks")
                    w.set(55, 14, z, "minecraft:stone_brick_wall")
                    w.place_lantern(55, 15, z, hanging=False)
                if (z - 19) % 8 == 0 and 19 <= z <= 43:
                    color = "red" if ((z // 8) % 2 == 0) else "yellow"
                    w.place_wall_banner(59, 9, z, color, "east")

        elif side == "north":
            w.fill(x1, 12, 7, x2, 12, 8, "minecraft:polished_andesite")
            w.fill(x1 + 4, 13, 9, x2 - 4, 13, 9, "minecraft:stone_brick_wall")
            for x in range(x1 + 5, x2 - 4):
                w.set(x, 11, 5, "minecraft:stone_brick_stairs[facing=south,half=top]")
                w.set(x, 12, 5, "minecraft:stone_bricks")
                if x % 3 != 0:
                    w.set(x, 13, 5, stone_tex(x, 13, 5))
                    w.set(x, 14, 5, "minecraft:deepslate_brick_slab[type=bottom]")
                else:
                    w.set(x, 13, 5, "minecraft:stone_brick_slab[type=bottom]")
                w.clear(x, 13, 6, x, 15, 8)
                if (x - 16) % 8 == 0 and 16 <= x <= 48:
                    w.fill_fn(x, 0, 5, x, 3, 5, deepslate_tex)
                    w.fill_fn(x, 4, 5, x, 10, 5, stone_tex)
                    w.set(x, 0, 4, "minecraft:deepslate_bricks")
                    w.set(x, 1, 4, "minecraft:deepslate_bricks")
                    w.set(x, 2, 4, "minecraft:deepslate_bricks")
                    w.set(x, 3, 4, "minecraft:deepslate_brick_stairs[facing=south,half=bottom]")
                if (x - 20) % 8 == 0 and 16 <= x <= 48:
                    w.set(x, 13, 9, "minecraft:stone_bricks")
                    w.set(x, 14, 9, "minecraft:stone_brick_wall")
                    w.place_lantern(x, 15, 9, hanging=False)
                if (x - 20) % 8 == 0 and 20 <= x <= 44:
                    color = "red" if ((x // 8) % 2 == 0) else "yellow"
                    w.place_wall_banner(x, 9, 5, color, "north")

        elif side == "south":
            w.fill(x1, 12, 54, x2, 12, 55, "minecraft:polished_andesite")
            w.fill(x1 + 4, 13, 53, x2 - 4, 13, 53, "minecraft:stone_brick_wall")
            for x in range(x1 + 5, x2 - 4):
                if 24 <= x <= 40:
                    continue  # Gatehouse occupies x=24..40
                w.set(x, 11, 57, "minecraft:stone_brick_stairs[facing=north,half=top]")
                w.set(x, 12, 57, "minecraft:stone_bricks")
                # Mirror-symmetrical crenellations around CX=32
                dist_c = abs(x - CX)
                if dist_c % 3 != 0:
                    w.set(x, 13, 57, stone_tex(x, 13, 57))
                    w.set(x, 14, 57, "minecraft:deepslate_brick_slab[type=bottom]")
                else:
                    w.set(x, 13, 57, "minecraft:stone_brick_slab[type=bottom]")
                w.clear(x, 13, 54, x, 15, 56)
                if x in (16, 21, 43, 48):
                    w.fill_fn(x, 0, 57, x, 3, 57, deepslate_tex)
                    w.fill_fn(x, 4, 57, x, 10, 57, stone_tex)
                    w.set(x, 0, 58, "minecraft:deepslate_bricks")
                    w.set(x, 1, 58, "minecraft:deepslate_bricks")
                    w.set(x, 2, 58, "minecraft:deepslate_bricks")
                    w.set(x, 3, 58, "minecraft:deepslate_brick_stairs[facing=north,half=bottom]")
                if x in (18, 46):
                    w.set(x, 13, 53, "minecraft:stone_bricks")
                    w.set(x, 14, 53, "minecraft:stone_brick_wall")
                    w.place_lantern(x, 15, 53, hanging=False)
                    w.place_wall_banner(x, 9, 58, "red", "south") if False else w.place_wall_banner(x, 9, 57, "red", "south")


def build_corner_tower(w: World, cx: int, cz: int, corner_name: str):
    """
    Builds a massive 11x11 rounded corner tower with:
    - Plinth base y=0..4, main drum y=5..18, cantilevered gallery y=19..21, conical deepslate roof y=22..29 + finial
    - Interior floors at y=2 (ground), y=12 (wall-walk), y=18 (watch chamber)
    - Smooth spiral stone staircase hugging the inner ring from y=3 -> y=13 -> y=19!
    """
    R_out = 5.3
    R_in = 3.25
    R_plinth = 5.8

    # 1. Plinth & Drum
    for y in range(0, 22):
        for dz in range(-6, 7):
            for dx in range(-6, 7):
                dist = math.hypot(dx, dz)
                x, z = cx + dx, cz + dz
                if not w.in_bounds(x, y, z):
                    continue
                if y <= 2:
                    if dist <= R_plinth:
                        w.set(x, y, z, deepslate_tex(x, y, z))
                elif y == 3:
                    if dist <= R_out:
                        w.set(x, y, z, deepslate_tex(x, y, z))
                elif 4 <= y <= 17:
                    if dist <= R_out:
                        if dist <= R_in:
                            w.set(x, y, z, "minecraft:air")
                        else:
                            w.set(x, y, z, stone_tex(x, y, z))
                elif y == 18:
                    # Cantilevered machicolation ring
                    if dist <= R_plinth:
                        w.set(x, y, z, "minecraft:stone_bricks" if dist > R_in else "minecraft:spruce_planks")
                elif 19 <= y <= 21:
                    if dist <= R_plinth:
                        if dist <= R_out - 0.8:
                            w.set(x, y, z, "minecraft:air")
                        else:
                            # Crenellations around top ring
                            angle_idx = int((math.atan2(dz, dx) + math.pi) / (math.pi / 8))
                            if y == 19:
                                w.set(x, y, z, stone_tex(x, y, z))
                            elif y == 20:
                                if angle_idx % 2 == 0:
                                    w.set(x, y, z, stone_tex(x, y, z))
                                else:
                                    w.set(x, y, z, "minecraft:stone_brick_slab[type=bottom]")
                            elif y == 21:
                                if angle_idx % 2 == 0:
                                    w.set(x, y, z, "minecraft:deepslate_brick_slab[type=bottom]")
                                else:
                                    w.set(x, y, z, "minecraft:air")

    # 2. Interior floors
    for dz in range(-3, 4):
        for dx in range(-3, 4):
            if math.hypot(dx, dz) <= R_in + 0.3:
                w.set(cx + dx, 2, cz + dz, "minecraft:polished_andesite")
                w.set(cx + dx, 12, cz + dz, "minecraft:spruce_planks")
                w.set(cx + dx, 18, cz + dz, "minecraft:spruce_planks")
    # Clear ground chamber interior y=3..11 (spiral stair occupies outer loop)
    for y in range(3, 12):
        for dz in range(-3, 4):
            for dx in range(-3, 4):
                if math.hypot(dx, dz) <= R_in:
                    w.set(cx + dx, y, cz + dz, "minecraft:air")

    # 3. Central stone/oak newel column (cx, cz) from y=3 to y=23
    for y in range(3, 24):
        w.set(cx, y, cz, "minecraft:stone_bricks" if y % 4 != 0 else "minecraft:chiseled_stone_bricks")

    # 4. Walkable Spiral Staircase along the 16-cell square loop at max(|dx|,|dz|)==2
    # Clockwise loop:
    # Start near the inner courtyard door depending on corner!
    ring = [
        (-2, 1, "north"), (-2, 0, "north"), (-2, -1, "north"), (-2, -2, None),
        (-1, -2, "east"), (0, -2, "east"), (1, -2, "east"), (2, -2, None),
        (2, -1, "south"), (2, 0, "south"), (2, 1, "south"), (2, 2, None),
        (1, 2, "west"), (0, 2, "west"), (-1, 2, "west"), (-2, 2, None),
    ]
    # Pick start index so ground entry isn't blocked and wall-walk aligns cleanly
    start_idx_map = {"SW": 0, "NW": 4, "NE": 8, "SE": 12}
    s_idx = start_idx_map[corner_name]

    # Flight 1: y=3 -> y=12 (10 rises, landing onto y=12 floor walkable at y=13)
    # Every step rises by 1 on straight stair cells; corners stay flat landing at current y
    cur_y = 3
    idx = s_idx
    steps_done = 0
    stair_cells = []
    while cur_y <= 12:
        dx, dz, sdir = ring[idx % 16]
        sx, sz = cx + dx, cz + dz
        if sdir is None:
            # Corner landing at cur_y - 1 (same height as previous stair top)
            ly = max(2, cur_y - 1)
            w.set(sx, ly, sz, "minecraft:stone_bricks")
            for hy in range(ly + 1, ly + 5):
                if hy < 18:
                    w.set(sx, hy, sz, "minecraft:air")
            stair_cells.append((sx, ly, sz))
        else:
            w.set(sx, cur_y, sz, f"minecraft:stone_brick_stairs[facing={sdir},half=bottom]")
            # Support block below stair
            w.set(sx, cur_y - 1, sz, "minecraft:stone_bricks")
            for hy in range(cur_y + 1, cur_y + 5):
                if hy < 18:
                    w.set(sx, hy, sz, "minecraft:air")
            stair_cells.append((sx, cur_y, sz))
            cur_y += 1
            steps_done += 1
        idx += 1

    # Ensure smooth step off the last stair (cur_y-1 == 12) onto floor y=12
    # Clear floor y=12 ONLY directly above stair treads where y >= 9 (so headroom >= 3)
    for sx, sy, sz in stair_cells:
        if sy >= 9:
            for hy in range(sy + 1, min(17, sy + 5)):
                w.set(sx, hy, sz, "minecraft:air")

    # Flight 2: y=13 -> y=18 (6 rises, landing on watch floor y=18 walkable at y=19)
    # Advance 2 cells on the y=12 floor landing before rising again
    idx += 2
    cur_y = 13
    stair_cells_2 = []
    while cur_y <= 18:
        dx, dz, sdir = ring[idx % 16]
        sx, sz = cx + dx, cz + dz
        if sdir is None:
            ly = max(12, cur_y - 1)
            w.set(sx, ly, sz, "minecraft:stone_bricks")
            for hy in range(ly + 1, min(22, ly + 5)):
                w.set(sx, hy, sz, "minecraft:air")
            stair_cells_2.append((sx, ly, sz))
        else:
            w.set(sx, cur_y, sz, f"minecraft:stone_brick_stairs[facing={sdir},half=bottom]")
            w.set(sx, cur_y - 1, sz, "minecraft:stone_bricks")
            for hy in range(cur_y + 1, min(22, cur_y + 5)):
                w.set(sx, hy, sz, "minecraft:air")
            stair_cells_2.append((sx, cur_y, sz))
            cur_y += 1
        idx += 1

    for sx, sy, sz in stair_cells_2:
        if sy >= 15:
            for hy in range(sy + 1, min(22, sy + 5)):
                w.set(sx, hy, sz, "minecraft:air")

    # 5. Wall-walk archways connecting into the two adjacent curtain walls (at y=13..15)
    # Start at ±3 from center so we never overwrite spiral stair headroom at ±2!
    if corner_name == "SW":
        w.clear(7, 13, cz - 6, 8, 15, cz - 3)
        w.fill(7, 12, cz - 6, 8, 12, cz - 3, "minecraft:polished_andesite")
        w.clear(cx + 3, 13, 54, cx + 6, 15, 55)
        w.fill(cx + 3, 12, 54, cx + 6, 12, 55, "minecraft:polished_andesite")
        w.clear(cx + 2, 3, cz - 4, cx + 6, 4, cz - 3)
        w.fill(cx + 2, 2, cz - 4, cx + 6, 2, cz - 3, "minecraft:stone_bricks")
        w.set(cx + 4, 5, cz - 3, "minecraft:stone_bricks")
        w.place_door(cx + 4, 3, cz - 3, "minecraft:spruce_door", "west", hinge="left")
    elif corner_name == "SE":
        w.clear(56, 13, cz - 6, 57, 15, cz - 3)
        w.fill(56, 12, cz - 6, 57, 12, cz - 3, "minecraft:polished_andesite")
        w.clear(cx - 6, 13, 54, cx - 3, 15, 55)
        w.fill(cx - 6, 12, 54, cx - 3, 12, 55, "minecraft:polished_andesite")
        w.clear(cx - 6, 3, cz - 4, cx - 2, 4, cz - 3)
        w.fill(cx - 6, 2, cz - 4, cx - 2, 2, cz - 3, "minecraft:stone_bricks")
        w.set(cx - 4, 5, cz - 3, "minecraft:stone_bricks")
        w.place_door(cx - 4, 3, cz - 3, "minecraft:spruce_door", "east", hinge="right")
    elif corner_name == "NW":
        w.clear(7, 13, cz + 3, 8, 15, cz + 6)
        w.fill(7, 12, cz + 3, 8, 12, cz + 6, "minecraft:polished_andesite")
        w.clear(cx + 3, 13, 7, cx + 6, 15, 8)
        w.fill(cx + 3, 12, 7, cx + 6, 12, 8, "minecraft:polished_andesite")
        w.clear(cx + 3, 3, cz + 2, cx + 4, 4, cz + 6)
        w.fill(cx + 3, 2, cz + 2, cx + 4, 2, cz + 6, "minecraft:stone_bricks")
        w.set(cx + 3, 5, cz + 4, "minecraft:stone_bricks")
        w.place_door(cx + 3, 3, cz + 4, "minecraft:spruce_door", "north", hinge="left")
    elif corner_name == "NE":
        w.clear(56, 13, cz + 3, 57, 15, cz + 6)
        w.fill(56, 12, cz + 3, 57, 12, cz + 6, "minecraft:polished_andesite")
        w.clear(cx - 6, 13, 7, cx - 3, 15, 8)
        w.fill(cx - 6, 12, 7, cx - 3, 12, 8, "minecraft:polished_andesite")
        w.clear(cx - 4, 3, cz + 2, cx - 3, 4, cz + 6)
        w.fill(cx - 4, 2, cz + 2, cx - 3, 2, cz + 6, "minecraft:stone_bricks")
        w.set(cx - 3, 5, cz + 4, "minecraft:stone_bricks")
        w.place_door(cx - 3, 3, cz + 4, "minecraft:spruce_door", "north", hinge="right")

    # Exterior Heraldic Banner on South-facing front of SW & SE corner towers
    if corner_name in ("SW", "SE"):
        w.place_wall_banner(cx, 15, cz + 6, "red", "south")
        w.place_wall_banner(cx - 2, 15, cz + 5, "yellow", "south") if w.is_full_solid(cx - 2, 15, cz + 4) and w.is_air(cx - 2, 15, cz + 5) and w.is_air(cx - 2, 14, cz + 5) else None

    # 6. Arrow Slits on outer faces (y=7..9 and y=14..15)
    for dname, (dx, dz) in DIRS.items():
        # Only pierce outer faces
        ax, az = cx + dx * 5, cz + dz * 5
        bx, bz = cx + dx * 4, cz + dz * 4
        if w.is_full_solid(ax, 7, az) and w.is_full_solid(bx, 7, bz):
            w.set(ax, 7, az, "minecraft:stone_brick_wall")
            w.set(ax, 8, az, "minecraft:stone_brick_wall")
            w.set(bx, 7, bz, "minecraft:air")
            w.set(bx, 8, bz, "minecraft:air")

    # 7. Interior Lighting (supported wall torches on central pillar)
    for ty in (6, 15, 20):
        for dname, (dx, dz) in DIRS.items():
            if w.is_air(cx + dx, ty, cz + dz) and w.is_full_solid(cx, ty, cz):
                w.place_wall_torch(cx + dx, ty, cz + dz, dname)
                break
    # Watch deck corner lanterns & roof support pillars (4 pillars at (±3, ±3) holding conical roof)
    for px, pz in ((-3, -3), (3, -3), (3, 3), (-3, 3)):
        w.fill(cx + px, 19, cz + pz, cx + px, 22, cz + pz, "minecraft:spruce_log[axis=y]")
        w.place_lantern(cx + px, 21, cz + pz - (1 if pz > 0 else -1), hanging=False) if False else None

    # 8. Conical Deepslate-Tile Roof (y=22..29) + Iron Finial & Pennant
    for ry in range(0, 8):
        y = 22 + ry
        rad = max(0.6, 5.2 - ry * 0.68)
        in_rad = max(0.0, rad - 1.3)
        for dz in range(-5, 6):
            for dx in range(-5, 6):
                dist = math.hypot(dx, dz)
                if in_rad < dist <= rad:
                    w.set(cx + dx, y, cz + dz, roof_slate_tex(cx + dx, y, cz + dz))
                elif ry == 7 and dist <= 0.8:
                    w.set(cx + dx, y, cz + dz, "minecraft:deepslate_tiles")
    # Spire finial
    w.set(cx, 30, cz, "minecraft:deepslate_brick_wall")
    w.set(cx, 31, cz, "minecraft:iron_bars")
    w.set(cx, 32, cz, "minecraft:iron_bars")
    w.set(cx, 33, cz, "minecraft:gold_block")
    # Hanging lantern under center of watch roof
    w.set(cx, 22, cz, "minecraft:spruce_planks")
    w.set(cx, 23, cz, "minecraft:deepslate_tiles")
    # Small chest & barrel in ground & watch rooms
    if w.is_air(cx + 1, 3, cz) and w.is_full_solid(cx + 1, 2, cz):
        w.set(cx + 1, 3, cz, "minecraft:barrel[facing=up]")
    if w.is_air(cx - 1, 19, cz) and w.is_full_solid(cx - 1, 18, cz):
        w.set(cx - 1, 19, cz, "minecraft:chest[facing=south,type=single]")


def build_gatehouse(w: World):
    """
    Builds the monumental South Gatehouse (x=24..40, z=50..59):
    - Stone & oak drawbridge crossing the South moat (z=57..62)
    - Twin flanking gate turrets rising to y=22
    - Vaulted gateway passage with raised iron-bar portcullis, murder holes, and framed inner double doors
    - Upper Portcullis Winch Room (y=13..17) connected to South wall-walk & gatehouse roof battlements (y=19..21)
    """
    # 1. Drawbridge across South Moat (x=29..35, z=57..62)
    # Stone bridge piers in moat
    for px in (29, 35):
        w.fill_fn(px, 0, 57, px, 2, 62, deepslate_tex)
        w.set(px, 3, 59, "minecraft:stone_brick_wall")
        w.set(px, 3, 61, "minecraft:stone_brick_wall")
        w.place_lantern(px, 4, 61, hanging=False)
    # Drawbridge wooden deck at y=2 (x=30..34, z=57..61) + ramp stairs at z=62 from y=1 road to y=2 deck
    w.fill(30, 1, 57, 34, 1, 61, "minecraft:dark_oak_planks")
    for z in range(57, 62):
        for x in range(30, 35):
            w.set(x, 2, z, "minecraft:spruce_planks" if (z % 2 == 0) else "minecraft:dark_oak_planks")
    for x in range(30, 35):
        w.set(x, 1, 62, "minecraft:stone_bricks")
        w.set(x, 2, 62, "minecraft:stone_brick_stairs[facing=north,half=bottom]")
    # Drawbridge chains angling up to gatehouse facade (z=59)
    for cx_chain in (30, 34):
        w.set(cx_chain, 3, 60, "minecraft:iron_chain[axis=y]")
        w.set(cx_chain, 4, 60, "minecraft:iron_chain[axis=y]")
        w.set(cx_chain, 5, 59, "minecraft:iron_chain[axis=y]")
        w.set(cx_chain, 6, 59, "minecraft:iron_chain[axis=y]")
        w.set(cx_chain, 7, 59, "minecraft:iron_chain[axis=y]")

    # 2. Twin Flanking Gate Turrets (West: x=24..29, East: x=35..40, z=51..59, y=0..21)
    for tx1, tx2 in ((24, 29), (35, 40)):
        w.fill_fn(tx1, 0, 51, tx2, 3, 59, deepslate_tex)
        w.fill_fn(tx1, 4, 51, tx2, 20, 59, stone_tex)
        # Chamfer front outer corners at z=59
        for corner_x in (tx1, tx2):
            w.clear(corner_x, 2, 59, corner_x, 21, 59)
            w.set(corner_x, 0, 59, "minecraft:water")
            w.set(corner_x, 1, 59, "minecraft:water")
        # Clear turret interior rooms (ground guard alcoves y=3..7, winch-level wings y=13..17)
        w.clear(tx1 + 1, 3, 53, tx2 - 1, 7, 57)
        w.fill(tx1 + 1, 2, 53, tx2 - 1, 2, 57, "minecraft:polished_andesite")
        w.clear(tx1 + 1, 13, 53, tx2 - 1, 17, 57)
        w.fill(tx1 + 1, 12, 53, tx2 - 1, 12, 57, "minecraft:spruce_planks")
        # Turret roof deck at y=18..21
        w.fill(tx1 + 1, 18, 52, tx2 - 1, 18, 58, "minecraft:polished_andesite")
        w.clear(tx1 + 1, 19, 52, tx2 - 1, 22, 58)
        # Turret battlements y=19..21
        for x in range(tx1, tx2 + 1):
            for z in range(51, 60):
                if (x in (tx1, tx2) and z == 59):
                    continue
                is_edge = (x == tx1 or x == tx2 or z == 51 or z == 59)
                if is_edge:
                    w.set(x, 19, z, stone_tex(x, 19, z))
                    if (x + z) % 2 == 0:
                        w.set(x, 20, z, stone_tex(x, 20, z))
                        w.set(x, 21, z, "minecraft:deepslate_brick_slab[type=bottom]")
                    else:
                        w.set(x, 20, z, "minecraft:stone_brick_slab[type=bottom]")
        # Front arrow slits on turrets (z=59)
        mid_x = (tx1 + tx2) // 2
        for ay in (6, 7, 14, 15):
            w.set(mid_x, ay, 59, "minecraft:stone_brick_wall")
            w.set(mid_x, ay, 58, "minecraft:air")

    # 3. Central Gatehouse Bridge / Block (x=30..34, z=51..58)
    # Solid above passage (y=9..12 floor of winch room, y=18 roof)
    w.fill_fn(30, 8, 51, 34, 12, 58, stone_tex)
    w.fill_fn(30, 13, 51, 34, 18, 58, stone_tex)
    # Carve central gateway passage (x=30..34, y=3..7, z=50..59)
    w.clear(30, 3, 50, 34, 7, 59)
    w.fill_fn(30, 2, 50, 34, 2, 58, courtyard_tex)
    # Vaulted ceiling arch along passage (y=7 corners with upside-down stairs)
    for z in range(51, 59):
        w.set(30, 7, z, "minecraft:stone_brick_stairs[facing=west,half=top]")
        w.set(34, 7, z, "minecraft:stone_brick_stairs[facing=east,half=top]")
    # Grand Outer Arch framing at z=58
    w.set(30, 6, 58, "minecraft:stone_brick_stairs[facing=west,half=top]")
    w.set(34, 6, 58, "minecraft:stone_brick_stairs[facing=east,half=top]")
    w.set(31, 7, 58, "minecraft:stone_brick_stairs[facing=west,half=top]")
    w.set(33, 7, 58, "minecraft:stone_brick_stairs[facing=east,half=top]")
    # Raised Portcullis at z=57 (leaves y=3..5 wide open to walk under!)
    for x in range(30, 35):
        w.set(x, 7, 57, "minecraft:dark_oak_planks")
        w.set(x, 6, 57, "minecraft:iron_bars")
    w.set(30, 5, 57, "minecraft:iron_bars")
    w.set(34, 5, 57, "minecraft:iron_bars")

    # Murder holes in ceiling of passage (z=54, x=31..33)
    for mx in (31, 32, 33):
        for my in (8, 9, 10, 11):
            w.set(mx, my, 54, "minecraft:air")
        w.set(mx, 12, 54, "minecraft:iron_bars")

    # Inner Framed Double Doors at z=51 (narrowed gracefully to x=31..32, y=3..4!)
    w.fill(30, 3, 51, 30, 7, 51, "minecraft:stone_bricks")
    w.fill(34, 3, 51, 34, 7, 51, "minecraft:stone_bricks")
    w.fill(33, 3, 51, 33, 7, 51, "minecraft:stone_bricks")
    # Re-center: 2-wide double door at x=31..32, flanked by stone brick piers at x=30 and x=33..34
    # Actually make passage symmetrical: doors at x=31..32, decorative stone jambs at x=30 and x=33, arch at y=5..6
    w.set(30, 3, 51, "minecraft:chiseled_stone_bricks")
    w.set(30, 4, 51, "minecraft:chiseled_stone_bricks")
    w.set(33, 3, 51, "minecraft:chiseled_stone_bricks")
    w.set(33, 4, 51, "minecraft:chiseled_stone_bricks")
    w.fill(30, 5, 51, 34, 6, 51, "minecraft:stone_bricks")
    w.set(31, 5, 51, "minecraft:stone_brick_stairs[facing=west,half=top]")
    w.set(32, 5, 51, "minecraft:stone_brick_stairs[facing=east,half=top]")
    w.place_double_door(31, 51, 32, 51, 3, "minecraft:dark_oak_door", "north")

    # Passage wall lanterns & Guard alcove doors (connecting passage into both lower turret guardrooms)
    w.clear(29, 3, 55, 29, 4, 55)
    w.place_door(29, 3, 55, "minecraft:spruce_door", "west", hinge="left")
    w.clear(35, 3, 55, 35, 4, 55)
    w.place_door(35, 3, 55, "minecraft:spruce_door", "east", hinge="right")
    w.place_wall_torch(30, 5, 53, "east")
    w.place_wall_torch(34, 5, 53, "west")
    w.place_wall_torch(30, 5, 56, "east")
    w.place_wall_torch(34, 5, 56, "west")
    # Furnish turret guardrooms
    w.set(25, 3, 54, "minecraft:chest[facing=east,type=single]")
    w.set(25, 3, 56, "minecraft:barrel[facing=up]")
    w.place_wall_torch(25, 5, 55, "east")
    w.set(39, 3, 54, "minecraft:chest[facing=west,type=single]")
    w.set(39, 3, 56, "minecraft:barrel[facing=up]")
    w.place_wall_torch(39, 5, 55, "west")

    # 4. Upper Gatehouse Winch Room (x=25..39, z=52..57, floor y=12, walkable y=13..17)
    w.clear(26, 13, 52, 38, 17, 57)
    w.fill(26, 12, 52, 38, 12, 57, "minecraft:spruce_planks")
    # Re-open murder hole grates at y=12
    for mx in (31, 32, 33):
        w.set(mx, 12, 54, "minecraft:iron_bars")
    # Connect directly to South Curtain Wall-Walk on West (x=24..25) and East (x=39..40) at z=54..55
    w.clear(24, 13, 54, 25, 15, 55)
    w.fill(24, 12, 54, 25, 12, 55, "minecraft:polished_andesite")
    w.clear(39, 13, 54, 40, 15, 55)
    w.fill(39, 12, 54, 40, 12, 55, "minecraft:polished_andesite")

    # Portcullis Windlass Mechanism at z=56..57
    for wx in range(30, 35):
        w.set(wx, 14, 56, "minecraft:stripped_dark_oak_log[axis=x]")
    w.set(29, 13, 56, "minecraft:dark_oak_fence")
    w.set(29, 14, 56, "minecraft:dark_oak_planks")
    w.set(35, 13, 56, "minecraft:dark_oak_fence")
    w.set(35, 14, 56, "minecraft:dark_oak_planks")
    w.set(31, 13, 56, "minecraft:iron_chain[axis=y]")
    w.set(33, 13, 56, "minecraft:iron_chain[axis=y]")
    w.set(35, 14, 55, "minecraft:lever[face=wall,facing=north]")
    # Winch room lighting & chests
    w.place_chandelier(32, 17, 54, chain_len=1, wide=False)
    w.place_wall_torch(26, 15, 52, "south")
    w.place_wall_torch(38, 15, 52, "south")
    w.set(27, 13, 52, "minecraft:barrel[facing=up]")
    w.set(28, 13, 52, "minecraft:chest[facing=south,type=single]")

    # Gatehouse Center Roof Deck (y=18, walkable y=19..21) + Front Parapet & Crest
    w.fill(29, 18, 51, 35, 18, 58, "minecraft:polished_andesite")
    w.clear(29, 19, 52, 35, 22, 57)
    for x in range(30, 35):
        w.set(x, 19, 58, stone_tex(x, 19, 58))
        w.set(x, 19, 51, "minecraft:stone_brick_wall")
        if x % 2 == 0:
            w.set(x, 20, 58, stone_tex(x, 20, 58))
            w.set(x, 21, 58, "minecraft:deepslate_brick_slab[type=bottom]")
        else:
            w.set(x, 20, 58, "minecraft:stone_brick_slab[type=bottom]")
    # Connect central roof deck seamlessly into both turret roof decks
    w.clear(29, 19, 53, 29, 21, 56)
    w.clear(35, 19, 53, 35, 21, 56)

    # Staircase inside East Gate Turret from Winch Room (y=13) up to Gatehouse Roof (y=19)
    # Climbs West-to-East or South-to-North? Let's climb North->South along x=37, z=52..57? 6 steps!
    # Start at (37, 13, 52) climbing South (+z) to (37, 18, 57) -> turns West onto roof at (36, 19, 57)!
    w.build_straight_stairs(37, 13, 52, "south", 6, 1, "minecraft:stone_brick_stairs", fill_under=True, clear_headroom=4)
    w.clear(36, 19, 56, 37, 21, 57)
    # Guard railing around stairwell on roof
    w.set(36, 19, 53, "minecraft:spruce_fence")
    w.set(36, 19, 54, "minecraft:spruce_fence")
    w.set(36, 19, 55, "minecraft:spruce_fence")

    # Grand Heraldic Banners & Crest on South Gatehouse Facade (z=59 / z=58)
    w.set(32, 11, 58, "minecraft:gold_block")
    w.set(31, 11, 58, "minecraft:chiseled_stone_bricks")
    w.set(33, 11, 58, "minecraft:chiseled_stone_bricks")
    w.place_wall_banner(32, 16, 59, "red", "south")
    w.place_wall_banner(27, 11, 60, "yellow", "south") if False else None  # turret front is z=59
    # Mount banners cleanly on turret front walls (z=59, banner at z=60)
    w.place_wall_banner(26, 11, 60, "red", "south")
    w.place_wall_banner(28, 11, 60, "yellow", "south")
    w.place_wall_banner(36, 11, 60, "yellow", "south")
    w.place_wall_banner(38, 11, 60, "red", "south")
    # Courtyard-side Gatehouse banners (z=50, facing north into courtyard)
    w.place_wall_banner(27, 11, 50, "red", "north")
    w.place_wall_banner(37, 11, 50, "red", "north")
    w.place_wall_torch(30, 5, 50, "north")
    w.place_wall_torch(33, 5, 50, "north")


def build_west_wing_kitchen_pantry(w: World):
    """
    West Courtyard Wing (x=10..20, z=34..50):
    - Kitchen (z=34..43): hearth with chimney, smokers, furnaces, cauldron, butcher island, shelves
    - Pantry / Larder (z=45..49): barrels, hay sacks, melons, pumpkins, composters, chests
    - Medieval stone-base + half-timbered exterior with pitched spruce roof
    """
    # Foundation floor y=2
    w.fill(10, 2, 34, 20, 2, 50, "minecraft:polished_andesite")
    # Clear interior
    w.clear(10, 3, 34, 20, 11, 50)

    # Outer walls: North z=34, South z=50, East (courtyard facade) x=20
    # Lower stone base y=3..4, upper half-timber y=5..7
    for z in range(34, 51):
        w.set(20, 3, z, stone_tex(20, 3, z))
        w.set(20, 4, z, stone_tex(20, 4, z))
        is_post = (z in (34, 38, 42, 46, 50))
        for y in range(5, 8):
            w.set(20, y, z, "minecraft:spruce_log[axis=y]" if is_post else "minecraft:calcite")
        w.set(20, 8, z, "minecraft:spruce_log[axis=z]")
    for x in range(10, 21):
        for z in (34, 50):
            w.set(x, 3, z, stone_tex(x, 3, z))
            w.set(x, 4, z, stone_tex(x, 4, z))
            is_post = (x in (10, 15, 20))
            for y in range(5, 8):
                w.set(x, y, z, "minecraft:spruce_log[axis=y]" if is_post else "minecraft:calcite")
            w.set(x, 8, z, "minecraft:spruce_log[axis=x]")

    # Interior divider between Kitchen (z=35..43) and Pantry (z=45..49) at z=44
    w.fill_fn(10, 3, 44, 19, 7, 44, stone_tex)
    # Archway connecting Kitchen <-> Pantry at x=14..15, y=3..5
    w.clear(14, 3, 44, 15, 5, 44)
    w.set(14, 5, 44, "minecraft:stone_brick_stairs[facing=west,half=top]")
    w.set(15, 5, 44, "minecraft:stone_brick_stairs[facing=east,half=top]")

    # Ceiling at y=8 + Pitched Spruce Roof sloping down toward courtyard (x=10 high y=11 -> x=21 eaves y=8)
    w.fill(10, 8, 35, 19, 8, 49, "minecraft:spruce_planks")
    for z in range(33, 52):
        # 4 stepped roof tiers: x=21(y=8), x=20..18(y=9), x=17..14(y=10), x=13..10(y=11)
        for rx, ry in ((21, 8), (20, 8), (19, 9), (18, 9), (17, 9), (16, 10), (15, 10), (14, 10), (13, 11), (12, 11), (11, 11), (10, 11)):
            if rx in (21, 19, 16, 13):
                w.set(rx, ry, z, "minecraft:spruce_stairs[facing=west,half=bottom]")
            else:
                w.set(rx, ry, z, "minecraft:spruce_planks")
        # Gable infill at z=34 and z=50
        if z in (34, 50):
            for rx in range(10, 20):
                top_ry = 11 if rx <= 13 else (10 if rx <= 16 else 9)
                for gy in range(8, top_ry):
                    w.set(rx, gy, z, "minecraft:calcite" if rx != 15 else "minecraft:spruce_log[axis=y]")

    # Courtyard Entrance Door into Kitchen at (20, 3, 39)
    w.clear(20, 3, 39, 20, 4, 39)
    w.set(20, 5, 39, "minecraft:spruce_log[axis=z]")
    w.place_door(20, 3, 39, "minecraft:spruce_door", "west", hinge="left")
    w.place_lantern(21, 5, 38, hanging=True) if False else None
    w.set(21, 5, 38, "minecraft:spruce_fence")
    w.place_lantern(21, 6, 38, hanging=False)
    w.set(21, 5, 40, "minecraft:spruce_fence")
    w.place_lantern(21, 6, 40, hanging=False)

    # Service Door on North wall (x=12, z=34) opening into West alley leading straight to Keep SW Service Entry!
    w.clear(12, 3, 34, 12, 4, 34)
    w.place_door(12, 3, 34, "minecraft:spruce_door", "north", hinge="left")

    # Windows on courtyard facade (x=20)
    for wz in (36, 41, 47):
        w.set(20, 5, wz, "minecraft:light_gray_stained_glass_pane")
        w.set(20, 6, wz, "minecraft:light_gray_stained_glass_pane")
        w.set(21, 4, wz, "minecraft:spruce_trapdoor[facing=east,half=top,open=false]")

    # ---- KITCHEN FURNISHINGS (x=10..19, z=35..43) ----
    # Massive Stone Cooking Hearth along West wall (x=10..11, z=36..41)
    w.fill_fn(10, 3, 36, 11, 7, 41, stone_tex)
    w.clear(11, 3, 37, 11, 4, 40)
    w.set(11, 3, 38, "minecraft:campfire[facing=east,lit=true]")
    w.set(11, 3, 39, "minecraft:campfire[facing=east,lit=true]")
    w.set(11, 3, 37, "minecraft:smoker[facing=east,lit=true]")
    w.set(11, 3, 40, "minecraft:furnace[facing=east,lit=true]")
    w.set(10, 3, 38, "minecraft:bricks")
    w.set(10, 3, 39, "minecraft:bricks")
    # Hood corbel
    for hz in range(37, 41):
        w.set(11, 5, hz, "minecraft:stone_brick_stairs[facing=west,half=top]")
    # Chimney rising cleanly through roof to y=15
    w.fill_fn(10, 8, 38, 11, 14, 39, stone_tex)
    w.set(10, 15, 38, "minecraft:cobblestone_wall")
    w.set(11, 15, 39, "minecraft:cobblestone_wall")
    # Water cauldron & sink beside hearth
    w.set(11, 3, 35, "minecraft:water_cauldron[level=3]")
    w.set(10, 4, 35, "minecraft:lever[face=wall,facing=east]")  # faucet!
    w.set(11, 3, 42, "minecraft:barrel[facing=east]")
    w.set(11, 4, 42, "minecraft:barrel[facing=up]")

    # Central Butcher & Prep Island (x=15..16, z=37..41)
    w.fill(15, 3, 37, 16, 3, 41, "minecraft:spruce_planks")
    w.set(15, 3, 39, "minecraft:crafting_table")
    w.set(16, 3, 38, "minecraft:oak_planks")
    w.set(15, 4, 38, "minecraft:cake[bites=0]")
    w.set(16, 4, 40, "minecraft:flower_pot")
    w.set(15, 4, 41, "minecraft:white_candle[candles=2,lit=true]")
    w.place_lantern(16, 4, 37, hanging=False)

    # North wall shelves & storage (z=35)
    w.set(13, 3, 35, "minecraft:chest[facing=south,type=single]")
    w.set(17, 3, 35, "minecraft:barrel[facing=south]")
    w.set(18, 3, 35, "minecraft:chest[facing=south,type=single]")
    w.set(17, 5, 35, "minecraft:spruce_trapdoor[facing=south,half=top,open=false]")
    w.set(18, 5, 35, "minecraft:spruce_trapdoor[facing=south,half=top,open=false]")
    # Hanging lanterns in Kitchen
    w.place_chandelier(15, 7, 39, chain_len=1, wide=False)
    w.place_wall_torch(19, 5, 37, "west")
    w.place_wall_torch(19, 5, 42, "west")

    # ---- PANTRY / LARDER FURNISHINGS (x=10..19, z=45..49) ----
    # West wall barrel & grain rack
    for pz in (45, 46, 47, 48, 49):
        w.set(10, 3, pz, "minecraft:barrel[facing=east]")
        w.set(10, 4, pz, "minecraft:barrel[facing=east]")
    w.set(11, 3, 46, "minecraft:composter[level=6]")
    w.set(11, 3, 48, "minecraft:composter[level=5]")
    # South wall produce & sacks
    w.set(12, 3, 49, "minecraft:hay_block[axis=y]")
    w.set(13, 3, 49, "minecraft:hay_block[axis=y]")
    w.set(12, 4, 49, "minecraft:hay_block[axis=y]")
    w.set(14, 3, 49, "minecraft:pumpkin")
    w.set(15, 3, 49, "minecraft:melon")
    w.set(16, 3, 49, "minecraft:melon")
    w.set(17, 3, 49, "minecraft:chest[facing=north,type=single]")
    w.set(18, 3, 49, "minecraft:barrel[facing=up]")
    w.set(19, 3, 49, "minecraft:barrel[facing=up]")
    w.set(19, 4, 49, "minecraft:barrel[facing=up]")
    # East wall storage
    w.set(19, 3, 45, "minecraft:chest[facing=west,type=single]")
    w.set(19, 3, 47, "minecraft:barrel[facing=west]")
    # Pantry lighting
    w.place_chandelier(15, 7, 47, chain_len=1, wide=False)


def build_east_wing_barracks_armory(w: World):
    """
    East Courtyard Wing (x=44..54, z=34..50):
    - Guard Barracks (z=35..42): 6 beds, footlockers, mess table with stair benches, lanterns
    - Armory (z=44..49): 4 armored armor stands, forge/anvil/grindstone/smithing table, chests, iron bars
    - Exterior stone staircase along z=33 climbing from courtyard (y=3) up to East Curtain Wall-Walk (y=13)!
    """
    w.fill(44, 2, 34, 54, 2, 50, "minecraft:polished_andesite")
    w.clear(44, 3, 34, 54, 11, 50)

    # Outer walls: North z=34, South z=50, West (courtyard facade) x=44
    for z in range(34, 51):
        w.set(44, 3, z, stone_tex(44, 3, z))
        w.set(44, 4, z, stone_tex(44, 4, z))
        is_post = (z in (34, 38, 42, 46, 50))
        for y in range(5, 8):
            w.set(44, y, z, "minecraft:spruce_log[axis=y]" if is_post else "minecraft:calcite")
        w.set(44, 8, z, "minecraft:spruce_log[axis=z]")
    for x in range(44, 55):
        for z in (34, 50):
            w.set(x, 3, z, stone_tex(x, 3, z))
            w.set(x, 4, z, stone_tex(x, 4, z))
            is_post = (x in (44, 49, 54))
            for y in range(5, 8):
                w.set(x, y, z, "minecraft:spruce_log[axis=y]" if is_post else "minecraft:calcite")
            w.set(x, 8, z, "minecraft:spruce_log[axis=x]")

    # Interior divider between Barracks (z=35..42) and Armory (z=44..49) at z=43
    w.fill_fn(45, 3, 43, 54, 7, 43, stone_tex)
    w.clear(48, 3, 43, 48, 4, 43)
    w.place_door(48, 3, 43, "minecraft:spruce_door", "south", hinge="left")

    # Ceiling y=8 + Pitched Spruce Roof sloping down toward courtyard (x=54 high y=11 -> x=43 eaves y=8)
    w.fill(45, 8, 35, 54, 8, 49, "minecraft:spruce_planks")
    for z in range(33, 52):
        for rx, ry in ((43, 8), (44, 8), (45, 9), (46, 9), (47, 9), (48, 10), (49, 10), (50, 10), (51, 11), (52, 11), (53, 11), (54, 11)):
            if rx in (43, 45, 48, 51):
                w.set(rx, ry, z, "minecraft:spruce_stairs[facing=east,half=bottom]")
            else:
                w.set(rx, ry, z, "minecraft:spruce_planks")
        if z in (34, 50):
            for rx in range(45, 55):
                top_ry = 11 if rx >= 51 else (10 if rx >= 48 else 9)
                for gy in range(8, top_ry):
                    w.set(rx, gy, z, "minecraft:calcite" if rx != 49 else "minecraft:spruce_log[axis=y]")

    # Courtyard Entrance Doors: Barracks at (44, 3, 39) & Armory at (44, 3, 47)
    w.clear(44, 3, 39, 44, 4, 39)
    w.place_door(44, 3, 39, "minecraft:spruce_door", "east", hinge="right")
    w.clear(44, 3, 47, 44, 4, 47)
    w.place_door(44, 3, 47, "minecraft:spruce_door", "east", hinge="left")
    for lz in (38, 40, 46, 48):
        w.set(43, 5, lz, "minecraft:spruce_fence")
        w.place_lantern(43, 6, lz, hanging=False)

    # Windows on courtyard facade (x=44)
    for wz in (36, 41, 45, 49):
        w.set(44, 5, wz, "minecraft:light_gray_stained_glass_pane")
        w.set(44, 6, wz, "minecraft:light_gray_stained_glass_pane")
        w.set(43, 4, wz, "minecraft:spruce_trapdoor[facing=west,half=top,open=false]")

    # ---- GUARD BARRACKS FURNISHINGS (x=45..54, z=35..42) ----
    # 4 Beds along East wall (head at x=54, foot at x=53, facing=east)
    for bz in (35, 37, 39, 41):
        color = "red" if bz in (35, 39) else "blue"
        w.place_bed(54, 3, bz, color, "east")
    # Footlockers between east beds
    for fz in (36, 38, 40):
        w.set(54, 3, fz, "minecraft:barrel[facing=west]")
    # 2 Beds along North wall (head at z=35, foot at z=36, facing=north)
    w.place_bed(46, 3, 35, "blue", "north")
    w.place_bed(48, 3, 35, "red", "north")
    w.set(47, 3, 35, "minecraft:barrel[facing=south]")
    w.set(50, 3, 35, "minecraft:chest[facing=south,type=single]")
    w.set(51, 3, 35, "minecraft:crafting_table")

    # Central Guard Mess Table (x=47..50, z=39) with benches facing the table
    for tx in range(47, 51):
        w.set(tx, 3, 39, "minecraft:oak_planks")
    w.place_lantern(48, 4, 39, hanging=False)
    w.set(50, 4, 39, "minecraft:white_candle[candles=2,lit=true]")
    # Chairs on North (z=38, facing south into table) and South (z=40, facing north into table)
    for cx_chair in (48, 49):
        w.place_chair(cx_chair, 3, 38, "minecraft:spruce_stairs", "south")
        w.place_chair(cx_chair, 3, 40, "minecraft:spruce_stairs", "north")
    # Barracks wall banners & chandelier
    w.place_chandelier(49, 7, 39, chain_len=1, wide=False)
    w.place_wall_torch(45, 5, 38, "east")
    w.place_wall_torch(45, 5, 42, "east")
    w.place_wall_banner(54, 6, 38, "red", "west")

    # ---- ARMORY FURNISHINGS (x=45..54, z=44..49) ----
    # 4 Armored Stands on polished deepslate pedestals along East wall (x=53) facing West into room
    for az, tier, weap in ((45, "iron", "iron_sword"), (47, "chainmail", "iron_axe"), (49, "golden", "golden_sword")):
        w.set(53, 2, az, "minecraft:polished_deepslate")
        w.place_armor_stand(53, 3, az, "west", armor_tier=tier, weapon=weap, shield=True)
    # 4th centerpiece armor stand near North-East corner facing South
    w.set(51, 2, 44, "minecraft:polished_deepslate")
    w.place_armor_stand(51, 3, 44, "south", armor_tier="iron", weapon="iron_sword", shield=True)
    # Iron-bar weapon display divider behind stands
    w.set(54, 3, 46, "minecraft:iron_bars")
    w.set(54, 4, 46, "minecraft:iron_bars")
    w.set(54, 3, 48, "minecraft:iron_bars")
    w.set(54, 4, 48, "minecraft:iron_bars")

    # Armorer's Forge & Maintenance Bench along South wall (z=49, x=45..51)
    w.set(45, 3, 49, "minecraft:blast_furnace[facing=north,lit=true]")
    w.set(46, 3, 49, "minecraft:blast_furnace[facing=north,lit=true]")
    w.set(47, 3, 49, "minecraft:water_cauldron[level=3]")
    w.set(48, 3, 49, "minecraft:anvil[facing=north]")
    w.set(49, 3, 49, "minecraft:smithing_table")
    w.set(50, 3, 49, "minecraft:grindstone[face=floor,facing=north]")
    # Weapon & ammo storage along North wall of Armory (z=44)
    w.set(45, 3, 44, "minecraft:chest[facing=south,type=single]")
    w.set(46, 3, 44, "minecraft:barrel[facing=south]")
    w.set(47, 3, 44, "minecraft:barrel[facing=up]")
    w.set(49, 3, 44, "minecraft:chest[facing=south,type=single]")
    # Armory banners & lighting
    w.place_chandelier(49, 7, 47, chain_len=1, wide=False)
    w.place_wall_torch(45, 5, 46, "east")
    w.place_wall_torch(54, 5, 47, "west")
    w.place_wall_banner(54, 6, 45, "yellow", "west")

    # ---- EXTERIOR STONE STAIRCASE TO SOUTH CURTAIN WALL-WALK ----
    # Along South Curtain Wall inner face (z=52), climbing West from x=50 (y=3) to x=41 (y=12)!
    w.build_straight_stairs(50, 3, 52, "west", 10, 1, "minecraft:stone_brick_stairs", fill_under=True, clear_headroom=4)
    # Landing turning South onto South Curtain Wall-Walk at x=41, z=53..55, y=12
    w.fill(41, 12, 52, 41, 12, 54, "minecraft:polished_andesite")
    w.clear(41, 13, 52, 41, 15, 54)
    w.set(42, 13, 53, "minecraft:air")
    w.set(42, 14, 53, "minecraft:air")
    # Lantern at foot of wall-walk stair
    w.set(51, 3, 51, "minecraft:stone_brick_wall")
    w.place_lantern(51, 4, 51, hanging=False)


def build_courtyard_features(w: World):
    """Paved paths, central octagonal stone fountain, archery range, herb garden, courtyard lanterns."""
    # Main North-South Grand Avenue (x=30..34, z=36..50)
    w.fill(30, 2, 36, 34, 2, 50, "minecraft:stone_bricks")
    w.fill(31, 2, 36, 33, 2, 50, "minecraft:polished_andesite")
    # East-West Cross Path (z=41..43, x=21..43)
    w.fill(21, 2, 41, 43, 2, 43, "minecraft:polished_andesite")
    # Branch paths to Wing doors
    w.fill(21, 2, 38, 29, 2, 40, "minecraft:polished_andesite")
    w.fill(35, 2, 38, 43, 2, 40, "minecraft:polished_andesite")
    w.fill(35, 2, 46, 43, 2, 48, "minecraft:polished_andesite")

    # Central Octagonal Stone Fountain at (32, y=2..6, 43)
    fx, fz = 32, 43
    for dz in range(-2, 3):
        for dx in range(-2, 3):
            if abs(dx) == 2 and abs(dz) == 2:
                continue
            is_rim = (abs(dx) == 2 or abs(dz) == 2)
            w.set(fx + dx, 2, fz + dz, "minecraft:stone_bricks")
            if is_rim:
                w.set(fx + dx, 3, fz + dz, "minecraft:stone_brick_slab[type=bottom]")
            else:
                w.set(fx + dx, 3, fz + dz, "minecraft:water")
    # Central fountain spire
    w.set(fx, 3, fz, "minecraft:chiseled_stone_bricks")
    w.set(fx, 4, fz, "minecraft:stone_brick_wall")
    w.set(fx, 5, fz, "minecraft:chiseled_stone_bricks")
    w.place_lantern(fx, 6, fz, hanging=False)

    # Courtyard Lamp Posts framing the fountain plaza
    for lx, lz in ((28, 39), (36, 39), (28, 47), (36, 47)):
        w.set(lx, 3, lz, "minecraft:stone_bricks")
        w.set(lx, 4, lz, "minecraft:stone_brick_wall")
        w.set(lx, 5, lz, "minecraft:spruce_fence")
        w.place_lantern(lx, 6, lz, hanging=False)

    # Courtyard Wooden Benches flanking the central plaza
    w.place_chair(27, 3, 42, "minecraft:spruce_stairs", "east")
    w.place_chair(27, 3, 43, "minecraft:spruce_stairs", "east")
    w.place_chair(37, 3, 42, "minecraft:spruce_stairs", "west")
    w.place_chair(37, 3, 43, "minecraft:spruce_stairs", "west")

    # Training Archery Targets along East Alley near Barracks (x=52..54, z=25..27)
    for tz in (25, 27):
        w.set(54, 3, tz, "minecraft:hay_block[axis=y]")
        w.set(54, 4, tz, "minecraft:target")
    w.set(54, 3, 26, "minecraft:oak_fence")

    # Small Courtyard Herb & Supply Cart Garden in SW courtyard (x=21..23, z=51..52)
    w.fill(21, 2, 51, 23, 2, 52, "minecraft:grass_block")
    w.set(21, 3, 52, "minecraft:oak_leaves[persistent=true]")
    w.set(22, 3, 52, "minecraft:oak_leaves[persistent=true]")
    w.set(23, 3, 52, "minecraft:barrel[facing=up]")
    w.set(21, 3, 51, "minecraft:spruce_trapdoor[facing=north,half=bottom,open=true]")
    w.set(22, 3, 51, "minecraft:spruce_trapdoor[facing=north,half=bottom,open=true]")

    # Ornamental Stone Planters with trimmed cypress greenery flanking the Keep forebuilding stairs
    for px in (25, 39):
        w.set(px, 3, 37, "minecraft:chiseled_stone_bricks")
        w.set(px, 4, 37, "minecraft:spruce_leaves[persistent=true]")
        w.set(px, 5, 37, "minecraft:spruce_leaves[persistent=true]")
        w.set(px, 6, 37, "minecraft:spruce_fence")
        w.place_lantern(px, 7, 37, hanging=False)


def build_keep(w: World):
    """
    Builds the Grand Central Keep (x=16..48, z=11..31, corner turrets x=14..18 & 46..50, z=9..13 & 29..33):
    - Floor 0 (y=3..7): Vaulted Undercroft & Dungeon (Warden Post + 6 iron-barred cells + SW service stair)
    - Floor 1 (y=9..15): Great Hall (banquet tables, hearth, chandeliers) + Triumphal Arcade + Throne Room (dais, royal throne, guards, stained glass)
    - Floor 2 (y=17..22): Grand Library + East Gallery + Royal Bedchamber + War Council Room
    - Floor 3 (y=24..37): Keep Battlement Roof Deck + Signal Brazier + 4 Tall Spire Turrets
    - Grand Exterior Twin Forebuilding Staircase on South face (z=32..35)
    """
    # -------------------------------------------------------------------------
    # 1. MAIN KEEP SHELL (x=16..48, z=11..31, y=0..26)
    # -------------------------------------------------------------------------
    # Foundation & plinth y=0..4
    w.fill_fn(16, 0, 11, 48, 3, 31, deepslate_tex)
    # Outer battered plinth collar at y=0..3
    w.fill_fn(15, 0, 10, 49, 2, 32, deepslate_tex)
    for x in range(15, 50):
        w.set(x, 3, 10, "minecraft:deepslate_brick_stairs[facing=south,half=bottom]")
        w.set(x, 3, 32, "minecraft:deepslate_brick_stairs[facing=north,half=bottom]")
    for z in range(11, 32):
        w.set(15, 3, z, "minecraft:deepslate_brick_stairs[facing=east,half=bottom]")
        w.set(49, 3, z, "minecraft:deepslate_brick_stairs[facing=west,half=bottom]")

    # Main masonry walls (2 thick on x=16..17, 47..48, z=11..12, 30..31 for y=3..23)
    w.fill_fn(16, 3, 11, 48, 23, 31, stone_tex)
    # Clear interior volumes of Floors 0, 1, 2
    w.clear(18, 3, 13, 46, 7, 29)     # Floor 0: Undercroft / Dungeon
    w.clear(18, 9, 13, 46, 15, 29)    # Floor 1: Great Hall & Throne Room
    w.clear(18, 17, 13, 46, 22, 29)   # Floor 2: Library, Bedchamber, War Room

    # Floor slabs: y=2 (Undercroft), y=8 (Great Hall), y=16 (Floor 2), y=23 (Roof Deck)
    w.fill_fn(18, 2, 13, 46, 2, 29, lambda x, y, z: "minecraft:mossy_cobblestone" if hash3(x, 2, z) % 4 == 0 else "minecraft:cobblestone")
    w.fill(18, 8, 13, 46, 8, 29, "minecraft:polished_andesite")
    w.fill(18, 16, 13, 46, 16, 29, "minecraft:spruce_planks")
    w.fill(17, 23, 12, 47, 23, 30, "minecraft:polished_andesite")

    # External vertical pilasters / buttresses along Keep walls
    for px in (22, 27, 37, 42):
        for pz, fdir in ((10, "south"), (32, "north")):
            w.fill_fn(px, 3, pz, px, 22, pz, stone_tex)
            w.set(px, 23, pz, f"minecraft:stone_brick_stairs[facing={fdir},half=top]")
    for pz in (16, 21, 26):
        for px, fdir in ((15, "east"), (49, "west")):
            w.fill_fn(px, 3, pz, px, 22, pz, stone_tex)
            w.set(px, 23, pz, f"minecraft:stone_brick_stairs[facing={fdir},half=top]")

    # Keep Main Roof Crenellations & Machicolations (y=23..26)
    for x in range(16, 49):
        for z, fdir in ((11, "south"), (31, "north")):
            w.set(x, 24, z, stone_tex(x, 24, z))
            if x % 3 != 0:
                w.set(x, 25, z, stone_tex(x, 25, z))
                w.set(x, 26, z, "minecraft:deepslate_brick_slab[type=bottom]")
            else:
                w.set(x, 25, z, "minecraft:stone_brick_slab[type=bottom]")
    for z in range(11, 32):
        for x, fdir in ((16, "east"), (48, "west")):
            w.set(x, 24, z, stone_tex(x, 24, z))
            if z % 3 != 0:
                w.set(x, 25, z, stone_tex(x, 25, z))
                w.set(x, 26, z, "minecraft:deepslate_brick_slab[type=bottom]")
            else:
                w.set(x, 25, z, "minecraft:stone_brick_slab[type=bottom]")

    # -------------------------------------------------------------------------
    # 2. FOUR KEEP CORNER TURRETS WITH TALL SPIRES (y=0..37)
    # -------------------------------------------------------------------------
    turrets = [(14, 18, 9, 13), (46, 50, 9, 13), (14, 18, 29, 33), (46, 50, 29, 33)]
    for tx1, tx2, tz1, tz2 in turrets:
        w.fill_fn(tx1, 0, tz1, tx2, 3, tz2, deepslate_tex)
        w.fill_fn(tx1, 4, tz1, tx2, 29, tz2, stone_tex)
        # Clear hollow interior watch chamber at roof level (y=24..28)
        w.clear(tx1 + 1, 24, tz1 + 1, tx2 - 1, 28, tz2 - 1)
        w.fill(tx1 + 1, 23, tz1 + 1, tx2 - 1, 23, tz2 - 1, "minecraft:spruce_planks")
        # Open archway from Keep roof deck into each turret watch chamber
        midx, midz = (tx1 + tx2) // 2, (tz1 + tz2) // 2
        if tx1 < 20:
            w.clear(tx2, 24, midz, tx2, 26, midz)
        else:
            w.clear(tx1, 24, midz, tx1, 26, midz)
        if tz1 < 15:
            w.clear(midx, 24, tz2, midx, 26, tz2)
        else:
            w.clear(midx, 24, tz1, midx, 26, tz1)
        # Turret lookout windows (y=25..26) on outer faces
        if tx1 < 20:
            w.clear(tx1, 25, midz, tx1, 26, midz)
        else:
            w.clear(tx2, 25, midz, tx2, 26, midz)
        if tz1 < 15:
            w.clear(midx, 25, tz1, midx, 26, tz1)
        else:
            w.clear(midx, 25, tz2, midx, 26, tz2)
        # Turret hanging lantern
        w.place_lantern(midx, 28, midz, hanging=True)
        # Steep Pyramidal Deepslate-Tile Spire (y=29..35) + Gold/Iron Finial (y=36..37)
        for step, y_range in ((0, (29, 30)), (1, (31, 32)), (2, (33, 34, 35))):
            for ry in y_range:
                w.fill_fn(tx1 + step, ry, tz1 + step, tx2 - step, ry, tz2 - step, roof_slate_tex)
        w.set(midx, 36, midz, "minecraft:iron_bars")
        w.set(midx, 37, midz, "minecraft:gold_block")
        # Tall exterior heraldic banners on South-facing turrets
        if tz1 > 20:
            w.place_wall_banner(midx, 20, tz2 + 1, "red", "south")
            w.place_wall_banner(midx, 14, tz2 + 1, "yellow", "south")

    # -------------------------------------------------------------------------
    # 3. GRAND EXTERIOR FOREBUILDING STAIRCASE (South Face z=32..35)
    # -------------------------------------------------------------------------
    # Central landing balcony at y=8 (walkable y=9), x=28..36, z=32..35
    w.fill_fn(28, 3, 32, 36, 8, 35, stone_tex)
    w.fill(28, 8, 32, 36, 8, 35, "minecraft:polished_andesite")
    w.clear(28, 9, 32, 36, 14, 35)
    # Carve ground-floor arched entrance tunnel underneath balcony (x=30..34, y=3..6, z=30..35)
    w.clear(30, 3, 30, 34, 6, 35)
    w.fill(30, 2, 30, 34, 2, 35, "minecraft:polished_andesite")
    for z in range(32, 36):
        w.set(30, 6, z, "minecraft:stone_brick_stairs[facing=west,half=top]")
        w.set(34, 6, z, "minecraft:stone_brick_stairs[facing=east,half=top]")
    # Parapet railing along South edge of balcony (z=35)
    for bx in range(28, 37):
        w.set(bx, 9, 35, "minecraft:stone_brick_wall")
    for bx in (28, 36):
        w.set(bx, 9, 35, "minecraft:chiseled_stone_bricks")
        w.set(bx, 10, 35, "minecraft:stone_brick_wall")
        w.place_lantern(bx, 11, 35, hanging=False)

    # West Forebuilding Flight: starts (22, 3, 33..34), climbs East 6 steps to (27, 8, 33..34) -> balcony (28, 9)
    w.build_straight_stairs(22, 3, 33, "east", 6, 2, "minecraft:stone_brick_stairs", fill_under=True, clear_headroom=5)
    # East Forebuilding Flight: starts (42, 3, 33..34), climbs West 6 steps to (37, 8, 33..34) -> balcony (36, 9)
    w.build_straight_stairs(42, 3, 33, "west", 6, 2, "minecraft:stone_brick_stairs", fill_under=True, clear_headroom=5)
    # Clean stair curb walls on South side (z=35)
    for i in range(6):
        w.fill_fn(22 + i, 2, 35, 22 + i, 3 + i, 35, stone_tex)
        w.set(22 + i, 4 + i, 35, "minecraft:stone_brick_wall")
        w.fill_fn(42 - i, 2, 35, 42 - i, 3 + i, 35, stone_tex)
        w.set(42 - i, 4 + i, 35, "minecraft:stone_brick_wall")
    # Pillar lanterns at the base of both grand stair flights
    for bx in (21, 43):
        w.set(bx, 3, 35, "minecraft:chiseled_stone_bricks")
        w.set(bx, 4, 35, "minecraft:stone_brick_wall")
        w.place_lantern(bx, 5, 35, hanging=False)

    # -------------------------------------------------------------------------
    # 4. KEEP FLOOR 0: UNDERCROFT & DUNGEON (y=3..7)
    # -------------------------------------------------------------------------
    # Undercroft Double Entrance Doors at (31..32, 3, 31)
    w.fill(30, 3, 30, 34, 6, 31, "minecraft:stone_bricks")
    w.clear(31, 3, 30, 32, 5, 31)
    w.set(31, 5, 31, "minecraft:stone_brick_stairs[facing=west,half=top]")
    w.set(32, 5, 31, "minecraft:stone_brick_stairs[facing=east,half=top]")
    w.place_double_door(31, 31, 32, 31, 3, "minecraft:dark_oak_door", "north")
    w.place_wall_torch(30, 5, 32, "south")
    w.place_wall_torch(34, 5, 32, "south")

    # Central Dungeon Corridor (x=29..35, z=13..29)
    w.fill(30, 2, 13, 34, 2, 29, "minecraft:stone_bricks")
    # Vaulted stone ribs across corridor
    for rz in (15, 19, 23, 27):
        w.set(29, 7, rz, "minecraft:stone_brick_stairs[facing=west,half=top]")
        w.set(35, 7, rz, "minecraft:stone_brick_stairs[facing=east,half=top]")
        w.place_lantern(32, 7, rz, hanging=True, soul=True)

    # 6 Dungeon Cells: 3 West (x=18..28) and 3 East (x=36..46)
    cell_z_ranges = [(13, 17), (18, 22), (23, 26)]
    for side in ("west", "east"):
        bar_x = 28 if side == "west" else 36
        corridor_x = 29 if side == "west" else 35
        in_x1, in_x2 = (18, 27) if side == "west" else (37, 46)
        door_face = "west" if side == "west" else "east"
        lever_face = "east" if side == "west" else "west"

        # Cell front wall (iron bars + stone pillars)
        for z1, z2 in cell_z_ranges:
            # Dividing stone wall at z2 (except last cell has stone wall at z2=26 separating Warden/Service)
            w.fill_fn(in_x1, 3, z2, bar_x, 7, z2, stone_tex)
            door_z = (z1 + z2) // 2
            for z in range(z1, z2):
                if z == door_z:
                    w.set(bar_x, 5, z, "minecraft:stone_bricks")
                    w.fill(bar_x, 6, z, bar_x, 7, z, "minecraft:stone_bricks")
                    w.place_door(bar_x, 3, z, "minecraft:iron_door", door_face, hinge="left")
                elif z == z1:
                    w.fill_fn(bar_x, 3, z, bar_x, 7, z, stone_tex)
                    w.set(corridor_x, 4, z, f"minecraft:lever[face=wall,facing={lever_face}]")
                else:
                    w.fill(bar_x, 3, z, bar_x, 5, z, "minecraft:iron_bars")
                    w.fill_fn(bar_x, 6, z, bar_x, 7, z, stone_tex)

            # Inside each cell: straw bed, water bucket cauldron, hanging chain, high barred vent
            back_x = 18 if side == "west" else 46
            w.set(back_x, 3, z1, "minecraft:hay_block[axis=x]")
            w.set(back_x + (1 if side == "west" else -1), 3, z1, "minecraft:hay_block[axis=x]")
            w.set(back_x, 3, z2 - 1, "minecraft:water_cauldron[level=1]")
            w.set((in_x1 + in_x2) // 2, 7, door_z, "minecraft:iron_chain[axis=y]")
            w.set((in_x1 + in_x2) // 2, 6, door_z, "minecraft:iron_chain[axis=y]")
            # High barred air vent on exterior Keep wall (y=6)
            ext_x = 16 if side == "west" else 48
            ext_x_in = 17 if side == "west" else 47
            w.set(ext_x, 6, door_z, "minecraft:iron_bars")
            w.set(ext_x_in, 6, door_z, "minecraft:air")

    # Warden's Office (South-East Undercroft, x=36..45, z=27..29)
    w.clear(36, 3, 27, 45, 7, 29)
    w.set(42, 3, 28, "minecraft:dark_oak_planks")
    w.set(42, 3, 29, "minecraft:dark_oak_planks")
    w.place_lantern(42, 4, 28, hanging=False)
    w.set(43, 3, 29, "minecraft:lectern[facing=north]")
    w.place_chair(44, 3, 28, "minecraft:dark_oak_stairs", "west")
    w.set(45, 3, 27, "minecraft:chest[facing=west,type=single]")
    w.set(45, 3, 29, "minecraft:barrel[facing=west]")
    w.place_wall_torch(40, 5, 29, "north")
    w.place_wall_torch(35, 5, 29, "north")

    # Undercroft North Vaulted Alcove (z=13, x=30..34)
    w.set(32, 3, 13, "minecraft:iron_bars")
    w.set(32, 4, 13, "minecraft:iron_bars")
    w.place_wall_torch(30, 5, 13, "south", soul=True)
    w.place_wall_torch(34, 5, 13, "south", soul=True)

    # SW Service Corridor & Staircase (x=18..27, z=27..29): connects Undercroft + Kitchen Alley -> Great Hall!
    w.clear(18, 3, 27, 28, 7, 29)
    # Exterior service door on West Keep Wall (x=16, z=28) so Kitchen connects directly via West alley!
    w.clear(15, 3, 28, 17, 4, 28)
    w.set(16, 5, 28, "minecraft:stone_bricks")
    w.fill(15, 2, 28, 17, 2, 28, "minecraft:polished_andesite")
    w.place_door(16, 3, 28, "minecraft:spruce_door", "east", hinge="left")
    # Paved path from West Wing North Service Door (12, 34) along West alley (x=11..13) to Keep SW Service Door (16, 28)
    w.fill(11, 2, 27, 13, 2, 33, "minecraft:polished_andesite")
    w.fill(14, 2, 28, 15, 2, 28, "minecraft:polished_andesite")

    # Service Staircase climbing West along z=29: x=24(y=3) -> x=19(y=8), landing at x=18, z=29, y=8 (walkable y=9)!
    w.build_straight_stairs(24, 3, 29, "west", 6, 1, "minecraft:stone_brick_stairs", fill_under=True, clear_headroom=5)
    w.set(18, 8, 29, "minecraft:polished_andesite")
    w.clear(18, 9, 28, 23, 13, 29)  # Open ceiling slot in Great Hall above stair!
    # Railing along North edge of service stairwell on Great Hall floor (y=9, z=28, x=20..24)
    for rx in range(20, 25):
        w.set(rx, 9, 28, "minecraft:spruce_fence")
    w.set(25, 9, 29, "minecraft:spruce_fence")
    w.place_wall_torch(26, 5, 29, "north")

    # -------------------------------------------------------------------------
    # 5. KEEP FLOOR 1: GREAT HALL & THRONE ROOM (y=9..15)
    # -------------------------------------------------------------------------
    # Monumental Great Hall Entrance Double Doors at (31..32, 9, 31) with framed lintel & tympanum
    w.clear(31, 9, 30, 32, 10, 31)
    w.set(31, 11, 31, "minecraft:chiseled_stone_bricks")
    w.set(32, 11, 31, "minecraft:chiseled_stone_bricks")
    w.set(31, 11, 30, "minecraft:stone_brick_stairs[facing=west,half=top]")
    w.set(32, 11, 30, "minecraft:stone_brick_stairs[facing=east,half=top]")
    w.set(31, 12, 31, "minecraft:yellow_stained_glass_pane")
    w.set(32, 12, 31, "minecraft:yellow_stained_glass_pane")
    w.set(31, 12, 30, "minecraft:air")
    w.set(32, 12, 30, "minecraft:air")
    w.set(30, 9, 31, "minecraft:chiseled_stone_bricks")
    w.set(30, 10, 31, "minecraft:chiseled_stone_bricks")
    w.set(33, 9, 31, "minecraft:chiseled_stone_bricks")
    w.set(33, 10, 31, "minecraft:chiseled_stone_bricks")
    w.place_double_door(31, 31, 32, 31, 9, "minecraft:dark_oak_door", "north")
    # Decorative heraldic arch over Keep portal
    w.set(31, 13, 32, "minecraft:gold_block")
    w.set(32, 13, 32, "minecraft:gold_block")
    w.place_wall_banner(29, 13, 32, "red", "south")
    w.place_wall_banner(34, 13, 32, "red", "south")

    # Dark Oak Ceiling Rafters across Great Hall & Throne Room (y=15)
    for bx in (21, 25, 29, 35, 39, 43):
        w.fill(bx, 15, 13, bx, 15, 29, "minecraft:dark_oak_log[axis=z]")
    for bz in (16, 20, 25):
        w.fill(18, 15, bz, 46, 15, bz, "minecraft:dark_oak_log[axis=x]")

    # Central Royal Red & Gold Carpet Runner (x=31..33, z=16..30)
    for cz in range(16, 31):
        w.set(31, 9, cz, "minecraft:yellow_carpet")
        w.set(32, 9, cz, "minecraft:red_carpet")
        w.set(33, 9, cz, "minecraft:yellow_carpet")

    # ---- GREAT HALL (z=21..29, x=20..46) ----
    # Two Long Banquet Tables: West (x=22..28, z=24..25) and East (x=36..42, z=24..25)
    for tx1, tx2 in ((22, 28), (36, 42)):
        for tx in range(tx1, tx2 + 1):
            for tz in (24, 25):
                is_end = (tx in (tx1, tx2))
                w.set(tx, 9, tz, "minecraft:dark_oak_planks" if is_end else "minecraft:spruce_slab[type=top]")
            # Tablecloth runner & feast items
            if tx % 2 == 0:
                w.set(tx, 10, 24, "minecraft:white_carpet")
                w.set(tx, 10, 25, "minecraft:white_carpet")
            else:
                w.set(tx, 10, 24, "minecraft:red_carpet")
        # Feast tableware (candles, cakes, flower-pot goblets)
        w.set(tx1 + 1, 10, 24, "minecraft:white_candle[candles=3,lit=true]")
        w.set(tx1 + 3, 10, 25, "minecraft:cake[bites=0]")
        w.set(tx1 + 5, 10, 24, "minecraft:white_candle[candles=2,lit=true]")
        w.set(tx1 + 2, 10, 25, "minecraft:flower_pot")
        w.set(tx1 + 4, 10, 24, "minecraft:flower_pot")
        # Stair benches facing INTO the banquet tables!
        for bx in range(tx1 + 1, tx2):
            w.place_chair(bx, 9, 23, "minecraft:spruce_stairs", "south")
            w.place_chair(bx, 9, 26, "minecraft:spruce_stairs", "north")

    # Massive Great Hall Fireplace on East Wall (x=45..47, z=23..26)
    w.fill_fn(45, 9, 22, 46, 14, 27, stone_tex)
    w.clear(45, 9, 23, 46, 11, 26)
    w.fill(46, 9, 23, 46, 9, 26, "minecraft:netherrack")
    for fz in (24, 25):
        w.set(46, 9, fz, "minecraft:campfire[facing=west,lit=true]")
        w.set(45, 9, fz, "minecraft:iron_bars")
    w.set(46, 9, 23, "minecraft:bricks")
    w.set(46, 9, 26, "minecraft:bricks")
    # Carved mantelpiece
    for fz in range(22, 28):
        w.set(45, 12, fz, "minecraft:stone_brick_stairs[facing=east,half=top]")
    w.place_lantern(45, 13, 23, hanging=False)
    w.place_lantern(45, 13, 26, hanging=False)
    w.place_wall_banner(44, 14, 24, "red", "west")
    w.place_wall_banner(44, 14, 25, "yellow", "west")

    # 3 Grand Chandeliers in Great Hall (y=14..12)
    w.place_chandelier(25, 14, 25, chain_len=1, wide=True)
    w.place_chandelier(32, 14, 25, chain_len=1, wide=True)
    w.place_chandelier(39, 14, 25, chain_len=1, wide=True)

    # Tall Stained Glass Windows on South Wall of Great Hall (z=30..31, y=10..13)
    for wx in (24, 25, 39, 40):
        w.clear(wx, 10, 30, wx, 13, 31)
        color = "red" if wx in (24, 40) else "yellow"
        for wy in range(10, 14):
            w.set(wx, wy, 31, f"minecraft:{color}_stained_glass_pane")
        w.set(wx, 13, 30, f"minecraft:stone_brick_stairs[facing={'west' if wx in (24, 39) else 'east'},half=top]")

    # ---- TRIUMPHAL STONE ARCADE separating Great Hall & Throne Room (z=20) ----
    for px in (28, 36, 21, 43):
        w.fill_fn(px, 9, 20, px, 14, 20, stone_tex)
        w.set(px, 9, 20, "minecraft:chiseled_stone_bricks")
        w.set(px, 14, 20, "minecraft:gold_block")
        w.place_wall_banner(px, 13, 21, "red", "south")
        w.place_wall_banner(px, 13, 19, "yellow", "north")
    # Arch spans along z=20 at y=14
    w.fill_fn(21, 14, 20, 43, 14, 20, stone_tex)
    w.set(29, 13, 20, "minecraft:stone_brick_stairs[facing=west,half=top]")
    w.set(35, 13, 20, "minecraft:stone_brick_stairs[facing=east,half=top]")
    w.set(22, 13, 20, "minecraft:stone_brick_stairs[facing=west,half=top]")
    w.set(27, 13, 20, "minecraft:stone_brick_stairs[facing=east,half=top]")
    w.set(37, 13, 20, "minecraft:stone_brick_stairs[facing=west,half=top]")
    w.set(42, 13, 20, "minecraft:stone_brick_stairs[facing=east,half=top]")

    # ---- THRONE ROOM (z=13..19, x=20..46) ----
    # Elevated 2-step Royal Dais:
    # Step 1 (y=9): x=27..37, z=15..16 (stairs at z=16, platform at z=15)
    w.fill(27, 9, 13, 37, 9, 15, "minecraft:polished_blackstone_bricks")
    for dx in range(27, 38):
        w.set(dx, 9, 16, "minecraft:polished_blackstone_brick_stairs[facing=north,half=bottom]")
    # Step 2 (y=10): x=29..35, z=13..14 (stairs at z=14, platform at z=13..14)
    w.fill(29, 10, 13, 35, 10, 14, "minecraft:polished_blackstone_bricks")
    for dx in range(30, 35):
        w.set(dx, 10, 15, "minecraft:polished_blackstone_brick_stairs[facing=north,half=bottom]")
    w.set(32, 10, 14, "minecraft:gold_block")
    w.set(31, 10, 14, "minecraft:red_wool")
    w.set(33, 10, 14, "minecraft:red_wool")

    # Ornate Royal Throne at (32, 11, 13) facing South (+z)!
    w.place_chair(32, 11, 13, "minecraft:red_nether_brick_stairs", "south")
    w.set(31, 11, 13, "minecraft:gold_block")
    w.set(33, 11, 13, "minecraft:gold_block")
    w.set(31, 12, 13, "minecraft:polished_blackstone_brick_wall")
    w.set(33, 12, 13, "minecraft:polished_blackstone_brick_wall")
    w.set(31, 13, 13, "minecraft:polished_blackstone_brick_wall")
    w.set(33, 13, 13, "minecraft:polished_blackstone_brick_wall")
    w.fill(31, 14, 13, 33, 14, 14, "minecraft:polished_blackstone_bricks")
    w.set(32, 14, 14, "minecraft:gold_block")
    w.set(32, 12, 13, "minecraft:gold_block")  # High golden throne crest!
    w.set(32, 13, 13, "minecraft:red_wool")
    # Consort / Advisor Chairs flanking the Throne
    w.place_chair(29, 11, 14, "minecraft:dark_oak_stairs", "south")
    w.place_chair(35, 11, 14, "minecraft:dark_oak_stairs", "south")

    # Royal Guard Armor Stands flanking Throne Room aisle
    w.place_armor_stand(27, 10, 15, "east", armor_tier="golden", weapon="golden_sword", shield=True)
    w.place_armor_stand(37, 10, 15, "west", armor_tier="golden", weapon="golden_sword", shield=True)
    w.place_armor_stand(28, 9, 18, "east", armor_tier="iron", weapon="iron_sword", shield=True)
    w.place_armor_stand(36, 9, 18, "west", armor_tier="iron", weapon="iron_sword", shield=True)

    # Tall Royal Stained Glass Windows along North Wall of Throne Room (z=11..12, y=10..14)
    for wx, col in ((23, "blue"), (24, "yellow"), (25, "blue"), (31, "red"), (32, "yellow"), (33, "red"), (39, "blue"), (40, "yellow"), (41, "blue")):
        w.clear(wx, 11, 11, wx, 14, 12)
        for wy in range(11, 15):
            w.set(wx, wy, 11, f"minecraft:{col}_stained_glass_pane")
    # Throne Room chandeliers & side benches
    w.place_chandelier(25, 14, 17, chain_len=1, wide=True)
    w.place_chandelier(39, 14, 17, chain_len=1, wide=True)
    for bz in (15, 16, 17):
        w.place_chair(45, 9, bz, "minecraft:dark_oak_stairs", "west")
    w.place_wall_torch(46, 12, 14, "west")
    w.place_wall_torch(46, 12, 18, "west")

    # ---- GRAND KEEP STAIRCASE (Floor 1 y=9 -> Floor 2 y=17) ----
    # Along West wall (x=18..19), climbing North from z=26 (y=9) to z=19 (y=16) -> landing z=18 (y=16, walkable y=17)!
    w.build_straight_stairs(18, 9, 26, "north", 8, 2, "minecraft:stone_brick_stairs", fill_under=True, clear_headroom=5)
    # Ensure Floor 2 ceiling opening directly above stairs (keep stair at z=19, y=16 intact!)
    w.clear(18, 16, 20, 19, 21, 25)
    w.clear(18, 17, 19, 19, 21, 19)
    # Landing at (18..19, 16, 17..18)
    w.fill(18, 16, 17, 19, 16, 18, "minecraft:spruce_planks")
    # Decorative balustrade on Floor 2 along East & South edges of stairwell
    for rz in range(19, 27):
        w.set(20, 17, rz, "minecraft:spruce_fence")
    w.set(18, 17, 26, "minecraft:spruce_fence")
    w.set(19, 17, 26, "minecraft:spruce_fence")
    w.place_lantern(20, 18, 19, hanging=False)
    w.place_lantern(20, 18, 26, hanging=False)

    # -------------------------------------------------------------------------
    # 6. KEEP FLOOR 2: LIBRARY, WAR ROOM & ROYAL BEDCHAMBER (y=17..22)
    # -------------------------------------------------------------------------
    # Interior Partition Walls on Floor 2:
    # - Library (West, x=18..31, z=13..29) | Divider at x=32
    # - East Central Gallery (x=33..35, z=13..29) | Divider at x=36
    # - Royal Bedchamber (NE, x=37..46, z=13..20) | Divider at z=21
    # - War Council Room (SE, x=37..46, z=22..29)
    w.fill(32, 17, 13, 32, 22, 29, "minecraft:stone_bricks")
    w.fill(36, 17, 13, 36, 22, 29, "minecraft:stone_bricks")
    w.fill(37, 17, 21, 46, 22, 21, "minecraft:stone_bricks")

    # Framed Double Doors: Library <-> East Gallery at (32, 17, 19..20)
    w.clear(32, 17, 19, 32, 18, 20)
    w.place_double_door(32, 19, 32, 20, 17, "minecraft:oak_door", "east")
    # Framed Door: East Gallery <-> Royal Bedchamber at (36, 17, 16)
    w.clear(36, 17, 16, 36, 18, 16)
    w.place_door(36, 17, 16, "minecraft:dark_oak_door", "east", hinge="left")
    # Framed Door: East Gallery <-> War Council Room at (36, 17, 23)
    w.clear(36, 17, 23, 36, 18, 23)
    w.place_door(36, 17, 23, "minecraft:dark_oak_door", "east", hinge="right")

    # ---- GRAND LIBRARY (x=18..31, z=13..29, y=17..22) ----
    # Tall Bookshelf Walls along North (z=13), South (z=29, leaving South window bay at x=22..23!), East (x=31)
    for bx in range(20, 31):
        for by in range(17, 21):
            w.set(bx, by, 13, "minecraft:bookshelf" if (bx + by) % 3 != 0 else "minecraft:chiseled_bookshelf[facing=south,slot_0_occupied=true,slot_1_occupied=true,slot_3_occupied=true,slot_4_occupied=true]")
            if bx not in (22, 23):
                w.set(bx, by, 29, "minecraft:bookshelf" if (bx + by) % 3 != 0 else "minecraft:chiseled_bookshelf[facing=north,slot_0_occupied=true,slot_2_occupied=true,slot_4_occupied=true,slot_5_occupied=true]")
    # Corner oak/spruce pilasters at x=31, z=13 and z=29 (clean framing, zero blocked chiseled shelves!)
    w.fill(31, 17, 13, 31, 21, 13, "minecraft:stripped_spruce_log[axis=y]")
    w.fill(31, 17, 29, 31, 21, 29, "minecraft:stripped_spruce_log[axis=y]")
    # Symmetrical South Arched Reading Window in Library (x=22..23, y=18..20, z=30..31) matching War Room!
    for wx in (22, 23):
        w.clear(wx, 18, 30, wx, 20, 31)
        for wy in range(18, 21):
            w.set(wx, wy, 31, "minecraft:light_gray_stained_glass_pane")
    w.place_chair(22, 17, 29, "minecraft:oak_stairs", "north")
    w.place_chair(23, 17, 29, "minecraft:oak_stairs", "north")
    for bz in range(14, 29):
        if bz in (18, 19, 20, 21):
            continue  # Clear for Library double doors
        for by in range(17, 21):
            w.set(31, by, bz, "minecraft:bookshelf")
    # Free-standing double-sided book stacks creating reading bays
    for sz in (16, 25):
        for sx in range(23, 28):
            for by in range(17, 20):
                w.set(sx, by, sz, "minecraft:bookshelf")
            w.set(sx, 20, sz, "minecraft:spruce_slab[type=bottom]")
        w.place_lantern(23, 20, sz, hanging=False)
        w.place_lantern(27, 20, sz, hanging=False)

    # Central Arcane / Scholar's Study & Reading Tables (z=19..22, x=23..29)
    w.fill(24, 17, 19, 28, 17, 22, "minecraft:blue_carpet")
    w.set(25, 17, 20, "minecraft:enchanting_table")
    w.set(25, 17, 22, "minecraft:lectern[facing=north]")
    # Scholar's Reading Desk at x=28..29, z=19..22
    w.set(28, 17, 20, "minecraft:oak_planks")
    w.set(28, 17, 21, "minecraft:oak_planks")
    w.set(28, 18, 20, "minecraft:white_candle[candles=2,lit=true]")
    w.place_lantern(28, 18, 21, hanging=False)
    w.place_chair(27, 17, 20, "minecraft:oak_stairs", "east")
    w.place_chair(27, 17, 21, "minecraft:oak_stairs", "east")
    w.set(29, 17, 15, "minecraft:cartography_table")
    w.set(28, 17, 27, "minecraft:lectern[facing=north]")
    w.place_chair(28, 17, 28, "minecraft:oak_stairs", "north")
    # Library chandeliers & West arched windows
    w.place_chandelier(25, 22, 20, chain_len=1, wide=True)
    w.place_chandelier(25, 22, 14, chain_len=1, wide=False)
    w.place_chandelier(25, 22, 27, chain_len=1, wide=False)
    for wz in (15, 27):
        w.clear(16, 18, wz, 17, 20, wz)
        for wy in range(18, 21):
            w.set(16, wy, wz, "minecraft:light_gray_stained_glass_pane")

    # ---- ROYAL BEDCHAMBER (NE Floor 2, x=37..46, z=13..20, y=17..22) ----
    # Plush red & white woven rug
    w.fill(38, 17, 15, 43, 17, 18, "minecraft:red_carpet")
    w.fill(39, 17, 16, 42, 17, 17, "minecraft:white_carpet")
    # Grand Four-Poster Royal Canopy Bed against East wall (head x=45, foot x=44, z=16..17, facing=east)
    w.place_bed(45, 17, 16, "red", "east")
    w.place_bed(45, 17, 17, "red", "east")
    # Four-poster canopy frame
    for px, pz in ((43, 15), (46, 15), (43, 18), (46, 18)):
        w.fill(px, 17, pz, px, 20, pz, "minecraft:dark_oak_fence")
    w.fill(43, 20, 15, 46, 20, 18, "minecraft:red_wool")
    w.fill(44, 20, 16, 45, 20, 17, "minecraft:gold_block")
    # Bedside tables with warm lanterns
    w.set(45, 17, 15, "minecraft:dark_oak_planks")
    w.place_lantern(45, 18, 15, hanging=False)
    w.set(45, 17, 18, "minecraft:dark_oak_planks")
    w.set(45, 18, 18, "minecraft:flower_pot")
    # Cozy Hearth on North wall (x=40..42, z=13)
    w.fill(40, 17, 13, 42, 21, 13, "minecraft:stone_bricks")
    w.set(41, 17, 13, "minecraft:campfire[facing=south,lit=true]")
    w.set(41, 18, 13, "minecraft:air")
    w.set(41, 19, 13, "minecraft:stone_brick_stairs[facing=north,half=top]")
    w.place_chair(40, 17, 15, "minecraft:dark_oak_stairs", "north")
    # Royal Wardrobe & Chest along South wall (z=20)
    w.set(38, 17, 20, "minecraft:chest[facing=north,type=single]")
    w.set(40, 17, 20, "minecraft:barrel[facing=north]")
    w.set(40, 18, 20, "minecraft:barrel[facing=north]")
    w.set(41, 17, 20, "minecraft:barrel[facing=north]")
    w.set(41, 18, 20, "minecraft:barrel[facing=north]")
    w.set(43, 17, 20, "minecraft:dark_oak_planks")
    w.set(43, 18, 20, "minecraft:white_candle[candles=2,lit=true]")
    w.place_chandelier(40, 22, 17, chain_len=1, wide=False)
    # East overlooking window
    w.clear(47, 18, 16, 48, 20, 17)
    for wy in range(18, 21):
        w.set(48, wy, 16, "minecraft:light_gray_stained_glass_pane")
        w.set(48, wy, 17, "minecraft:light_gray_stained_glass_pane")

    # ---- WAR COUNCIL ROOM (SE Floor 2, x=37..46, z=22..29, y=17..22) ----
    # Large Central Strategy Map Table (x=40..43, z=25..26)
    w.fill(40, 17, 25, 43, 17, 26, "minecraft:dark_oak_planks")
    # Miniature terrain map on top of table using colored carpets + candle markers!
    w.set(40, 18, 25, "minecraft:green_carpet")
    w.set(41, 18, 25, "minecraft:light_blue_carpet")
    w.set(42, 18, 25, "minecraft:green_carpet")
    w.set(43, 18, 25, "minecraft:yellow_carpet")
    w.set(40, 18, 26, "minecraft:brown_carpet")
    w.set(41, 18, 26, "minecraft:light_blue_carpet")
    w.set(42, 18, 26, "minecraft:red_candle[candles=2,lit=true]")
    w.set(43, 18, 26, "minecraft:green_carpet")
    # Council Chairs facing INTO the strategy table
    for cx_ch in (41, 42):
        w.place_chair(cx_ch, 17, 24, "minecraft:dark_oak_stairs", "south")
        w.place_chair(cx_ch, 17, 27, "minecraft:dark_oak_stairs", "north")
    w.place_chair(39, 17, 25, "minecraft:dark_oak_stairs", "east")
    w.place_chair(44, 17, 26, "minecraft:dark_oak_stairs", "west")
    # Strategy tools & banners
    w.set(38, 17, 22, "minecraft:cartography_table")
    w.set(40, 17, 22, "minecraft:lectern[facing=south]")
    w.set(45, 17, 22, "minecraft:chest[facing=west,type=single]")
    w.place_armor_stand(45, 17, 28, "west", armor_tier="iron", weapon="iron_sword", shield=True)
    w.place_wall_banner(46, 20, 24, "red", "west")
    w.place_wall_banner(46, 20, 26, "yellow", "west")
    w.place_chandelier(42, 22, 25, chain_len=1, wide=True)
    # South arched window overlooking courtyard
    for wx in (41, 42):
        w.clear(wx, 18, 30, wx, 20, 31)
        for wy in range(18, 21):
            w.set(wx, wy, 31, "minecraft:light_gray_stained_glass_pane")

    # ---- EAST GALLERY & ROOF STAIRCASE (x=33..35, z=13..29) ----
    # Gallery carpet & windows
    w.fill(34, 17, 14, 34, 17, 20, "minecraft:red_carpet")
    w.place_chandelier(34, 22, 17, chain_len=1, wide=False)
    # North gallery window
    w.clear(34, 18, 11, 34, 20, 12)
    for wy in range(18, 21):
        w.set(34, wy, 11, "minecraft:yellow_stained_glass_pane")

    # Staircase to Keep Roof Battlements (y=17 -> y=24):
    # Starts at (33..34, 17, 22), climbs South (+z) 7 steps to (33..34, 23, 28), landing at z=29 (y=23, walkable y=24)!
    w.build_straight_stairs(33, 17, 22, "south", 7, 2, "minecraft:stone_brick_stairs", fill_under=True, clear_headroom=5)
    # Clear roof deck opening directly above stairs (x=33..34, z=22..28, y=23..27)
    w.clear(33, 23, 22, 34, 27, 27)
    # Neat Stone Roof Stair Penthouse covering the stairwell (x=32..35, z=21..30, y=24..27)
    w.fill_fn(32, 24, 21, 35, 27, 30, stone_tex)
    w.clear(33, 24, 22, 34, 26, 29)
    # Penthouse roof slabs
    w.fill(32, 28, 21, 35, 28, 30, "minecraft:deepslate_brick_slab[type=bottom]")
    # Framed Double Doors on East or North side of Penthouse opening onto Keep Roof Deck!
    # Wait: stairs arrive at z=29 (South), so put doorway on WEST side of penthouse at (32, 24, 29) OR NORTH?
    # At z=29, x=33..34 is flat landing (y=23 floor, walkable y=24). Opening WEST at (32, 24, 29) or EAST at (35, 24, 29) exits cleanly onto the wide roof deck!
    w.clear(32, 24, 29, 32, 25, 29)
    w.place_door(32, 24, 29, "minecraft:spruce_door", "west", hinge="left")
    w.clear(35, 24, 29, 35, 25, 29)
    w.place_door(35, 24, 29, "minecraft:spruce_door", "east", hinge="right")
    w.place_lantern(33, 26, 29, hanging=True)

    # -------------------------------------------------------------------------
    # 7. KEEP FLOOR 3: ROOF BATTLEMENT DECK & SIGNAL BRAZIER (y=24..28)
    # -------------------------------------------------------------------------
    # Central Signal Brazier at (32, y=24..26, 17)
    w.fill(31, 24, 16, 33, 24, 18, "minecraft:deepslate_bricks")
    w.set(32, 24, 17, "minecraft:netherrack")
    w.set(32, 25, 17, "minecraft:campfire[facing=south,lit=true]")
    for bx, bz in ((31, 16), (33, 16), (31, 18), (33, 18)):
        w.set(bx, 25, bz, "minecraft:deepslate_brick_wall")
        w.place_lantern(bx, 26, bz, hanging=False)
    for bx, bz in ((32, 16), (32, 18), (31, 17), (33, 17)):
        w.set(bx, 25, bz, "minecraft:iron_bars")

    # Grand Royal Standard Flagpole centered on Keep Roof (x=32, z=13, rising to y=36 with waving red & gold flag!)
    w.fill(32, 24, 13, 32, 25, 13, "minecraft:deepslate_bricks")
    w.fill(32, 26, 13, 32, 35, 13, "minecraft:iron_bars")
    w.set(32, 36, 13, "minecraft:gold_block")
    # Waving heraldic wool flag flying East (+x) at y=33..35
    w.fill(33, 33, 13, 36, 35, 13, "minecraft:red_wool")
    w.set(34, 34, 13, "minecraft:gold_block")
    w.set(35, 34, 13, "minecraft:yellow_wool")
    w.set(37, 34, 13, "minecraft:red_wool")
    w.set(37, 35, 13, "minecraft:yellow_wool")

    # Roof deck parapet lanterns & banners
    for lx, lz in ((22, 12), (42, 12), (22, 30), (42, 30)):
        w.set(lx, 24, lz, "minecraft:stone_brick_wall")
        w.place_lantern(lx, 25, lz, hanging=False)
    # Grand exterior banners on Keep North, East, West, and South upper facades
    for bx in (24, 32, 40):
        w.place_wall_banner(bx, 20, 10, "red" if bx == 32 else "yellow", "north")
    w.place_wall_banner(32, 20, 32, "red", "south")
    w.place_wall_banner(29, 20, 32, "yellow", "south")
    w.place_wall_banner(35, 20, 32, "yellow", "south")
    for bz in (18, 24):
        w.place_wall_banner(15, 20, bz, "red", "west")
        w.place_wall_banner(49, 20, bz, "red", "east")


# =============================================================================
# AUTOMATED VALIDATOR & 3D PLAYER WALKABILITY BFS
# =============================================================================

def validate_world(w: World):
    errors = []

    # 1. Zero water on outer boundary (x=0, x=W-1, z=0, z=D-1)
    for (x, y, z), b in w.grid.items():
        if b == "minecraft:water" and (x in (0, w.w - 1) or z in (0, w.d - 1)):
            errors.append(f"Water leaks on outer boundary at ({x},{y},{z})")

    # 2. Check support for torches, banners, lanterns, ladders, beds, doors, carpets, candles, chains
    doors = {}
    beds = {}
    for (x, y, z), b in w.grid.items():
        bid = base_id(b)
        if bid in ("minecraft:wall_torch", "minecraft:soul_wall_torch", "minecraft:ladder"):
            facing = b.split("facing=")[1].split(",")[0].split("]")[0]
            dx, dz = DIRS[facing]
            if not w.is_full_solid(x - dx, y, z - dz):
                errors.append(f"Floating {b} at ({x},{y},{z}): back ({x-dx},{y},{z-dz}) is {w.get(x-dx,y,z-dz)}")

        elif bid.endswith("_wall_banner"):
            facing = b.split("facing=")[1].split(",")[0].split("]")[0]
            dx, dz = DIRS[facing]
            if not w.is_full_solid(x - dx, y, z - dz):
                errors.append(f"Floating banner {b} at ({x},{y},{z})")
            if not w.is_air(x, y - 1, z):
                errors.append(f"Banner clipping below at ({x},{y},{z}): ({x},{y-1},{z}) is {w.get(x,y-1,z)}")

        elif bid in ("minecraft:lantern", "minecraft:soul_lantern"):
            if "hanging=true" in b:
                if not w.is_support_above(x, y + 1, z):
                    errors.append(f"Floating hanging lantern at ({x},{y},{z}): above is {w.get(x,y+1,z)}")
            else:
                if not w.is_support_below(x, y - 1, z):
                    errors.append(f"Floating standing lantern at ({x},{y},{z}): below is {w.get(x,y-1,z)}")

        elif bid in ("minecraft:torch", "minecraft:soul_torch", "minecraft:cake", "minecraft:flower_pot", "minecraft:enchanting_table", "minecraft:lectern", "minecraft:anvil") or bid.endswith("_carpet") or bid.endswith("_candle"):
            if not w.is_support_below(x, y - 1, z):
                errors.append(f"Floating {b} at ({x},{y},{z}): below is {w.get(x,y-1,z)}")

        elif bid == "minecraft:iron_chain":
            # Must be supported either from above or below (allowing hanging chains or drawbridge chains)
            if not (w.is_support_above(x, y + 1, z) or w.is_support_below(x, y - 1, z) or base_id(w.get(x, y + 1, z)) == "minecraft:iron_chain" or base_id(w.get(x, y - 1, z)) == "minecraft:iron_chain"):
                errors.append(f"Floating chain at ({x},{y},{z})")

        elif bid.endswith("_door"):
            doors[(x, y, z)] = b
            if "half=lower" in b:
                if not w.is_full_solid(x, y - 1, z):
                    errors.append(f"Door lower without solid floor at ({x},{y},{z})")
                up = w.get(x, y + 1, z)
                if base_id(up) != bid or "half=upper" not in up:
                    errors.append(f"Door lower missing matching upper at ({x},{y},{z}): {up}")

        elif bid.endswith("_bed"):
            beds[(x, y, z)] = b
            if not w.is_full_solid(x, y - 1, z):
                errors.append(f"Bed without solid floor at ({x},{y},{z})")

    # 3. Verify all Double Doors have outer hinges!
    for (x, y, z), b in doors.items():
        if "half=lower" not in b:
            continue
        facing = b.split("facing=")[1].split(",")[0].split("]")[0]
        hinge = b.split("hinge=")[1].split(",")[0].split("]")[0]
        lx, lz = DIRS[LEFT_OF[facing]]
        # Check neighbor on right side (-lx, -lz) to see if this is a double door pair
        nb = doors.get((x - lx, y, z - lz))
        if nb and "half=lower" in nb:
            nb_facing = nb.split("facing=")[1].split(",")[0].split("]")[0]
            nb_hinge = nb.split("hinge=")[1].split(",")[0].split("]")[0]
            if nb_facing != facing or hinge != "left" or nb_hinge != "right":
                errors.append(f"Backwards double door at ({x},{y},{z}) [{b}] and ({x-lx},{y},{z-lz}) [{nb}]")

    # 4. Verify all Beds have matching head & foot
    for (x, y, z), b in beds.items():
        if "part=head" in b:
            facing = b.split("facing=")[1].split(",")[0].split("]")[0]
            dx, dz = DIRS[facing]
            foot = beds.get((x - dx, y, z - dz), "")
            if "part=foot" not in foot or f"facing={facing}" not in foot:
                errors.append(f"Bed head at ({x},{y},{z}) missing matching foot at ({x-dx},{y},{z-dz})")

    # 5. Verify all Armor Stands stand on solid floor with 2 air blocks clear
    for x, y, z, cmd in w.entities:
        if not w.is_full_solid(x, y - 1, z):
            errors.append(f"Entity at ({x},{y},{z}) lacks solid floor: {w.get(x,y-1,z)}")
        if not w.is_air(x, y, z) or not w.is_air(x, y + 1, z):
            errors.append(f"Entity at ({x},{y},{z}) collides with block: {w.get(x,y,z)}, {w.get(x,y+1,z)}")

    # 5b. Check furniture orientation (faces into non-solid space) and door framing/clearance
    for (x, y, z), b in w.grid.items():
        bid = base_id(b)[10:]
        if bid in ("chest", "furnace", "smoker", "blast_furnace", "lectern", "chiseled_bookshelf", "grindstone"):
            facing = b.split("facing=")[1].split(",")[0].split("]")[0]
            dx, dz = DIRS[facing]
            if w.is_full_solid(x + dx, y, z + dz):
                errors.append(f"{bid} at ({x},{y},{z}) facing {facing} into solid {w.get(x+dx,y,z+dz)}")
        elif bid == "barrel":
            facing = b.split("facing=")[1].split(",")[0].split("]")[0]
            if facing in DIRS:
                dx, dz = DIRS[facing]
                if w.is_full_solid(x + dx, y, z + dz):
                    errors.append(f"barrel at ({x},{y},{z}) facing {facing} into solid {w.get(x+dx,y,z+dz)}")
        elif bid.endswith("_door") and "half=lower" in b:
            facing = b.split("facing=")[1].split(",")[0].split("]")[0]
            dx, dz = DIRS[facing]
            for sign, label in ((1, "front"), (-1, "back")):
                for dy in (0, 1):
                    if w.is_full_solid(x + sign * dx, y + dy, z + sign * dz):
                        errors.append(f"door at ({x},{y},{z}) blocked on {label} y+{dy}: {w.get(x+sign*dx,y+dy,z+sign*dz)}")
            if w.is_air(x, y + 2, z):
                errors.append(f"door at ({x},{y},{z}) missing lintel at y+2")
        if y > 0:
            has_nb = any(
                w.in_bounds(x + ox, y + oy, z + oz) and not w.is_air(x + ox, y + oy, z + oz)
                for ox, oy, oz in ((1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0), (0, 0, 1), (0, 0, -1))
            )
            if not has_nb:
                errors.append(f"Isolated floating block {b} at ({x},{y},{z})")

    # 6. 3D Player Walkability BFS from South Drawbridge Entrance (32, 2, 63)
    def is_passable_body(x, y, z):
        b = w.get(x, y, z)
        bid = base_id(b)[10:]
        if bid == "air":
            return True
        if bid.endswith("_door") or bid.endswith("_carpet") or "torch" in bid or "banner" in bid or "lever" in bid:
            return True
        return False

    def is_standable(x, y, z):
        """Player stands with feet at y (head at y+1), supported by block at y-1."""
        if not w.in_bounds(x, y, z) or not w.in_bounds(x, y + 1, z):
            return False
        below = w.get(x, y - 1, z)
        bbid = base_id(below)[10:]
        if bbid in ("air", "water"):
            return False
        # Can stand on full blocks, stairs, slabs, carpet-on-solid
        can_stand = w.is_full_solid(x, y - 1, z) or ("stairs" in bbid) or ("slab" in bbid)
        if not can_stand:
            return False
        # Allow standing on stairs themselves (feet inside stair block at y-1 means body at y, y+1)
        return is_passable_body(x, y, z) and is_passable_body(x, y + 1, z)

    start = (32, 2, 63)
    visited = {start}
    q = deque([start])
    while q:
        cx, cy, cz = q.popleft()
        for dx, dz in DIRS.values():
            nx, nz = cx + dx, cz + dz
            for dy in (0, 1, -1):
                ny = cy + dy
                if (nx, ny, nz) in visited:
                    continue
                if not is_standable(nx, ny, nz):
                    continue
                # If stepping up dy=+1, need headroom at (cx, cy+2, cz)
                if dy == 1 and not is_passable_body(cx, cy + 2, cz):
                    continue
                # If stepping down dy=-1, need headroom at (nx, cy+1, nz)
                if dy == -1 and not is_passable_body(nx, cy + 1, nz):
                    continue
                # Stepping up +1 requires either standing on/stepping onto a stair/slab (realistic walkability!)
                if dy == 1:
                    target_floor = w.get(nx, ny - 1, nz)
                    cur_floor = w.get(cx, cy - 1, cz)
                    # Players in MC can step up 0.5 (slab/stair) or jump 1.0; allow stairs/slabs for seamless walking
                    if not ("stairs" in target_floor or "slab" in target_floor or "stairs" in cur_floor or "slab" in cur_floor):
                        continue
                visited.add((nx, ny, nz))
                q.append((nx, ny, nz))

    # Check reachability of EVERY key room/landmark!
    targets = {
        "Drawbridge": (32, 3, 59),
        "Gatehouse Passage": (32, 3, 54),
        "Courtyard": (32, 3, 47),
        "Kitchen": (14, 3, 39),
        "Pantry": (14, 3, 47),
        "Guard Barracks": (48, 3, 38),
        "Armory": (48, 3, 47),
        "East Curtain Wall-Walk": (56, 13, 35),
        "South Curtain Wall-Walk": (20, 13, 54),
        "West Curtain Wall-Walk": (7, 13, 30),
        "North Curtain Wall-Walk": (32, 13, 7),
        "Gatehouse Winch Room": (32, 13, 55),
        "Gatehouse Roof": (32, 19, 55),
        "SW Tower Watch": (7, 19, 53),
        "SE Tower Watch": (57, 19, 53),
        "NW Tower Watch": (7, 19, 9),
        "NE Tower Watch": (57, 19, 9),
        "Dungeon Corridor": (32, 3, 21),
        "Warden Office": (40, 3, 28),
        "Great Hall": (32, 9, 25),
        "Throne Room": (32, 9, 18),
        "Royal Dais": (32, 11, 14),
        "Grand Library": (24, 17, 20),
        "East Gallery F2": (34, 17, 18),
        "Royal Bedchamber": (40, 17, 16),
        "War Council Room": (39, 17, 24),
        "Keep Roof Deck": (28, 24, 24),
    }

    unreachable = []
    for name, (tx, ty, tz) in targets.items():
        # Check exact point or within radius 1 horizontally at same y
        found = any((tx + ox, ty, tz + oz) in visited for ox in (-1, 0, 1) for oz in (-1, 0, 1))
        if not found:
            unreachable.append(f"{name} at ({tx},{ty},{tz})")

    return errors, unreachable, len(visited)


# =============================================================================
# 3D GREEDY BOX MESHER & MCFUNCTION EMITTER
# =============================================================================

def is_phase2_block(block: str) -> bool:
    bid = base_id(block)
    for pref in PHASE2_PREFIXES:
        if bid == pref or bid.startswith(pref):
            return True
    return False


def greedy_mesh_boxes(points_by_block: dict, max_vol: int = 16384):
    """
    Compresses {block_state: set((x,y,z))} into minimal axis-aligned fill boxes.
    Returns list of (x1, y1, z1, x2, y2, z2, block_state).
    """
    boxes = []
    for block, pts in sorted(points_by_block.items()):
        remaining = set(pts)
        # Sort for deterministic maximal box growth
        ordered = sorted(pts, key=lambda p: (p[1], p[2], p[0]))
        for p in ordered:
            if p not in remaining:
                continue
            x0, y0, z0 = p
            # Expand +x
            x1 = x0
            while (x1 + 1, y0, z0) in remaining:
                x1 += 1
            # Expand +z
            z1 = z0
            while True:
                nz = z1 + 1
                if all((x, y0, nz) in remaining for x in range(x0, x1 + 1)):
                    if (x1 - x0 + 1) * (nz - z0 + 1) <= max_vol:
                        z1 = nz
                        continue
                break
            # Expand +y
            y1 = y0
            while True:
                ny = y1 + 1
                vol = (x1 - x0 + 1) * (z1 - z0 + 1) * (ny - y0 + 1)
                if vol <= max_vol and all((x, ny, z) in remaining for z in range(z0, z1 + 1) for x in range(x0, x1 + 1)):
                    y1 = ny
                else:
                    break
            for y in range(y0, y1 + 1):
                for z in range(z0, z1 + 1):
                    for x in range(x0, x1 + 1):
                        remaining.remove((x, y, z))
            boxes.append((x0, y0, z0, x1, y1, z1, block))
    return boxes


def emit_mcfunction(w: World, out_path: str):
    lines = []
    lines.append("# Castle Valenstone - Minecraft Java 26.4")
    lines.append(f"# Dimensions: {w.w}x{w.h}x{w.d} (x=0..{w.w-1}, y=0..{w.h-1}, z=0..{w.d-1})")

    # Phase 0: Clear bounding volume in chunks <= 32768 blocks (each y-band of 7 layers = 65*65*7 = 29575 blocks)
    for y0 in range(0, w.h, 7):
        y1 = min(w.h - 1, y0 + 6)
        lines.append(f"fill ~0 ~{y0} ~0 ~{w.w-1} ~{y1} ~{w.d-1} minecraft:air")

    # Separate Phase 1 (solid/structural) and Phase 2 (attached/doors/beds/details)
    phase1 = {}
    phase2_doors_beds = []
    phase2_chains = []
    phase2_other = {}

    for (x, y, z), b in w.grid.items():
        bid = base_id(b)
        if not is_phase2_block(b):
            phase1.setdefault(b, set()).add((x, y, z))
        else:
            if bid.endswith("_door") or bid.endswith("_bed"):
                phase2_doors_beds.append((x, y, z, b))
            elif bid == "minecraft:iron_chain":
                phase2_chains.append((x, y, z, b))
            else:
                phase2_other.setdefault(b, set()).add((x, y, z))

    # Emit Phase 1 (greedy 3D boxes)
    p1_boxes = greedy_mesh_boxes(phase1)
    for x1, y1, z1, x2, y2, z2, b in p1_boxes:
        if x1 == x2 and y1 == y2 and z1 == z2:
            lines.append(f"setblock ~{x1} ~{y1} ~{z1} {b}")
        else:
            lines.append(f"fill ~{x1} ~{y1} ~{z1} ~{x2} ~{y2} ~{z2} {b}")

    # Emit Chains top-down so hanging lanterns below chains always have support
    for x, y, z, b in sorted(phase2_chains, key=lambda t: (-t[1], t[2], t[0])):
        lines.append(f"setblock ~{x} ~{y} ~{z} {b}")

    # Emit Phase 2 structural/non-door/bed blocks (fences/walls/bars/panes/lanterns/torches/banners/carpets)
    # Place fences/walls/bars/trapdoors/chests BEFORE lanterns/torches/banners/carpets so lantern-on-fence works!
    p2_support = {}
    p2_decor = {}
    for b, pts in phase2_other.items():
        bid = base_id(b)
        if any(k in bid for k in ("fence", "wall", "iron_bars", "glass_pane", "trapdoor", "chest", "cauldron", "anvil", "grindstone", "lectern", "enchanting_table", "campfire")):
            p2_support[b] = pts
        else:
            p2_decor[b] = pts

    for group in (p2_support, p2_decor):
        for x1, y1, z1, x2, y2, z2, b in greedy_mesh_boxes(group):
            if x1 == x2 and y1 == y2 and z1 == z2:
                lines.append(f"setblock ~{x1} ~{y1} ~{z1} {b}")
            else:
                lines.append(f"fill ~{x1} ~{y1} ~{z1} ~{x2} ~{y2} ~{z2} {b}")

    # Emit Doors (lower then upper) and Beds (head then foot)
    # Sort doors so lower comes immediately before upper at same (x,z)
    doors_only = [t for t in phase2_doors_beds if base_id(t[3]).endswith("_door")]
    beds_only = [t for t in phase2_doors_beds if base_id(t[3]).endswith("_bed")]
    for x, y, z, b in sorted(doors_only, key=lambda t: (t[0], t[2], t[1])):
        lines.append(f"setblock ~{x} ~{y} ~{z} {b}")
    for x, y, z, b in sorted(beds_only, key=lambda t: (t[1], t[2], t[0], 0 if "part=head" in t[3] else 1)):
        lines.append(f"setblock ~{x} ~{y} ~{z} {b}")

    # Phase 3: Summon Entities (Armor Stands)
    for _, _, _, cmd in w.entities:
        lines.append(cmd)

    with open(out_path, "w", encoding="utf-8") as f:
        f.write("\n".join(lines) + "\n")
    return len(lines), len(w.grid)


def print_ascii_slice(w: World, y: int, title: str):
    print(f"\n=== {title} (y={y}) ===")
    for z in range(0, w.d, 1):
        row = []
        for x in range(0, w.w, 1):
            b = base_id(w.get(x, y, z))[10:]
            if b == "air":
                ch = "."
            elif b == "water":
                ch = "~"
            elif "door" in b:
                ch = "D"
            elif "stairs" in b:
                ch = "/"
            elif "bed" in b:
                ch = "B"
            elif "bookshelf" in b:
                ch = "K"
            elif "iron_bars" in b:
                ch = "|"
            elif "lantern" in b or "torch" in b or "candle" in b:
                ch = "*"
            elif "banner" in b:
                ch = "P"
            elif "carpet" in b:
                ch = "_"
            elif "chest" in b or "barrel" in b:
                ch = "C"
            elif "glass" in b:
                ch = "G"
            elif "fence" in b or "wall" in b:
                ch = "+"
            elif "planks" in b or "log" in b:
                ch = "W"
            else:
                ch = "#"
            row.append(ch)
        print(f"{z:02d} " + "".join(row))


def main():
    w = World()
    build_ground_and_moat(w)
    build_curtain_walls(w)
    build_corner_tower(w, 7, 55, "SW")
    build_corner_tower(w, 57, 55, "SE")
    build_corner_tower(w, 7, 7, "NW")
    build_corner_tower(w, 57, 7, "NE")
    build_gatehouse(w)
    build_west_wing_kitchen_pantry(w)
    build_east_wing_barracks_armory(w)
    build_courtyard_features(w)
    build_keep(w)

    # Auto-connect all walls, fences, iron_bars, glass_panes
    w.auto_connect_blocks()

    # Validate structure & 3D walkability
    errors, unreachable, visited_count = validate_world(w)
    print(f"Total non-air blocks: {len(w.grid)}, Entities: {len(w.entities)}")
    print(f"Walkable BFS cells reached from Drawbridge: {visited_count}")
    if errors:
        print(f"VALIDATION ERRORS ({len(errors)}):")
        for e in errors[:40]:
            print("  -", e)
    else:
        print("VALIDATION ERRORS: 0 (ALL CHECKS PASSED!)")

    if unreachable:
        print(f"UNREACHABLE TARGETS ({len(unreachable)}):")
        for u in unreachable:
            print("  -", u)
    else:
        print("REACHABILITY: ALL 27 ROOMS & LANDMARKS REACHABLE!")

    out_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "result.mcfunction")
    n_cmds, n_blocks = emit_mcfunction(w, out_path)
    print(f"Wrote {n_cmds} commands ({n_blocks} blocks) to {out_path}")


if __name__ == "__main__":
    main()
