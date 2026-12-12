import hashlib
import math
import os
from collections import Counter
import mcschematic

DIR_DELTA = {
    "north": (0, -1),
    "south": (0, 1),
    "east": (1, 0),
    "west": (-1, 0),
}
OPP_DIR = {
    "north": "south",
    "south": "north",
    "east": "west",
    "west": "east",
}
LEFT_DIR = {
    "north": "west",
    "south": "east",
    "east": "north",
    "west": "south",
}
RIGHT_DIR = {
    "north": "east",
    "south": "west",
    "east": "south",
    "west": "north",
}

NON_SOLID_PREFIXES = (
    "minecraft:air",
    "minecraft:water",
    "minecraft:lava",
    "minecraft:torch",
    "minecraft:wall_torch",
    "minecraft:soul_torch",
    "minecraft:soul_wall_torch",
    "minecraft:lantern",
    "minecraft:soul_lantern",
    "minecraft:chain",
    "minecraft:iron_bars",
    "minecraft:ladder",
    "minecraft:lever",
    "minecraft:tripwire_hook",
    "minecraft:flower_pot",
    "minecraft:potted_",
    "minecraft:candle",
    "minecraft:white_candle",
    "minecraft:red_candle",
    "minecraft:yellow_candle",
    "minecraft:cake",
    "minecraft:campfire",
    "minecraft:soul_campfire",
    "minecraft:fire",
    "minecraft:cobweb",
    "minecraft:rail",
    "minecraft:stone_button",
    "minecraft:oak_button",
    "minecraft:spruce_button",
    "minecraft:dark_oak_button",
    "minecraft:polished_blackstone_button",
    "minecraft:oak_pressure_plate",
    "minecraft:heavy_weighted_pressure_plate",
    "minecraft:light_weighted_pressure_plate",
    "minecraft:red_carpet",
    "minecraft:yellow_carpet",
    "minecraft:blue_carpet",
    "minecraft:green_carpet",
    "minecraft:gray_carpet",
    "minecraft:brown_carpet",
    "minecraft:white_carpet",
    "minecraft:black_carpet",
    "minecraft:tall_grass",
    "minecraft:short_grass",
    "minecraft:poppy",
    "minecraft:dandelion",
    "minecraft:fern",
    "minecraft:vine",
)


def base_id(block_str: str) -> str:
    idx = block_str.find("[")
    return block_str if idx == -1 else block_str[:idx]


def parse_props(block_str: str) -> dict:
    idx = block_str.find("[")
    if idx == -1 or not block_str.endswith("]"):
        return {}
    inner = block_str[idx + 1 : -1]
    if not inner:
        return {}
    out = {}
    for part in inner.split(","):
        k, v = part.split("=", 1)
        out[k] = v
    return out


def format_block(bid: str, props: dict) -> str:
    if not props:
        return bid
    items = ",".join(f"{k}={props[k]}" for k in sorted(props.keys()))
    return f"{bid}[{items}]"


def is_air(block_str: str | None) -> bool:
    return block_str is None or base_id(block_str) == "minecraft:air"


def is_full_solid(block_str: str | None) -> bool:
    if is_air(block_str):
        return False
    bid = base_id(block_str)
    for p in NON_SOLID_PREFIXES:
        if bid.startswith(p):
            return False
    if any(
        bid.endswith(suf)
        for suf in (
            "_door",
            "_trapdoor",
            "_fence",
            "_fence_gate",
            "_wall",
            "_glass_pane",
            "_banner",
            "_wall_banner",
            "_sign",
            "_wall_sign",
            "_bed",
            "_carpet",
            "_button",
            "_pressure_plate",
            "_stairs",
            "_slab",
            "_rail",
            "anvil",
            "grindstone",
            "lectern",
            "brewing_stand",
            "enchanting_table",
            "cauldron",
            "chest",
            "bell",
            "lightning_rod",
            "stonecutter",
        )
    ):
        return False
    return True


def is_connectable_solid(block_str: str | None) -> bool:
    if is_air(block_str):
        return False
    if is_full_solid(block_str):
        return True
    bid = base_id(block_str)
    if bid.endswith("_stairs") or bid.endswith("_slab"):
        props = parse_props(block_str)
        if bid.endswith("_slab") and props.get("type") == "double":
            return True
    return False


def hash_float(x: int, y: int, z: int, seed: int = 0) -> float:
    h = ((x * 73856093) ^ (y * 19349663) ^ (z * 83492791) ^ (seed * 2654435761)) & 0xFFFFFFFF
    h = ((h >> 16) ^ h) * 0x45D9F3B & 0xFFFFFFFF
    h = ((h >> 16) ^ h) * 0x45D9F3B & 0xFFFFFFFF
    h = (h >> 16) ^ h
    return (h & 0xFFFFFF) / float(0x1000000)


class CastleBuilder:
    def __init__(self):
        self.blocks: dict[tuple[int, int, int], str] = {}
        self.entities: list[str] = []
        self.walkable_stairs: list[tuple[int, int, int]] = []
        self.double_doors: list[tuple[int, int, int, int, int, str]] = []

    def get(self, x: int, y: int, z: int) -> str:
        return self.blocks.get((x, y, z), "minecraft:air")

    def set(self, x: int, y: int, z: int, block: str):
        if block == "minecraft:air":
            self.blocks.pop((x, y, z), None)
        else:
            self.blocks[(int(x), int(y), int(z))] = block

    def set_if_air(self, x: int, y: int, z: int, block: str):
        if is_air(self.get(x, y, z)):
            self.set(x, y, z, block)

    def fill(self, x1: int, y1: int, z1: int, x2: int, y2: int, z2: int, block: str):
        xa, xb = min(x1, x2), max(x1, x2)
        ya, yb = min(y1, y2), max(y1, y2)
        za, zb = min(z1, z2), max(z1, z2)
        for x in range(xa, xb + 1):
            for y in range(ya, yb + 1):
                for z in range(za, zb + 1):
                    self.set(x, y, z, block)

    def clear(self, x1: int, y1: int, z1: int, x2: int, y2: int, z2: int):
        self.fill(x1, y1, z1, x2, y2, z2, "minecraft:air")

    def stone_wall_block(self, x: int, y: int, z: int, base_y: int = 1, palette: str = "castle") -> str:
        r = hash_float(x, y, z, 11)
        if palette == "castle":
            if y <= base_y + 1:
                if r < 0.35:
                    return "minecraft:cobblestone"
                if r < 0.55:
                    return "minecraft:mossy_cobblestone"
                if r < 0.78:
                    return "minecraft:mossy_stone_bricks"
                return "minecraft:stone_bricks"
            if y <= base_y + 3:
                if r < 0.14:
                    return "minecraft:mossy_stone_bricks"
                if r < 0.28:
                    return "minecraft:cracked_stone_bricks"
                if r < 0.42:
                    return "minecraft:andesite"
                return "minecraft:stone_bricks"
            if r < 0.14:
                return "minecraft:cracked_stone_bricks"
            if r < 0.22:
                return "minecraft:andesite"
            if r < 0.27:
                return "minecraft:cobblestone"
            return "minecraft:stone_bricks"
        elif palette == "keep":
            if y <= base_y + 1:
                if r < 0.30:
                    return "minecraft:deepslate_bricks"
                if r < 0.55:
                    return "minecraft:tuff_bricks"
                if r < 0.75:
                    return "minecraft:stone_bricks"
                return "minecraft:cracked_stone_bricks"
            if r < 0.12:
                return "minecraft:cracked_stone_bricks"
            if r < 0.22:
                return "minecraft:tuff_bricks"
            if r < 0.30:
                return "minecraft:polished_andesite"
            return "minecraft:stone_bricks"
        elif palette == "dungeon":
            if r < 0.28:
                return "minecraft:cracked_deepslate_bricks"
            if r < 0.56:
                return "minecraft:deepslate_bricks"
            if r < 0.78:
                return "minecraft:cobbled_deepslate"
            return "minecraft:mossy_stone_bricks"
        elif palette == "courtyard":
            if r < 0.38:
                return "minecraft:cobblestone"
            if r < 0.58:
                return "minecraft:andesite"
            if r < 0.74:
                return "minecraft:gravel"
            if r < 0.88:
                return "minecraft:stone"
            return "minecraft:mossy_cobblestone"
        elif palette == "road":
            if r < 0.55:
                return "minecraft:stone_bricks"
            if r < 0.75:
                return "minecraft:polished_andesite"
            if r < 0.90:
                return "minecraft:cracked_stone_bricks"
            return "minecraft:cobblestone"
        elif palette == "roof":
            if r < 0.65:
                return "minecraft:deepslate_tiles"
            if r < 0.85:
                return "minecraft:cracked_deepslate_tiles"
            return "minecraft:deepslate_bricks"
        return "minecraft:stone_bricks"

    def fill_textured(self, x1: int, y1: int, z1: int, x2: int, y2: int, z2: int, palette: str = "castle", base_y: int = 1):
        xa, xb = min(x1, x2), max(x1, x2)
        ya, yb = min(y1, y2), max(y1, y2)
        za, zb = min(z1, z2), max(z1, z2)
        for x in range(xa, xb + 1):
            for y in range(ya, yb + 1):
                for z in range(za, zb + 1):
                    self.set(x, y, z, self.stone_wall_block(x, y, z, base_y=base_y, palette=palette))

    def hollow_box(
        self,
        x1: int,
        y1: int,
        z1: int,
        x2: int,
        y2: int,
        z2: int,
        palette: str = "castle",
        base_y: int = 1,
        thickness: int = 1,
    ):
        xa, xb = min(x1, x2), max(x1, x2)
        ya, yb = min(y1, y2), max(y1, y2)
        za, zb = min(z1, z2), max(z1, z2)
        for x in range(xa, xb + 1):
            for y in range(ya, yb + 1):
                for z in range(za, zb + 1):
                    if (
                        x < xa + thickness
                        or x > xb - thickness
                        or z < za + thickness
                        or z > zb - thickness
                    ):
                        self.set(x, y, z, self.stone_wall_block(x, y, z, base_y=base_y, palette=palette))

    def door(self, x: int, y: int, z: int, facing: str, hinge: str = "left", mat: str = "dark_oak", open_state: str = "false"):
        # Clear door opening
        self.set(x, y, z, f"minecraft:{mat}_door[facing={facing},half=lower,hinge={hinge},open={open_state}]")
        self.set(x, y + 1, z, f"minecraft:{mat}_door[facing={facing},half=upper,hinge={hinge},open={open_state}]")

    def double_door_ew_wall(self, x_west: int, y: int, z: int, facing: str = "north", mat: str = "dark_oak"):
        """
        Double door placed in an East-West wall (occupying x_west and x_west+1 at z).
        facing must be 'north' or 'south'. Automatically puts hinges on outer walls!
        """
        assert facing in ("north", "south")
        if facing == "north":
            # Looking north (-Z): west is LEFT, east is RIGHT
            self.door(x_west, y, z, "north", hinge="left", mat=mat)
            self.door(x_west + 1, y, z, "north", hinge="right", mat=mat)
        else:
            # Looking south (+Z): east is LEFT, west is RIGHT
            self.door(x_west, y, z, "south", hinge="right", mat=mat)
            self.door(x_west + 1, y, z, "south", hinge="left", mat=mat)
        self.double_doors.append((x_west, y, z, x_west + 1, z, facing))

    def double_door_ns_wall(self, x: int, y: int, z_north: int, facing: str = "east", mat: str = "dark_oak"):
        """
        Double door placed in a North-South wall (occupying z_north and z_north+1 at x).
        facing must be 'east' or 'west'. Automatically puts hinges on outer walls!
        """
        assert facing in ("east", "west")
        if facing == "east":
            # Looking east (+X): north is LEFT, south is RIGHT
            self.door(x, y, z_north, "east", hinge="left", mat=mat)
            self.door(x, y, z_north + 1, "east", hinge="right", mat=mat)
        else:
            # Looking west (-X): south is LEFT, north is RIGHT
            self.door(x, y, z_north, "west", hinge="right", mat=mat)
            self.door(x, y, z_north + 1, "west", hinge="left", mat=mat)
        self.double_doors.append((x, y, z_north, x, z_north + 1, facing))

    def bed(self, x_head: int, y: int, z_head: int, head_against: str, color: str = "red"):
        """
        Place a bed whose head is against wall direction `head_against`
        (e.g., head_against='north' means head is at (x_head, z_head) and foot is at z_head+1,
        and block facing='north').
        """
        dx, dz = DIR_DELTA[OPP_DIR[head_against]]
        x_foot, z_foot = x_head + dx, z_head + dz
        self.set(x_head, y, z_head, f"minecraft:{color}_bed[facing={head_against},part=head,occupied=false]")
        self.set(x_foot, y, z_foot, f"minecraft:{color}_bed[facing={head_against},part=foot,occupied=false]")

    def chair(self, x: int, y: int, z: int, look_dir: str, mat: str = "dark_oak"):
        """
        Place a stair chair so a seated player looks toward `look_dir`
        (backrest is on the opposite side).
        """
        stair_facing = OPP_DIR[look_dir]
        self.set(x, y, z, f"minecraft:{mat}_stairs[facing={stair_facing},half=bottom,shape=straight]")

    def bench(self, x1: int, z1: int, x2: int, z2: int, y: int, look_dir: str, mat: str = "spruce"):
        xa, xb = min(x1, x2), max(x1, x2)
        za, zb = min(z1, z2), max(z1, z2)
        for x in range(xa, xb + 1):
            for z in range(za, zb + 1):
                self.chair(x, y, z, look_dir, mat=mat)

    def lantern(self, x: int, y: int, z: int, hanging: bool = False, soul: bool = False):
        bid = "minecraft:soul_lantern" if soul else "minecraft:lantern"
        h = "true" if hanging else "false"
        self.set(x, y, z, f"{bid}[hanging={h},waterlogged=false]")

    def hanging_chain_lantern(self, x: int, y_ceiling: int, y_lantern: int, soul: bool = False):
        for y in range(y_lantern + 1, y_ceiling):
            self.set(x, y, z_placeholder := 0, "minecraft:air")  # unused

    def chain_lantern(self, x: int, z: int, y_ceiling_block: int, y_lantern: int, soul: bool = False):
        for y in range(y_lantern + 1, y_ceiling_block):
            self.set(x, y, z, "minecraft:chain[axis=y,waterlogged=false]")
        self.lantern(x, y_lantern, z, hanging=True, soul=soul)

    def wall_torch(self, x: int, y: int, z: int, facing: str, soul: bool = False):
        bid = "minecraft:soul_wall_torch" if soul else "minecraft:wall_torch"
        self.set(x, y, z, f"{bid}[facing={facing}]")

    def wall_banner(self, x: int, y: int, z: int, facing: str, color: str = "red"):
        self.set(x, y, z, f"minecraft:{color}_wall_banner[facing={facing}]")

    def standing_banner(self, x: int, y: int, z: int, rotation: int = 0, color: str = "red"):
        self.set(x, y, z, f"minecraft:{color}_banner[rotation={rotation % 16}]")

    def arch_ew(self, x1: int, x2: int, y_floor: int, y_top: int, z: int, mat: str = "stone_brick"):
        """Carve an arched opening through an E-W wall at z, from x1..x2, walkable y_floor+1..y_top."""
        xa, xb = min(x1, x2), max(x1, x2)
        self.clear(xa, y_floor + 1, z, xb, y_top, z)
        if xb - xa >= 2:
            self.set(xa, y_top, z, f"minecraft:{mat}_stairs[facing=west,half=top,shape=straight]")
            self.set(xb, y_top, z, f"minecraft:{mat}_stairs[facing=east,half=top,shape=straight]")
        if xb - xa >= 4 and y_top - y_floor >= 4:
            self.set(xa, y_top - 1, z, f"minecraft:{mat}_stairs[facing=west,half=top,shape=straight]")
            self.set(xb, y_top - 1, z, f"minecraft:{mat}_stairs[facing=east,half=top,shape=straight]")
            self.set(xa, y_top, z, f"minecraft:{mat}s" if mat != "stone_brick" else "minecraft:stone_bricks")
            self.set(xb, y_top, z, f"minecraft:{mat}s" if mat != "stone_brick" else "minecraft:stone_bricks")
            self.set(xa + 1, y_top, z, f"minecraft:{mat}_stairs[facing=west,half=top,shape=straight]")
            self.set(xb - 1, y_top, z, f"minecraft:{mat}_stairs[facing=east,half=top,shape=straight]")

    def arch_ns(self, x: int, y_floor: int, y_top: int, z1: int, z2: int, mat: str = "stone_brick"):
        """Carve an arched opening through a N-S wall at x, from z1..z2, walkable y_floor+1..y_top."""
        za, zb = min(z1, z2), max(z1, z2)
        self.clear(x, y_floor + 1, za, x, y_top, zb)
        if zb - za >= 2:
            self.set(x, y_top, za, f"minecraft:{mat}_stairs[facing=north,half=top,shape=straight]")
            self.set(x, y_top, zb, f"minecraft:{mat}_stairs[facing=south,half=top,shape=straight]")
        if zb - za >= 4 and y_top - y_floor >= 4:
            self.set(x, y_top - 1, za, f"minecraft:{mat}_stairs[facing=north,half=top,shape=straight]")
            self.set(x, y_top - 1, zb, f"minecraft:{mat}_stairs[facing=south,half=top,shape=straight]")
            self.set(x, y_top, za, "minecraft:stone_bricks")
            self.set(x, y_top, zb, "minecraft:stone_bricks")
            self.set(x, y_top, za + 1, f"minecraft:{mat}_stairs[facing=north,half=top,shape=straight]")
            self.set(x, y_top, zb - 1, f"minecraft:{mat}_stairs[facing=south,half=top,shape=straight]")

    def straight_stair(
        self,
        x0: int,
        y0: int,
        z0: int,
        direction: str,
        steps: int,
        width: int = 2,
        mat: str = "stone_brick",
        solid_under: bool = True,
        headroom: int = 4,
    ):
        """
        Build a walkable straight staircase starting at (x0, y0+1, z0) ascending `steps` blocks
        in `direction`. Width expands in RIGHT_DIR[direction].
        """
        dx, dz = DIR_DELTA[direction]
        wx, wz = DIR_DELTA[RIGHT_DIR[direction]]
        for i in range(steps):
            y = y0 + 1 + i
            for w in range(width):
                x = x0 + dx * i + wx * w
                z = z0 + dz * i + wz * w
                self.set(x, y, z, f"minecraft:{mat}_stairs[facing={direction},half=bottom,shape=straight]")
                self.walkable_stairs.append((x, y, z))
                # Clear headroom above stair
                for hy in range(1, headroom + 1):
                    self.set(x, y + hy, z, "minecraft:air")
                if solid_under:
                    for sy in range(y0, y):
                        self.set(x, sy, z, self.stone_wall_block(x, sy, z, base_y=y0, palette="castle"))

    def add_armor_stand(
        self,
        x: float,
        y: float,
        z: float,
        yaw: float,
        helmet: str = "iron_helmet",
        chest: str = "iron_chestplate",
        legs: str = "iron_leggings",
        boots: str = "iron_boots",
        mainhand: str = "iron_sword",
    ):
        # Compatible with modern Java 1.21+ / 26.4 armor_stand NBT (equipment component / ArmorItems)
        # Keep summon simple and standard so it always works cleanly
        cmd = (
            f"summon minecraft:armor_stand ~{x:.1f} ~{y:.1f} ~{z:.1f} "
            f"{{Rotation:[{yaw:.1f}f,0.0f],ShowArms:1b,NoBasePlate:0b,"
            f"ArmorItems:[{{id:\"minecraft:{boots}\",count:1}},"
            f"{{id:\"minecraft:{legs}\",count:1}},"
            f"{{id:\"minecraft:{chest}\",count:1}},"
            f"{{id:\"minecraft:{helmet}\",count:1}}],"
            f"HandItems:[{{id:\"minecraft:{mainhand}\",count:1}},{{}}]}}"
        )
        self.entities.append(cmd)

    def auto_connect(self):
        """
        Post-process all connectable blocks (iron_bars, glass_pane, fences, walls, corner stairs)
        so they render cleanly in schematic viewers & Minecraft without needing block updates.
        """
        coords = list(self.blocks.keys())
        updates: dict[tuple[int, int, int], str] = {}

        for x, y, z in coords:
            b = self.blocks[(x, y, z)]
            bid = base_id(b)
            props = parse_props(b)

            # 1. Iron bars & Glass panes
            if bid == "minecraft:iron_bars" or bid.endswith("_glass_pane") or bid == "minecraft:glass_pane":
                for d, (dx, dz) in DIR_DELTA.items():
                    nb = self.get(x + dx, y, z + dz)
                    nbid = base_id(nb)
                    conn = (
                        is_connectable_solid(nb)
                        or nbid == "minecraft:iron_bars"
                        or nbid.endswith("_glass_pane")
                        or nbid == "minecraft:glass_pane"
                        or nbid.endswith("_wall")
                    )
                    props[d] = "true" if conn else "false"
                props.setdefault("waterlogged", "false")
                updates[(x, y, z)] = format_block(bid, props)

            # 2. Fences
            elif bid.endswith("_fence"):
                for d, (dx, dz) in DIR_DELTA.items():
                    nb = self.get(x + dx, y, z + dz)
                    nbid = base_id(nb)
                    conn = is_connectable_solid(nb) or nbid.endswith("_fence") or nbid.endswith("_fence_gate")
                    props[d] = "true" if conn else "false"
                props.setdefault("waterlogged", "false")
                updates[(x, y, z)] = format_block(bid, props)

            # 3. Walls (stone_brick_wall, cobbled_deepslate_wall, etc.)
            elif bid.endswith("_wall"):
                above = self.get(x, y + 1, z)
                above_solid = not is_air(above)
                conn_dirs = []
                for d, (dx, dz) in DIR_DELTA.items():
                    nb = self.get(x + dx, y, z + dz)
                    nbid = base_id(nb)
                    conn = (
                        is_connectable_solid(nb)
                        or nbid.endswith("_wall")
                        or nbid == "minecraft:iron_bars"
                        or nbid.endswith("_glass_pane")
                        or nbid.endswith("_fence_gate")
                    )
                    if conn:
                        conn_dirs.append(d)
                        above_nb = self.get(x + dx, y + 1, z + dz)
                        tall = above_solid and (not is_air(above_nb))
                        props[d] = "tall" if tall else "low"
                    else:
                        props[d] = "none"
                straight_ns = set(conn_dirs) == {"north", "south"}
                straight_ew = set(conn_dirs) == {"east", "west"}
                if (straight_ns or straight_ew) and not above_solid:
                    props["up"] = "false"
                else:
                    props["up"] = "true"
                props.setdefault("waterlogged", "false")
                updates[(x, y, z)] = format_block(bid, props)

        self.blocks.update(updates)

    def validate(self) -> list[str]:
        issues = []
        if not self.blocks:
            return ["Schematic is empty!"]

        # 1. Bounds check
        min_x = min(k[0] for k in self.blocks)
        min_y = min(k[1] for k in self.blocks)
        min_z = min(k[2] for k in self.blocks)
        if min_x < 0 or min_y < 0 or min_z < 0:
            issues.append(f"Negative coordinates found: min=({min_x}, {min_y}, {min_z})")

        # 2. Support checks for lanterns, torches, banners, doors, beds
        for (x, y, z), b in self.blocks.items():
            bid = base_id(b)
            props = parse_props(b)

            if bid in ("minecraft:lantern", "minecraft:soul_lantern"):
                if props.get("hanging") == "true":
                    above = self.get(x, y + 1, z)
                    if is_air(above):
                        issues.append(f"Floating hanging lantern at ({x},{y},{z})")
                else:
                    below = self.get(x, y - 1, z)
                    if is_air(below):
                        issues.append(f"Floating standing lantern at ({x},{y},{z})")

            elif bid in ("minecraft:wall_torch", "minecraft:soul_wall_torch") or bid.endswith("_wall_banner"):
                f = props.get("facing")
                if f in DIR_DELTA:
                    dx, dz = DIR_DELTA[OPP_DIR[f]]
                    sup = self.get(x + dx, y, z + dz)
                    if is_air(sup):
                        issues.append(f"Floating {bid} at ({x},{y},{z}) facing={f} (no support at {x+dx},{y},{z+dz})")

            elif bid in ("minecraft:torch", "minecraft:soul_torch") or bid.endswith("_banner"):
                if is_air(self.get(x, y - 1, z)):
                    issues.append(f"Floating standing {bid} at ({x},{y},{z})")

            elif bid.endswith("_door"):
                half = props.get("half")
                if half == "lower":
                    upper = self.get(x, y + 1, z)
                    if base_id(upper) != bid or parse_props(upper).get("half") != "upper":
                        issues.append(f"Incomplete door (missing upper) at ({x},{y},{z})")
                    if is_air(self.get(x, y - 1, z)):
                        issues.append(f"Door without floor at ({x},{y},{z})")
                    f = props.get("facing")
                    if f in DIR_DELTA:
                        dx, dz = DIR_DELTA[f]
                        for sign in (1, -1):
                            for dy in (0, 1):
                                nb = self.get(x + sign * dx, y + dy, z + sign * dz)
                                nbid = base_id(nb)
                                if not is_air(nb) and not nbid.endswith("_carpet") and not nbid.endswith("_pressure_plate") and not nbid.endswith("_torch") and not nbid.endswith("_wall_banner") and not nbid.endswith("_stairs") and nbid != "minecraft:lever":
                                    issues.append(f"Blocked doorway at ({x},{y},{z}) facing={f}: ({x+sign*dx},{y+dy},{z+sign*dz}) has {nb}")
                elif half == "upper":
                    lower = self.get(x, y - 1, z)
                    if base_id(lower) != bid or parse_props(lower).get("half") != "lower":
                        issues.append(f"Orphan upper door at ({x},{y},{z})")

            elif bid == "minecraft:chain":
                above = self.get(x, y + 1, z)
                below = self.get(x, y - 1, z)
                if is_air(above) and is_air(below):
                    issues.append(f"Floating chain at ({x},{y},{z})")

        # 3. Walkable stair headroom check
        for x, y, z in self.walkable_stairs:
            for dy in (1, 2, 3):
                nb = self.get(x, y + dy, z)
                nbid = base_id(nb)
                if not is_air(nb) and nbid not in ("minecraft:wall_torch", "minecraft:torch", "minecraft:lantern", "minecraft:soul_lantern"):
                    # Allow open slabs/stairs at dy==3 only if bottom? No, strict check for dy in (1,2)
                    if dy <= 2:
                        issues.append(f"Low stair headroom at ({x},{y},{z}) blocked at y+{dy} by {nb}")

        return issues

    def render_slice_ascii(self, y: int, x1: int = 0, x2: int = 68, z1: int = 0, z2: int = 68) -> str:
        lines = [f"=== Y={y} SLICE (X:{x1}..{x2}, Z:{z1}..{z2}) ==="]
        for z in range(z1, z2 + 1):
            row = []
            for x in range(x1, x2 + 1):
                b = self.get(x, y, z)
                bid = base_id(b)
                if bid == "minecraft:air":
                    c = "."
                elif bid.endswith("_door"):
                    c = "D"
                elif bid.endswith("_stairs"):
                    c = "/"
                elif bid.endswith("_bed"):
                    c = "B"
                elif bid in ("minecraft:chest", "minecraft:barrel"):
                    c = "C"
                elif bid in ("minecraft:bookshelf", "minecraft:chiseled_bookshelf"):
                    c = "K"
                elif bid in ("minecraft:lantern", "minecraft:soul_lantern", "minecraft:wall_torch", "minecraft:torch"):
                    c = "*"
                elif bid == "minecraft:iron_bars":
                    c = "|"
                elif "glass" in bid:
                    c = "G"
                elif "carpet" in bid or "wool" in bid:
                    c = ":"
                elif "banner" in bid:
                    c = "F"
                elif bid in ("minecraft:anvil", "minecraft:blast_furnace", "minecraft:smoker", "minecraft:furnace", "minecraft:smithing_table", "minecraft:grindstone", "minecraft:cauldron", "minecraft:water_cauldron"):
                    c = "A"
                elif "plank" in bid or "log" in bid or "slab" in bid or "trapdoor" in bid or "fence" in bid:
                    c = "="
                elif "water" in bid:
                    c = "~"
                elif "grass" in bid or "leaves" in bid:
                    c = ","
                else:
                    c = "#"
                row.append(c)
            lines.append(f"{z:02d} " + "".join(row))
        return "\n".join(lines)

    def render_section_ns(self, x: int, z1: int = 0, z2: int = 68, y1: int = 0, y2: int = 43) -> str:
        lines = [f"=== N-S CROSS SECTION AT X={x} (Z:{z1}..{z2}, Y:{y1}..{y2}) ==="]
        for y in range(y2, y1 - 1, -1):
            row = []
            for z in range(z1, z2 + 1):
                b = self.get(x, y, z)
                bid = base_id(b)
                if bid == "minecraft:air":
                    c = " "
                elif bid.endswith("_door"):
                    c = "D"
                elif bid.endswith("_stairs"):
                    c = "/"
                elif "lantern" in bid or "torch" in bid:
                    c = "*"
                elif bid == "minecraft:iron_bars":
                    c = "|"
                elif "glass" in bid:
                    c = "G"
                elif "deepslate_tile" in bid:
                    c = "^"
                elif "carpet" in bid:
                    c = "_"
                elif "plank" in bid or "log" in bid:
                    c = "="
                else:
                    c = "#"
                row.append(c)
            lines.append(f"{y:02d} " + "".join(row))
        return "\n".join(lines)

    def save(self, out_dir: str, name: str = "result"):
        self.auto_connect()
        schem = mcschematic.MCSchematic()
        for (x, y, z), b in self.blocks.items():
            schem.setBlock((x, y, z), b)
        schem.save(out_dir, name, mcschematic.Version.JE_1_21_5)
        if self.entities:
            ent_path = os.path.join(out_dir, "entities.mcfunction")
            with open(ent_path, "w") as f:
                f.write("\n".join(self.entities) + "\n")
        xs = [k[0] for k in self.blocks]
        ys = [k[1] for k in self.blocks]
        zs = [k[2] for k in self.blocks]
        return {
            "total_blocks": len(self.blocks),
            "unique_states": len(set(self.blocks.values())),
            "bounds": ((min(xs), min(ys), min(zs)), (max(xs), max(ys), max(zs))),
            "entities": len(self.entities),
        }
