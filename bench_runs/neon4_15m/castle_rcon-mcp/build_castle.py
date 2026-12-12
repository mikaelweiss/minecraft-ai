#!/usr/bin/env python3
"""
Citadel of Ironcrown - Large, Intricate Minecraft Java 26.4 Castle Generator
Origin: world (48, -60, 16) <-> local (0, 0, 0)
Bounds: x in [0, 63], z in [0, 63], y in [0, 48]
"""

from __future__ import annotations

import json
import math
import os
from collections import deque

ORIGIN = (48, -60, 16)
MAX_X = 63
MAX_Z = 63
MAX_Y = 48

ROYAL_BANNER_NBT = '{patterns:[{color:"yellow",pattern:"minecraft:cross"},{color:"yellow",pattern:"minecraft:border"},{color:"red",pattern:"minecraft:rhombus"},{color:"yellow",pattern:"minecraft:flower"}]}'
GOLD_BANNER_NBT = '{patterns:[{color:"red",pattern:"minecraft:chevron"},{color:"red",pattern:"minecraft:border"}]}'
BLUE_BANNER_NBT = '{patterns:[{color:"white",pattern:"minecraft:cross"},{color:"yellow",pattern:"minecraft:border"}]}'

DEPENDENT_PREFIXES = (
    "oak_door", "spruce_door", "dark_oak_door", "iron_door",
    "red_bed", "blue_bed", "white_bed",
    "red_carpet", "yellow_carpet", "white_carpet", "blue_carpet", "green_carpet", "lime_carpet", "brown_carpet", "gray_carpet", "light_blue_carpet",
    "candle", "red_candle", "white_candle", "yellow_candle",
    "lantern", "soul_lantern", "torch", "wall_torch", "soul_torch", "soul_wall_torch", "redstone_torch", "redstone_wall_torch",
    "red_banner", "red_wall_banner", "yellow_banner", "yellow_wall_banner", "blue_banner", "blue_wall_banner",
    "lever", "ladder", "iron_chain", "flower_pot", "potted_", "cake", "bell",
    "oak_trapdoor", "spruce_trapdoor", "dark_oak_trapdoor", "iron_trapdoor",
    "iron_bars", "glass_pane", "white_stained_glass_pane", "red_stained_glass_pane",
    "yellow_stained_glass_pane", "blue_stained_glass_pane", "purple_stained_glass_pane",
    "light_blue_stained_glass_pane", "orange_stained_glass_pane", "gray_stained_glass_pane",
    "oak_fence", "spruce_fence", "dark_oak_fence", "stone_brick_wall", "cobblestone_wall", "deepslate_brick_wall", "cobbled_deepslate_wall",
    "stone_button", "oak_button", "tripwire_hook",
    "poppy", "blue_orchid", "oxeye_daisy", "dandelion", "cornflower", "short_grass", "fern",
    "brewing_stand", "enchanting_table", "lectern", "anvil", "grindstone",
    "oak_pressure_plate", "heavy_weighted_pressure_plate", "light_weighted_pressure_plate",
)


def base_block(b: str) -> str:
    return b.split("[")[0].split("{")[0]


def is_dependent(b: str) -> bool:
    bb = base_block(b)
    return bb.startswith(DEPENDENT_PREFIXES)


def is_solid_support(b: str | None) -> bool:
    if not b or b == "air":
        return False
    bb = base_block(b)
    if bb in ("water", "lava", "air"):
        return False
    if bb.startswith((
        "torch", "wall_torch", "soul_torch", "soul_wall_torch", "redstone_torch",
        "red_carpet", "yellow_carpet", "white_carpet", "blue_carpet", "green_carpet",
        "lime_carpet", "brown_carpet", "gray_carpet", "light_blue_carpet",
        "poppy", "blue_orchid", "oxeye_daisy", "dandelion", "cornflower", "short_grass", "fern",
        "red_wall_banner", "yellow_wall_banner", "blue_wall_banner", "red_banner", "yellow_banner", "blue_banner",
        "lever", "ladder", "tripwire_hook", "candle", "red_candle", "white_candle", "yellow_candle",
        "flower_pot", "potted_", "cake", "lantern", "soul_lantern", "bell",
        "oak_door", "spruce_door", "dark_oak_door", "iron_door",
        "red_bed", "blue_bed", "white_bed",
    )):
        return False
    return True


def h3(x: int, y: int, z: int) -> int:
    n = (x * 73856093) ^ (y * 19349663) ^ (z * 83492791)
    return (n * 2654435761) & 0xFFFFFFFF


def stone_tex(x: int, y: int, z: int, mossy_height: int = 3) -> str:
    # Clustered 3x2 masonry patches so weathering looks authentic AND compresses cleanly into fill cuboids
    r = h3(x // 3, y // 2, z // 3) % 100
    if y <= mossy_height:
        if r < 14:
            return "mossy_stone_bricks"
        if r < 20:
            return "mossy_cobblestone"
    if r < 84:
        return "stone_bricks"
    if r < 92:
        return "cracked_stone_bricks"
    if r < 96:
        return "andesite"
    return "cobblestone"


def deepslate_tex(x: int, y: int, z: int) -> str:
    r = h3(x // 3, y // 2, z // 3) % 100
    if r < 78:
        return "deepslate_bricks"
    if r < 92:
        return "cracked_deepslate_bricks"
    return "cobbled_deepslate"


def courtyard_tex(x: int, z: int) -> str:
    r = h3(x // 3, 0, z // 3) % 100
    if r < 55:
        return "cobblestone"
    if r < 80:
        return "andesite"
    if r < 92:
        return "gravel"
    return "mossy_cobblestone"


class CastleBuilder:
    def __init__(self):
        self.grid: dict[tuple[int, int, int], str] = {}
        self.entities: list[tuple[float, float, float, str]] = []

    def in_bounds(self, x: int, y: int, z: int) -> bool:
        return 0 <= x <= MAX_X and 0 <= y <= MAX_Y and 0 <= z <= MAX_Z

    def set(self, x: int, y: int, z: int, block: str):
        if not self.in_bounds(x, y, z):
            raise ValueError(f"Out of bounds: ({x}, {y}, {z}) for {block}")
        if block == "air":
            self.grid.pop((x, y, z), None)
        else:
            self.grid[(x, y, z)] = block

    def get(self, x: int, y: int, z: int) -> str | None:
        return self.grid.get((x, y, z))

    def fill(self, x1: int, y1: int, z1: int, x2: int, y2: int, z2: int, block: str):
        xa, xb = min(x1, x2), max(x1, x2)
        ya, yb = min(y1, y2), max(y1, y2)
        za, zb = min(z1, z2), max(z1, z2)
        for x in range(xa, xb + 1):
            for y in range(ya, yb + 1):
                for z in range(za, zb + 1):
                    self.set(x, y, z, block)

    def fill_fn(self, x1: int, y1: int, z1: int, x2: int, y2: int, z2: int, fn):
        xa, xb = min(x1, x2), max(x1, x2)
        ya, yb = min(y1, y2), max(y1, y2)
        za, zb = min(z1, z2), max(z1, z2)
        for x in range(xa, xb + 1):
            for y in range(ya, yb + 1):
                for z in range(za, zb + 1):
                    self.set(x, y, z, fn(x, y, z))

    def clear(self, x1: int, y1: int, z1: int, x2: int, y2: int, z2: int):
        self.fill(x1, y1, z1, x2, y2, z2, "air")

    def door(self, x: int, y: int, z: int, kind: str, facing: str, hinge: str = "left", open_state: str = "false"):
        self.set(x, y, z, f"{kind}[facing={facing},half=lower,hinge={hinge},open={open_state}]")
        self.set(x, y + 1, z, f"{kind}[facing={facing},half=upper,hinge={hinge},open={open_state}]")

    def double_door_z(self, x: int, y: int, z1: int, kind: str, facing: str, open_state: str = "false"):
        # Door along Z at z1 and z1+1
        if facing == "east":
            self.door(x, y, z1, kind, facing, "left", open_state)
            self.door(x, y, z1 + 1, kind, facing, "right", open_state)
        else:
            self.door(x, y, z1, kind, facing, "right", open_state)
            self.door(x, y, z1 + 1, kind, facing, "left", open_state)

    def double_door_x(self, x1: int, y: int, z: int, kind: str, facing: str, open_state: str = "false"):
        # Door along X at x1 and x1+1
        if facing == "south":
            self.door(x1, y, z, kind, facing, "right", open_state)
            self.door(x1 + 1, y, z, kind, facing, "left", open_state)
        else:
            self.door(x1, y, z, kind, facing, "left", open_state)
            self.door(x1 + 1, y, z, kind, facing, "right", open_state)

    def bed(self, x: int, y: int, z: int, color: str, facing: str):
        # (x, y, z) is the foot of the bed; head is 1 block in `facing` direction
        dx, dz = {"north": (0, -1), "south": (0, 1), "east": (1, 0), "west": (-1, 0)}[facing]
        self.set(x, y, z, f"{color}_bed[facing={facing},part=foot]")
        self.set(x + dx, y, z + dz, f"{color}_bed[facing={facing},part=head]")

    def add_armor_stand(self, x: float, y: float, z: float, yaw: float, armor: str = "iron", weapon: str = "iron_sword"):
        eq = {
            "head": f'{{id:"minecraft:{armor}_helmet"}}',
            "chest": f'{{id:"minecraft:{armor}_chestplate"}}',
            "legs": f'{{id:"minecraft:{armor}_leggings"}}',
            "feet": f'{{id:"minecraft:{armor}_boots"}}',
            "mainhand": f'{{id:"minecraft:{weapon}"}}',
        }
        eq_str = ",".join(f"{k}:{v}" for k, v in eq.items())
        nbt = f"{{NoGravity:1b,ShowArms:1b,Rotation:[{yaw:.1f}f,0.0f],equipment:{{{eq_str}}}}}"
        self.entities.append((x, y, z, nbt))

    def wall_banner(self, x: int, y: int, z: int, facing: str, color: str = "red", nbt: str = ROYAL_BANNER_NBT):
        self.set(x, y, z, f"{color}_wall_banner[facing={facing}]{nbt}")

    def hanging_lantern(self, x: int, y: int, z: int, chain_len: int = 0, soul: bool = False):
        for i in range(1, chain_len + 1):
            self.set(x, y + i, z, "iron_chain[axis=y]")
        kind = "soul_lantern" if soul else "lantern"
        self.set(x, y, z, f"{kind}[hanging=true]")

    def chandelier(self, cx: int, cy: int, cz: int, ceiling_y: int, gold: bool = False):
        # Chains from ceiling down to cy+1
        for y in range(cy + 1, ceiling_y):
            self.set(cx, y, cz, "iron_chain[axis=y]")
        hub = "gold_block" if gold else "dark_oak_planks"
        arm = "dark_oak_fence"
        self.set(cx, cy, cz, hub)
        for dx, dz in ((-1, 0), (1, 0), (0, -1), (0, 1)):
            self.set(cx + dx, cy, cz + dz, arm)
            self.set(cx + dx, cy - 1, cz + dz, "lantern[hanging=true]")
        self.set(cx, cy - 1, cz, "lantern[hanging=true]")

    def validate_and_fix(self):
        """Strict automated geometry & physics validator."""
        fixes = []
        # 1. Check wall attachments (wall_banner, wall_torch, lever[face=wall], ladder, tripwire_hook)
        opp = {"north": (0, 1), "south": (0, -1), "east": (-1, 0), "west": (1, 0)}
        to_remove = []
        for (x, y, z), b in list(self.grid.items()):
            bb = base_block(b)
            if bb in ("red_wall_banner", "yellow_wall_banner", "blue_wall_banner",
                      "wall_torch", "soul_wall_torch", "redstone_wall_torch", "ladder", "tripwire_hook") or (
                bb == "lever" and "face=wall" in b
            ):
                facing = None
                for d in ("north", "south", "east", "west"):
                    if f"facing={d}" in b:
                        facing = d
                        break
                if facing:
                    dx, dz = opp[facing]
                    sup = self.get(x + dx, y, z + dz)
                    if not is_solid_support(sup):
                        to_remove.append((x, y, z, f"unsupported {bb} facing={facing} (behind={sup})"))
            elif bb in ("lantern", "soul_lantern"):
                if "hanging=true" in b:
                    above = self.get(x, y + 1, z)
                    if not above or (not is_solid_support(above) and base_block(above) != "iron_chain"):
                        to_remove.append((x, y, z, f"unsupported hanging {bb} (above={above})"))
                else:
                    below = self.get(x, y - 1, z)
                    if y > 0 and not is_solid_support(below):
                        to_remove.append((x, y, z, f"unsupported standing {bb} (below={below})"))
            elif bb == "bell" and "attachment=ceiling" in b:
                above = self.get(x, y + 1, z)
                if not is_solid_support(above):
                    to_remove.append((x, y, z, f"unsupported ceiling bell (above={above})"))
            elif bb.endswith("_carpet") or bb in (
                "torch", "soul_torch", "redstone_torch", "candle", "red_candle", "white_candle", "yellow_candle",
                "flower_pot", "cake", "poppy", "blue_orchid", "oxeye_daisy", "dandelion", "cornflower",
                "short_grass", "fern", "enchanting_table", "brewing_stand", "lectern",
                "oak_pressure_plate", "heavy_weighted_pressure_plate", "light_weighted_pressure_plate",
            ) or bb.startswith("potted_"):
                below = self.get(x, y - 1, z)
                if y > 0 and not is_solid_support(below):
                    to_remove.append((x, y, z, f"unsupported floor-item {bb} (below={below})"))

        for x, y, z, reason in to_remove:
            self.grid.pop((x, y, z), None)
            fixes.append(f"REMOVED ({x},{y},{z}): {reason}")

        # 2. Check doors
        door_errors = []
        for (x, y, z), b in list(self.grid.items()):
            bb = base_block(b)
            if bb.endswith("_door"):
                if "half=lower" in b:
                    up = self.get(x, y + 1, z)
                    if not up or base_block(up) != bb or "half=upper" not in up:
                        door_errors.append(f"Door missing upper half at ({x},{y},{z})")
                    if y > 0 and not is_solid_support(self.get(x, y - 1, z)):
                        door_errors.append(f"Door missing floor at ({x},{y},{z})")
                elif "half=upper" in b:
                    dn = self.get(x, y - 1, z)
                    if not dn or base_block(dn) != bb or "half=lower" not in dn:
                        door_errors.append(f"Door missing lower half at ({x},{y},{z})")

        # 3. Check beds
        bed_errors = []
        for (x, y, z), b in list(self.grid.items()):
            bb = base_block(b)
            if bb.endswith("_bed"):
                if y > 0 and not is_solid_support(self.get(x, y - 1, z)):
                    bed_errors.append(f"Bed missing floor at ({x},{y},{z})")
                facing = None
                for d in ("north", "south", "east", "west"):
                    if f"facing={d}" in b:
                        facing = d
                        break
                dx, dz = {"north": (0, -1), "south": (0, 1), "east": (1, 0), "west": (-1, 0)}[facing]
                if "part=foot" in b:
                    head = self.get(x + dx, y, z + dz)
                    if not head or base_block(head) != bb or "part=head" not in head:
                        bed_errors.append(f"Bed missing head at ({x},{y},{z})")
                elif "part=head" in b:
                    foot = self.get(x - dx, y, z - dz)
                    if not foot or base_block(foot) != bb or "part=foot" not in foot:
                        bed_errors.append(f"Bed missing foot at ({x},{y},{z})")

        # 4. 3D structural connectivity check from y=0 (6-neighbor BFS)
        visited = set()
        q = deque()
        for (x, y, z) in self.grid:
            if y == 0:
                visited.add((x, y, z))
                q.append((x, y, z))
        while q:
            cx, cy, cz = q.popleft()
            for dx, dy, dz in ((1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0), (0, 0, 1), (0, 0, -1)):
                nb = (cx + dx, cy + dy, cz + dz)
                if nb in self.grid and nb not in visited:
                    visited.add(nb)
                    q.append(nb)
        floating = [pos for pos in self.grid if pos not in visited]

        return fixes, door_errors, bed_errors, floating

    def greedy_cuboids(self, subset: dict[tuple[int, int, int], str], wildcards: set[tuple[int, int, int]] | None = None) -> list[tuple[int, int, int, int, int, int, str]]:
        """Greedy 3D box meshing per block type to minimize command count."""
        by_type: dict[str, set[tuple[int, int, int]]] = {}
        for pos, b in subset.items():
            by_type.setdefault(b, set()).add(pos)

        boxes = []
        wc = wildcards or set()
        for b, pts in by_type.items():
            remaining = set(pts)
            allowed = remaining | wc
            for p in sorted(pts):
                if p not in remaining:
                    continue
                x0, y0, z0 = p
                # Expand X (only extend into wildcard if there's another required point ahead or small bridge)
                x1 = x0
                while (x1 + 1, y0, z0) in allowed:
                    x1 += 1
                while x1 > x0 and (x1, y0, z0) not in remaining:
                    x1 -= 1
                # Expand Z
                z1 = z0
                while all((x, y0, z1 + 1) in allowed for x in range(x0, x1 + 1)):
                    z1 += 1
                while z1 > z0 and not any((x, y0, z1) in remaining for x in range(x0, x1 + 1)):
                    z1 -= 1
                # Expand Y (keep volume <= 25000)
                y1 = y0
                while True:
                    area = (x1 - x0 + 1) * (z1 - z0 + 1)
                    if area * (y1 - y0 + 2) > 25000:
                        break
                    if all((x, y1 + 1, z) in allowed for x in range(x0, x1 + 1) for z in range(z0, z1 + 1)):
                        y1 += 1
                    else:
                        break
                while y1 > y0 and not any((x, y1, z) in remaining for x in range(x0, x1 + 1) for z in range(z0, z1 + 1)):
                    y1 -= 1
                for x in range(x0, x1 + 1):
                    for y in range(y0, y1 + 1):
                        for z in range(z0, z1 + 1):
                            remaining.discard((x, y, z))
                boxes.append((x0, y0, z0, x1, y1, z1, b))
        return boxes

    def to_commands(self, relative: bool = True) -> list[str]:
        ox, oy, oz = (0, 0, 0) if relative else ORIGIN
        prefix = "~" if relative else ""

        def fmt(x, y, z):
            if relative:
                return f"~{x} ~{y} ~{z}"
            return f"{x + ox} {y + oy} {z + oz}"

        cmds = []
        # Phase 0: Clear build volume in safe <= 28,672 block slices
        for y0 in range(0, MAX_Y + 1, 7):
            y1 = min(MAX_Y, y0 + 6)
            cmds.append(f"fill {fmt(0, y0, 0)} {fmt(MAX_X, y1, MAX_Z)} air replace")

        # Separate Phase 1 (solid) and Phase 2 (dependent)
        solid = {}
        dep_chains = {}
        dep_other = {}
        for pos, b in self.grid.items():
            if not is_dependent(b):
                solid[pos] = b
            elif base_block(b) in ("iron_chain", "oak_fence", "spruce_fence", "dark_oak_fence",
                                   "stone_brick_wall", "cobblestone_wall", "deepslate_brick_wall",
                                   "cobbled_deepslate_wall", "iron_bars", "oak_trapdoor", "spruce_trapdoor",
                                   "dark_oak_trapdoor", "iron_trapdoor") or base_block(b).endswith("_pane"):
                dep_chains[pos] = b
            else:
                dep_other[pos] = b

        # Phase 1: Solid cuboids — emit base stone/deepslate cuboids first, then weathering overlay!
        # Replace buried weathered blocks with uniform base block so cuboids compress 4x tighter
        stone_variants = {"cracked_stone_bricks", "andesite", "cobblestone", "mossy_stone_bricks", "mossy_cobblestone"}
        deep_variants = {"cracked_deepslate_bricks", "cobbled_deepslate", "polished_deepslate"}
        stone_overlay = {}
        deep_overlay = {}
        compressed_solid = {}
        for pos, b in solid.items():
            x, y, z = pos
            exposed = any(self.grid.get((x + dx, y + dy, z + dz)) in (None, "water")
                          for dx, dy, dz in ((1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0), (0, 0, 1), (0, 0, -1)))
            if b in stone_variants:
                compressed_solid[pos] = "stone_bricks"
                if exposed:
                    stone_overlay[pos] = b
            elif b in deep_variants:
                compressed_solid[pos] = "deepslate_bricks"
                if exposed:
                    deep_overlay[pos] = b
            else:
                compressed_solid[pos] = b

        # Emit stone_bricks FIRST with all other non-water solid blocks as wildcards!
        sb_only = {p: b for p, b in compressed_solid.items() if b == "stone_bricks"}
        non_sb = {p: b for p, b in compressed_solid.items() if b != "stone_bricks"}
        wc_for_sb = {p for p, b in non_sb.items() if b != "water"}

        for x0, y0, z0, x1, y1, z1, b in self.greedy_cuboids(sb_only, wildcards=wc_for_sb):
            if x0 == x1 and y0 == y1 and z0 == z1:
                cmds.append(f"setblock {fmt(x0, y0, z0)} {b} replace")
            else:
                cmds.append(f"fill {fmt(x0, y0, z0)} {fmt(x1, y1, z1)} {b} replace")
        for x0, y0, z0, x1, y1, z1, b in self.greedy_cuboids(non_sb):
            if x0 == x1 and y0 == y1 and z0 == z1:
                cmds.append(f"setblock {fmt(x0, y0, z0)} {b} replace")
            else:
                cmds.append(f"fill {fmt(x0, y0, z0)} {fmt(x1, y1, z1)} {b} replace")
        # Weathering overlay on exposed stone/deepslate faces only
        for x0, y0, z0, x1, y1, z1, b in self.greedy_cuboids(stone_overlay):
            if x0 == x1 and y0 == y1 and z0 == z1:
                cmds.append(f"setblock {fmt(x0, y0, z0)} {b} replace")
            else:
                cmds.append(f"fill {fmt(x0, y0, z0)} {fmt(x1, y1, z1)} {b} replace")
        for x0, y0, z0, x1, y1, z1, b in self.greedy_cuboids(deep_overlay):
            if x0 == x1 and y0 == y1 and z0 == z1:
                cmds.append(f"setblock {fmt(x0, y0, z0)} {b} replace")
            else:
                cmds.append(f"fill {fmt(x0, y0, z0)} {fmt(x1, y1, z1)} {b} replace")

        # Phase 2A: Chains, fences, walls, bars, panes, trapdoors (supports for hanging lanterns!)
        for x0, y0, z0, x1, y1, z1, b in self.greedy_cuboids(dep_chains):
            if x0 == x1 and y0 == y1 and z0 == z1:
                cmds.append(f"setblock {fmt(x0, y0, z0)} {b} replace")
            else:
                cmds.append(f"fill {fmt(x0, y0, z0)} {fmt(x1, y1, z1)} {b} replace")

        # Phase 2B: Carpets, banners, lanterns, candles, etc. (greedy-meshed!), then doors & beds sorted by y
        dep_doors_beds = {}
        dep_meshable = {}
        for pos, b in dep_other.items():
            bb = base_block(b)
            if bb.endswith("_door") or bb.endswith("_bed"):
                dep_doors_beds[pos] = b
            else:
                dep_meshable[pos] = b

        for x0, y0, z0, x1, y1, z1, b in self.greedy_cuboids(dep_meshable):
            if x0 == x1 and y0 == y1 and z0 == z1:
                cmds.append(f"setblock {fmt(x0, y0, z0)} {b} replace")
            else:
                cmds.append(f"fill {fmt(x0, y0, z0)} {fmt(x1, y1, z1)} {b} replace")

        for (x, y, z) in sorted(dep_doors_beds.keys(), key=lambda p: (p[1], p[0], p[2])):
            b = dep_doors_beds[(x, y, z)]
            cmds.append(f"setblock {fmt(x, y, z)} {b} replace")

        # Phase 3: Armor stands
        for ex, ey, ez, nbt in self.entities:
            if relative:
                cmds.append(f"summon armor_stand ~{ex:.1f} ~{ey:.1f} ~{ez:.1f} {nbt}")
            else:
                cmds.append(f"summon armor_stand {ex + ox:.1f} {ey + oy:.1f} {ez + oz:.1f} {nbt}")

        return cmds


# ============================================================================
# CASTLE ARCHITECTURE BUILDERS
# ============================================================================

def build_moat_and_base(cb: CastleBuilder):
    """Outer stone curb, 3-block water moat, battered stone plinth, and courtyard paving."""
    # Outer retaining stone curb at x=0, 63, z=0, 63 (y=0)
    cb.fill_fn(0, 0, 0, 63, 0, 63, lambda x, y, z: stone_tex(x, 0, z, mossy_height=1))
    # Fill moat water ring at y=0 inside x=1..62, z=1..62
    cb.fill(1, 0, 1, 62, 0, 62, "water")
    # Solid castle ground plinth at y=0 inside x=4..59, z=4..59
    cb.fill_fn(4, 0, 4, 59, 0, 59, lambda x, y, z: stone_tex(x, 0, z, mossy_height=1))
    # Courtyard textured stone floor inside x=9..54, z=9..54 at y=0
    cb.fill_fn(9, 0, 9, 54, 0, 54, lambda x, y, z: courtyard_tex(x, z))

    # Battered stone foundation (sloped stairs) around outer curtain wall at y=1
    for z in range(11, 53):
        cb.set(4, 1, z, "stone_brick_stairs[facing=east,half=bottom]")
        cb.set(59, 1, z, "stone_brick_stairs[facing=west,half=bottom]")
    for x in range(11, 53):
        cb.set(x, 1, 4, "stone_brick_stairs[facing=south,half=bottom]")
        if not (24 <= x <= 39):
            cb.set(x, 1, 59, "stone_brick_stairs[facing=north,half=bottom]")

    # Lily-pad / moss / stone accent piers in moat corners? Keep moat water clean & dramatic!


def build_curtain_walls(cb: CastleBuilder):
    """4-thick textured curtain walls with overhanging machicolations, walkable wall-walks, crenellations, banners."""
    # Solid curtain wall bodies (y=0..9)
    # West: x=5..8, z=10..53
    cb.fill_fn(5, 0, 10, 8, 9, 53, lambda x, y, z: stone_tex(x, y, z))
    # East: x=55..58, z=10..53
    cb.fill_fn(55, 0, 10, 58, 9, 53, lambda x, y, z: stone_tex(x, y, z))
    # North: x=10..53, z=5..8
    cb.fill_fn(10, 0, 5, 53, 9, 8, lambda x, y, z: stone_tex(x, y, z))
    # South (west and east of gatehouse x=24..39): z=55..58
    cb.fill_fn(10, 0, 55, 24, 9, 58, lambda x, y, z: stone_tex(x, y, z))
    cb.fill_fn(39, 0, 55, 53, 9, 58, lambda x, y, z: stone_tex(x, y, z))

    # Chiseled stringcourse trim at y=5 and y=9 on outer faces
    for z in range(11, 53):
        cb.set(5, 5, z, "chiseled_stone_bricks")
        cb.set(58, 5, z, "chiseled_stone_bricks")
    for x in range(11, 53):
        cb.set(x, 5, 5, "chiseled_stone_bricks")
        if not (24 <= x <= 39):
            cb.set(x, 5, 58, "chiseled_stone_bricks")

    # Smooth polished-andesite/stone-brick wall-walk deck at y=9
    cb.fill(5, 9, 10, 7, 9, 53, "stone_bricks")
    cb.fill(56, 9, 10, 58, 9, 53, "stone_bricks")
    cb.fill(10, 9, 5, 53, 9, 7, "stone_bricks")
    cb.fill(10, 9, 56, 24, 9, 58, "stone_bricks")
    cb.fill(39, 9, 56, 53, 9, 58, "stone_bricks")

    # Overhanging machicolations + outer crenellated parapet
    # West outer face (x=4)
    for z in range(11, 53):
        cb.set(4, 9, z, "stone_brick_stairs[facing=east,half=top]")
        cb.set(4, 10, z, stone_tex(4, 10, z))
        cb.set(4, 11, z, stone_tex(4, 11, z))
        if z % 3 != 0:
            cb.set(4, 12, z, "stone_bricks")
            cb.set(4, 13, z, "stone_brick_slab[type=bottom]")
        # Inner parapet along x=8
        cb.set(8, 10, z, "stone_brick_wall")
        # Banners & lanterns
        if z in (18, 31, 45):
            cb.wall_banner(4, 8, z, "west", "red", ROYAL_BANNER_NBT)
        if z in (16, 26, 37, 47):
            cb.set(8, 11, z, "stone_brick_wall")
            cb.set(8, 12, z, "lantern[hanging=false]")

    # East outer face (x=59)
    for z in range(11, 53):
        cb.set(59, 9, z, "stone_brick_stairs[facing=west,half=top]")
        cb.set(59, 10, z, stone_tex(59, 10, z))
        cb.set(59, 11, z, stone_tex(59, 11, z))
        if z % 3 != 0:
            cb.set(59, 12, z, "stone_bricks")
            cb.set(59, 13, z, "stone_brick_slab[type=bottom]")
        cb.set(55, 10, z, "stone_brick_wall")
        if z in (18, 31, 45):
            cb.wall_banner(59, 8, z, "east", "red", ROYAL_BANNER_NBT)
        if z in (16, 26, 37, 47):
            cb.set(55, 11, z, "stone_brick_wall")
            cb.set(55, 12, z, "lantern[hanging=false]")

    # North outer face (z=4)
    for x in range(11, 53):
        cb.set(x, 9, 4, "stone_brick_stairs[facing=south,half=top]")
        cb.set(x, 10, 4, stone_tex(x, 10, 4))
        cb.set(x, 11, 4, stone_tex(x, 11, 4))
        if x % 3 != 0:
            cb.set(x, 12, 4, "stone_bricks")
            cb.set(x, 13, 4, "stone_brick_slab[type=bottom]")
        cb.set(x, 10, 8, "stone_brick_wall")
        if x in (18, 31, 32, 45):
            cb.wall_banner(x, 8, 4, "north", "red", ROYAL_BANNER_NBT)
        if x in (16, 26, 37, 47):
            cb.set(x, 11, 8, "stone_brick_wall")
            cb.set(x, 12, 8, "lantern[hanging=false]")

    # South outer face (z=59, west & east of gatehouse)
    for x in list(range(11, 24)) + list(range(40, 53)):
        cb.set(x, 9, 59, "stone_brick_stairs[facing=north,half=top]")
        cb.set(x, 10, 59, stone_tex(x, 10, 59))
        cb.set(x, 11, 59, stone_tex(x, 11, 59))
        if x % 3 != 0:
            cb.set(x, 12, 59, "stone_bricks")
            cb.set(x, 13, 59, "stone_brick_slab[type=bottom]")
        cb.set(x, 10, 55, "stone_brick_wall")
        if x in (15, 20, 43, 48):
            cb.wall_banner(x, 8, 59, "south", "red", ROYAL_BANNER_NBT)
        if x in (14, 21, 42, 49):
            cb.set(x, 11, 55, "stone_brick_wall")
            cb.set(x, 12, 55, "lantern[hanging=false]")

    # Exterior decorative wall buttresses along curtain walls
    for z in (19, 31, 44):
        for bx in (4, 59):
            cb.fill_fn(bx, 0, z, bx, 8, z, lambda x, y, z: stone_tex(x, y, z))
            cb.set(bx, 0, z - 1, "stone_bricks")
            cb.set(bx, 0, z + 1, "stone_bricks")
    for x in (20, 31, 32, 43):
        cb.fill_fn(x, 0, 4, x, 8, 4, lambda x, y, z: stone_tex(x, y, z))
    for x in (17, 46):
        cb.fill_fn(x, 0, 59, x, 8, 59, lambda x, y, z: stone_tex(x, y, z))


def build_corner_tower(cb: CastleBuilder, cx: int, cz: int, corner_name: str):
    """9x9 chamfered corner tower with spiral staircase, wall-walk doors, battlements, and conical slate spire."""
    x0, x1 = cx - 4, cx + 4
    z0, z1 = cz - 4, cz + 4

    def in_chamfer(x, z, r=4):
        dx, dz = abs(x - cx), abs(z - cz)
        return dx <= r and dz <= r and (dx + dz) <= 2 * r - 1

    # Solid foundation y=0 and tower shell y=1..19
    for y in range(0, 20):
        for x in range(x0, x1 + 1):
            for z in range(z0, z1 + 1):
                if not in_chamfer(x, z, 4):
                    continue
                dx, dz = abs(x - cx), abs(z - cz)
                is_wall = (dx == 4 or dz == 4 or (dx == 3 and dz == 3))
                if y == 0 or y == 19:
                    cb.set(x, y, z, stone_tex(x, y, z))
                elif is_wall:
                    if y in (5, 10, 15) and (dx == 4 or dz == 4):
                        cb.set(x, y, z, "chiseled_stone_bricks")
                    else:
                        cb.set(x, y, z, stone_tex(x, y, z))
                else:
                    cb.set(x, y, z, "air")

    # Intermediate floors (spruce planks) at y=9 (wall-walk level) and y=14 (upper watchroom)
    for fy in (9, 14):
        for x in range(cx - 3, cx + 4):
            for z in range(cz - 3, cz + 4):
                if abs(x - cx) == 3 and abs(z - cz) == 3:
                    continue
                cb.set(x, fy, z, "spruce_planks")

    # Central stone pillar y=1..19 + continuous walkable spiral staircase y=1..19!
    cb.fill(cx, 1, cz, cx, 20, cz, "stone_bricks")
    # 8-step ring around (cx, cz): N, NE, E, SE, S, SW, W, NW
    ring = [
        (0, -1, "east"),   # N -> going E
        (1, -1, "south"),  # NE landing
        (1, 0, "south"),   # E -> going S
        (1, 1, "west"),    # SE landing
        (0, 1, "west"),    # S -> going W
        (-1, 1, "north"),  # SW landing
        (-1, 0, "north"),  # W -> going N
        (-1, -1, "east"),  # NW landing
    ]
    for step_y in range(1, 20):
        idx = (step_y - 1) % 8
        dx, dz, facing = ring[idx]
        sx, sz = cx + dx, cz + dz
        # Clear 3 blocks headroom above every stair step (including punching cleanly through intermediate floors)
        for hy in range(step_y, min(step_y + 4, 21)):
            cb.set(sx, hy, sz, "air")
        # Also clear next step's headroom so stepping up never bonks head
        ndx, ndz, _ = ring[(idx + 1) % 8]
        for hy in range(step_y + 1, min(step_y + 4, 21)):
            cb.set(cx + ndx, hy, cz + ndz, "air")
        # Place stair on cardinal, full stone block on diagonal corner landing + solid underside corbel
        if dx == 0 or dz == 0:
            cb.set(sx, step_y, sz, f"stone_brick_stairs[facing={facing},half=bottom]")
        else:
            cb.set(sx, step_y, sz, "stone_bricks")
            # Connect diagonal landing solidly to adjacent outer wall / support below
            if step_y > 1:
                cb.set(sx, step_y - 1, sz, "stone_bricks")

    # Arrow-slit windows on outer tower faces at y=4..6, y=11..13, y=16..18
    for wy in (4, 11, 16):
        for dx, dz in ((0, -4), (0, 4), (-4, 0), (4, 0)):
            wx, wz = cx + dx, cz + dz
            # Only open arrow slits on exterior sides
            is_ext = (
                (corner_name == "NW" and (dx < 0 or dz < 0)) or
                (corner_name == "NE" and (dx > 0 or dz < 0)) or
                (corner_name == "SW" and (dx < 0 or dz > 0)) or
                (corner_name == "SE" and (dx > 0 or dz > 0))
            )
            if is_ext:
                cb.set(wx, wy, wz, "stone_brick_stairs[facing=north,half=bottom]" if dz == 0 else "stone_brick_wall")
                cb.set(wx, wy + 1, wz, "iron_bars")
                cb.set(wx, wy + 2, wz, "stone_brick_wall")

    # Wall-walk doorways at y=10..12 into BOTH adjacent curtain walls
    if corner_name == "NW":
        cb.clear(cx + 3, 10, cz, cx + 4, 12, cz + 1)  # East -> North wall-walk (z=6..7)
        cb.clear(cx, 10, cz + 3, cx + 1, 12, cz + 4)  # South -> West wall-walk (x=6..7)
        cb.clear(cx + 3, 1, cz + 2, cx + 4, 3, cz + 2)  # Ground door into NW alley
        cb.door(cx + 4, 1, cz + 2, "dark_oak_door", "east")
    elif corner_name == "NE":
        cb.clear(cx - 4, 10, cz, cx - 3, 12, cz + 1)  # West -> North wall-walk
        cb.clear(cx - 1, 10, cz + 3, cx, 12, cz + 4)  # South -> East wall-walk
        cb.clear(cx - 4, 1, cz + 2, cx - 3, 3, cz + 2)
        cb.door(cx - 4, 1, cz + 2, "dark_oak_door", "west")
    elif corner_name == "SW":
        cb.clear(cx + 3, 10, cz - 1, cx + 4, 12, cz)  # East -> South wall-walk (z=56..57)
        cb.clear(cx, 10, cz - 4, cx + 1, 12, cz - 3)  # North -> West wall-walk (x=6..7)
        cb.clear(cx + 3, 1, cz - 2, cx + 4, 3, cz - 2)  # Ground door to Courtyard
        cb.door(cx + 4, 1, cz - 2, "dark_oak_door", "east")
    elif corner_name == "SE":
        cb.clear(cx - 4, 10, cz - 1, cx - 3, 12, cz)  # West -> South wall-walk
        cb.clear(cx - 1, 10, cz - 4, cx, 12, cz - 3)  # North -> East wall-walk
        cb.clear(cx - 4, 1, cz - 2, cx - 3, 3, cz - 2)  # Ground door to Courtyard
        cb.door(cx - 4, 1, cz - 2, "dark_oak_door", "west")

    # Interior tower furnishings (watchroom barrels, lanterns, chests)
    for fy in (1, 10, 15):
        cb.set(cx + 2, fy, cz - 2, "barrel[facing=up]")
        cb.set(cx - 2, fy, cz + 2, "chest[facing=north]")
    cb.hanging_lantern(cx - 2, 7, cz - 2, chain_len=1)
    cb.hanging_lantern(cx + 2, 12, cz + 2, chain_len=1)
    cb.hanging_lantern(cx - 2, 17, cz - 2, chain_len=1)

    # Overhanging machicolation & battlement crown (11x11 chamfered at y=19..22)
    for x in range(cx - 5, cx + 6):
        for z in range(cz - 5, cz + 6):
            if not in_chamfer(x, z, 5):
                continue
            dx, dz = abs(x - cx), abs(z - cz)
            is_outer = (dx == 5 or dz == 5 or (dx == 4 and dz == 4))
            if is_outer:
                # Corbel support at y=19
                if dx == 5:
                    f = "east" if x < cx else "west"
                    cb.set(x, 19, z, f"stone_brick_stairs[facing={f},half=top]")
                elif dz == 5:
                    f = "south" if z < cz else "north"
                    cb.set(x, 19, z, f"stone_brick_stairs[facing={f},half=top]")
                else:
                    cb.set(x, 19, z, "stone_bricks")
                # Parapet wall y=20..21
                cb.set(x, 20, z, stone_tex(x, 20, z))
                if (x + z) % 2 == 0:
                    cb.set(x, 21, z, "stone_bricks")
                    cb.set(x, 22, z, "stone_brick_slab[type=bottom]")

    # Corner pillars supporting steep conical deepslate-tile spire (y=20..30)
    for dx, dz in ((-3, -3), (3, -3), (-3, 3), (3, 3)):
        cb.fill(cx + dx, 20, cz + dz, cx + dx, 23, cz + dz, "dark_oak_log")
    # Hanging lanterns on roof battlement
    for dx, dz in ((-3, 0), (3, 0), (0, -3), (0, 3)):
        cb.set(cx + dx, 23, cz + dz, "dark_oak_slab[type=top]")
        cb.set(cx + dx, 22, cz + dz, "lantern[hanging=true]")

    # Steep octagonal/conical deepslate-tile spire (y=23..30), solidly face-connected
    spire_radii = [(23, 5), (24, 4), (25, 4), (26, 3), (27, 3), (28, 2), (29, 1), (30, 0)]
    for sy, r in spire_radii:
        for x in range(cx - r, cx + r + 1):
            for z in range(cz - r, cz + r + 1):
                dx, dz = abs(x - cx), abs(z - cz)
                if r >= 2 and (dx + dz) > 2 * r - 1:
                    continue
                is_edge = (dx == r or dz == r or (r >= 2 and dx + dz == 2 * r - 1))
                is_inner_collar = (dx == r - 1 or dz == r - 1)
                if sy == 23 or is_edge or is_inner_collar or r <= 1:
                    if r == 0 or not is_edge:
                        cb.set(x, sy, z, "deepslate_tiles")
                    elif dx == r and dz < r:
                        f = "east" if x < cx else "west"
                        cb.set(x, sy, z, f"deepslate_tile_stairs[facing={f},half=bottom]")
                    elif dz == r and dx < r:
                        f = "south" if z < cz else "north"
                        cb.set(x, sy, z, f"deepslate_tile_stairs[facing={f},half=bottom]")
                    else:
                        cb.set(x, sy, z, "deepslate_tiles")

    # Finial flagpole + banner on spire peak
    cb.set(cx, 31, cz, "gold_block")
    cb.set(cx, 32, cz, "iron_bars")
    cb.set(cx, 33, cz, "iron_bars")
    cb.set(cx, 34, cz, "red_wool")
    cb.set(cx + 1, 34, cz, "yellow_wool")
    # Outer wall banners on upper tower faces
    for dx, dz, f in ((0, -5, "north"), (0, 5, "south"), (-5, 0, "west"), (5, 0, "east")):
        # Attach to y=16 at dx/dz * 4/5
        wx = cx + (dx // 5) * 4
        wz = cz + (dz // 5) * 4
        bx = cx + dx
        bz = cz + dz
        if cb.in_bounds(bx, 15, bz) and is_solid_support(cb.get(wx, 15, wz)):
            cb.wall_banner(bx, 15, bz, f, "red", ROYAL_BANNER_NBT)


def build_gatehouse(cb: CastleBuilder):
    """Grand South Gatehouse (x=24..39, z=52..60) with drawbridge, iron chains, vaulted arch, portcullis, winch room, twin towers."""
    # Drawbridge over South Moat (x=29..34, z=60..63)
    # Stone bridge piers in moat at y=0
    cb.fill(29, 0, 60, 34, 0, 63, "stone_bricks")
    # Raised timber drawbridge deck at y=1
    for z in range(60, 63):
        cb.set(29, 1, z, "stone_bricks")
        cb.set(34, 1, z, "stone_bricks")
        for x in range(30, 34):
            cb.set(x, 1, z, "spruce_planks" if (x + z) % 2 == 0 else "oak_planks")
        cb.set(29, 2, z, "stone_brick_wall")
        cb.set(34, 2, z, "stone_brick_wall")
    # Smooth step-down stairs at z=63
    for x in range(30, 34):
        cb.set(x, 1, 63, "stone_brick_stairs[facing=north,half=bottom]")
    # Entrance lantern pillars at z=63, x=29 and x=34
    for px in (29, 34):
        cb.fill(px, 1, 63, px, 3, 63, "stone_bricks")
        cb.set(px, 4, 63, "chiseled_stone_bricks")
        cb.set(px, 5, 63, "lantern[hanging=false]")
        cb.wall_banner(px, 3, 62 if px == 29 else 62, "north", "red", ROYAL_BANNER_NBT)  # Wait: attach on south? z=64 out of bounds! Attach on inner side!

    # Twin Gate Towers: West (x=24..29, z=53..60) and East (x=34..39, z=53..60)
    for tx0, tx1, side in ((24, 29, "W"), (34, 39, "E")):
        for y in range(0, 22):
            for x in range(tx0, tx1 + 1):
                for z in range(53, 61):
                    # Chamfer south-most corners
                    if z == 60 and x in (tx0, tx1):
                        continue
                    is_wall = (x in (tx0, tx1) or z in (53, 60) or (z == 59 and x in (tx0, tx1)))
                    if y == 0 or y == 9 or y == 15 or y == 21:
                        cb.set(x, y, z, stone_tex(x, y, z))
                    elif is_wall:
                        if y in (5, 10, 16):
                            cb.set(x, y, z, "chiseled_stone_bricks")
                        else:
                            cb.set(x, y, z, stone_tex(x, y, z))
                    else:
                        cb.set(x, y, z, "air")

        # Overhanging battlements at y=21..23
        for x in range(tx0 - 1, tx1 + 2):
            for z in range(52, 62):
                if z == 61 and x in (tx0 - 1, tx0, tx1, tx1 + 1):
                    continue
                if z == 60 and x in (tx0 - 1, tx1 + 1):
                    continue
                if z == 52 and x in (tx0 - 1, tx1 + 1):
                    continue
                is_ring = (x in (tx0 - 1, tx1 + 1) or z in (52, 61) or (z == 60 and x in (tx0, tx1)))
                if is_ring:
                    cb.set(x, 21, z, "stone_bricks")
                    cb.set(x, 22, z, stone_tex(x, 22, z))
                    if (x + z) % 2 == 0:
                        cb.set(x, 23, z, "stone_bricks")
                        cb.set(x, 24, z, "stone_brick_slab[type=bottom]")

        # Steep pyramidal slate roof on each gate tower (y=23..29)
        tcx = (tx0 + tx1) / 2.0
        tcz = 56.5
        for ry, rad in ((23, 3.5), (24, 3.0), (25, 2.5), (26, 2.0), (27, 1.5), (28, 1.0), (29, 0.5)):
            for x in range(tx0, tx1 + 1):
                for z in range(53, 61):
                    if abs(x - tcx) <= rad and abs(z - tcz) <= rad + 0.5:
                        cb.set(x, ry, z, "deepslate_tiles")
        # Spire finial
        fx = tx0 + 2 if side == "W" else tx1 - 2
        cb.set(fx, 30, 56, "gold_block")
        cb.set(fx, 31, 56, "iron_bars")
        cb.set(fx, 32, 56, "iron_bars")
        cb.set(fx, 33, 56, "red_wool")

        # Arrow slits on South face (z=60)
        for wy in (4, 12, 17):
            cb.set(tx0 + 2, wy, 60, "iron_bars")
            cb.set(tx0 + 2, wy + 1, 60, "iron_bars")
            cb.set(tx0 + 3, wy, 60, "iron_bars")
            cb.set(tx0 + 3, wy + 1, 60, "iron_bars")

        # Banners on South face of gate towers (attached to z=60 at z=61)
        cb.wall_banner(tx0 + 2, 10, 61, "south", "red", ROYAL_BANNER_NBT)
        cb.wall_banner(tx0 + 3, 10, 61, "south", "red", ROYAL_BANNER_NBT)

    # Drawbridge iron chains connected cleanly to gatehouse south face!
    # Vertical + stepped iron chains from bridge posts (x=29,34, z=61) up to gatehouse wall (z=60, y=5..8)
    for px in (29, 34):
        cb.set(px, 3, 61, "iron_chain[axis=y]")
        cb.set(px, 4, 61, "iron_chain[axis=y]")
        cb.set(px, 4, 60, "iron_chain[axis=z]")
        cb.set(px, 5, 60, "iron_chain[axis=y]")
        cb.set(px, 6, 60, "iron_chain[axis=y]")

    # Central Gate Bridge Structure (x=30..33, z=53..59)
    # Vaulted ceiling at y=7..9, Winch chamber at y=10..15, Roof deck at y=16..18
    cb.fill_fn(30, 7, 53, 33, 16, 59, lambda x, y, z: stone_tex(x, y, z))
    # Clear vaulted carriageway passage (x=30..33, y=1..6, z=53..59)
    cb.clear(30, 1, 53, 33, 6, 59)
    # Stone paved carriageway floor at y=0
    cb.fill_fn(30, 0, 52, 33, 0, 59, lambda x, y, z: courtyard_tex(x, z))
    # Gothic stone arches at outer (z=59), middle (z=56), and inner (z=53)
    for az in (53, 56, 59):
        cb.set(30, 6, az, "stone_brick_stairs[facing=west,half=top]")
        cb.set(33, 6, az, "stone_brick_stairs[facing=east,half=top]")
        cb.set(30, 5, az, "stone_brick_stairs[facing=west,half=top]")
        cb.set(33, 5, az, "stone_brick_stairs[facing=east,half=top]")
    # Raised Iron-Bars Portcullis at z=58 (teeth hanging at y=5..6 so y=1..4 is fully walkable!)
    cb.fill(30, 5, 58, 33, 6, 58, "iron_bars")
    cb.set(30, 4, 58, "iron_bars")
    cb.set(33, 4, 58, "iron_bars")
    # Open heavy dark oak gate leaves tucked neatly against side walls at z=54..55
    for gz in (54, 55):
        cb.fill(29, 1, gz, 29, 4, gz, "dark_oak_planks")
        cb.fill(34, 1, gz, 34, 4, gz, "dark_oak_planks")
    # Murder holes in ceiling (y=7..8) + lanterns in passage
    cb.set(31, 7, 56, "iron_bars")
    cb.set(32, 7, 56, "iron_bars")
    cb.hanging_lantern(31, 6, 54, chain_len=0)
    cb.hanging_lantern(32, 6, 54, chain_len=0)
    cb.hanging_lantern(31, 6, 58, chain_len=0)

    # Gatehouse Ground Floor Guard Rooms inside West & East Gate Towers (doorways facing courtyard z=53)
    cb.clear(26, 1, 53, 27, 3, 53)
    cb.double_door_x(26, 1, 53, "dark_oak_door", "north")
    cb.clear(36, 1, 53, 37, 3, 53)
    cb.double_door_x(36, 1, 53, "dark_oak_door", "north")
    # Furnish West Gate Guardroom (x=25..28, z=54..58, y=1..8)
    cb.fill(25, 0, 54, 28, 0, 58, "spruce_planks")
    cb.set(25, 1, 57, "barrel[facing=up]")
    cb.set(25, 1, 56, "chest[facing=east]")
    cb.set(28, 1, 57, "spruce_stairs[facing=south,half=top]")
    cb.set(28, 2, 57, "lantern[hanging=false]")
    # Furnish East Gate Guardroom + Ladder/Stairs up to Winch Room (y=1..10)
    cb.fill(35, 0, 54, 38, 0, 58, "spruce_planks")
    cb.set(38, 1, 57, "barrel[facing=up]")
    cb.set(38, 1, 56, "grindstone[face=floor,facing=west]")
    # Climbable ladder shaft in East Gate Tower (x=38, z=55, y=1..21)
    cb.clear(37, 9, 55, 38, 10, 55)
    cb.clear(37, 15, 55, 38, 16, 55)
    cb.clear(37, 21, 55, 38, 22, 55)
    for ly in range(1, 22):
        cb.set(38, ly, 55, "stone_bricks")
        cb.set(37, ly, 55, "ladder[facing=west]")

    # Upper Gatehouse Portcullis Winch Room (x=25..38, z=54..58, y=10..15)
    cb.clear(25, 10, 54, 38, 14, 58)
    cb.fill(25, 9, 54, 38, 9, 58, "spruce_planks")
    # Direct doorways onto West & East South Curtain Wall-Walks (z=56..57, y=10..12)
    cb.clear(24, 10, 56, 24, 12, 57)
    cb.clear(39, 10, 56, 39, 12, 57)
    # Portcullis Windlass Mechanism
    cb.fill(30, 12, 58, 33, 12, 58, "stripped_spruce_log[axis=x]")
    cb.set(30, 11, 58, "iron_chain[axis=y]")
    cb.set(30, 10, 58, "iron_chain[axis=y]")
    cb.set(33, 11, 58, "iron_chain[axis=y]")
    cb.set(33, 10, 58, "iron_chain[axis=y]")
    cb.set(29, 12, 58, "grindstone[face=wall,facing=west]")
    cb.set(34, 12, 58, "grindstone[face=wall,facing=east]")
    cb.set(31, 10, 57, "spruce_planks")
    cb.set(31, 11, 57, "spruce_planks")
    cb.set(31, 11, 56, "lever[face=wall,facing=north]")
    cb.set(32, 10, 57, "spruce_planks")
    cb.set(32, 11, 57, "spruce_planks")
    cb.set(32, 11, 56, "lever[face=wall,facing=north]")
    # Winch room guard table & lighting
    cb.set(27, 10, 55, "spruce_slab[type=top]")
    cb.set(27, 11, 55, "candle[candles=3,lit=true]")
    cb.set(26, 10, 55, "spruce_stairs[facing=east,half=bottom]")
    cb.hanging_lantern(31, 14, 55, chain_len=0)
    cb.hanging_lantern(27, 14, 57, chain_len=0)
    cb.hanging_lantern(36, 14, 57, chain_len=0)

    # Outer Gatehouse Heraldic Facade & Center Battlements (x=30..33, z=59, y=10..18)
    cb.clear(31, 11, 59, 32, 13, 59)
    cb.fill(31, 11, 59, 32, 13, 59, "yellow_stained_glass_pane")
    cb.set(31, 10, 59, "chiseled_stone_bricks")
    cb.set(32, 10, 59, "chiseled_stone_bricks")
    # Center roof battlement at y=16..18
    cb.fill(30, 16, 53, 33, 16, 59, "stone_bricks")
    for x in range(30, 34):
        cb.set(x, 17, 59, "stone_bricks")
        if x in (30, 33):
            cb.set(x, 18, 59, "stone_bricks")
            cb.set(x, 19, 59, "stone_brick_slab[type=bottom]")
        cb.set(x, 17, 53, "stone_brick_wall")
    # Door from East Tower upper chamber onto central gate roof deck (y=16..18)
    cb.clear(34, 16, 56, 34, 18, 57)
    cb.clear(29, 16, 56, 29, 18, 57)
    # Royal Banners flanking the inner courtyard gate arch
    cb.wall_banner(29, 6, 52, "north", "red", ROYAL_BANNER_NBT)
    cb.wall_banner(34, 6, 52, "north", "red", ROYAL_BANNER_NBT)


def build_courtyard(cb: CastleBuilder):
    """Central plaza, octagonal stone fountain, radial paths, planters with trees, archery training corner, supply cart."""
    # Geometric stone-brick pathways connecting Gatehouse, Fountain, Keep Stairs, West & East Wings
    cb.fill(30, 0, 38, 33, 0, 52, "stone_bricks")
    cb.fill(17, 0, 41, 46, 0, 42, "stone_bricks")
    cb.fill(17, 0, 23, 20, 0, 24, "stone_bricks")
    cb.fill(43, 0, 23, 46, 0, 24, "stone_bricks")

    # Central Octagonal Stone Fountain (x=29..34, z=43..48)
    for x in range(29, 35):
        for z in range(43, 49):
            corner = (x in (29, 34) and z in (43, 48))
            edge = (x in (29, 34) or z in (43, 48))
            if corner:
                cb.set(x, 1, z, "stone_brick_slab[type=bottom]")
            elif edge:
                cb.set(x, 1, z, "stone_bricks")
                if (x in (29, 34) and z in (44, 47)) or (z in (43, 48) and x in (30, 33)):
                    cb.set(x, 2, z, "stone_brick_slab[type=bottom]")
            else:
                cb.set(x, 0, z, "polished_andesite")
                cb.set(x, 1, z, "water")
    # Fountain central spire (x=31..32, z=45..46)
    cb.fill(31, 1, 45, 32, 2, 46, "chiseled_stone_bricks")
    cb.set(31, 3, 45, "stone_brick_wall")
    cb.set(32, 3, 46, "stone_brick_wall")
    cb.set(31, 3, 46, "water")
    cb.set(32, 3, 45, "water")
    cb.set(31, 4, 45, "stone_brick_slab[type=bottom]")
    cb.set(32, 4, 46, "stone_brick_slab[type=bottom]")
    # Fountain corner lantern posts
    for lx, lz in ((28, 43), (35, 43), (28, 48), (35, 48)):
        cb.set(lx, 1, lz, "stone_bricks")
        cb.set(lx, 2, lz, "stone_brick_wall")
        cb.set(lx, 3, lz, "iron_bars")
        cb.set(lx, 4, lz, "lantern[hanging=false]")

    # Two Landscaped Courtyard Tree Planters flanking the Keep Stairs (SW & SE of stairs)
    for px, pz in ((21, 36), (42, 36)):
        cb.fill(px - 1, 1, pz - 1, px + 1, 1, pz + 1, "stone_brick_slab[type=bottom]")
        cb.set(px, 0, pz, "grass_block")
        cb.set(px, 1, pz, "grass_block")
        cb.set(px, 2, pz, "oak_log")
        cb.set(px, 3, pz, "oak_log")
        cb.set(px, 4, pz, "oak_log")
        for dx in range(-1, 2):
            for dz in range(-1, 2):
                cb.set(px + dx, 4, pz + dz, "oak_leaves[persistent=true]")
                if abs(dx) + abs(dz) <= 1:
                    cb.set(px + dx, 5, pz + dz, "oak_leaves[persistent=true]")
        cb.set(px, 6, pz, "oak_leaves[persistent=true]")
        # Flowers around planter base
        cb.set(px - 1, 0, pz, "grass_block")
        cb.set(px - 1, 1, pz, "poppy")
        cb.set(px + 1, 0, pz, "grass_block")
        cb.set(px + 1, 1, pz, "blue_orchid")

    # SW Courtyard Training Yard (x=19..24, z=46..51)
    # Archery target on fence stand
    cb.set(20, 1, 50, "oak_fence")
    cb.set(20, 2, 50, "target")
    cb.set(20, 1, 49, "hay_block")
    cb.set(21, 1, 50, "hay_block")
    # Sparring weapon rack & grindstone
    cb.set(22, 1, 51, "grindstone[face=floor,facing=north]")
    cb.set(23, 1, 51, "anvil[facing=west]")
    cb.set(24, 1, 51, "barrel[facing=up]")
    cb.set(19, 1, 47, "hay_block")
    cb.set(19, 2, 47, "hay_block")
    cb.set(20, 1, 47, "barrel[facing=up]")

    # SE Courtyard Supply Cart & Flowerbeds (x=39..44, z=46..51)
    # Wooden Supply Cart (x=40..42, z=48..49)
    for cx in (40, 41, 42):
        cb.set(cx, 1, 48, "spruce_slab[type=top]")
        cb.set(cx, 1, 49, "spruce_slab[type=top]")
    cb.set(40, 2, 48, "hay_block")
    cb.set(41, 2, 48, "barrel[facing=up]")
    cb.set(42, 2, 49, "chest[facing=north]")
    cb.set(40, 1, 47, "dark_oak_trapdoor[facing=north,half=bottom,open=true]")
    cb.set(42, 1, 47, "dark_oak_trapdoor[facing=north,half=bottom,open=true]")
    cb.set(40, 1, 50, "dark_oak_trapdoor[facing=south,half=bottom,open=true]")
    cb.set(42, 1, 50, "dark_oak_trapdoor[facing=south,half=bottom,open=true]")
    cb.set(43, 1, 48, "oak_fence")
    cb.set(43, 1, 49, "oak_fence")
    # Raised Courtyard Garden Bed (x=39..43, z=52)
    for gx in range(39, 44):
        cb.set(gx, 0, 52, "grass_block")
        cb.set(gx, 1, 52, "poppy" if gx % 2 == 0 else "oxeye_daisy")


def build_west_wing(cb: CastleBuilder):
    """West Wing (x=9..16, z=14..51): Guard Barracks, Armory & Forge, War Room, Officers' Quarters, pitched slate roof."""
    # Structural shell: West attached to curtain wall (x=8), East facade x=16, North end z=14, South end z=51
    # Floors: Ground floor y=0 (wood/stone), Upper floor y=6 (oak planks), Ceiling y=12
    # Exterior walls
    for z in range(14, 52):
        for y in range(1, 13):
            # Ground floor x=16 is stone bricks; Upper floor x=16 is medieval timber-frame (dark oak logs + white terracotta)
            if y <= 6:
                if z in (14, 22, 32, 41, 51):
                    cb.set(16, y, z, "stone_bricks")
                else:
                    cb.set(16, y, z, stone_tex(16, y, z))
            else:
                if y == 7 or y == 12 or z in (14, 20, 26, 32, 38, 44, 51):
                    cb.set(16, y, z, "stripped_dark_oak_log[axis=y]" if y not in (7, 12) else "stripped_dark_oak_log[axis=z]")
                else:
                    cb.set(16, y, z, "calcite")
        # Clear interior x=9..15
        cb.clear(9, 1, z, 15, 12, z)

    # North & South gable end walls (z=14 and z=51)
    for gz in (14, 51):
        cb.fill_fn(9, 1, gz, 16, 12, gz, lambda x, y, z: stone_tex(x, y, z))
    # Interior dividing wall at z=32 (between Barracks and Armory on ground floor, War Room & Officers on upper)
    cb.fill(9, 1, 32, 15, 5, 32, "stone_bricks")
    cb.clear(12, 1, 32, 13, 3, 32)  # Walkable archway between Barracks and Armory!
    cb.fill(9, 7, 32, 15, 11, 32, "stripped_oak_log[axis=y]")
    cb.clear(12, 7, 32, 13, 9, 32)  # Walkable archway between War Room and Officers' Quarters!

    # Floors & Ceilings
    cb.fill(9, 0, 15, 15, 0, 31, "polished_andesite")   # Armory stone floor
    cb.fill(9, 0, 33, 15, 0, 50, "spruce_planks")       # Barracks warm wood floor
    cb.fill(9, 6, 15, 15, 6, 50, "oak_planks")          # Upper floor
    cb.fill(9, 12, 15, 15, 12, 50, "spruce_planks")     # Upper ceiling
    # Exposed timber ceiling beams on ground floor (y=5)
    for bz in range(18, 50, 4):
        cb.fill(9, 5, bz, 15, 5, bz, "stripped_dark_oak_log[axis=x]")

    # Courtyard Doorways (East facade x=16)
    # Barracks double door (z=41..42)
    cb.clear(16, 1, 41, 16, 3, 42)
    cb.double_door_z(16, 1, 41, "dark_oak_door", "east")
    cb.set(17, 3, 40, "lantern[hanging=false]")  # Wait: needs support! Put on stone wall bracket!
    cb.set(17, 1, 40, "stone_brick_wall")
    cb.set(17, 2, 40, "stone_brick_wall")
    cb.set(17, 3, 40, "lantern[hanging=false]")
    cb.set(17, 1, 43, "stone_brick_wall")
    cb.set(17, 2, 43, "stone_brick_wall")
    cb.set(17, 3, 43, "lantern[hanging=false]")
    # Armory double door (z=23..24)
    cb.clear(16, 1, 23, 16, 3, 24)
    cb.double_door_z(16, 1, 23, "dark_oak_door", "east")

    # Courtyard Windows on Ground (y=2..4) and Upper (y=8..10)
    for wz in (18, 28, 36, 47):
        cb.fill(16, 2, wz, 16, 3, wz + 1, "glass_pane")
        cb.set(16, 1, wz, "stone_brick_stairs[facing=west,half=top]")
        cb.set(16, 1, wz + 1, "stone_brick_stairs[facing=west,half=top]")
    for wz in (16, 22, 28, 34, 40, 46):
        cb.fill(16, 8, wz + 1, 16, 10, wz + 2, "glass_pane")

    # ---- ROOM 1: GUARD BARRACKS (Ground South: x=9..15, z=33..50, y=1..5) ----
    # 6 Guard Beds with footlocker chests along West Wall (x=9..10) & South Wall (z=49..50)
    for bz in (34, 37, 45, 48):
        color = "red" if bz in (34, 45) else "blue"
        cb.bed(10, 1, bz, color, "west")  # foot at x=10, head at x=9
        cb.set(11, 1, bz, "chest[facing=east]")
    # Two additional beds on South-East side
    cb.bed(14, 1, 49, "red", "south")  # foot z=49, head z=50
    cb.set(14, 1, 48, "chest[facing=north]")
    # Barracks Stone Fireplace against West Wall (x=9, z=40..42)
    cb.fill(9, 1, 40, 9, 4, 42, "stone_bricks")
    cb.clear(9, 1, 41, 9, 2, 41)
    cb.set(9, 1, 41, "campfire[lit=true]")
    cb.set(9, 2, 41, "iron_bars")
    cb.set(10, 3, 40, "stone_brick_stairs[facing=west,half=top]")
    cb.set(10, 3, 41, "stone_brick_stairs[facing=west,half=top]")
    cb.set(10, 3, 42, "stone_brick_stairs[facing=west,half=top]")
    # Chimney rising cleanly through upper floor & roof
    cb.fill(9, 5, 41, 9, 18, 41, "stone_bricks")
    cb.set(9, 19, 41, "campfire[lit=true]")  # Chimney smoke!
    # Barracks Mess Table (x=13, z=36..40) with benches & mugs
    for tz in range(36, 40):
        cb.set(13, 1, tz, "spruce_planks" if tz in (36, 39) else "spruce_slab[type=top]")
        cb.set(12, 1, tz, "spruce_stairs[facing=east,half=bottom]")
        cb.set(14, 1, tz, "spruce_stairs[facing=west,half=bottom]")
    cb.set(13, 2, 36, "flower_pot")
    cb.set(13, 2, 38, "candle[candles=3,lit=true]")
    cb.set(13, 2, 39, "cake")
    # Weapon rack & barrels near door
    cb.set(15, 1, 34, "barrel[facing=up]")
    cb.set(15, 2, 34, "barrel[facing=up]")
    cb.set(15, 1, 35, "grindstone[face=floor,facing=west]")
    cb.hanging_lantern(12, 4, 36, chain_len=1)
    cb.hanging_lantern(12, 4, 44, chain_len=1)
    cb.hanging_lantern(12, 4, 49, chain_len=1)

    # ---- ROOM 2: ARMORY & CASTLE FORGE (Ground North: x=9..15, z=15..31, y=1..5) ----
    # Active Stone Forge against West Wall (x=9..10, z=21..25)
    cb.fill(9, 1, 21, 9, 5, 25, "deepslate_bricks")
    cb.set(9, 1, 22, "blast_furnace[facing=east,lit=true]")
    cb.set(9, 1, 24, "blast_furnace[facing=east,lit=true]")
    cb.set(9, 1, 23, "campfire[lit=true]")
    cb.set(9, 2, 23, "iron_bars")
    cb.set(10, 3, 22, "deepslate_brick_stairs[facing=west,half=top]")
    cb.set(10, 3, 23, "deepslate_brick_stairs[facing=west,half=top]")
    cb.set(10, 3, 24, "deepslate_brick_stairs[facing=west,half=top]")
    cb.fill(9, 6, 23, 9, 18, 23, "deepslate_bricks")  # Forge chimney!
    cb.set(9, 19, 23, "campfire[lit=true]")
    # Quench trough, anvils, smithing table, grindstone
    cb.set(11, 1, 22, "water_cauldron[level=3]")
    cb.set(11, 1, 24, "anvil[facing=north]")
    cb.set(12, 1, 23, "smithing_table")
    cb.set(11, 1, 25, "grindstone[face=floor,facing=east]")
    # Armor & Weapons Display Bays along South-West & East Armory walls
    for az, mat in ((27, "iron"), (29, "golden"), (31, "chainmail")):
        cb.set(10, 1, az, "polished_deepslate")
        cb.add_armor_stand(10.5, 2.0, az + 0.5, -90.0, armor=mat, weapon="iron_sword")
    cb.set(14, 1, 29, "fletching_table")
    cb.set(14, 1, 30, "barrel[facing=up]")
    cb.set(15, 1, 30, "barrel[facing=up]")
    cb.set(15, 1, 28, "chest[facing=west]")
    cb.set(15, 1, 27, "chest[facing=west]")
    cb.hanging_lantern(12, 4, 21, chain_len=1)
    cb.hanging_lantern(12, 4, 28, chain_len=1)

    # Interior Oak Staircase in Armory North Bay (x=13..14, z=15..20) climbing y=1 -> y=7!
    for i in range(6):
        sy = 1 + i
        sz = 20 - i
        # Clear floor opening & headroom above stairs
        cb.clear(13, sy, sz, 14, min(sy + 3, 11), sz)
        cb.set(13, sy, sz, "oak_stairs[facing=north,half=bottom]")
        cb.set(14, sy, sz, "oak_stairs[facing=north,half=bottom]")
        if i > 0:
            cb.set(13, sy - 1, sz, "oak_stairs[facing=south,half=top]")
            cb.set(14, sy - 1, sz, "oak_stairs[facing=south,half=top]")
    cb.clear(13, 7, 15, 14, 10, 16)  # Clean arrival landing at y=7!

    # ---- ROOM 3: WAR ROOM (Upper North: x=9..15, z=15..31, y=7..11) ----
    # Giant Strategic Map Table (x=11..13, z=23..28)
    for mx in range(11, 14):
        for mz in range(23, 29):
            cb.set(mx, 7, mz, "spruce_planks" if (mx in (11, 13) and mz in (23, 28)) else "dark_oak_slab[type=top]")
            # Terrain carpets on map table
            if mx == 12 and mz in (25, 26):
                cb.set(mx, 8, mz, "light_blue_carpet")
            elif (mx + mz) % 2 == 0:
                cb.set(mx, 8, mz, "green_carpet")
            else:
                cb.set(mx, 8, mz, "lime_carpet")
    cb.set(11, 8, 23, "candle[candles=3,lit=true]")
    cb.set(13, 8, 28, "candle[candles=2,lit=true]")
    # Chairs around War Table
    cb.set(10, 7, 25, "dark_oak_stairs[facing=east,half=bottom]")
    cb.set(10, 7, 27, "dark_oak_stairs[facing=east,half=bottom]")
    cb.set(14, 7, 25, "dark_oak_stairs[facing=west,half=bottom]")
    cb.set(14, 7, 27, "dark_oak_stairs[facing=west,half=bottom]")
    cb.set(12, 7, 29, "dark_oak_stairs[facing=north,half=bottom]")
    # War Room Bookshelves, Cartography Table & Banners
    cb.set(10, 7, 19, "cartography_table")
    cb.set(10, 7, 20, "lectern[facing=east]")
    cb.fill(10, 7, 15, 10, 9, 17, "bookshelf")
    cb.wall_banner(9, 9, 25, "east", "red", ROYAL_BANNER_NBT)
    cb.hanging_lantern(12, 11, 20, chain_len=0)
    cb.hanging_lantern(12, 11, 26, chain_len=0)

    # ---- ROOM 4: OFFICERS' QUARTERS (Upper South: x=9..15, z=33..50, y=7..11) ----
    # Direct Stairs up to West Curtain Wall-Walk (y=7 -> y=10) at x=9..10, z=34..36!
    for i in range(3):
        cb.set(10, 7 + i, 34 + i, "stone_brick_stairs[facing=south,half=bottom]")
        if i > 0:
            cb.set(10, 6 + i, 34 + i, "stone_bricks")
        cb.clear(10, 8 + i, 34 + i, 10, 11, 34 + i)
    cb.set(9, 9, 37, "stone_bricks")
    cb.set(10, 9, 37, "stone_bricks")
    # Punch doorway through West Curtain Wall (x=8, z=37, y=10..12) onto West Wall-Walk!
    cb.clear(8, 10, 37, 8, 12, 38)
    cb.clear(9, 10, 37, 9, 11, 38)
    # Two private Officer Beds + Desks + Carpets + Wardrobes
    cb.bed(11, 7, 45, "red", "west")
    cb.set(10, 7, 44, "barrel[facing=up]")
    cb.set(10, 8, 44, "lantern[hanging=false]")
    cb.bed(11, 7, 49, "blue", "west")
    cb.set(10, 7, 48, "chest[facing=east]")
    cb.fill(12, 7, 45, 14, 7, 49, "red_carpet")
    # Officer Writing Desk
    cb.set(15, 7, 44, "spruce_stairs[facing=north,half=top]")
    cb.set(15, 7, 45, "spruce_slab[type=top]")
    cb.set(15, 7, 46, "spruce_stairs[facing=south,half=top]")
    cb.set(15, 8, 45, "candle[candles=2,lit=true]")
    cb.set(15, 8, 44, "potted_fern")
    cb.set(14, 7, 45, "spruce_stairs[facing=east,half=bottom]")
    cb.set(14, 7, 39, "bookshelf")
    cb.set(14, 8, 39, "bookshelf")
    cb.hanging_lantern(12, 11, 41, chain_len=0)
    cb.hanging_lantern(12, 11, 47, chain_len=0)

    # Steep Pitched Deepslate Tile Roof on West Wing (y=13..17)
    for step in range(5):
        ry = 13 + step
        lx = 9 + step
        rx = 16 - step
        if lx <= rx:
            for z in range(14, 52):
                if z in (14, 51):
                    cb.fill(lx, ry, z, rx, ry, z, "stone_bricks")
                else:
                    cb.set(lx, ry, z, "deepslate_tile_stairs[facing=east,half=bottom]")
                    cb.set(rx, ry, z, "deepslate_tile_stairs[facing=west,half=bottom]")
                    if lx + 1 <= rx - 1:
                        cb.fill(lx + 1, ry, z, rx - 1, ry, z, "spruce_planks" if step < 4 else "deepslate_tiles")
    # Roof ridge cap at y=17, x=12..13
    cb.fill(12, 17, 14, 13, 17, 51, "deepslate_tile_slab[type=bottom]")
    # Keep chimneys piercing cleanly above roof
    cb.fill(9, 13, 23, 9, 18, 23, "deepslate_bricks")
    cb.set(9, 19, 23, "campfire[lit=true]")
    cb.fill(9, 13, 41, 9, 18, 41, "stone_bricks")
    cb.set(9, 19, 41, "campfire[lit=true]")


def build_east_wing(cb: CastleBuilder):
    """East Wing (x=47..54, z=14..51): Kitchen & Pantry, Steward's Hall, Castle Chapel, Scriptorium, pitched slate roof."""
    for z in range(14, 52):
        for y in range(1, 13):
            if y <= 6:
                if z in (14, 22, 32, 41, 51):
                    cb.set(47, y, z, "stone_bricks")
                else:
                    cb.set(47, y, z, stone_tex(47, y, z))
            else:
                if y == 7 or y == 12 or z in (14, 20, 26, 32, 38, 44, 51):
                    cb.set(47, y, z, "stripped_dark_oak_log[axis=y]" if y not in (7, 12) else "stripped_dark_oak_log[axis=z]")
                else:
                    cb.set(47, y, z, "calcite")
        cb.clear(48, 1, z, 54, 12, z)

    for gz in (14, 51):
        cb.fill_fn(47, 1, gz, 54, 12, gz, lambda x, y, z: stone_tex(x, y, z))

    # Dividing walls: z=32 (Kitchen vs Steward's Hall) and z=44 (Kitchen vs Walk-in Pantry)
    cb.fill(48, 1, 32, 54, 5, 32, "stone_bricks")
    cb.clear(50, 1, 32, 51, 3, 32)
    cb.fill(48, 1, 44, 54, 5, 44, "spruce_planks")
    cb.clear(50, 1, 44, 51, 3, 44)  # Walk-in Pantry archway!
    # Upper floor dividing wall at z=29 (Scriptorium vs Chapel)
    cb.fill(48, 7, 29, 54, 11, 29, "stripped_oak_log[axis=y]")
    cb.clear(50, 7, 29, 51, 9, 29)

    # Floors & Ceilings
    cb.fill(48, 0, 15, 54, 0, 50, "cobblestone")
    for x in range(48, 55):
        for z in range(33, 44):
            cb.set(x, 0, z, "polished_andesite" if ((x // 2) + (z // 2)) % 2 == 0 else "stone_bricks")
    cb.fill(48, 6, 15, 54, 6, 50, "oak_planks")
    cb.fill(48, 12, 15, 54, 12, 50, "spruce_planks")
    for bz in range(18, 50, 4):
        cb.fill(48, 5, bz, 54, 5, bz, "stripped_dark_oak_log[axis=x]")

    # Courtyard Doorways (West facade x=47)
    cb.clear(47, 1, 41, 47, 3, 42)
    cb.double_door_z(47, 1, 41, "dark_oak_door", "west")
    for lz in (40, 43):
        cb.set(46, 1, lz, "stone_brick_wall")
        cb.set(46, 2, lz, "stone_brick_wall")
        cb.set(46, 3, lz, "lantern[hanging=false]")
    cb.clear(47, 1, 23, 47, 3, 24)
    cb.double_door_z(47, 1, 23, "dark_oak_door", "west")

    # Ground Windows & Chapel Stained Glass Lancet Windows!
    for wz in (18, 28, 36, 47):
        cb.fill(47, 2, wz, 47, 3, wz + 1, "glass_pane")
        cb.set(47, 1, wz, "stone_brick_stairs[facing=east,half=top]")
        cb.set(47, 1, wz + 1, "stone_brick_stairs[facing=east,half=top]")
    for wz in (16, 22):
        cb.fill(47, 8, wz + 1, 47, 10, wz + 2, "glass_pane")
    # Chapel stained glass windows (z=33..49)
    stained = ["blue_stained_glass_pane", "yellow_stained_glass_pane", "red_stained_glass_pane", "purple_stained_glass_pane"]
    for idx, wz in enumerate((33, 39, 45)):
        cb.set(47, 8, wz + 1, stained[idx % 4])
        cb.set(47, 9, wz + 1, stained[(idx + 1) % 4])
        cb.set(47, 10, wz + 1, "yellow_stained_glass_pane")
        cb.set(47, 8, wz + 2, stained[(idx + 2) % 4])
        cb.set(47, 9, wz + 2, stained[(idx + 1) % 4])
        cb.set(47, 10, wz + 2, "yellow_stained_glass_pane")

    # ---- ROOM 5: CASTLE KITCHEN (Ground South: x=48..54, z=33..43, y=1..5) ----
    # Huge Stone Cooking Hearth against East Wall (x=54, z=36..41)
    cb.fill(54, 1, 36, 54, 5, 41, "stone_bricks")
    cb.set(54, 1, 37, "smoker[facing=west,lit=true]")
    cb.set(54, 1, 38, "campfire[lit=true]")
    cb.set(54, 1, 39, "smoker[facing=west,lit=true]")
    cb.set(54, 1, 40, "campfire[lit=true]")
    cb.set(54, 2, 38, "iron_bars")
    cb.set(54, 2, 40, "iron_bars")
    for hz in range(36, 42):
        cb.set(53, 3, hz, "stone_brick_stairs[facing=east,half=top]")
    cb.fill(54, 6, 38, 54, 18, 39, "stone_bricks")  # Kitchen chimney!
    cb.set(54, 19, 38, "campfire[lit=true]")
    # Central Butcher & Prep Island (x=50..51, z=36..40)
    for pz in range(36, 41):
        cb.set(50, 1, pz, "stripped_oak_log[axis=y]" if pz % 2 == 0 else "crafting_table")
        cb.set(51, 1, pz, "polished_andesite")
    cb.set(50, 2, 36, "cake")
    cb.set(51, 2, 37, "flower_pot")
    cb.set(50, 2, 38, "candle[candles=2,lit=true]")
    cb.set(51, 2, 39, "cake")
    cb.set(50, 2, 40, "decorated_pot")
    # Washing Sink & Oven on North Kitchen Wall (z=33)
    cb.set(52, 1, 33, "water_cauldron[level=3]")
    cb.set(52, 2, 33, "tripwire_hook[facing=south]")
    cb.set(53, 1, 33, "furnace[facing=south,lit=true]")
    cb.set(49, 1, 33, "barrel[facing=up]")
    # Hanging pot rack & lanterns
    cb.hanging_lantern(50, 4, 37, chain_len=1)
    cb.hanging_lantern(51, 4, 41, chain_len=1)

    # ---- ROOM 6: WALK-IN PANTRY (Ground South-End: x=48..54, z=45..50, y=1..5) ----
    for pz in range(45, 51):
        cb.set(54, 1, pz, "barrel[facing=west]")
        cb.set(54, 2, pz, "barrel[facing=west]")
        cb.set(54, 3, pz, "spruce_slab[type=bottom]")
    cb.set(48, 1, 46, "hay_block")
    cb.set(48, 2, 46, "hay_block")
    cb.set(48, 1, 47, "hay_block")
    cb.set(48, 1, 48, "pumpkin")
    cb.set(48, 1, 49, "melon")
    cb.set(49, 1, 50, "chest[facing=north]")
    cb.set(50, 1, 50, "chest[facing=north]")
    cb.set(52, 1, 50, "decorated_pot")
    cb.set(53, 1, 50, "decorated_pot")
    cb.set(52, 1, 47, "spruce_planks")
    cb.set(52, 2, 47, "cake")
    cb.hanging_lantern(51, 4, 47, chain_len=1)

    # ---- ROOM 7: STEWARD'S HALL & WINE CELLAR (Ground North: x=48..54, z=15..31, y=1..5) ----
    # Wine Barrel Racks along East Wall (x=54, z=22..30)
    for wz in range(22, 31):
        cb.set(54, 1, wz, "barrel[facing=west]")
        cb.set(54, 2, wz, "barrel[facing=west]")
        if wz % 2 == 0:
            cb.set(54, 3, wz, "barrel[facing=west]")
    # Tasting table & Brewing Station
    cb.fill(50, 1, 26, 51, 1, 28, "spruce_slab[type=top]")
    cb.set(50, 2, 26, "decorated_pot")
    cb.set(51, 2, 27, "brewing_stand")
    cb.set(50, 2, 28, "candle[candles=3,lit=true]")
    cb.set(49, 1, 27, "spruce_stairs[facing=east,half=bottom]")
    cb.set(52, 1, 27, "spruce_stairs[facing=west,half=bottom]")
    cb.hanging_lantern(51, 4, 25, chain_len=1)
    cb.hanging_lantern(51, 4, 19, chain_len=1)

    # Interior Oak Staircase in Steward's Hall North Bay (x=49..50, z=15..20) climbing y=1 -> y=7!
    for i in range(6):
        sy = 1 + i
        sz = 20 - i
        cb.clear(49, sy, sz, 50, min(sy + 3, 11), sz)
        cb.set(49, sy, sz, "oak_stairs[facing=north,half=bottom]")
        cb.set(50, sy, sz, "oak_stairs[facing=north,half=bottom]")
        if i > 0:
            cb.set(49, sy - 1, sz, "oak_stairs[facing=south,half=top]")
            cb.set(50, sy - 1, sz, "oak_stairs[facing=south,half=top]")
    cb.clear(49, 7, 15, 50, 10, 16)

    # ---- ROOM 8: SCRIPTORIUM & ALCHEMIST'S STUDY (Upper North: x=48..54, z=15..28, y=7..11) ----
    cb.fill(54, 7, 16, 54, 9, 25, "bookshelf")
    cb.set(54, 8, 19, "chiseled_bookshelf[facing=west,slot_0_occupied=true,slot_1_occupied=true,slot_2_occupied=true]")
    cb.set(54, 8, 22, "chiseled_bookshelf[facing=west,slot_0_occupied=true,slot_3_occupied=true,slot_4_occupied=true]")
    # Writing & Alchemy desks
    cb.set(51, 7, 22, "spruce_planks")
    cb.set(51, 8, 22, "brewing_stand")
    cb.set(51, 7, 23, "water_cauldron[level=3]")
    cb.set(51, 7, 24, "spruce_planks")
    cb.set(51, 8, 24, "candle[candles=3,lit=true]")
    cb.set(50, 7, 24, "spruce_stairs[facing=east,half=bottom]")
    cb.set(52, 7, 26, "lectern[facing=north]")
    cb.fill(49, 7, 21, 52, 7, 27, "blue_carpet")
    cb.set(51, 7, 22, "spruce_planks")  # restore desk over carpet
    cb.set(51, 7, 23, "water_cauldron[level=3]")
    cb.set(51, 7, 24, "spruce_planks")
    cb.set(50, 7, 24, "spruce_stairs[facing=east,half=bottom]")
    cb.set(52, 7, 26, "lectern[facing=north]")
    cb.hanging_lantern(51, 11, 20, chain_len=0)
    cb.hanging_lantern(51, 11, 26, chain_len=0)

    # ---- ROOM 9: CASTLE CHAPEL (Upper South: x=48..54, z=30..50, y=7..11) ----
    # Direct Wall-Walk Stairs at x=53..54, z=31..34 climbing y=7 -> y=10 onto East Wall-Walk!
    for i in range(3):
        cb.set(53, 7 + i, 31 + i, "stone_brick_stairs[facing=south,half=bottom]")
        if i > 0:
            cb.set(53, 6 + i, 31 + i, "stone_bricks")
        cb.clear(53, 8 + i, 31 + i, 53, 11, 31 + i)
    cb.set(53, 9, 34, "stone_bricks")
    cb.set(54, 9, 34, "stone_bricks")
    cb.clear(55, 10, 34, 55, 12, 35)  # East Curtain Wall doorway onto East Wall-Walk!
    cb.clear(54, 10, 34, 54, 11, 35)
    # Red carpet central aisle (x=51, z=31..46)
    for cz in range(31, 47):
        cb.set(51, 7, cz, "red_carpet")
    # Dark oak pews on both sides of aisle
    for pz in (36, 39, 42, 45):
        cb.set(49, 7, pz, "dark_oak_stairs[facing=south,half=bottom]")
        cb.set(50, 7, pz, "dark_oak_stairs[facing=south,half=bottom]")
        cb.set(52, 7, pz, "dark_oak_stairs[facing=south,half=bottom]")
        cb.set(53, 7, pz, "dark_oak_stairs[facing=south,half=bottom]")
    # Raised Sanctuary Dais & Ornate Altar (z=47..50)
    cb.fill(48, 7, 47, 54, 7, 50, "polished_andesite")
    cb.set(51, 7, 47, "stone_brick_stairs[facing=south,half=bottom]")
    cb.set(50, 8, 49, "quartz_pillar")
    cb.set(51, 8, 49, "gold_block")
    cb.set(52, 8, 49, "quartz_pillar")
    cb.set(50, 9, 49, "white_candle[candles=3,lit=true]")
    cb.set(51, 9, 49, "lectern[facing=north]")
    cb.set(52, 9, 49, "white_candle[candles=3,lit=true]")
    cb.wall_banner(51, 10, 50, "north", "red", ROYAL_BANNER_NBT)
    cb.hanging_lantern(51, 11, 37, chain_len=0)
    cb.hanging_lantern(51, 11, 44, chain_len=0)
    cb.hanging_lantern(51, 11, 48, chain_len=0)

    # Steep Pitched Deepslate Tile Roof on East Wing (y=13..17)
    for step in range(5):
        ry = 13 + step
        lx = 47 + step
        rx = 54 - step
        if lx <= rx:
            for z in range(14, 52):
                if z in (14, 51):
                    cb.fill(lx, ry, z, rx, ry, z, "stone_bricks")
                else:
                    cb.set(lx, ry, z, "deepslate_tile_stairs[facing=east,half=bottom]")
                    cb.set(rx, ry, z, "deepslate_tile_stairs[facing=west,half=bottom]")
                    if lx + 1 <= rx - 1:
                        cb.fill(lx + 1, ry, z, rx - 1, ry, z, "spruce_planks" if step < 4 else "deepslate_tiles")
    cb.fill(50, 17, 14, 51, 17, 51, "deepslate_tile_slab[type=bottom]")
    # Chapel Bell-Cote on South Gable!
    cb.fill(49, 17, 49, 49, 20, 49, "stone_bricks")
    cb.fill(52, 17, 49, 52, 20, 49, "stone_bricks")
    cb.fill(49, 20, 49, 52, 20, 49, "stone_bricks")
    cb.fill(49, 21, 49, 52, 21, 49, "deepslate_tile_slab[type=bottom]")
    cb.set(50, 19, 49, "bell[attachment=ceiling,facing=south]")
    # Kitchen chimney piercing cleanly above roof
    cb.fill(54, 13, 38, 54, 18, 39, "stone_bricks")
    cb.set(54, 19, 38, "campfire[lit=true]")


def build_skybridges(cb: CastleBuilder):
    """Arched stone skybridges at y=10 connecting West & East Wing Upper Floors to the Keep Minstrels' Gallery!"""
    for bx1, bx2 in ((16, 19), (44, 47)):
        # Bridge floor at y=9, walkable deck at y=10..12
        cb.fill(bx1, 9, 28, bx2, 9, 30, "stone_bricks")
        # Decorative stone arch underside at y=8
        cb.set(bx1 + 1, 8, 28, "stone_brick_stairs[facing=west,half=top]")
        cb.set(bx2 - 1, 8, 28, "stone_brick_stairs[facing=east,half=top]")
        cb.set(bx1 + 1, 8, 30, "stone_brick_stairs[facing=west,half=top]")
        cb.set(bx2 - 1, 8, 30, "stone_brick_stairs[facing=east,half=top]")
        # Clear walkway & punch doors into wing + keep
        cb.clear(bx1, 10, 29, bx2, 12, 29)
        # Parapet walls
        cb.fill(bx1 + 1, 10, 28, bx2 - 1, 10, 28, "stone_brick_wall")
        cb.fill(bx1 + 1, 10, 30, bx2 - 1, 10, 30, "stone_brick_wall")
        cb.set(bx1 + 1, 11, 28, "lantern[hanging=false]")
        cb.set(bx2 - 1, 11, 30, "lantern[hanging=false]")
        # Short internal step inside Wing from y=7 -> y=10? Wait: connect via 3-step stair from Wing Upper (y=7) to Bridge (y=10)!
    # West Wing internal stair up to West Skybridge (x=15, z=26..28)
    cb.set(15, 7, 26, "oak_stairs[facing=south,half=bottom]")
    cb.set(15, 8, 27, "oak_stairs[facing=south,half=bottom]")
    cb.set(15, 9, 28, "oak_stairs[facing=south,half=bottom]")
    cb.set(15, 9, 29, "oak_planks")
    cb.clear(15, 10, 28, 15, 11, 29)
    # East Wing internal stair up to East Skybridge (x=48, z=26..28)
    cb.set(48, 7, 26, "oak_stairs[facing=south,half=bottom]")
    cb.set(48, 8, 27, "oak_stairs[facing=south,half=bottom]")
    cb.set(48, 9, 28, "oak_stairs[facing=south,half=bottom]")
    cb.set(48, 9, 29, "oak_planks")
    cb.clear(48, 10, 28, 48, 11, 29)


def build_grand_keep(cb: CastleBuilder):
    """
    THE GRAND KEEP (x=19..44, z=11..33, y=0..46)
    - Level 0 (y=1..5): Dungeon, 4 Prison Cells, Jailer's Hall, Royal Treasury
    - Level 1 (y=6..14): The Great Hall (banquet tables, high dais, fireplace, 3 chandeliers, minstrels' gallery)
    - Level 2 (y=15..22): The Royal Throne Room (colonnade, gilded canopy throne, rose window, council alcove)
    - Level 3 (y=23..29): Grand Royal Library & Royal Bedchamber
    - Level 4 (y=30..46): Roof Battlements, 4 Corner Turrets, Steep Slate Roof, Royal Flag Spire
    """
    # 1. Outer Keep Shell (x=19..44, z=11..33, y=0..30)
    # 2-block-thick fortress walls on Level 0 (y=0..5), 2-thick outer masonry frame (x=19..20, 43..44, z=11..12, 32..33)
    for y in range(0, 31):
        for x in range(19, 45):
            for z in range(11, 34):
                is_outer = (x in (19, 20, 43, 44) or z in (11, 12, 32, 33))
                if y in (0, 5, 14, 22, 29):
                    # Floor slabs
                    cb.set(x, y, z, "deepslate_bricks" if y == 0 else "stone_bricks")
                elif is_outer:
                    if y <= 5:
                        cb.set(x, y, z, deepslate_tex(x, y, z))  # Dark battered dungeon plinth!
                    elif y in (6, 15, 23, 29) and (x in (19, 44) or z in (11, 33)):
                        cb.set(x, y, z, "chiseled_stone_bricks")
                    else:
                        cb.set(x, y, z, stone_tex(x, y, z, mossy_height=2))
                else:
                    cb.set(x, y, z, "air")

    # 2. Four Keep Corner Turrets (5x5 integrated buttress towers rising to y=41!)
    turrets = [
        (18, 22, 10, 14),  # NW
        (41, 45, 10, 14),  # NE
        (18, 22, 30, 34),  # SW
        (41, 45, 30, 34),  # SE
    ]
    for tx0, tx1, tz0, tz1 in turrets:
        tcx = (tx0 + tx1) // 2
        tcz = (tz0 + tz1) // 2
        for y in range(0, 36):
            for x in range(tx0, tx1 + 1):
                for z in range(tz0, tz1 + 1):
                    # Don't overwrite keep interior (x=21..42, z=13..31) below y=30!
                    if y < 30 and (21 <= x <= 42 and 13 <= z <= 31):
                        continue
                    is_edge = (x in (tx0, tx1) or z in (tz0, tz1))
                    if y <= 5:
                        cb.set(x, y, z, deepslate_tex(x, y, z))
                    elif y >= 30 and not is_edge and y < 35:
                        cb.set(x, y, z, "air")
                    elif y == 35:
                        cb.set(x, y, z, "stone_bricks")
                    else:
                        cb.set(x, y, z, stone_tex(x, y, z, mossy_height=2))
        # Turret battlements at y=35..36 + steep spire y=36..41
        for x in range(tx0, tx1 + 1):
            for z in range(tz0, tz1 + 1):
                if x in (tx0, tx1) or z in (tz0, tz1):
                    if (x + z) % 2 == 0:
                        cb.set(x, 36, z, "stone_bricks")
        for ry, rad in ((36, 2), (37, 2), (38, 1), (39, 1), (40, 0), (41, 0)):
            for x in range(tcx - rad, tcx + rad + 1):
                for z in range(tcz - rad, tcz + rad + 1):
                    cb.set(x, ry, z, "deepslate_tiles")
        cb.set(tcx, 42, tcz, "gold_block")
        cb.set(tcx, 43, tcz, "iron_bars")
        cb.set(tcx, 44, tcz, "red_wool")

    # 3. GRAND EXTERIOR CEREMONIAL STAIRCASE (x=28..35, z=34..38, climbing y=1 -> y=6!)
    # Solid stone substructure + stepped stairs + balustrades + flaming braziers
    for i in range(5):
        sy = 1 + i
        sz = 38 - i  # z=38 (y=1) -> z=34 (y=5)
        cb.fill(28, 0, sz, 35, sy - 1, sz, "stone_bricks")
        for sx in range(29, 35):
            cb.set(sx, sy, sz, "stone_brick_stairs[facing=north,half=bottom]")
        # Stepped stone balustrades at x=28 and x=35
        cb.set(28, sy, sz, "stone_bricks")
        cb.set(28, sy + 1, sz, "stone_brick_wall")
        cb.set(35, sy, sz, "stone_bricks")
        cb.set(35, sy + 1, sz, "stone_brick_wall")
    # Grand Portal Top Landing at z=33..34, y=5 (walk surface y=6!)
    cb.fill(28, 5, 34, 35, 5, 34, "polished_andesite")
    cb.set(28, 6, 34, "stone_brick_wall")
    cb.set(35, 6, 34, "stone_brick_wall")
    # Flaming Brazier Pillars flanking foot of Ceremonial Stairs (x=28 & 35, z=39)
    for bx in (28, 35):
        cb.fill(bx, 1, 39, bx, 2, 39, "chiseled_stone_bricks")
        cb.set(bx, 3, 39, "campfire[lit=true]")
        cb.set(bx, 3, 34, "stone_bricks")
        cb.set(bx, 7, 34, "lantern[hanging=false]")
    # Grand Arched Keep Portal (x=30..33, z=32..33, y=6..10)
    cb.clear(30, 6, 32, 33, 10, 33)
    cb.set(30, 10, 33, "stone_brick_stairs[facing=west,half=top]")
    cb.set(33, 10, 33, "stone_brick_stairs[facing=east,half=top]")
    cb.set(30, 10, 32, "stone_brick_stairs[facing=west,half=top]")
    cb.set(33, 10, 32, "stone_brick_stairs[facing=east,half=top]")
    cb.double_door_x(31, 6, 32, "dark_oak_door", "south")
    cb.set(30, 6, 32, "stone_bricks")
    cb.set(30, 7, 32, "stone_bricks")
    cb.set(33, 6, 32, "stone_bricks")
    cb.set(33, 7, 32, "stone_bricks")
    cb.set(30, 8, 32, "stone_brick_stairs[facing=west,half=top]")
    cb.set(33, 8, 32, "stone_brick_stairs[facing=east,half=top]")
    # Tall Royal Banners flanking the Grand Portal
    cb.wall_banner(29, 10, 34, "south", "red", ROYAL_BANNER_NBT)
    cb.wall_banner(34, 10, 34, "south", "red", ROYAL_BANNER_NBT)
    cb.wall_banner(25, 11, 34, "south", "yellow", GOLD_BANNER_NBT)
    cb.wall_banner(38, 11, 34, "south", "yellow", GOLD_BANNER_NBT)

    # ========================================================================
    # KEEP LEVEL 0: DUNGEON, 4 PRISON CELLS, JAILER'S HALL & ROYAL TREASURY (y=1..4)
    # ========================================================================
    cb.fill_fn(21, 0, 13, 42, 0, 31, lambda x, y, z: deepslate_tex(x, 0, z))
    # Courtyard Dungeon Portal (x=24..25, z=32..33, y=1..3) right beside ceremonial stairs!
    cb.clear(24, 1, 32, 25, 3, 33)
    cb.set(24, 3, 33, "deepslate_brick_stairs[facing=west,half=top]")
    cb.set(25, 3, 33, "deepslate_brick_stairs[facing=east,half=top]")
    cb.door(24, 1, 32, "iron_door", "south", "right")
    cb.set(23, 2, 34, "lever[face=wall,facing=south]")  # Door lever outside!
    cb.set(23, 2, 31, "lever[face=wall,facing=north]")  # Door lever inside!
    # Service/Cellar Door on East side of stairs (x=38..39, z=32..33)
    cb.clear(38, 1, 32, 39, 3, 33)
    cb.door(38, 1, 32, "dark_oak_door", "south", "left")

    # 4 Prison Cells (SW: x=21..26 z=25..31, SE: x=37..42 z=25..31, NE: x=37..42 z=16..23, Mid-West: x=21..26 z=19..24)
    # Cell 1 (SW: x=21..26, z=25..30)
    cb.fill(26, 1, 25, 26, 4, 31, "deepslate_bricks")
    cb.fill(21, 1, 25, 26, 4, 25, "deepslate_bricks")
    cb.fill(26, 1, 26, 26, 3, 29, "iron_bars")
    cb.clear(26, 1, 28, 26, 2, 28)
    cb.door(26, 1, 28, "iron_door", "east")
    cb.set(27, 2, 27, "lever[face=wall,facing=east]")
    cb.set(21, 1, 29, "hay_block")
    cb.set(21, 1, 30, "hay_block")
    cb.set(22, 1, 26, "water_cauldron[level=1]")
    cb.set(23, 4, 28, "iron_chain[axis=y]")
    cb.set(23, 3, 28, "iron_chain[axis=y]")

    # Cell 2 (Mid-West: x=21..26, z=20..24)
    cb.fill(26, 1, 20, 26, 4, 24, "deepslate_bricks")
    cb.fill(21, 1, 20, 26, 4, 20, "deepslate_bricks")
    cb.fill(26, 1, 21, 26, 3, 23, "iron_bars")
    cb.clear(26, 1, 22, 26, 2, 22)
    cb.door(26, 1, 22, "iron_door", "east")
    cb.set(27, 2, 21, "lever[face=wall,facing=east]")
    cb.set(21, 1, 23, "hay_block")
    cb.set(21, 1, 24, "hay_block")
    cb.set(22, 1, 21, "water_cauldron[level=1]")

    # Cell 3 (SE: x=37..42, z=24..30)
    cb.fill(37, 1, 24, 37, 4, 31, "deepslate_bricks")
    cb.fill(37, 1, 24, 42, 4, 24, "deepslate_bricks")
    cb.fill(37, 1, 25, 37, 3, 29, "iron_bars")
    cb.clear(37, 1, 27, 37, 2, 27)
    cb.door(37, 1, 27, "iron_door", "west")
    cb.set(36, 2, 26, "lever[face=wall,facing=west]")
    cb.set(42, 1, 29, "hay_block")
    cb.set(42, 1, 30, "hay_block")
    cb.set(41, 1, 25, "water_cauldron[level=1]")
    cb.set(40, 4, 27, "iron_chain[axis=y]")

    # Cell 4 (NE: x=37..42, z=16..23)
    cb.fill(37, 1, 16, 37, 4, 23, "deepslate_bricks")
    cb.fill(37, 1, 16, 42, 4, 16, "deepslate_bricks")
    cb.fill(37, 1, 17, 37, 3, 22, "iron_bars")
    cb.clear(37, 1, 19, 37, 2, 19)
    cb.door(37, 1, 19, "iron_door", "west")
    cb.set(36, 2, 18, "lever[face=wall,facing=west]")
    cb.set(42, 1, 17, "hay_block")
    cb.set(42, 1, 18, "hay_block")
    cb.set(41, 1, 22, "water_cauldron[level=1]")

    # Royal Vault / Treasury (North Dungeon Alcove: x=28..35, z=13..16)
    cb.fill(27, 1, 13, 27, 4, 16, "deepslate_bricks")
    cb.fill(36, 1, 13, 36, 4, 16, "deepslate_bricks")
    cb.fill(28, 1, 16, 35, 4, 16, "iron_bars")
    cb.clear(31, 1, 16, 32, 2, 16)
    cb.double_door_x(31, 1, 16, "iron_door", "south")
    cb.set(30, 2, 17, "lever[face=wall,facing=south]")  # Wait: attach to iron_bars? No! Put solid deepslate brick post at 30,1..4,16!
    cb.fill(30, 1, 16, 30, 4, 16, "deepslate_bricks")
    cb.fill(33, 1, 16, 33, 4, 16, "deepslate_bricks")
    cb.set(30, 2, 17, "lever[face=wall,facing=south]")
    # Treasury loot piles!
    cb.fill(28, 1, 13, 30, 1, 14, "gold_block")
    cb.set(29, 2, 13, "gold_block")
    cb.set(30, 2, 13, "emerald_block")
    cb.fill(33, 1, 13, 35, 1, 14, "raw_gold_block")
    cb.set(34, 2, 13, "gold_block")
    cb.set(31, 1, 13, "chest[facing=south]")
    cb.set(32, 1, 13, "chest[facing=south]")
    cb.set(28, 1, 15, "decorated_pot")
    cb.set(35, 1, 15, "decorated_pot")
    cb.hanging_lantern(31, 4, 14, chain_len=0, soul=False)

    # Central Jailer's Hall (x=27..36, z=17..31)
    cb.set(31, 1, 23, "spruce_planks")
    cb.set(32, 1, 23, "spruce_slab[type=top]")
    cb.set(33, 1, 23, "spruce_planks")
    cb.set(31, 2, 23, "lectern[facing=south]")
    cb.set(33, 2, 23, "candle[candles=3,lit=true]")
    cb.set(32, 1, 22, "spruce_stairs[facing=south,half=bottom]")
    cb.set(29, 1, 24, "chest[facing=east]")
    cb.set(34, 1, 24, "barrel[facing=up]")
    # Eerie Soul Lanterns down the dungeon corridor!
    for lz in (19, 24, 29):
        cb.hanging_lantern(31, 4, lz, chain_len=0, soul=True)
    cb.hanging_lantern(28, 4, 27, chain_len=0, soul=True)
    cb.hanging_lantern(35, 4, 21, chain_len=0, soul=True)

    # ========================================================================
    # KEEP LEVEL 1: THE GREAT HALL (x=21..42, z=13..31, y=6..13, ceiling y=14)
    # ========================================================================
    # Checkerboard polished andesite & deepslate 2x2 flagstone floor (y=5)
    for x in range(21, 43):
        for z in range(13, 32):
            cb.set(x, 5, z, "polished_andesite" if ((x // 2) + (z // 2)) % 2 == 0 else "polished_deepslate")
    # Royal Crimson & Gold Carpet Runner down center (x=30..33, z=17..31)
    for z in range(17, 32):
        cb.set(30, 6, z, "yellow_carpet")
        cb.set(31, 6, z, "red_carpet")
        cb.set(32, 6, z, "red_carpet")
        cb.set(33, 6, z, "yellow_carpet")

    # High Lord's Raised Feast Dais (x=26..37, z=13..16, y=6)
    cb.fill(26, 6, 13, 37, 6, 16, "stone_bricks")
    for x in range(27, 37):
        cb.set(x, 6, 16, "stone_brick_stairs[facing=north,half=bottom]")
    cb.fill(28, 7, 14, 35, 7, 14, "dark_oak_planks")  # High Table!
    for x in range(28, 36):
        if x % 2 == 0:
            cb.set(x, 8, 14, "flower_pot")
        elif x in (31, 32):
            cb.set(x, 8, 14, "cake")
        else:
            cb.set(x, 8, 14, "candle[candles=2,lit=true]")
    for x in (29, 31, 32, 34):
        cb.set(x, 7, 13, "dark_oak_stairs[facing=south,half=bottom]")  # High seats!
    # Tapestry Banners on North Great Hall Wall behind High Table
    for bx in (27, 30, 33, 36):
        cb.wall_banner(bx, 11, 13, "south", "red", ROYAL_BANNER_NBT)
        cb.wall_banner(bx, 9, 13, "south", "yellow", GOLD_BANNER_NBT)

    # Two Long Banqueting Tables (West: x=26..27, z=19..27; East: x=36..37, z=19..27)
    for tx in (26, 36):
        for tz in range(19, 28):
            cb.set(tx, 6, tz, "dark_oak_planks" if tz in (19, 27) else "spruce_slab[type=top]")
            cb.set(tx + 1, 6, tz, "dark_oak_planks" if tz in (19, 27) else "spruce_slab[type=top]")
            if tz % 2 == 1:
                cb.set(tx - 1, 6, tz, "spruce_stairs[facing=east,half=bottom]")
                cb.set(tx + 2, 6, tz, "spruce_stairs[facing=west,half=bottom]")
            # Table settings
            if tz in (20, 24):
                cb.set(tx, 7, tz, "candle[candles=3,lit=true]")
                cb.set(tx + 1, 7, tz, "flower_pot")
            elif tz == 22:
                cb.set(tx, 7, tz, "cake")
                cb.set(tx + 1, 7, tz, "cake")
            elif tz == 26:
                cb.set(tx, 7, tz, "flower_pot")
                cb.set(tx + 1, 7, tz, "candle[candles=2,lit=true]")

    # Monumental Great Fireplace on East Wall (x=42, z=21..25)
    cb.fill(42, 6, 21, 42, 13, 25, "stone_bricks")
    cb.clear(42, 6, 22, 42, 8, 24)
    cb.fill(42, 6, 22, 42, 6, 24, "campfire[lit=true]")
    cb.fill(42, 7, 22, 42, 7, 24, "iron_bars")
    for fz in range(21, 26):
        cb.set(41, 9, fz, "chiseled_stone_bricks")
    cb.wall_banner(41, 12, 23, "west", "red", ROYAL_BANNER_NBT)

    # Minstrels' Gallery along South Interior Wall (x=21..42, z=29..31, floor at y=9, walkable y=10..13)
    cb.fill(21, 9, 29, 42, 9, 31, "dark_oak_planks")
    for gx in range(21, 43):
        cb.set(gx, 10, 29, "dark_oak_fence")
        if gx % 4 == 0:
            cb.set(gx, 8, 29, "dark_oak_stairs[facing=south,half=top]")
    cb.set(31, 10, 29, "lantern[hanging=false]")
    cb.set(32, 10, 29, "lantern[hanging=false]")
    # Clear doorways at West & East ends of Minstrels' Gallery connecting directly to Skybridges (x=19..20 and x=43..44, z=29)!
    cb.clear(19, 10, 29, 20, 12, 29)
    cb.clear(43, 10, 29, 44, 12, 29)
    # Gallery benches & lute/music lecterns
    cb.set(27, 10, 31, "lectern[facing=north]")
    cb.set(36, 10, 31, "lectern[facing=north]")

    # Vaulted Dark-Oak Ceiling Arches & 3 Grand Hanging Chandeliers!
    for az in (16, 21, 26):
        cb.fill(21, 13, az, 42, 13, az, "stripped_dark_oak_log[axis=x]")
        cb.set(21, 12, az, "dark_oak_stairs[facing=west,half=top]")
        cb.set(42, 12, az, "dark_oak_stairs[facing=east,half=top]")
    cb.chandelier(31, 11, 18, ceiling_y=14, gold=False)
    cb.chandelier(31, 11, 23, ceiling_y=14, gold=False)
    cb.chandelier(31, 11, 27, ceiling_y=14, gold=False)

    # Tall Gothic Stained-Glass Windows on Great Hall East & West Walls
    for wz in (16, 26):
        for wx in (19, 20, 43, 44):
            cb.clear(wx, 8, wz, wx, 11, wz + 1)
        cb.fill(20, 8, wz, 20, 11, wz + 1, "yellow_stained_glass_pane")
        cb.fill(43, 8, wz, 43, 11, wz + 1, "yellow_stained_glass_pane")
        cb.set(20, 10, wz, "red_stained_glass_pane")
        cb.set(43, 10, wz + 1, "red_stained_glass_pane")

    # ========================================================================
    # KEEP LEVEL 2: THE ROYAL THRONE ROOM (x=21..42, z=13..31, y=15..21, ceiling y=22)
    # ========================================================================
    # Polished Marble/Quartz & Deepslate Ceremonial Floor (y=14)
    for x in range(21, 43):
        for z in range(13, 32):
            if 29 <= x <= 34:
                cb.set(x, 14, z, "quartz_block")
            else:
                cb.set(x, 14, z, "polished_andesite" if ((x // 2) + (z // 2)) % 2 == 0 else "stone_bricks")

    # Royal Processional Carpet Aisle (x=30..33, z=19..30)
    for z in range(19, 31):
        cb.set(30, 15, z, "yellow_carpet")
        cb.set(31, 15, z, "red_carpet")
        cb.set(32, 15, z, "red_carpet")
        cb.set(33, 15, z, "yellow_carpet")

    # Processional Quartz & Stone Colonnade (x=26 and x=37, at z=19, 23, 27, 30)
    for cz in (19, 23, 27, 30):
        for cx in (26, 37):
            cb.set(cx, 15, cz, "chiseled_stone_bricks")
            cb.fill(cx, 16, cz, cx, 20, cz, "quartz_pillar")
            cb.set(cx, 21, cz, "chiseled_stone_bricks")
            # Hanging banners facing the central aisle!
            bf = "east" if cx == 26 else "west"
            bx = cx + 1 if cx == 26 else cx - 1
            cb.wall_banner(bx, 19, cz, bf, "red", ROYAL_BANNER_NBT)
        # Overhead gothic timber & stone arch rib
        cb.fill(26, 21, cz, 37, 21, cz, "stripped_dark_oak_log[axis=x]")

    # Raised Royal Dais (x=27..36, z=13..18, stepped y=15 -> y=16!)
    cb.fill(27, 15, 13, 36, 15, 18, "polished_deepslate")
    for x in range(28, 36):
        cb.set(x, 15, 18, "polished_deepslate_stairs[facing=north,half=bottom]")
    cb.fill(29, 16, 13, 34, 16, 16, "gilded_blackstone")
    for x in range(30, 34):
        cb.set(x, 16, 16, "quartz_stairs[facing=north,half=bottom]")
    cb.fill(30, 17, 14, 33, 17, 15, "red_carpet")

    # THE ROYAL THRONE (x=31..32, z=14, y=17..21) + Crimson/Gold Velvet Canopy!
    cb.set(30, 17, 14, "gold_block")
    cb.set(33, 17, 14, "gold_block")
    cb.set(31, 17, 14, "dark_oak_stairs[facing=north,half=bottom]")  # Throne seat facing south!
    cb.set(32, 17, 14, "dark_oak_stairs[facing=north,half=bottom]")
    # High gilded throne backrest at z=13
    cb.fill(30, 17, 13, 33, 19, 13, "gilded_blackstone")
    cb.set(31, 18, 13, "red_wool")
    cb.set(32, 18, 13, "red_wool")
    cb.set(31, 20, 13, "gold_block")
    cb.set(32, 20, 13, "gold_block")
    # Canopy posts & velvet canopy overhead (y=20..21)
    for cx in (29, 34):
        cb.fill(cx, 17, 16, cx, 20, 16, "dark_oak_fence")
        cb.fill(cx, 17, 13, cx, 20, 13, "quartz_pillar")
    cb.fill(29, 21, 13, 34, 21, 16, "red_wool")
    for cx in (29, 34):
        for cz in range(13, 17):
            cb.set(cx, 21, cz, "yellow_wool")
    for cx in range(29, 35):
        cb.set(cx, 21, 16, "gold_block" if cx in (29, 34) else "yellow_wool")

    # Royal Honor Guard Armor Stands flanking the Dais!
    cb.add_armor_stand(28.5, 16.0, 17.5, 0.0, armor="golden", weapon="golden_sword")
    cb.add_armor_stand(35.5, 16.0, 17.5, 0.0, armor="golden", weapon="golden_sword")
    cb.add_armor_stand(28.5, 15.0, 29.5, 180.0, armor="iron", weapon="iron_sword")
    cb.add_armor_stand(35.5, 15.0, 29.5, 180.0, armor="iron", weapon="iron_sword")

    # Grand Stained-Glass Rose Window behind Throne (z=11..12, x=29..34, y=17..20)
    cb.clear(29, 17, 11, 34, 20, 12)
    for x in range(29, 35):
        for y in range(17, 21):
            if (x in (29, 34) and y in (17, 20)):
                cb.set(x, y, 11, "stone_bricks")
                cb.set(x, y, 12, "stone_bricks")
            elif x in (31, 32) and y in (18, 19):
                cb.set(x, y, 11, "yellow_stained_glass_pane")
            elif (x + y) % 2 == 0:
                cb.set(x, y, 11, "red_stained_glass_pane")
            else:
                cb.set(x, y, 11, "blue_stained_glass_pane")

    # Side Council Alcove (West: x=21..24, z=22..29) & Guard Alcove (East: x=39..42, z=22..29)
    cb.fill(22, 15, 24, 23, 15, 27, "dark_oak_slab[type=top]")
    cb.set(22, 16, 25, "candle[candles=3,lit=true]")
    cb.set(23, 16, 26, "flower_pot")
    cb.set(21, 15, 25, "dark_oak_stairs[facing=east,half=bottom]")
    cb.set(24, 15, 26, "dark_oak_stairs[facing=west,half=bottom]")
    cb.set(22, 15, 22, "lectern[facing=south]")
    # East Throne Room Fireplace (connecting to Great Hall chimney stack at x=42, z=21..25!)
    cb.fill(42, 15, 21, 42, 21, 25, "stone_bricks")
    cb.clear(42, 15, 22, 42, 17, 24)
    cb.set(42, 15, 23, "campfire[lit=true]")
    cb.set(42, 16, 23, "iron_bars")
    cb.set(40, 15, 27, "chest[facing=west]")
    cb.set(40, 15, 28, "chest[facing=west]")
    cb.set(41, 15, 29, "decorated_pot")

    # Two Golden Royal Chandeliers + Tall Windows on Throne Room
    cb.chandelier(31, 19, 21, ceiling_y=22, gold=True)
    cb.chandelier(31, 19, 27, ceiling_y=22, gold=True)
    for wz in (16, 26):
        cb.clear(19, 17, wz, 20, 20, wz + 1)
        cb.fill(20, 17, wz, 20, 20, wz + 1, "light_blue_stained_glass_pane")
        cb.clear(43, 17, wz, 44, 20, wz + 1)
        cb.fill(43, 17, wz, 43, 20, wz + 1, "light_blue_stained_glass_pane")
    # South panoramic windows in Throne Room
    for wx in (27, 35):
        cb.clear(wx, 17, 32, wx + 1, 20, 33)
        cb.fill(wx, 17, 32, wx + 1, 20, 32, "yellow_stained_glass_pane")

    # ========================================================================
    # KEEP LEVEL 3: GRAND ROYAL LIBRARY (North) & ROYAL BEDCHAMBER (South) (y=23..28, ceiling y=29)
    # ========================================================================
    cb.fill(21, 22, 13, 42, 22, 31, "spruce_planks")
    # Partition wall between Library (z=13..21) and Royal Bedchamber (z=23..31) at z=22
    cb.fill(21, 23, 22, 42, 28, 22, "stone_bricks")
    cb.clear(30, 23, 22, 33, 26, 22)  # Grand arched doorway between Library & Royal Suite!
    cb.double_door_x(31, 23, 22, "dark_oak_door", "south")
    cb.set(30, 23, 22, "stripped_dark_oak_log[axis=y]")
    cb.set(30, 24, 22, "stripped_dark_oak_log[axis=y]")
    cb.set(33, 23, 22, "stripped_dark_oak_log[axis=y]")
    cb.set(33, 24, 22, "stripped_dark_oak_log[axis=y]")

    # ---- GRAND ROYAL LIBRARY (x=25..42, z=13..21, y=23..28) ----
    # Towering 4-block-high Bookshelf Walls along North (z=13), East (x=42), and South Partition (z=21)
    for bx in range(26, 42):
        if bx in (31, 32):
            continue  # North window opening!
        for by in range(23, 27):
            cb.set(bx, by, 13, "chiseled_bookshelf[facing=south,slot_0_occupied=true,slot_2_occupied=true,slot_4_occupied=true]" if (bx + by) % 4 == 0 else "bookshelf")
    # Rolling ladders climbing bookshelves!
    for lx in (28, 35, 39):
        for ly in range(23, 27):
            cb.set(lx, ly, 14, "ladder[facing=south]")
    # Projecting Bookshelf Reading Bays (x=37, z=15..18 and x=28, z=16..18)
    for bz in (16, 17, 18):
        for by in range(23, 27):
            cb.set(38, by, bz, "bookshelf")
            cb.set(42, by, bz, "bookshelf")
    # Central Arcane Enchanting & Study Dais (x=31..33, z=16..18)
    cb.fill(30, 23, 15, 34, 23, 19, "blue_carpet")
    cb.set(32, 23, 17, "enchanting_table")
    cb.set(30, 23, 17, "lectern[facing=east]")
    cb.set(34, 23, 17, "lectern[facing=west]")
    # Reading Desk & Armchairs (x=39..41, z=19..20)
    cb.set(40, 23, 19, "spruce_planks")
    cb.set(40, 24, 19, "candle[candles=3,lit=true]")
    cb.set(41, 23, 19, "spruce_slab[type=top]")
    cb.set(41, 24, 19, "potted_fern")
    cb.set(40, 23, 20, "dark_oak_stairs[facing=north,half=bottom]")
    cb.set(27, 23, 20, "spruce_planks")
    cb.set(27, 24, 20, "candle[candles=2,lit=true]")
    cb.set(27, 23, 19, "dark_oak_stairs[facing=south,half=bottom]")
    # Library North Window & Hanging Lanterns
    cb.clear(31, 24, 11, 32, 27, 12)
    cb.fill(31, 24, 11, 32, 27, 11, "white_stained_glass_pane")
    cb.hanging_lantern(28, 27, 17, chain_len=1)
    cb.hanging_lantern(32, 27, 17, chain_len=1)
    cb.hanging_lantern(36, 27, 17, chain_len=1)
    cb.hanging_lantern(40, 27, 18, chain_len=1)

    # ---- ROYAL BEDCHAMBER / SOLAR (x=21..42, z=23..31, y=23..28) ----
    # Ornate Royal Rug (x=27..36, z=25..30)
    cb.fill(27, 23, 25, 36, 23, 30, "red_carpet")
    cb.fill(29, 23, 26, 34, 23, 29, "yellow_carpet")
    # Grand Four-Poster Royal Canopy Bed (x=30..33, z=26..28)
    cb.fill(30, 23, 26, 33, 23, 28, "dark_oak_planks")
    cb.bed(31, 24, 27, "red", "north")  # foot z=27, head z=26
    cb.bed(32, 24, 27, "red", "north")
    for px in (30, 33):
        for pz in (26, 28):
            cb.fill(px, 24, pz, px, 26, pz, "dark_oak_fence")
    cb.fill(30, 27, 26, 33, 27, 28, "red_wool")
    cb.set(30, 27, 28, "gold_block")
    cb.set(33, 27, 28, "gold_block")
    cb.set(30, 27, 26, "gold_block")
    cb.set(33, 27, 26, "gold_block")
    # Bedside nightstands & candles
    cb.set(29, 23, 26, "spruce_planks")
    cb.set(29, 24, 26, "candle[candles=2,lit=true]")
    cb.set(34, 23, 26, "spruce_planks")
    cb.set(34, 24, 26, "potted_poppy")
    # Royal Hearth Fireplace on East Wall (continuing chimney stack at x=42, z=24..26!)
    cb.fill(42, 23, 23, 42, 28, 27, "stone_bricks")
    cb.clear(42, 23, 24, 42, 25, 26)
    cb.set(42, 23, 25, "campfire[lit=true]")
    cb.set(42, 24, 25, "iron_bars")
    cb.set(39, 23, 24, "spruce_stairs[facing=east,half=bottom]")
    cb.set(39, 23, 26, "spruce_stairs[facing=east,half=bottom]")
    # Royal Wardrobe, Writing Desk & Bookshelves on West Side (x=21..25)
    cb.fill(21, 23, 24, 21, 25, 26, "barrel[facing=east]")
    cb.set(21, 23, 28, "spruce_planks")
    cb.set(21, 24, 28, "lectern[facing=east]")
    cb.set(21, 23, 29, "spruce_slab[type=top]")
    cb.set(21, 24, 29, "candle[candles=3,lit=true]")
    cb.set(22, 23, 28, "dark_oak_stairs[facing=west,half=bottom]")
    cb.set(23, 23, 30, "chest[facing=north]")
    cb.set(24, 23, 30, "chest[facing=north]")
    cb.set(25, 23, 31, "decorated_pot")
    cb.set(38, 23, 31, "decorated_pot")
    # South Royal Balcony overlooking Courtyard! (x=29..34, z=32..34)
    cb.clear(31, 23, 32, 32, 26, 33)
    cb.double_door_x(31, 23, 32, "dark_oak_door", "south")
    cb.fill(29, 22, 34, 34, 22, 35, "stone_bricks")
    cb.fill(29, 21, 34, 34, 21, 34, "stone_brick_stairs[facing=north,half=top]")
    for bx in range(29, 35):
        cb.set(bx, 23, 35, "stone_brick_wall")
    cb.set(29, 23, 34, "stone_brick_wall")
    cb.set(34, 23, 34, "stone_brick_wall")
    cb.set(29, 24, 35, "lantern[hanging=false]")
    cb.set(34, 24, 35, "lantern[hanging=false]")
    # Hanging lanterns in Royal Bedchamber
    cb.hanging_lantern(25, 27, 27, chain_len=1)
    cb.hanging_lantern(38, 27, 27, chain_len=1)
    cb.hanging_lantern(31, 27, 29, chain_len=1)

    # ========================================================================
    # CONTINUOUS GRAND KEEP STAIRWELL (NW Bay: x=21..24, z=13..20, y=1..30!)
    # Connects Level 0 (y=1) -> Level 1 (y=6) -> Level 2 (y=15) -> Level 3 (y=23) -> Roof (y=30)
    # ========================================================================
    # Enclose stairwell cleanly on East (x=25) & South (z=21) with arched entry doorways on EVERY floor!
    for sy in range(1, 30):
        for sz in range(13, 21):
            cb.set(25, sy, sz, "deepslate_bricks" if sy <= 5 else "stone_bricks")
        for sx in range(21, 26):
            cb.set(sx, sy, 21, "deepslate_bricks" if sy <= 5 else "stone_bricks")

    # Clear entire stairwell interior shaft first so flights are 100% unobstructed
    cb.clear(21, 1, 13, 24, 30, 20)
    # Keep solid floor at y=0
    cb.fill(21, 0, 13, 24, 0, 20, "deepslate_bricks")

    # Helper to build a clean 2-wide U-turn staircase between floor y_start and y_end
    def build_keep_flight(y_start: int, y_end: int):
        rise = y_end - y_start
        # Start landing at z=19..20 (y = y_start - 1)
        cb.fill(21, y_start - 1, 19, 24, y_start - 1, 20, "stone_bricks")
        if rise <= 5:
            # Single straight flight up along x=21..22 going north (z=18 down to 18-rise+1)
            for i in range(rise):
                sy = y_start + i
                sz = 18 - i
                cb.set(21, sy, sz, "stone_brick_stairs[facing=north,half=bottom]")
                cb.set(22, sy, sz, "stone_brick_stairs[facing=north,half=bottom]")
                if i > 0:
                    cb.set(21, sy - 1, sz, "stone_brick_stairs[facing=south,half=top]")
                    cb.set(22, sy - 1, sz, "stone_brick_stairs[facing=south,half=top]")
            # Top landing connecting to z=13..14 and x=23..24
            cb.fill(21, y_end - 1, 13, 24, y_end - 1, 18 - rise, "stone_bricks")
            # Walk bridge on east side x=23..24 from north landing to south doorway!
            cb.fill(23, y_end - 1, 13, 24, y_end - 1, 20, "stone_bricks")
        else:
            half1 = rise // 2
            half2 = rise - half1
            # Flight 1: x=21..22 going north from z=18
            for i in range(half1):
                sy = y_start + i
                sz = 18 - i
                cb.set(21, sy, sz, "stone_brick_stairs[facing=north,half=bottom]")
                cb.set(22, sy, sz, "stone_brick_stairs[facing=north,half=bottom]")
                if i > 0:
                    cb.set(21, sy - 1, sz, "stone_brick_stairs[facing=south,half=top]")
                    cb.set(22, sy - 1, sz, "stone_brick_stairs[facing=south,half=top]")
            # Mid-landing at y_mid = y_start + half1 - 1, z=13..(18-half1)
            mid_z = 18 - half1
            cb.fill(21, y_start + half1 - 1, 13, 24, y_start + half1 - 1, mid_z, "stone_bricks")
            # Flight 2: x=23..24 going south from z=mid_z+1
            for i in range(half2):
                sy = y_start + half1 + i
                sz = mid_z + 1 + i
                cb.set(23, sy, sz, "stone_brick_stairs[facing=south,half=bottom]")
                cb.set(24, sy, sz, "stone_brick_stairs[facing=south,half=bottom]")
                if i > 0:
                    cb.set(23, sy - 1, sz, "stone_brick_stairs[facing=north,half=top]")
                    cb.set(24, sy - 1, sz, "stone_brick_stairs[facing=north,half=top]")
            # Top arrival landing at z=mid_z+half2+1..20 (y = y_end - 1)
            top_z = mid_z + half2 + 1
            cb.fill(23, y_end - 1, top_z, 24, y_end - 1, 20, "stone_bricks")
            cb.fill(21, y_end - 1, 19, 24, y_end - 1, 20, "stone_bricks")

    build_keep_flight(1, 6)    # Dungeon (1) -> Great Hall (6)
    build_keep_flight(6, 15)   # Great Hall (6) -> Throne Room (15)
    build_keep_flight(15, 23)  # Throne Room (15) -> Library/Royal Suite (23)
    build_keep_flight(23, 30)  # Library (23) -> Keep Roof (30)

    # Punch wide, walkable 2-wide x 3-high arched doorways out of the stairwell on EVERY floor!
    # Level 0 (Dungeon): doorway east at x=25, z=19..20, y=1..3
    cb.clear(25, 1, 19, 25, 3, 20)
    # Level 1 (Great Hall): doorway east at x=25, z=19..20, y=6..8
    cb.clear(25, 6, 19, 25, 8, 20)
    # Level 2 (Throne Room): doorway east at x=25, z=19..20, y=15..17
    cb.clear(25, 15, 19, 25, 17, 20)
    # Level 3 (Library): doorway east at x=25, z=19..20, y=23..25
    cb.clear(25, 23, 19, 25, 25, 20)
    # Stairwell lanterns at each landing
    for ly in (4, 11, 19, 27):
        cb.set(25, ly, 16, "stone_bricks")
        cb.set(24, ly, 16, "wall_torch[facing=west]")

    # ========================================================================
    # KEEP LEVEL 4: ROOF BATTLEMENTS, STAIRHEAD PAVILION, STEEP SLATE ROOF & ROYAL SPIRE (y=30..47)
    # ========================================================================
    # Overhanging Keep Roof Machicolations & Battlements (x=18..45, z=10..34, y=29..33)
    for x in range(18, 46):
        for z in (10, 34):
            if 23 <= x <= 40:
                f = "south" if z == 10 else "north"
                cb.set(x, 29, z, f"stone_brick_stairs[facing={f},half=top]")
                cb.set(x, 30, z, stone_tex(x, 30, z))
                cb.set(x, 31, z, stone_tex(x, 31, z))
                if x % 2 == 0:
                    cb.set(x, 32, z, "stone_bricks")
                    cb.set(x, 33, z, "stone_brick_slab[type=bottom]")
    for z in range(15, 30):
        for x in (18, 45):
            f = "east" if x == 18 else "west"
            cb.set(x, 29, z, f"stone_brick_stairs[facing={f},half=top]")
            cb.set(x, 30, z, stone_tex(x, 30, z))
            cb.set(x, 31, z, stone_tex(x, 31, z))
            if z % 2 == 0:
                cb.set(x, 32, z, "stone_bricks")
                cb.set(x, 33, z, "stone_brick_slab[type=bottom]")

    # Walkable Roof Battlement Terrace (y=29 floor, open at y=30)
    # Stairhead Pavilion covering NW stairwell exit (x=21..25, z=13..21, y=30..34)
    cb.fill(21, 30, 13, 25, 33, 21, "stone_bricks")
    cb.clear(22, 30, 14, 24, 32, 20)
    cb.clear(25, 30, 19, 25, 32, 20)  # Exit door onto Keep Roof Battlements!
    cb.door(25, 30, 19, "dark_oak_door", "east")
    cb.fill(21, 34, 13, 25, 34, 21, "deepslate_tile_slab[type=bottom]")

    # Grand Steep Central Keep Roof (x=26..40, z=15..29, rising y=30 -> y=39!)
    # Clear inside roof terrace paths: x=20..25 (west), x=41..43 (east), z=12..14 (north), z=30..32 (south)
    for step in range(8):
        ry = 30 + step
        lx = 26 + step
        rx = 40 - step
        if lx <= rx:
            for z in range(15, 30):
                if z in (15, 29):
                    # Crow-stepped stone gable ends!
                    cb.fill(lx, ry, z, rx, ry, z, "stone_bricks")
                else:
                    cb.set(lx, ry, z, "deepslate_tile_stairs[facing=east,half=bottom]")
                    cb.set(rx, ry, z, "deepslate_tile_stairs[facing=west,half=bottom]")
                    if lx + 1 <= rx - 1:
                        cb.fill(lx + 1, ry, z, rx - 1, ry, z, "deepslate_tiles")
    # Gilded Roof Ridge Cresting along x=33, z=15..29, y=38
    for z in range(15, 30):
        cb.set(33, 38, z, "gold_block" if z % 3 == 0 else "deepslate_tile_slab[type=bottom]")

    # Central Royal Banner Spire rising from Keep Roof Center (x=33, z=22, y=38..47!)
    cb.fill(32, 38, 21, 34, 39, 23, "stone_bricks")
    cb.set(33, 40, 22, "gold_block")
    cb.fill(33, 41, 22, 33, 46, 22, "iron_bars")
    cb.set(33, 47, 22, "gold_block")
    # Waving Royal Crimson & Gold Castle Flag!
    cb.fill(34, 44, 22, 37, 46, 22, "red_wool")
    cb.set(35, 45, 22, "yellow_wool")
    cb.set(36, 45, 22, "yellow_wool")
    cb.set(38, 45, 22, "red_wool")
    cb.set(38, 44, 22, "yellow_wool")

    # Keep East Chimney rising cleanly above Roof (x=42, z=23..25)
    cb.fill(42, 29, 24, 42, 36, 25, "stone_bricks")
    cb.set(42, 37, 24, "campfire[lit=true]")

    # Roof Terrace Lanterns & Exterior Royal Banners on Keep High Walls
    for lx, lz in ((26, 32), (39, 32), (26, 12), (39, 12)):
        cb.set(lx, 30, lz, "stone_brick_wall")
        cb.set(lx, 31, lz, "lantern[hanging=false]")
    for bx in (26, 37):
        cb.wall_banner(bx, 27, 34, "south", "red", ROYAL_BANNER_NBT)
        cb.wall_banner(bx, 27, 10, "north", "red", ROYAL_BANNER_NBT)


def generate_all():
    cb = CastleBuilder()
    build_moat_and_base(cb)
    build_curtain_walls(cb)
    build_corner_tower(cb, 6, 6, "NW")
    build_corner_tower(cb, 57, 6, "NE")
    build_corner_tower(cb, 6, 57, "SW")
    build_corner_tower(cb, 57, 57, "SE")
    build_gatehouse(cb)
    build_courtyard(cb)
    build_west_wing(cb)
    build_east_wing(cb)
    build_grand_keep(cb)
    build_skybridges(cb)

    fixes, door_errors, bed_errors, floating = cb.validate_and_fix()
    print(f"Total voxels placed: {len(cb.grid)}")
    print(f"Total armor stands:  {len(cb.entities)}")
    print(f"Auto-fixes applied:  {len(fixes)}")
    for f in fixes[:20]:
        print("  ", f)
    print(f"Door errors:         {len(door_errors)}")
    for e in door_errors[:10]:
        print("  ", e)
    print(f"Bed errors:          {len(bed_errors)}")
    for e in bed_errors[:10]:
        print("  ", e)
    print(f"Floating blocks:     {len(floating)}")
    for p in floating[:10]:
        print("  ", p, cb.get(*p))

    out_dir = "/Volumes/The Vault/mcai-bench/runs/neon4_15m/castle_rcon-mcp"
    rel_cmds = cb.to_commands(relative=True)
    world_cmds = cb.to_commands(relative=False)

    mcfunc_path = os.path.join(out_dir, "result.mcfunction")
    with open(mcfunc_path, "w") as f:
        f.write("\n".join(rel_cmds) + "\n")

    world_path = os.path.join(out_dir, "world_cmds.json")
    with open(world_path, "w") as f:
        json.dump(world_cmds, f)

    print(f"Wrote {len(rel_cmds)} commands to {mcfunc_path}")
    print(f"Wrote {len(world_cmds)} world commands to {world_path}")


if __name__ == "__main__":
    generate_all()
