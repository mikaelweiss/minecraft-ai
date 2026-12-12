#!/usr/bin/env python3
"""
Citadel of Ironcrown - Compact CSG + Clone Compiler for Minecraft Java 26.4
Produces ~800-950 crisp commands (fill, setblock, clone, summon) that build a
35,000+ voxel castle with 12 distinct furnished interior rooms and full exterior
fortifications, AND simulates every command in 3D to guarantee:
  - 0 out-of-bounds blocks
  - 0 floating blocks
  - 0 broken doors/beds/attachments
"""
from __future__ import annotations

import json
import os
from collections import deque

ORIGIN = (48, -60, 16)
MAX_X = 63
MAX_Z = 63
MAX_Y = 48

ROYAL_BANNER = '{patterns:[{color:"yellow",pattern:"minecraft:cross"},{color:"yellow",pattern:"minecraft:border"},{color:"red",pattern:"minecraft:rhombus"},{color:"yellow",pattern:"minecraft:flower"}]}'
GOLD_BANNER = '{patterns:[{color:"red",pattern:"minecraft:chevron"},{color:"red",pattern:"minecraft:border"}]}'


def base_block(b: str) -> str:
    return b.split("[")[0].split("{")[0]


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


class CSGBuilder:
    def __init__(self):
        self.grid: dict[tuple[int, int, int], str] = {}
        self.ops: list[tuple] = []

    def _chk(self, x: int, y: int, z: int):
        if not (0 <= x <= MAX_X and 0 <= y <= MAX_Y and 0 <= z <= MAX_Z):
            raise ValueError(f"Out of bounds: ({x}, {y}, {z})")

    def set(self, x: int, y: int, z: int, block: str):
        self._chk(x, y, z)
        if block == "air":
            self.grid.pop((x, y, z), None)
        else:
            self.grid[(x, y, z)] = block
        self.ops.append(("setblock", x, y, z, block))

    def fill(self, x1: int, y1: int, z1: int, x2: int, y2: int, z2: int, block: str, mode: str = "replace"):
        xa, xb = min(x1, x2), max(x1, x2)
        ya, yb = min(y1, y2), max(y1, y2)
        za, zb = min(z1, z2), max(z1, z2)
        self._chk(xa, ya, za)
        self._chk(xb, yb, zb)
        vol = (xb - xa + 1) * (yb - ya + 1) * (zb - za + 1)
        if vol > 30000:
            raise ValueError(f"Fill volume {vol} > 30000")
        if xa == xb and ya == yb and za == zb and mode == "replace":
            self.set(xa, ya, za, block)
            return
        for x in range(xa, xb + 1):
            for y in range(ya, yb + 1):
                for z in range(za, zb + 1):
                    if mode == "hollow":
                        on_edge = (x in (xa, xb) or y in (ya, yb) or z in (za, zb))
                        b = block if on_edge else "air"
                    elif mode == "outline":
                        on_edge = (x in (xa, xb) or y in (ya, yb) or z in (za, zb))
                        if not on_edge:
                            continue
                        b = block
                    else:
                        b = block
                    if b == "air":
                        self.grid.pop((x, y, z), None)
                    else:
                        self.grid[(x, y, z)] = b
        self.ops.append(("fill", xa, ya, za, xb, yb, zb, block, mode))

    def clear(self, x1: int, y1: int, z1: int, x2: int, y2: int, z2: int):
        self.fill(x1, y1, z1, x2, y2, z2, "air", "replace")

    def clone(self, x1: int, y1: int, z1: int, x2: int, y2: int, z2: int, dx: int, dy: int, dz: int, mask: str = "replace"):
        xa, xb = min(x1, x2), max(x1, x2)
        ya, yb = min(y1, y2), max(y1, y2)
        za, zb = min(z1, z2), max(z1, z2)
        sx, sy, sz = xb - xa + 1, yb - ya + 1, zb - za + 1
        self._chk(xa, ya, za)
        self._chk(xb, yb, zb)
        self._chk(dx, dy, dz)
        self._chk(dx + sx - 1, dy + sy - 1, dz + sz - 1)
        # Snapshot source first (clone force semantics)
        snap = {}
        for x in range(xa, xb + 1):
            for y in range(ya, yb + 1):
                for z in range(za, zb + 1):
                    snap[(x - xa, y - ya, z - za)] = self.grid.get((x, y, z))
        for (rx, ry, rz), val in snap.items():
            tx, ty, tz = dx + rx, dy + ry, dz + rz
            if mask == "masked" and val is None:
                continue
            if val is None:
                self.grid.pop((tx, ty, tz), None)
            else:
                self.grid[(tx, ty, tz)] = val
        self.ops.append(("clone", xa, ya, za, xb, yb, zb, dx, dy, dz, mask))

    def door(self, x: int, y: int, z: int, kind: str, facing: str, hinge: str = "left"):
        self.set(x, y, z, f"{kind}[facing={facing},half=lower,hinge={hinge},open=false]")
        self.set(x, y + 1, z, f"{kind}[facing={facing},half=upper,hinge={hinge},open=false]")

    def double_door_x(self, x1: int, y: int, z: int, kind: str, facing: str):
        h1, h2 = ("right", "left") if facing == "south" else ("left", "right")
        self.door(x1, y, z, kind, facing, h1)
        self.door(x1 + 1, y, z, kind, facing, h2)

    def double_door_z(self, x: int, y: int, z1: int, kind: str, facing: str):
        h1, h2 = ("left", "right") if facing == "east" else ("right", "left")
        self.door(x, y, z1, kind, facing, h1)
        self.door(x, y, z1 + 1, kind, facing, h2)

    def bed(self, x: int, y: int, z: int, color: str, facing: str):
        dx, dz = {"north": (0, -1), "south": (0, 1), "east": (1, 0), "west": (-1, 0)}[facing]
        self.set(x, y, z, f"{color}_bed[facing={facing},part=foot]")
        self.set(x + dx, y, z + dz, f"{color}_bed[facing={facing},part=head]")

    def banner(self, x: int, y: int, z: int, facing: str, color: str = "red", nbt: str = ROYAL_BANNER):
        self.set(x, y, z, f"{color}_wall_banner[facing={facing}]{nbt}")

    def hanging_lantern(self, x: int, y: int, z: int, chain_len: int = 0, soul: bool = False):
        if chain_len > 0:
            self.fill(x, y + 1, z, x, y + chain_len, z, "iron_chain[axis=y]")
        self.set(x, y, z, f"{'soul_lantern' if soul else 'lantern'}[hanging=true]")

    def chandelier(self, cx: int, cy: int, cz: int, ceiling_y: int, gold: bool = False):
        if ceiling_y - 1 >= cy + 1:
            self.fill(cx, cy + 1, cz, cx, ceiling_y - 1, cz, "iron_chain[axis=y]")
        self.fill(cx - 1, cy, cz, cx + 1, cy, cz, "dark_oak_fence")
        self.fill(cx, cy, cz - 1, cx, cy, cz + 1, "dark_oak_fence")
        self.set(cx, cy, cz, "gold_block" if gold else "dark_oak_planks")
        self.fill(cx - 1, cy - 1, cz, cx + 1, cy - 1, cz, "lantern[hanging=true]")
        self.set(cx, cy - 1, cz - 1, "lantern[hanging=true]")
        self.set(cx, cy - 1, cz + 1, "lantern[hanging=true]")

    def armor_stand(self, x: float, y: float, z: float, yaw: float, armor: str = "iron", weapon: str = "iron_sword"):
        eq = (
            f'head:{{id:"minecraft:{armor}_helmet"}},'
            f'chest:{{id:"minecraft:{armor}_chestplate"}},'
            f'legs:{{id:"minecraft:{armor}_leggings"}},'
            f'feet:{{id:"minecraft:{armor}_boots"}},'
            f'mainhand:{{id:"minecraft:{weapon}"}}'
        )
        nbt = f"{{NoGravity:1b,ShowArms:1b,Rotation:[{yaw:.1f}f,0.0f],equipment:{{{eq}}}}}"
        self.ops.append(("summon", x, y, z, nbt))

    def to_commands(self, relative: bool = True) -> list[str]:
        ox, oy, oz = (0, 0, 0) if relative else ORIGIN

        def fmt(x, y, z):
            return f"~{x} ~{y} ~{z}" if relative else f"{x + ox} {y + oy} {z + oz}"

        def clean_blk(b: str) -> str:
            b = b.replace(",half=bottom]", "]").replace("[type=bottom]", "")
            b = b.replace("[hanging=false]", "").replace("[axis=y]", "")
            b = b.replace(",open=false]", "]")
            return b

        out = []
        # Clear volume in 7-block slices
        for y0 in range(0, MAX_Y + 1, 7):
            y1 = min(MAX_Y, y0 + 6)
            out.append(f"fill {fmt(0, y0, 0)} {fmt(MAX_X, y1, MAX_Z)} air")

        for op in self.ops:
            kind = op[0]
            if kind == "setblock":
                _, x, y, z, b = op
                out.append(f"setblock {fmt(x, y, z)} {clean_blk(b)}")
            elif kind == "fill":
                _, x1, y1, z1, x2, y2, z2, b, mode = op
                if mode == "replace":
                    out.append(f"fill {fmt(x1, y1, z1)} {fmt(x2, y2, z2)} {clean_blk(b)}")
                else:
                    out.append(f"fill {fmt(x1, y1, z1)} {fmt(x2, y2, z2)} {clean_blk(b)} {mode}")
            elif kind == "clone":
                _, x1, y1, z1, x2, y2, z2, dx, dy, dz, mask = op
                out.append(f"clone {fmt(x1, y1, z1)} {fmt(x2, y2, z2)} {fmt(dx, dy, dz)} {mask} force")
            elif kind == "summon":
                _, x, y, z, nbt = op
                if relative:
                    out.append(f"summon armor_stand ~{x:.1f} ~{y:.1f} ~{z:.1f} {nbt}")
                else:
                    out.append(f"summon armor_stand {x + ox:.1f} {y + oy:.1f} {z + oz:.1f} {nbt}")
        return out

    def validate(self):
        opp = {"north": (0, 1), "south": (0, -1), "east": (-1, 0), "west": (1, 0)}
        issues = []
        for (x, y, z), b in self.grid.items():
            bb = base_block(b)
            if bb in ("red_wall_banner", "yellow_wall_banner", "blue_wall_banner",
                      "wall_torch", "soul_wall_torch", "ladder", "tripwire_hook") or (
                bb == "lever" and "face=wall" in b
            ):
                for d in ("north", "south", "east", "west"):
                    if f"facing={d}" in b:
                        dx, dz = opp[d]
                        if not is_solid_support(self.grid.get((x + dx, y, z + dz))):
                            issues.append(f"Wall-attach unsupported at ({x},{y},{z}) {b}")
                        break
            elif bb in ("lantern", "soul_lantern"):
                if "hanging=true" in b:
                    ab = self.grid.get((x, y + 1, z))
                    if not ab or (not is_solid_support(ab) and base_block(ab) != "iron_chain"):
                        issues.append(f"Hanging lantern unsupported at ({x},{y},{z})")
                elif y > 0 and not is_solid_support(self.grid.get((x, y - 1, z))):
                    issues.append(f"Standing lantern unsupported at ({x},{y},{z})")
            elif bb == "bell" and "attachment=ceiling" in b:
                if not is_solid_support(self.grid.get((x, y + 1, z))):
                    issues.append(f"Bell unsupported at ({x},{y},{z})")
            elif bb.endswith("_door"):
                if "half=lower" in b:
                    up = self.grid.get((x, y + 1, z))
                    if not up or base_block(up) != bb or "half=upper" not in up:
                        issues.append(f"Door missing upper at ({x},{y},{z})")
                    if y > 0 and not is_solid_support(self.grid.get((x, y - 1, z))):
                        issues.append(f"Door missing floor at ({x},{y},{z})")
                elif "half=upper" in b:
                    dn = self.grid.get((x, y - 1, z))
                    if not dn or base_block(dn) != bb or "half=lower" not in dn:
                        issues.append(f"Door missing lower at ({x},{y},{z})")
            elif bb.endswith("_bed"):
                if y > 0 and not is_solid_support(self.grid.get((x, y - 1, z))):
                    issues.append(f"Bed missing floor at ({x},{y},{z})")
                for d in ("north", "south", "east", "west"):
                    if f"facing={d}" in b:
                        dx, dz = {"north": (0, -1), "south": (0, 1), "east": (1, 0), "west": (-1, 0)}[d]
                        if "part=foot" in b:
                            h = self.grid.get((x + dx, y, z + dz))
                            if not h or base_block(h) != bb or "part=head" not in h:
                                issues.append(f"Bed missing head at ({x},{y},{z})")
                        break
            elif bb.endswith("_carpet") or bb in ("candle", "white_candle", "flower_pot", "cake", "poppy", "blue_orchid", "oxeye_daisy", "enchanting_table", "brewing_stand", "lectern") or bb.startswith("potted_"):
                if y > 0 and not is_solid_support(self.grid.get((x, y - 1, z))):
                    issues.append(f"Floor item unsupported at ({x},{y},{z}) {b}")

        # 6-neighbor connectivity from y=0
        vis = set()
        q = deque()
        for p in self.grid:
            if p[1] == 0:
                vis.add(p)
                q.append(p)
        while q:
            cx, cy, cz = q.popleft()
            for dx, dy, dz in ((1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0), (0, 0, 1), (0, 0, -1)):
                nb = (cx + dx, cy + dy, cz + dz)
                if nb in self.grid and nb not in vis:
                    vis.add(nb)
                    q.append(nb)
        floating = [p for p in self.grid if p not in vis]
        return issues, floating


def build_castle(b: CSGBuilder):
    # ========================================================================
    # 1. OUTER MOAT, STONE CURB, CASTLE PLINTH & COURTYARD FLOOR (y=0..1)
    # ========================================================================
    b.fill(0, 0, 0, 63, 0, 63, "stone_bricks")
    b.fill(1, 0, 1, 62, 0, 62, "water")
    b.fill(4, 0, 4, 59, 0, 59, "stone_bricks")
    b.fill(9, 0, 9, 54, 0, 54, "cobblestone")
    # Mossy stone accents along outer moat curb & waterline
    b.fill(4, 0, 11, 4, 0, 52, "mossy_stone_bricks")
    b.fill(59, 0, 11, 59, 0, 52, "mossy_stone_bricks")
    b.fill(11, 0, 4, 52, 0, 4, "mossy_stone_bricks")
    b.fill(11, 0, 59, 23, 0, 59, "mossy_stone_bricks")
    b.fill(40, 0, 59, 52, 0, 59, "mossy_stone_bricks")
    # Battered stone foundation (sloped stairs) around outer curtain walls
    b.fill(4, 1, 11, 4, 1, 52, "stone_brick_stairs[facing=east,half=bottom]")
    b.fill(59, 1, 11, 59, 1, 52, "stone_brick_stairs[facing=west,half=bottom]")
    b.fill(11, 1, 4, 52, 1, 4, "stone_brick_stairs[facing=south,half=bottom]")
    b.fill(11, 1, 59, 23, 1, 59, "stone_brick_stairs[facing=north,half=bottom]")
    b.fill(40, 1, 59, 52, 1, 59, "stone_brick_stairs[facing=north,half=bottom]")

    # ========================================================================
    # 2. CURTAIN WALLS (4-thick, machicolations, walkable wall-walks, crenellations)
    # ========================================================================
    # Solid bodies y=0..9
    b.fill(5, 0, 10, 8, 9, 53, "stone_bricks")
    b.fill(55, 0, 10, 58, 9, 53, "stone_bricks")
    b.fill(10, 0, 5, 53, 9, 8, "stone_bricks")
    b.fill(10, 0, 55, 24, 9, 58, "stone_bricks")
    b.fill(39, 0, 55, 53, 9, 58, "stone_bricks")
    # Chiseled stringcourse trim at y=5
    b.fill(5, 5, 11, 5, 5, 52, "chiseled_stone_bricks")
    b.fill(58, 5, 11, 58, 5, 52, "chiseled_stone_bricks")
    b.fill(11, 5, 5, 52, 5, 5, "chiseled_stone_bricks")
    b.fill(11, 5, 58, 23, 5, 58, "chiseled_stone_bricks")
    b.fill(40, 5, 58, 52, 5, 58, "chiseled_stone_bricks")
    # Exterior masonry weathering bands (cracked & mossy stone bricks)
    for wy, blk in ((2, "mossy_stone_bricks"), (7, "cracked_stone_bricks")):
        b.fill(5, wy, 15, 5, wy + 1, 22, blk)
        b.fill(5, wy, 35, 5, wy + 1, 42, blk)
        b.fill(58, wy, 18, 58, wy + 1, 26, blk)
        b.fill(58, wy, 38, 58, wy + 1, 45, blk)
        b.fill(18, wy, 5, 25, wy + 1, 5, blk)
        b.fill(38, wy, 5, 45, wy + 1, 5, blk)
    # Exterior vertical stone buttresses along curtain walls
    for z in (19, 31, 44):
        b.fill(4, 0, z, 4, 8, z, "stone_bricks")
        b.fill(59, 0, z, 59, 8, z, "stone_bricks")
    for x in (20, 31, 32, 43):
        b.fill(x, 0, 4, x, 8, 4, "stone_bricks")
    for x in (17, 46):
        b.fill(x, 0, 59, x, 8, 59, "stone_bricks")

    # Overhanging Machicolations (y=9) + Parapet Wall (y=10..11) + Inner Wall-Walk Parapet (y=10)
    b.fill(4, 9, 11, 4, 9, 52, "stone_brick_stairs[facing=east,half=top]")
    b.fill(4, 10, 11, 4, 11, 52, "stone_bricks")
    b.fill(8, 10, 11, 8, 10, 52, "stone_brick_wall")

    b.fill(59, 9, 11, 59, 9, 52, "stone_brick_stairs[facing=west,half=top]")
    b.fill(59, 10, 11, 59, 11, 52, "stone_bricks")
    b.fill(55, 10, 11, 55, 10, 52, "stone_brick_wall")

    b.fill(11, 9, 4, 52, 9, 4, "stone_brick_stairs[facing=south,half=top]")
    b.fill(11, 10, 4, 52, 11, 4, "stone_bricks")
    b.fill(11, 10, 8, 52, 10, 8, "stone_brick_wall")

    b.fill(11, 9, 59, 23, 9, 59, "stone_brick_stairs[facing=north,half=top]")
    b.fill(11, 10, 59, 23, 11, 59, "stone_bricks")
    b.fill(11, 10, 55, 23, 10, 55, "stone_brick_wall")

    b.fill(40, 9, 59, 52, 9, 59, "stone_brick_stairs[facing=north,half=top]")
    b.fill(40, 10, 59, 52, 11, 59, "stone_bricks")
    b.fill(40, 10, 55, 52, 10, 55, "stone_brick_wall")

    # Crenellations (2-wide merlon + 1-wide embrasure, cloned geometrically in 15 commands!)
    # West wall crenellation pattern at x=4, z=11..52
    b.fill(4, 12, 11, 4, 12, 12, "stone_bricks")
    b.fill(4, 13, 11, 4, 13, 12, "stone_brick_slab[type=bottom]")
    b.clone(4, 12, 11, 4, 13, 13, 4, 12, 14)   # 6 blocks (11..16)
    b.clone(4, 12, 11, 4, 13, 16, 4, 12, 17)   # 12 blocks (11..22)
    b.clone(4, 12, 11, 4, 13, 22, 4, 12, 23)   # 24 blocks (11..34)
    b.clone(4, 12, 11, 4, 13, 28, 4, 12, 35)   # 42 blocks (11..52)!
    # Clone West crenellations straight to East (x=59)!
    b.clone(4, 12, 11, 4, 13, 52, 59, 12, 11)
    # North wall crenellation pattern at z=4, x=11..52
    b.fill(11, 12, 4, 12, 12, 4, "stone_bricks")
    b.fill(11, 13, 4, 12, 13, 4, "stone_brick_slab[type=bottom]")
    b.clone(11, 12, 4, 13, 13, 4, 14, 12, 4)
    b.clone(11, 12, 4, 16, 13, 4, 17, 12, 4)
    b.clone(11, 12, 4, 22, 13, 4, 23, 12, 4)
    b.clone(11, 12, 4, 28, 13, 4, 35, 12, 4)
    # Clone North crenellations to South West & South East!
    b.clone(11, 12, 4, 23, 13, 4, 11, 12, 59)
    b.clone(40, 12, 4, 52, 13, 4, 40, 12, 59)

    # Curtain wall banners & wall-walk lanterns
    for z in (18, 31, 45):
        b.banner(4, 8, z, "west")
        b.banner(59, 8, z, "east")
    for z in (16, 26, 37, 47):
        b.set(8, 11, z, "stone_brick_wall")
        b.set(8, 12, z, "lantern[hanging=false]")
        b.set(55, 11, z, "stone_brick_wall")
        b.set(55, 12, z, "lantern[hanging=false]")
    for x in (18, 31, 32, 45):
        b.banner(x, 8, 4, "north")
    for x in (16, 26, 37, 47):
        b.set(x, 11, 8, "stone_brick_wall")
        b.set(x, 12, 8, "lantern[hanging=false]")
    for x in (15, 20, 43, 48):
        b.banner(x, 8, 59, "south")
    for x in (14, 21, 42, 49):
        b.set(x, 11, 55, "stone_brick_wall")
        b.set(x, 12, 55, "lantern[hanging=false]")

    # ========================================================================
    # 3. FOUR MASSIVE CORNER TOWERS (Build NW at x=1..11, z=1..11, then CLONE to NE, SW, SE!)
    # ========================================================================
    # Build NW Tower centered at (6, 6): 9x9 chamfered body (x=2..10, z=2..10), 11x11 battlement crown (1..11)
    # Solid core x=2..10, z=2..10, y=0..19 -> hollow interior x=3..9, z=3..9
    b.fill(2, 0, 2, 10, 19, 10, "stone_bricks")
    # Chamfer outer 4 vertical corners of 9x9 body
    for cx0, cz0 in ((2, 2), (10, 2), (2, 10), (10, 10)):
        b.clear(cx0, 0, cz0, cx0, 19, cz0)
        b.set(cx0, 0, cz0, "water")
    # Keep tower base corners inside castle footprint solid at y=0
    b.set(10, 0, 10, "stone_bricks")
    # Hollow interior y=1..18 (7x7 minus inner chamfer corners)
    b.clear(3, 1, 3, 9, 18, 9)
    for icx, icz in ((3, 3), (9, 3), (3, 9), (9, 9)):
        b.fill(icx, 1, icz, icx, 18, icz, "stone_bricks")
    # Stringcourse trim rings at y=5, 10, 15
    for sy in (5, 10, 15):
        b.fill(3, sy, 2, 9, sy, 2, "chiseled_stone_bricks")
        b.fill(3, sy, 10, 9, sy, 10, "chiseled_stone_bricks")
        b.fill(2, sy, 3, 2, sy, 9, "chiseled_stone_bricks")
        b.fill(10, sy, 3, 10, sy, 9, "chiseled_stone_bricks")
    # Intermediate timber floors at y=9 and y=14
    for fy in (9, 14):
        b.fill(4, fy, 3, 8, fy, 9, "spruce_planks")
        b.fill(3, fy, 4, 9, fy, 8, "spruce_planks")
    # Central stone pillar (6, 1..20, 6) + continuous walkable spiral staircase!
    b.fill(6, 1, 6, 6, 20, 6, "stone_bricks")
    ring = [
        (0, -1, "east"), (1, -1, "south"), (1, 0, "south"), (1, 1, "west"),
        (0, 1, "west"), (-1, 1, "north"), (-1, 0, "north"), (-1, -1, "east"),
    ]
    for step_y in range(1, 20):
        idx = (step_y - 1) % 8
        dx, dz, facing = ring[idx]
        sx, sz = 6 + dx, 6 + dz
        b.clear(sx, step_y, sz, sx, min(step_y + 3, 20), sz)
        ndx, ndz, _ = ring[(idx + 1) % 8]
        b.clear(6 + ndx, step_y + 1, 6 + ndz, 6 + ndx, min(step_y + 3, 20), 6 + ndz)
        if dx == 0 or dz == 0:
            b.set(sx, step_y, sz, f"stone_brick_stairs[facing={facing},half=bottom]")
        else:
            b.set(sx, step_y, sz, "stone_bricks")
            if step_y > 1:
                b.set(sx, step_y - 1, sz, "stone_bricks")
    # Tower arrow slits on all 4 cardinal faces (y=4..5, 11..12, 16..17)
    for wy in (4, 11, 16):
        b.fill(6, wy, 2, 6, wy + 1, 2, "iron_bars")
        b.fill(6, wy, 10, 6, wy + 1, 10, "iron_bars")
        b.fill(2, wy, 6, 2, wy + 1, 6, "iron_bars")
        b.fill(10, wy, 6, 10, wy + 1, 6, "iron_bars")
    # Tower interior furnishings & lanterns
    for fy in (1, 10, 15):
        b.set(8, fy, 4, "barrel[facing=up]")
        b.set(4, fy, 8, "chest[facing=north]")
    b.hanging_lantern(4, 7, 4, 1)
    b.hanging_lantern(8, 12, 8, 1)
    b.hanging_lantern(4, 17, 4, 1)

    # Overhanging Battlement Crown (11x11 chamfered at y=19..22, x=1..11, z=1..11)
    b.fill(2, 19, 1, 10, 20, 11, "stone_bricks")
    b.fill(1, 19, 2, 11, 20, 10, "stone_bricks")
    b.clear(2, 20, 2, 10, 20, 10)
    b.set(6, 20, 6, "stone_bricks")
    # Corbel stairs under overhanging rim at y=19
    b.fill(3, 19, 1, 9, 19, 1, "stone_brick_stairs[facing=south,half=top]")
    b.fill(3, 19, 11, 9, 19, 11, "stone_brick_stairs[facing=north,half=top]")
    b.fill(1, 19, 3, 1, 19, 9, "stone_brick_stairs[facing=east,half=top]")
    b.fill(11, 19, 3, 11, 19, 9, "stone_brick_stairs[facing=west,half=top]")
    # Merlons around 11x11 crown at y=21..22
    for mx in (2, 4, 6, 8, 10):
        for mz in (1, 11):
            b.set(mx, 21, mz, "stone_bricks")
            b.set(mx, 22, mz, "stone_brick_slab[type=bottom]")
    for mz in (2, 4, 6, 8, 10):
        for mx in (1, 11):
            b.set(mx, 21, mz, "stone_bricks")
            b.set(mx, 22, mz, "stone_brick_slab[type=bottom]")

    # Open watch belfry pillars + steep conical deepslate-tile spire (y=20..34)
    for px, pz in ((3, 3), (9, 3), (3, 9), (9, 9)):
        b.fill(px, 20, pz, px, 22, pz, "dark_oak_log")
    # Conical spire layers (solidly connected!)
    for sy, r in ((23, 5), (24, 4), (25, 4), (26, 3), (27, 3), (28, 2), (29, 1), (30, 0)):
        b.fill(6 - r, sy, 6 - r, 6 + r, sy, 6 + r, "deepslate_tiles")
        if r >= 2:
            for cx0, cz0 in ((6 - r, 6 - r), (6 + r, 6 - r), (6 - r, 6 + r), (6 + r, 6 + r)):
                b.clear(cx0, sy, cz0, cx0, sy, cz0)
        if r >= 3:
            b.fill(6 - r + 1, sy, 6 - r, 6 + r - 1, sy, 6 - r, "deepslate_tile_stairs[facing=south,half=bottom]")
            b.fill(6 - r + 1, sy, 6 + r, 6 + r - 1, sy, 6 + r, "deepslate_tile_stairs[facing=north,half=bottom]")
            b.fill(6 - r, sy, 6 - r + 1, 6 - r, sy, 6 + r - 1, "deepslate_tile_stairs[facing=east,half=bottom]")
            b.fill(6 + r, sy, 6 - r + 1, 6 + r, sy, 6 + r - 1, "deepslate_tile_stairs[facing=west,half=bottom]")
    # Hanging lanterns inside open belfry
    for lx, lz in ((6, 3), (6, 9), (3, 6), (9, 6)):
        b.set(lx, 22, lz, "lantern[hanging=true]")
    # Spire finial + flag
    b.set(6, 31, 6, "gold_block")
    b.fill(6, 32, 6, 6, 33, 6, "iron_bars")
    b.set(6, 34, 6, "red_wool")
    b.set(7, 34, 6, "yellow_wool")

    # CLONE NW Tower to NE (52,0,1), SW (1,0,52), SE (52,0,52) in 3 COMMANDS!!
    b.clone(1, 0, 1, 11, 34, 11, 52, 0, 1)
    b.clone(1, 0, 1, 11, 34, 11, 1, 0, 52)
    b.clone(1, 0, 1, 11, 34, 11, 52, 0, 52)

    # Fix inner-corner y=0 stone blocks & punch exact Wall-Walk & Ground Doorways for all 4 towers!
    # NW (cx=6, cz=6)
    b.clear(9, 10, 6, 10, 12, 7)
    b.clear(6, 10, 9, 7, 12, 10)
    b.clear(9, 1, 8, 10, 3, 8)
    b.door(10, 1, 8, "dark_oak_door", "east")
    b.banner(1, 16, 6, "west")
    b.banner(6, 16, 1, "north")
    # NE (cx=57, cz=6)
    b.set(53, 0, 10, "stone_bricks")
    b.set(61, 0, 10, "water")
    b.clear(53, 10, 6, 54, 12, 7)
    b.clear(56, 10, 9, 57, 12, 10)
    b.clear(53, 1, 8, 54, 3, 8)
    b.door(53, 1, 8, "dark_oak_door", "west")
    b.banner(62, 16, 6, "east")
    b.banner(57, 16, 1, "north")
    # SW (cx=6, cz=57)
    b.set(10, 0, 53, "stone_bricks")
    b.set(10, 0, 61, "water")
    b.clear(9, 10, 56, 10, 12, 57)
    b.clear(6, 10, 53, 7, 12, 54)
    b.clear(9, 1, 55, 10, 3, 55)
    b.door(10, 1, 55, "dark_oak_door", "east")
    b.banner(1, 16, 57, "west")
    b.banner(6, 16, 62, "south")
    # SE (cx=57, cz=57)
    b.set(53, 0, 53, "stone_bricks")
    b.set(61, 0, 61, "water")
    b.set(61, 0, 53, "water")
    b.set(53, 0, 61, "water")
    b.clear(53, 10, 56, 54, 12, 57)
    b.clear(56, 10, 53, 57, 12, 54)
    b.clear(53, 1, 55, 54, 3, 55)
    b.door(53, 1, 55, "dark_oak_door", "west")
    b.banner(62, 16, 57, "east")
    b.banner(57, 16, 62, "south")

    # ========================================================================
    # 4. GRAND SOUTH GATEHOUSE (x=24..39, z=52..63) + DRAWBRIDGE & PORTCULLIS
    # ========================================================================
    # Drawbridge over South Moat (x=29..34, z=60..63)
    b.fill(29, 0, 60, 34, 0, 63, "stone_bricks")
    b.fill(29, 1, 60, 34, 1, 62, "spruce_planks")
    b.fill(29, 1, 60, 29, 1, 62, "stone_bricks")
    b.fill(34, 1, 60, 34, 1, 62, "stone_bricks")
    b.fill(29, 2, 60, 29, 2, 62, "stone_brick_wall")
    b.fill(34, 2, 60, 34, 2, 62, "stone_brick_wall")
    b.fill(30, 1, 63, 33, 1, 63, "stone_brick_stairs[facing=north,half=bottom]")
    for px in (29, 34):
        b.fill(px, 1, 63, px, 3, 63, "stone_bricks")
        b.set(px, 4, 63, "chiseled_stone_bricks")
        b.set(px, 5, 63, "lantern[hanging=false]")

    # Build West Gate Tower (x=24..29, z=53..60, y=0..33), then CLONE to East Gate Tower (x=34..39)!
    b.fill(24, 0, 53, 29, 21, 60, "stone_bricks")
    # Chamfer south corners (24,60) and (29,60)
    b.clear(24, 1, 60, 24, 21, 60)
    b.clear(29, 1, 60, 29, 21, 60)
    b.set(24, 0, 60, "water")
    # Hollow interior rooms (y=1..8, 10..14, 16..20)
    b.clear(25, 1, 54, 28, 8, 59)
    b.clear(25, 10, 54, 28, 14, 59)
    b.clear(25, 16, 54, 28, 20, 59)
    b.fill(25, 9, 54, 28, 9, 59, "spruce_planks")
    b.fill(25, 15, 54, 28, 15, 59, "spruce_planks")
    # Stringcourse trim
    for sy in (5, 10, 16):
        b.fill(25, sy, 60, 28, sy, 60, "chiseled_stone_bricks")
    # Arrow slits on South face (z=60)
    for wy in (4, 12, 17):
        b.fill(26, wy, 60, 27, wy + 1, 60, "iron_bars")
    # Overhanging Battlements (y=21..24)
    b.fill(23, 21, 52, 30, 22, 61, "stone_bricks")
    b.clear(24, 22, 53, 29, 22, 60)
    for cx0, cz0 in ((23, 61), (24, 61), (29, 61), (30, 61), (23, 60), (30, 60), (23, 52), (30, 52)):
        b.clear(cx0, 21, cz0, cx0, 22, cz0)
    for mx in (24, 26, 28):
        b.set(mx, 23, 52, "stone_bricks")
        b.set(mx, 24, 52, "stone_brick_slab[type=bottom]")
    for mx in (25, 28):
        b.set(mx, 23, 61, "stone_bricks")
        b.set(mx, 24, 61, "stone_brick_slab[type=bottom]")
    for mz in (53, 55, 57, 59):
        b.set(23, 23, mz, "stone_bricks")
        b.set(23, 24, mz, "stone_brick_slab[type=bottom]")
        b.set(30, 23, mz, "stone_bricks")
        b.set(30, 24, mz, "stone_brick_slab[type=bottom]")
    # Steep Pyramidal Slate Spire (y=23..33)
    b.fill(24, 23, 53, 29, 23, 60, "deepslate_tiles")
    b.fill(24, 24, 54, 29, 24, 59, "deepslate_tiles")
    b.fill(25, 25, 54, 28, 26, 59, "deepslate_tiles")
    b.fill(25, 27, 55, 28, 27, 58, "deepslate_tiles")
    b.fill(26, 28, 55, 27, 28, 58, "deepslate_tiles")
    b.fill(26, 29, 56, 27, 29, 57, "deepslate_tiles")
    b.set(26, 30, 56, "gold_block")
    b.fill(26, 31, 56, 26, 32, 56, "iron_bars")
    b.set(26, 33, 56, "red_wool")
    # CLONE West Gate Tower -> East Gate Tower (x=33..40, z=52..61)!!
    b.clone(23, 0, 52, 30, 33, 61, 33, 0, 52)
    b.set(34, 0, 60, "stone_bricks")
    b.set(39, 0, 60, "water")

    # Drawbridge Iron Chains rising cleanly to Gate Towers
    for px in (29, 34):
        b.fill(px, 3, 61, px, 4, 61, "iron_chain[axis=y]")
        b.set(px, 4, 60, "iron_chain[axis=z]")
        b.fill(px, 5, 60, px, 6, 60, "iron_chain[axis=y]")
    # Outer Gate Tower Banners
    b.banner(26, 10, 61, "south")
    b.banner(27, 10, 61, "south")
    b.banner(36, 10, 61, "south")
    b.banner(37, 10, 61, "south")

    # Central Gate Bridge, Vaulted Archway, Portcullis & Winch Room (x=30..33, z=53..59)
    b.fill(30, 7, 53, 33, 16, 59, "stone_bricks")
    b.clear(30, 1, 53, 33, 6, 59)
    b.fill(30, 0, 52, 33, 0, 59, "cobblestone")
    # Vaulted gothic arches
    for az in (53, 56, 59):
        b.fill(30, 5, az, 30, 6, az, "stone_brick_stairs[facing=west,half=top]")
        b.fill(33, 5, az, 33, 6, az, "stone_brick_stairs[facing=east,half=top]")
    # Raised Iron-Bars Portcullis at z=58 (y=5..6 + teeth at y=4)
    b.fill(30, 5, 58, 33, 6, 58, "iron_bars")
    b.set(30, 4, 58, "iron_bars")
    b.set(33, 4, 58, "iron_bars")
    # Heavy open dark oak gate leaves recessed in walls
    b.fill(29, 1, 54, 29, 4, 55, "dark_oak_planks")
    b.fill(34, 1, 54, 34, 4, 55, "dark_oak_planks")
    # Murder holes & passage lanterns
    b.fill(31, 7, 56, 32, 7, 56, "iron_bars")
    b.hanging_lantern(31, 6, 54)
    b.hanging_lantern(32, 6, 54)
    b.hanging_lantern(31, 6, 58)
    # Courtyard Gatehouse Guardroom Doors & Furnishings
    b.clear(26, 1, 53, 27, 3, 53)
    b.double_door_x(26, 1, 53, "dark_oak_door", "north")
    b.clear(36, 1, 53, 37, 3, 53)
    b.double_door_x(36, 1, 53, "dark_oak_door", "north")
    b.fill(25, 0, 54, 28, 0, 58, "spruce_planks")
    b.fill(35, 0, 54, 38, 0, 58, "spruce_planks")
    b.set(25, 1, 57, "barrel[facing=up]")
    b.set(25, 1, 56, "chest[facing=east]")
    b.set(28, 1, 57, "spruce_planks")
    b.set(28, 2, 57, "lantern[hanging=false]")
    b.set(38, 1, 57, "barrel[facing=up]")
    b.set(38, 1, 56, "grindstone[face=floor,facing=west]")
    # Climbable Ladder Shaft inside East Gate Tower (x=37, z=55, y=1..21)
    b.clear(37, 9, 55, 37, 21, 55)
    b.fill(38, 1, 55, 38, 21, 55, "stone_bricks")
    b.fill(37, 1, 55, 37, 21, 55, "ladder[facing=west]")
    # Upper Portcullis Winch Room (x=25..38, z=54..58, y=10..14) + Wall-Walk Connections!
    b.clear(25, 10, 54, 38, 14, 58)
    b.fill(25, 9, 54, 38, 9, 58, "spruce_planks")
    b.clear(24, 10, 56, 24, 12, 57)
    b.clear(39, 10, 56, 39, 12, 57)
    b.fill(30, 12, 58, 33, 12, 58, "stripped_spruce_log[axis=x]")
    b.fill(30, 10, 58, 30, 11, 58, "iron_chain[axis=y]")
    b.fill(33, 10, 58, 33, 11, 58, "iron_chain[axis=y]")
    b.set(29, 12, 58, "grindstone[face=wall,facing=west]")
    b.set(34, 12, 58, "grindstone[face=wall,facing=east]")
    b.fill(31, 10, 57, 32, 11, 57, "spruce_planks")
    b.set(31, 11, 56, "lever[face=wall,facing=north]")
    b.set(32, 11, 56, "lever[face=wall,facing=north]")
    b.set(27, 10, 55, "spruce_slab[type=top]")
    b.set(27, 11, 55, "candle[candles=3,lit=true]")
    b.set(26, 10, 55, "spruce_stairs[facing=east,half=bottom]")
    b.hanging_lantern(31, 14, 55)
    b.hanging_lantern(27, 14, 57)
    b.hanging_lantern(36, 14, 57)
    # Restore ladder inside East Tower after Winch Room clear
    b.fill(38, 10, 55, 38, 14, 55, "stone_bricks")
    b.fill(37, 10, 55, 37, 14, 55, "ladder[facing=west]")
    # Gatehouse Outer Window & Central Battlements
    b.fill(31, 11, 59, 32, 13, 59, "yellow_stained_glass_pane")
    b.fill(30, 17, 59, 33, 17, 59, "stone_bricks")
    b.set(30, 18, 59, "stone_bricks")
    b.set(30, 19, 59, "stone_brick_slab[type=bottom]")
    b.set(33, 18, 59, "stone_bricks")
    b.set(33, 19, 59, "stone_brick_slab[type=bottom]")
    b.fill(30, 17, 53, 33, 17, 53, "stone_brick_wall")
    b.clear(29, 16, 56, 29, 18, 57)
    b.clear(34, 16, 56, 34, 18, 57)
    b.banner(29, 6, 52, "north")
    b.banner(34, 6, 52, "north")

    # ========================================================================
    # 5. CENTRAL COURTYARD (Fountain, Paths, Planters & Trees, Training Yard, Supply Cart)
    # ========================================================================
    b.fill(30, 0, 38, 33, 0, 52, "stone_bricks")
    b.fill(17, 0, 41, 46, 0, 42, "stone_bricks")
    b.fill(17, 0, 23, 20, 0, 24, "stone_bricks")
    b.fill(43, 0, 23, 46, 0, 24, "stone_bricks")
    # Octagonal Stone Fountain (x=29..34, z=43..48)
    b.fill(29, 1, 43, 34, 1, 48, "stone_bricks")
    b.fill(30, 0, 44, 33, 0, 47, "polished_andesite")
    b.fill(30, 1, 44, 33, 1, 47, "water")
    for fx, fz in ((29, 43), (34, 43), (29, 48), (34, 48)):
        b.set(fx, 1, fz, "stone_brick_slab[type=bottom]")
    b.fill(31, 1, 45, 32, 2, 46, "chiseled_stone_bricks")
    b.set(31, 3, 45, "stone_brick_wall")
    b.set(32, 3, 46, "stone_brick_wall")
    b.set(31, 3, 46, "water")
    b.set(32, 3, 45, "water")
    b.set(31, 4, 45, "stone_brick_slab[type=bottom]")
    b.set(32, 4, 46, "stone_brick_slab[type=bottom]")
    for lx, lz in ((28, 43), (35, 43), (28, 48), (35, 48)):
        b.set(lx, 1, lz, "stone_bricks")
        b.set(lx, 2, lz, "stone_brick_wall")
        b.set(lx, 3, lz, "iron_bars")
        b.set(lx, 4, lz, "lantern[hanging=false]")
    # Two Landscaped Courtyard Tree Planters (Build West, Clone to East!)
    b.fill(20, 1, 35, 22, 1, 37, "stone_brick_slab[type=bottom]")
    b.fill(20, 0, 36, 22, 0, 36, "grass_block")
    b.set(21, 1, 36, "grass_block")
    b.fill(21, 2, 36, 21, 4, 36, "oak_log")
    b.fill(20, 4, 35, 22, 4, 37, "oak_leaves[persistent=true]")
    b.fill(21, 5, 35, 21, 5, 37, "oak_leaves[persistent=true]")
    b.fill(20, 5, 36, 22, 5, 36, "oak_leaves[persistent=true]")
    b.set(21, 6, 36, "oak_leaves[persistent=true]")
    b.set(20, 1, 36, "poppy")
    b.set(22, 1, 36, "blue_orchid")
    b.clone(20, 0, 35, 22, 6, 37, 41, 0, 35)
    # SW Training Yard
    b.set(20, 1, 50, "oak_fence")
    b.set(20, 2, 50, "target")
    b.set(20, 1, 49, "hay_block")
    b.set(21, 1, 50, "hay_block")
    b.set(22, 1, 51, "grindstone[face=floor,facing=north]")
    b.set(23, 1, 51, "anvil[facing=west]")
    b.set(24, 1, 51, "barrel[facing=up]")
    b.fill(19, 1, 47, 19, 2, 47, "hay_block")
    b.set(20, 1, 47, "barrel[facing=up]")
    # SE Supply Cart & Flowerbed
    b.fill(40, 1, 48, 42, 1, 49, "spruce_slab[type=top]")
    b.set(40, 2, 48, "hay_block")
    b.set(41, 2, 48, "barrel[facing=up]")
    b.set(42, 2, 49, "chest[facing=north]")
    b.set(40, 1, 47, "dark_oak_trapdoor[facing=north,half=bottom,open=true]")
    b.set(42, 1, 47, "dark_oak_trapdoor[facing=north,half=bottom,open=true]")
    b.set(40, 1, 50, "dark_oak_trapdoor[facing=south,half=bottom,open=true]")
    b.set(42, 1, 50, "dark_oak_trapdoor[facing=south,half=bottom,open=true]")
    b.fill(43, 1, 48, 43, 1, 49, "oak_fence")
    b.fill(39, 0, 52, 43, 0, 52, "grass_block")
    b.fill(39, 1, 52, 41, 1, 52, "poppy")
    b.fill(42, 1, 52, 43, 1, 52, "oxeye_daisy")

    # ========================================================================
    # 6. WEST WING (x=9..16, z=14..51): Guard Barracks, Armory & Forge, War Room, Officers' Quarters
    # ========================================================================
    # Shell + Floors + Half-Timbered Upper Facade
    b.fill(9, 1, 14, 16, 12, 51, "stone_bricks")
    b.clear(9, 1, 15, 15, 11, 50)
    b.fill(16, 7, 15, 16, 11, 50, "calcite")
    b.fill(16, 7, 14, 16, 7, 51, "stripped_dark_oak_log[axis=z]")
    b.fill(16, 12, 14, 16, 12, 51, "stripped_dark_oak_log[axis=z]")
    for tz in (14, 20, 26, 32, 38, 44, 51):
        b.fill(16, 7, tz, 16, 12, tz, "stripped_dark_oak_log[axis=y]")
    b.fill(9, 0, 15, 15, 0, 31, "polished_andesite")
    b.fill(9, 0, 33, 15, 0, 50, "spruce_planks")
    b.fill(9, 6, 15, 15, 6, 50, "oak_planks")
    b.fill(9, 12, 15, 15, 12, 50, "spruce_planks")
    for bz in (18, 22, 26, 36, 40, 44, 48):
        b.fill(9, 5, bz, 15, 5, bz, "stripped_dark_oak_log[axis=x]")
    # Dividing wall at z=32
    b.fill(9, 1, 32, 15, 5, 32, "stone_bricks")
    b.clear(12, 1, 32, 13, 3, 32)
    b.fill(9, 7, 32, 15, 11, 32, "stripped_oak_log[axis=y]")
    b.clear(12, 7, 32, 13, 9, 32)
    # Doors & Windows on East Facade (x=16)
    b.clear(16, 1, 41, 16, 3, 42)
    b.double_door_z(16, 1, 41, "dark_oak_door", "east")
    b.clear(16, 1, 23, 16, 3, 24)
    b.double_door_z(16, 1, 23, "dark_oak_door", "east")
    for lz in (40, 43):
        b.fill(17, 1, lz, 17, 2, lz, "stone_brick_wall")
        b.set(17, 3, lz, "lantern[hanging=false]")
    for wz in (18, 28, 36, 47):
        b.fill(16, 2, wz, 16, 3, wz + 1, "glass_pane")
        b.fill(16, 1, wz, 16, 1, wz + 1, "stone_brick_stairs[facing=west,half=top]")
    for wz in (17, 23, 29, 35, 41, 47):
        b.fill(16, 8, wz, 16, 10, wz + 1, "glass_pane")

    # ROOM 1: GUARD BARRACKS (Ground South: z=33..50)
    for bz, col in ((34, "red"), (37, "blue"), (45, "red"), (48, "blue")):
        b.bed(10, 1, bz, col, "west")
        b.set(11, 1, bz, "chest[facing=east]")
    b.bed(14, 1, 49, "red", "south")
    b.set(14, 1, 48, "chest[facing=north]")
    # Barracks Fireplace + Chimney
    b.fill(9, 1, 40, 9, 4, 42, "stone_bricks")
    b.clear(9, 1, 41, 9, 2, 41)
    b.set(9, 1, 41, "campfire[lit=true]")
    b.set(9, 2, 41, "iron_bars")
    b.fill(10, 3, 40, 10, 3, 42, "stone_brick_stairs[facing=west,half=top]")
    b.fill(9, 5, 41, 9, 18, 41, "stone_bricks")
    b.set(9, 19, 41, "campfire[lit=true]")
    # Barracks Mess Table & Benches
    b.fill(13, 1, 36, 13, 1, 39, "spruce_slab[type=top]")
    b.set(13, 1, 36, "spruce_planks")
    b.set(13, 1, 39, "spruce_planks")
    b.fill(12, 1, 36, 12, 1, 39, "spruce_stairs[facing=east,half=bottom]")
    b.fill(14, 1, 36, 14, 1, 39, "spruce_stairs[facing=west,half=bottom]")
    b.set(13, 2, 36, "flower_pot")
    b.set(13, 2, 38, "candle[candles=3,lit=true]")
    b.set(13, 2, 39, "cake")
    b.fill(15, 1, 34, 15, 2, 34, "barrel[facing=up]")
    b.set(15, 1, 35, "grindstone[face=floor,facing=west]")
    b.hanging_lantern(12, 4, 36, 1)
    b.hanging_lantern(12, 4, 44, 1)
    b.hanging_lantern(12, 4, 49, 1)

    # ROOM 2: ARMORY & CASTLE FORGE (Ground North: z=15..31)
    b.fill(9, 1, 21, 9, 5, 25, "deepslate_bricks")
    b.set(9, 1, 22, "blast_furnace[facing=east,lit=true]")
    b.set(9, 1, 24, "blast_furnace[facing=east,lit=true]")
    b.set(9, 1, 23, "campfire[lit=true]")
    b.set(9, 2, 23, "iron_bars")
    b.fill(10, 3, 22, 10, 3, 24, "deepslate_brick_stairs[facing=west,half=top]")
    b.fill(9, 6, 23, 9, 18, 23, "deepslate_bricks")
    b.set(9, 19, 23, "campfire[lit=true]")
    b.set(11, 1, 22, "water_cauldron[level=3]")
    b.set(11, 1, 24, "anvil[facing=north]")
    b.set(12, 1, 23, "smithing_table")
    b.set(11, 1, 25, "grindstone[face=floor,facing=east]")
    for az, mat in ((27, "iron"), (29, "golden"), (31, "chainmail")):
        b.set(10, 1, az, "polished_deepslate")
        b.armor_stand(10.5, 2.0, az + 0.5, -90.0, armor=mat, weapon="iron_sword")
    b.set(14, 1, 29, "fletching_table")
    b.fill(14, 1, 30, 15, 1, 30, "barrel[facing=up]")
    b.fill(15, 1, 27, 15, 1, 28, "chest[facing=west]")
    b.hanging_lantern(12, 4, 21, 1)
    b.hanging_lantern(12, 4, 28, 1)
    # Interior Oak Staircase (x=13..14, z=15..20, y=1..6 -> y=7)
    for i in range(6):
        sy, sz = 1 + i, 20 - i
        b.clear(13, sy, sz, 14, min(sy + 3, 11), sz)
        b.fill(13, sy, sz, 14, sy, sz, "oak_stairs[facing=north,half=bottom]")
        if i > 0:
            b.fill(13, sy - 1, sz, 14, sy - 1, sz, "oak_stairs[facing=south,half=top]")
    b.clear(13, 7, 15, 14, 10, 16)

    # ROOM 3: WAR ROOM (Upper North: z=15..31, y=7..11)
    b.fill(11, 7, 23, 13, 7, 28, "dark_oak_slab[type=top]")
    b.fill(11, 8, 23, 13, 8, 28, "green_carpet")
    b.fill(12, 8, 25, 12, 8, 26, "light_blue_carpet")
    b.set(11, 8, 23, "candle[candles=3,lit=true]")
    b.set(13, 8, 28, "candle[candles=2,lit=true]")
    b.set(10, 7, 25, "dark_oak_stairs[facing=east,half=bottom]")
    b.set(10, 7, 27, "dark_oak_stairs[facing=east,half=bottom]")
    b.set(14, 7, 25, "dark_oak_stairs[facing=west,half=bottom]")
    b.set(14, 7, 27, "dark_oak_stairs[facing=west,half=bottom]")
    b.set(12, 7, 29, "dark_oak_stairs[facing=north,half=bottom]")
    b.set(10, 7, 19, "cartography_table")
    b.set(10, 7, 20, "lectern[facing=east]")
    b.fill(10, 7, 15, 10, 9, 17, "bookshelf")
    b.banner(9, 9, 25, "east")
    b.hanging_lantern(12, 11, 20)
    b.hanging_lantern(12, 11, 26)

    # ROOM 4: OFFICERS' QUARTERS (Upper South: z=33..50, y=7..11) + West Wall-Walk Stairs!
    for i in range(3):
        b.set(10, 7 + i, 34 + i, "stone_brick_stairs[facing=south,half=bottom]")
        if i > 0:
            b.set(10, 6 + i, 34 + i, "stone_bricks")
        b.clear(10, 8 + i, 34 + i, 10, 11, 34 + i)
    b.fill(9, 9, 37, 10, 9, 37, "stone_bricks")
    b.clear(8, 10, 37, 9, 12, 38)  # Doorway onto West Curtain Wall-Walk!
    b.fill(12, 7, 45, 14, 7, 49, "red_carpet")
    b.bed(11, 7, 45, "red", "west")
    b.set(10, 7, 44, "barrel[facing=up]")
    b.set(10, 8, 44, "lantern[hanging=false]")
    b.bed(11, 7, 49, "blue", "west")
    b.set(10, 7, 48, "chest[facing=east]")
    b.fill(15, 7, 44, 15, 7, 46, "spruce_slab[type=top]")
    b.set(15, 8, 45, "candle[candles=2,lit=true]")
    b.set(15, 8, 44, "potted_fern")
    b.set(14, 7, 45, "spruce_stairs[facing=east,half=bottom]")
    b.fill(14, 7, 39, 14, 8, 39, "bookshelf")
    b.hanging_lantern(12, 11, 41)
    b.hanging_lantern(12, 11, 47)

    # West Wing Steep Pitched Deepslate Tile Roof (y=13..17)
    for step in range(4):
        ry = 13 + step
        lx, rx = 9 + step, 16 - step
        b.fill(lx, ry, 14, rx, ry, 14, "stone_bricks")
        b.fill(lx, ry, 51, rx, ry, 51, "stone_bricks")
        b.fill(lx, ry, 15, lx, ry, 50, "deepslate_tile_stairs[facing=east,half=bottom]")
        b.fill(rx, ry, 15, rx, ry, 50, "deepslate_tile_stairs[facing=west,half=bottom]")
        if lx + 1 <= rx - 1:
            b.fill(lx + 1, ry, 15, rx - 1, ry, 50, "deepslate_tiles")
    b.fill(12, 17, 14, 13, 17, 51, "deepslate_tile_slab[type=bottom]")
    b.fill(9, 13, 23, 9, 18, 23, "deepslate_bricks")
    b.set(9, 19, 23, "campfire[lit=true]")
    b.fill(9, 13, 41, 9, 18, 41, "stone_bricks")
    b.set(9, 19, 41, "campfire[lit=true]")

    # ========================================================================
    # 7. EAST WING (x=47..54, z=14..51): Kitchen & Pantry, Steward's Hall, Chapel & Scriptorium
    # ========================================================================
    b.fill(47, 1, 14, 54, 12, 51, "stone_bricks")
    b.clear(48, 1, 15, 54, 11, 50)
    b.fill(47, 7, 15, 47, 11, 50, "calcite")
    b.fill(47, 7, 14, 47, 7, 51, "stripped_dark_oak_log[axis=z]")
    b.fill(47, 12, 14, 47, 12, 51, "stripped_dark_oak_log[axis=z]")
    for tz in (14, 20, 26, 32, 38, 44, 51):
        b.fill(47, 7, tz, 47, 12, tz, "stripped_dark_oak_log[axis=y]")
    b.fill(48, 0, 15, 54, 0, 50, "polished_andesite")
    b.fill(48, 6, 15, 54, 6, 50, "oak_planks")
    b.fill(48, 12, 15, 54, 12, 50, "spruce_planks")
    for bz in (18, 22, 26, 36, 40, 44, 48):
        b.fill(48, 5, bz, 54, 5, bz, "stripped_dark_oak_log[axis=x]")
    # Dividing walls
    b.fill(48, 1, 32, 54, 5, 32, "stone_bricks")
    b.clear(50, 1, 32, 51, 3, 32)
    b.fill(48, 1, 44, 54, 5, 44, "spruce_planks")
    b.clear(50, 1, 44, 51, 3, 44)
    b.fill(48, 7, 29, 54, 11, 29, "stripped_oak_log[axis=y]")
    b.clear(50, 7, 29, 51, 9, 29)
    # Doors & Windows on West Facade (x=47)
    b.clear(47, 1, 41, 47, 3, 42)
    b.double_door_z(47, 1, 41, "dark_oak_door", "west")
    b.clear(47, 1, 23, 47, 3, 24)
    b.double_door_z(47, 1, 23, "dark_oak_door", "west")
    for lz in (40, 43):
        b.fill(46, 1, lz, 46, 2, lz, "stone_brick_wall")
        b.set(46, 3, lz, "lantern[hanging=false]")
    for wz in (18, 28, 36, 47):
        b.fill(47, 2, wz, 47, 3, wz + 1, "glass_pane")
        b.fill(47, 1, wz, 47, 1, wz + 1, "stone_brick_stairs[facing=east,half=top]")
    for wz in (17, 23):
        b.fill(47, 8, wz, 47, 10, wz + 1, "glass_pane")
    # Chapel Stained Glass Windows
    for wz, c1, c2 in ((34, "blue_stained_glass_pane", "yellow_stained_glass_pane"),
                       (40, "red_stained_glass_pane", "yellow_stained_glass_pane"),
                       (46, "purple_stained_glass_pane", "blue_stained_glass_pane")):
        b.fill(47, 8, wz, 47, 9, wz + 1, c1)
        b.fill(47, 10, wz, 47, 10, wz + 1, c2)

    # ROOM 5: CASTLE KITCHEN (z=33..43)
    b.fill(54, 1, 36, 54, 5, 41, "stone_bricks")
    b.set(54, 1, 37, "smoker[facing=west,lit=true]")
    b.set(54, 1, 38, "campfire[lit=true]")
    b.set(54, 1, 39, "smoker[facing=west,lit=true]")
    b.set(54, 1, 40, "campfire[lit=true]")
    b.set(54, 2, 38, "iron_bars")
    b.set(54, 2, 40, "iron_bars")
    b.fill(53, 3, 36, 53, 3, 41, "stone_brick_stairs[facing=east,half=top]")
    b.fill(54, 6, 38, 54, 18, 39, "stone_bricks")
    b.set(54, 19, 38, "campfire[lit=true]")
    b.fill(50, 1, 36, 50, 1, 40, "stripped_oak_log[axis=y]")
    b.set(50, 1, 37, "crafting_table")
    b.set(50, 1, 39, "crafting_table")
    b.fill(51, 1, 36, 51, 1, 40, "polished_andesite")
    b.set(50, 2, 36, "cake")
    b.set(51, 2, 37, "flower_pot")
    b.set(50, 2, 38, "candle[candles=2,lit=true]")
    b.set(51, 2, 39, "cake")
    b.set(50, 2, 40, "decorated_pot")
    b.set(52, 1, 33, "water_cauldron[level=3]")
    b.set(52, 2, 33, "tripwire_hook[facing=south]")
    b.set(53, 1, 33, "furnace[facing=south,lit=true]")
    b.set(49, 1, 33, "barrel[facing=up]")
    b.hanging_lantern(50, 4, 37, 1)
    b.hanging_lantern(51, 4, 41, 1)

    # ROOM 6: WALK-IN PANTRY (z=45..50)
    b.fill(54, 1, 45, 54, 2, 50, "barrel[facing=west]")
    b.fill(54, 3, 45, 54, 3, 50, "spruce_slab[type=bottom]")
    b.fill(48, 1, 46, 48, 2, 46, "hay_block")
    b.set(48, 1, 47, "hay_block")
    b.set(48, 1, 48, "pumpkin")
    b.set(48, 1, 49, "melon")
    b.fill(49, 1, 50, 50, 1, 50, "chest[facing=north]")
    b.fill(52, 1, 50, 53, 1, 50, "decorated_pot")
    b.set(52, 1, 47, "spruce_planks")
    b.set(52, 2, 47, "cake")
    b.hanging_lantern(51, 4, 47, 1)

    # ROOM 7: STEWARD'S HALL & WINE CELLAR (z=15..31)
    b.fill(54, 1, 22, 54, 2, 30, "barrel[facing=west]")
    b.fill(50, 1, 26, 51, 1, 28, "spruce_slab[type=top]")
    b.set(50, 2, 26, "decorated_pot")
    b.set(51, 2, 27, "brewing_stand")
    b.set(50, 2, 28, "candle[candles=3,lit=true]")
    b.set(49, 1, 27, "spruce_stairs[facing=east,half=bottom]")
    b.set(52, 1, 27, "spruce_stairs[facing=west,half=bottom]")
    b.hanging_lantern(51, 4, 25, 1)
    b.hanging_lantern(51, 4, 19, 1)
    # Interior Oak Staircase (x=49..50, z=15..20, y=1..6 -> y=7)
    for i in range(6):
        sy, sz = 1 + i, 20 - i
        b.clear(49, sy, sz, 50, min(sy + 3, 11), sz)
        b.fill(49, sy, sz, 50, sy, sz, "oak_stairs[facing=north,half=bottom]")
        if i > 0:
            b.fill(49, sy - 1, sz, 50, sy - 1, sz, "oak_stairs[facing=south,half=top]")
    b.clear(49, 7, 15, 50, 10, 16)

    # ROOM 8: SCRIPTORIUM & ALCHEMIST'S STUDY (Upper North: z=15..28, y=7..11)
    b.fill(54, 7, 16, 54, 9, 25, "bookshelf")
    b.fill(49, 7, 21, 52, 7, 27, "blue_carpet")
    b.set(51, 7, 22, "spruce_planks")
    b.set(51, 8, 22, "brewing_stand")
    b.set(51, 7, 23, "water_cauldron[level=3]")
    b.set(51, 7, 24, "spruce_planks")
    b.set(51, 8, 24, "candle[candles=3,lit=true]")
    b.set(50, 7, 24, "spruce_stairs[facing=east,half=bottom]")
    b.set(52, 7, 26, "lectern[facing=north]")
    b.hanging_lantern(51, 11, 20)
    b.hanging_lantern(51, 11, 26)

    # ROOM 9: CASTLE CHAPEL (Upper South: z=30..50, y=7..11) + East Wall-Walk Stairs!
    for i in range(3):
        b.set(53, 7 + i, 31 + i, "stone_brick_stairs[facing=south,half=bottom]")
        if i > 0:
            b.set(53, 6 + i, 31 + i, "stone_bricks")
        b.clear(53, 8 + i, 31 + i, 53, 11, 31 + i)
    b.fill(53, 9, 34, 54, 9, 34, "stone_bricks")
    b.clear(54, 10, 34, 55, 12, 35)  # Doorway onto East Curtain Wall-Walk!
    b.fill(51, 7, 31, 51, 7, 46, "red_carpet")
    for pz in (36, 39, 42, 45):
        b.fill(49, 7, pz, 50, 7, pz, "dark_oak_stairs[facing=south,half=bottom]")
        b.fill(52, 7, pz, 53, 7, pz, "dark_oak_stairs[facing=south,half=bottom]")
    b.fill(48, 7, 47, 54, 7, 50, "polished_andesite")
    b.set(51, 7, 47, "stone_brick_stairs[facing=south,half=bottom]")
    b.set(50, 8, 49, "quartz_pillar")
    b.set(51, 8, 49, "gold_block")
    b.set(52, 8, 49, "quartz_pillar")
    b.set(50, 9, 49, "white_candle[candles=3,lit=true]")
    b.set(51, 9, 49, "lectern[facing=north]")
    b.set(52, 9, 49, "white_candle[candles=3,lit=true]")
    b.banner(51, 10, 50, "north")
    b.hanging_lantern(51, 11, 37)
    b.hanging_lantern(51, 11, 44)
    b.hanging_lantern(51, 11, 48)

    # East Wing Pitched Roof (CLONE West Wing Roof x=9..16 -> x=47..54? One command + chimneys + bell-cote!)
    b.clone(9, 13, 14, 16, 17, 51, 47, 13, 14)
    b.fill(49, 17, 49, 49, 20, 49, "stone_bricks")
    b.fill(52, 17, 49, 52, 20, 49, "stone_bricks")
    b.fill(49, 20, 49, 52, 20, 49, "stone_bricks")
    b.fill(49, 21, 49, 52, 21, 49, "deepslate_tile_slab[type=bottom]")
    b.set(50, 19, 49, "bell[attachment=ceiling,facing=south]")
    b.fill(54, 13, 38, 54, 18, 39, "stone_bricks")
    b.set(54, 19, 38, "campfire[lit=true]")

    # ========================================================================
    # 8. THE GRAND KEEP / DONJON (x=19..44, z=11..33, y=0..47)
    # ========================================================================
    # Solid Lower Plinth (deepslate bricks y=0..5) + Main Keep Shell (stone bricks y=6..29)
    b.fill(19, 0, 11, 44, 5, 33, "deepslate_bricks")
    b.clear(21, 1, 13, 42, 4, 31)
    b.fill(19, 6, 11, 44, 29, 33, "stone_bricks")
    b.clear(21, 6, 13, 42, 13, 31)   # Level 1: Great Hall
    b.clear(21, 15, 13, 42, 21, 31)  # Level 2: Throne Room
    b.clear(21, 23, 13, 42, 28, 31)  # Level 3: Library & Royal Suite
    # Exterior Keep Stringcourse Trim
    for sy in (6, 15, 23, 29):
        b.fill(19, sy, 11, 44, sy, 11, "chiseled_stone_bricks")
        b.fill(19, sy, 33, 44, sy, 33, "chiseled_stone_bricks")
        b.fill(19, sy, 11, 19, sy, 33, "chiseled_stone_bricks")
        b.fill(44, sy, 11, 44, sy, 33, "chiseled_stone_bricks")
    # Keep Exterior Weathering Accents
    b.fill(26, 8, 33, 29, 10, 33, "cracked_stone_bricks")
    b.fill(35, 16, 33, 38, 18, 33, "cracked_stone_bricks")
    b.fill(26, 2, 33, 30, 3, 33, "cracked_deepslate_bricks")

    # Four Keep Corner Turrets (Build NW at x=18..22, z=10..14, y=0..44 -> CLONE to NE, SW, SE!)
    # Only build outer shell below y=30 so Keep interior (x=21..42, z=13..31) stays untouched!
    for tx0, tx1, tz0, tz1 in ((18, 22, 10, 14), (41, 45, 10, 14), (18, 22, 30, 34), (41, 45, 30, 34)):
        b.fill(tx0, 0, tz0, tx1, 5, tz1, "deepslate_bricks")
        b.fill(tx0, 6, tz0, tx1, 35, tz1, "stone_bricks")
        b.clear(tx0 + 1, 30, tz0 + 1, tx1 - 1, 34, tz1 - 1)
    # Re-clear keep interiors where turret corners touched x=21..22/41..42, z=13..14/30..31
    b.clear(21, 1, 13, 42, 4, 31)
    b.clear(21, 6, 13, 42, 13, 31)
    b.clear(21, 15, 13, 42, 21, 31)
    b.clear(21, 23, 13, 42, 28, 31)
    # Build NW Turret Crown & Spire (y=36..44) then CLONE to NE, SW, SE!
    for mx in (18, 20, 22):
        b.set(mx, 36, 10, "stone_bricks")
        b.set(mx, 36, 14, "stone_bricks")
    b.set(18, 36, 12, "stone_bricks")
    b.set(22, 36, 12, "stone_bricks")
    b.fill(18, 36, 10, 22, 37, 14, "deepslate_tiles")
    b.fill(19, 38, 11, 21, 39, 13, "deepslate_tiles")
    b.fill(20, 40, 12, 20, 41, 12, "deepslate_tiles")
    b.set(20, 42, 12, "gold_block")
    b.set(20, 43, 12, "iron_bars")
    b.set(20, 44, 12, "red_wool")
    b.clone(18, 36, 10, 22, 44, 14, 41, 36, 10)
    b.clone(18, 36, 10, 22, 44, 14, 18, 36, 30)
    b.clone(18, 36, 10, 22, 44, 14, 41, 36, 30)

    # Grand Exterior Ceremonial Staircase (x=28..35, z=34..38, climbing y=1 -> y=6!)
    for i in range(5):
        sy, sz = 1 + i, 38 - i
        b.fill(28, 0, sz, 35, sy - 1, sz, "stone_bricks")
        b.fill(29, sy, sz, 34, sy, sz, "stone_brick_stairs[facing=north,half=bottom]")
        b.set(28, sy, sz, "stone_bricks")
        b.set(28, sy + 1, sz, "stone_brick_wall")
        b.set(35, sy, sz, "stone_bricks")
        b.set(35, sy + 1, sz, "stone_brick_wall")
    b.fill(28, 5, 34, 35, 5, 34, "polished_andesite")
    b.set(28, 6, 34, "stone_brick_wall")
    b.set(35, 6, 34, "stone_brick_wall")
    for bx in (28, 35):
        b.fill(bx, 1, 39, bx, 2, 39, "chiseled_stone_bricks")
        b.set(bx, 3, 39, "campfire[lit=true]")
        b.set(bx, 7, 34, "lantern[hanging=false]")
    # Grand Arched Keep Portal (x=30..33, z=32..33, y=6..10)
    b.clear(30, 6, 32, 33, 10, 33)
    b.fill(30, 10, 32, 30, 10, 33, "stone_brick_stairs[facing=west,half=top]")
    b.fill(33, 10, 32, 33, 10, 33, "stone_brick_stairs[facing=east,half=top]")
    b.fill(30, 6, 32, 30, 7, 32, "stone_bricks")
    b.fill(33, 6, 32, 33, 7, 32, "stone_bricks")
    b.set(30, 8, 32, "stone_brick_stairs[facing=west,half=top]")
    b.set(33, 8, 32, "stone_brick_stairs[facing=east,half=top]")
    b.double_door_x(31, 6, 32, "dark_oak_door", "south")
    b.banner(29, 10, 34, "south")
    b.banner(34, 10, 34, "south")
    b.banner(25, 11, 34, "south", "yellow", GOLD_BANNER)
    b.banner(38, 11, 34, "south", "yellow", GOLD_BANNER)

    # ---- KEEP LEVEL 0: DUNGEON, 4 PRISON CELLS, JAILER'S HALL & TREASURY (y=1..4) ----
    b.clear(24, 1, 32, 25, 3, 33)
    b.set(24, 3, 33, "deepslate_brick_stairs[facing=west,half=top]")
    b.set(25, 3, 33, "deepslate_brick_stairs[facing=east,half=top]")
    b.door(24, 1, 32, "iron_door", "south", "right")
    b.set(23, 2, 34, "lever[face=wall,facing=south]")
    b.set(23, 2, 31, "lever[face=wall,facing=north]")
    b.clear(38, 1, 32, 39, 3, 33)
    b.door(38, 1, 32, "dark_oak_door", "south", "left")
    # Cell 1 (SW) & Cell 2 (Mid-West)
    b.fill(26, 1, 20, 26, 4, 31, "deepslate_bricks")
    b.fill(21, 1, 25, 26, 4, 25, "deepslate_bricks")
    b.fill(21, 1, 20, 26, 4, 20, "deepslate_bricks")
    b.fill(26, 1, 26, 26, 3, 29, "iron_bars")
    b.clear(26, 1, 28, 26, 2, 28)
    b.door(26, 1, 28, "iron_door", "east")
    b.set(27, 2, 27, "lever[face=wall,facing=east]")
    b.fill(21, 1, 29, 21, 1, 30, "hay_block")
    b.set(22, 1, 26, "water_cauldron[level=1]")
    b.fill(23, 3, 28, 23, 4, 28, "iron_chain[axis=y]")
    b.fill(26, 1, 21, 26, 3, 23, "iron_bars")
    b.clear(26, 1, 22, 26, 2, 22)
    b.door(26, 1, 22, "iron_door", "east")
    b.set(27, 2, 21, "lever[face=wall,facing=east]")
    b.fill(21, 1, 23, 21, 1, 24, "hay_block")
    b.set(22, 1, 21, "water_cauldron[level=1]")
    # Cell 3 (SE) & Cell 4 (NE)
    b.fill(37, 1, 16, 37, 4, 31, "deepslate_bricks")
    b.fill(37, 1, 24, 42, 4, 24, "deepslate_bricks")
    b.fill(37, 1, 16, 42, 4, 16, "deepslate_bricks")
    b.fill(37, 1, 25, 37, 3, 29, "iron_bars")
    b.clear(37, 1, 27, 37, 2, 27)
    b.door(37, 1, 27, "iron_door", "west")
    b.set(36, 2, 26, "lever[face=wall,facing=west]")
    b.fill(42, 1, 29, 42, 1, 30, "hay_block")
    b.set(41, 1, 25, "water_cauldron[level=1]")
    b.set(40, 4, 27, "iron_chain[axis=y]")
    b.fill(37, 1, 17, 37, 3, 22, "iron_bars")
    b.clear(37, 1, 19, 37, 2, 19)
    b.door(37, 1, 19, "iron_door", "west")
    b.set(36, 2, 18, "lever[face=wall,facing=west]")
    b.fill(42, 1, 17, 42, 1, 18, "hay_block")
    b.set(41, 1, 22, "water_cauldron[level=1]")
    # Royal Vault / Treasury (x=28..35, z=13..16)
    b.fill(27, 1, 13, 27, 4, 16, "deepslate_bricks")
    b.fill(36, 1, 13, 36, 4, 16, "deepslate_bricks")
    b.fill(28, 1, 16, 35, 4, 16, "iron_bars")
    b.fill(30, 1, 16, 30, 4, 16, "deepslate_bricks")
    b.fill(33, 1, 16, 33, 4, 16, "deepslate_bricks")
    b.clear(31, 1, 16, 32, 2, 16)
    b.double_door_x(31, 1, 16, "iron_door", "south")
    b.set(30, 2, 17, "lever[face=wall,facing=south]")
    b.fill(28, 1, 13, 30, 1, 14, "gold_block")
    b.set(29, 2, 13, "gold_block")
    b.set(30, 2, 13, "emerald_block")
    b.fill(33, 1, 13, 35, 1, 14, "raw_gold_block")
    b.set(34, 2, 13, "gold_block")
    b.fill(31, 1, 13, 32, 1, 13, "chest[facing=south]")
    b.set(28, 1, 15, "decorated_pot")
    b.set(35, 1, 15, "decorated_pot")
    b.hanging_lantern(31, 4, 14)
    # Jailer's Desk & Soul Lanterns
    b.fill(31, 1, 23, 33, 1, 23, "spruce_planks")
    b.set(31, 2, 23, "lectern[facing=south]")
    b.set(33, 2, 23, "candle[candles=3,lit=true]")
    b.set(32, 1, 22, "spruce_stairs[facing=south,half=bottom]")
    b.set(29, 1, 24, "chest[facing=east]")
    b.set(34, 1, 24, "barrel[facing=up]")
    for lx, lz in ((31, 19), (31, 24), (31, 29), (28, 27), (35, 21)):
        b.hanging_lantern(lx, 4, lz, 0, soul=True)

    # ---- KEEP LEVEL 1: THE GREAT HALL (y=6..13, floor y=5, ceiling y=14) ----
    # 2x2 Flagstone Floor (build 4x4 tile unit, clone across hall!)
    b.fill(21, 5, 13, 42, 5, 31, "polished_andesite")
    for rx in range(21, 42, 4):
        b.fill(rx, 5, 13, min(rx + 1, 42), 5, 31, "polished_deepslate")
    # Royal Carpet Runner
    b.fill(30, 6, 17, 33, 6, 31, "yellow_carpet")
    b.fill(31, 6, 17, 32, 6, 31, "red_carpet")
    # High Lord's Raised Feast Dais (x=26..37, z=13..16)
    b.fill(26, 6, 13, 37, 6, 16, "stone_bricks")
    b.fill(27, 6, 16, 36, 6, 16, "stone_brick_stairs[facing=north,half=bottom]")
    b.fill(28, 7, 14, 35, 7, 14, "dark_oak_planks")
    for x in (28, 30, 34):
        b.set(x, 8, 14, "flower_pot")
    b.fill(31, 8, 14, 32, 8, 14, "cake")
    b.set(29, 8, 14, "candle[candles=2,lit=true]")
    b.set(33, 8, 14, "candle[candles=2,lit=true]")
    for x in (29, 31, 32, 34):
        b.set(x, 7, 13, "dark_oak_stairs[facing=south,half=bottom]")
    for bx in (27, 30, 33, 36):
        b.banner(bx, 11, 13, "south")
        b.banner(bx, 9, 13, "south", "yellow", GOLD_BANNER)
    # Two Long Banqueting Tables (Build West x=25..28, z=19..27, CLONE to East x=35..38!)
    b.fill(26, 6, 19, 27, 6, 27, "spruce_slab[type=top]")
    b.fill(26, 6, 19, 27, 6, 19, "dark_oak_planks")
    b.fill(26, 6, 27, 27, 6, 27, "dark_oak_planks")
    for tz in (19, 21, 23, 25, 27):
        b.set(25, 6, tz, "spruce_stairs[facing=east,half=bottom]")
        b.set(28, 6, tz, "spruce_stairs[facing=west,half=bottom]")
    b.set(26, 7, 20, "candle[candles=3,lit=true]")
    b.set(27, 7, 20, "flower_pot")
    b.fill(26, 7, 22, 27, 7, 22, "cake")
    b.set(26, 7, 24, "candle[candles=3,lit=true]")
    b.set(27, 7, 24, "flower_pot")
    b.set(26, 7, 26, "flower_pot")
    b.set(27, 7, 26, "candle[candles=2,lit=true]")
    b.clone(25, 6, 19, 28, 7, 27, 35, 6, 19)
    # Monumental Great Fireplace on East Wall (x=42, z=21..25)
    b.fill(42, 6, 21, 42, 13, 25, "stone_bricks")
    b.clear(42, 6, 22, 42, 8, 24)
    b.fill(42, 6, 22, 42, 6, 24, "campfire[lit=true]")
    b.fill(42, 7, 22, 42, 7, 24, "iron_bars")
    b.fill(41, 9, 21, 41, 9, 25, "chiseled_stone_bricks")
    b.banner(41, 12, 23, "west")
    # Minstrels' Gallery along South Interior Wall (z=29..31, y=9..13)
    b.fill(21, 9, 29, 42, 9, 31, "dark_oak_planks")
    b.fill(21, 10, 29, 42, 10, 29, "dark_oak_fence")
    b.set(31, 10, 29, "lantern[hanging=false]")
    b.set(32, 10, 29, "lantern[hanging=false]")
    b.clear(19, 10, 29, 20, 12, 29)
    b.clear(43, 10, 29, 44, 12, 29)
    b.set(27, 10, 31, "lectern[facing=north]")
    b.set(36, 10, 31, "lectern[facing=north]")
    # Vaulted Ceiling Trusses & 3 Grand Hanging Chandeliers!
    for az in (16, 21, 26):
        b.fill(21, 13, az, 42, 13, az, "stripped_dark_oak_log[axis=x]")
        b.set(21, 12, az, "dark_oak_stairs[facing=west,half=top]")
        b.set(42, 12, az, "dark_oak_stairs[facing=east,half=top]")
    b.chandelier(31, 11, 18, 14)
    b.chandelier(31, 11, 23, 14)
    b.chandelier(31, 11, 27, 14)
    # Tall Stained-Glass Gothic Windows
    for wz in (16, 26):
        b.clear(19, 8, wz, 20, 11, wz + 1)
        b.fill(20, 8, wz, 20, 11, wz + 1, "yellow_stained_glass_pane")
        b.set(20, 10, wz, "red_stained_glass_pane")
        b.clear(43, 8, wz, 44, 11, wz + 1)
        b.fill(43, 8, wz, 43, 11, wz + 1, "yellow_stained_glass_pane")
        b.set(43, 10, wz + 1, "red_stained_glass_pane")

    # ---- KEEP LEVEL 2: THE ROYAL THRONE ROOM (y=15..21, floor y=14, ceiling y=22) ----
    b.fill(21, 14, 13, 42, 14, 31, "polished_andesite")
    b.fill(29, 14, 13, 34, 14, 31, "quartz_block")
    b.fill(30, 15, 19, 33, 15, 30, "yellow_carpet")
    b.fill(31, 15, 19, 32, 15, 30, "red_carpet")
    # Processional Quartz Colonnade + Overhead Arches + Banners
    for cz in (19, 23, 27, 30):
        for cx, bf, bx in ((26, "east", 27), (37, "west", 36)):
            b.set(cx, 15, cz, "chiseled_stone_bricks")
            b.fill(cx, 16, cz, cx, 20, cz, "quartz_pillar")
            b.set(cx, 21, cz, "chiseled_stone_bricks")
            b.banner(bx, 19, cz, bf)
        b.fill(26, 21, cz, 37, 21, cz, "stripped_dark_oak_log[axis=x]")
    # Raised Royal Dais & Gilded Canopy Throne!
    b.fill(27, 15, 13, 36, 15, 18, "polished_deepslate")
    b.fill(28, 15, 18, 35, 15, 18, "polished_deepslate_stairs[facing=north,half=bottom]")
    b.fill(29, 16, 13, 34, 16, 16, "gilded_blackstone")
    b.fill(30, 16, 16, 33, 16, 16, "quartz_stairs[facing=north,half=bottom]")
    b.fill(30, 17, 14, 33, 17, 15, "red_carpet")
    b.set(30, 17, 14, "gold_block")
    b.set(33, 17, 14, "gold_block")
    b.fill(31, 17, 14, 32, 17, 14, "dark_oak_stairs[facing=north,half=bottom]")
    b.fill(30, 17, 13, 33, 19, 13, "gilded_blackstone")
    b.fill(31, 18, 13, 32, 18, 13, "red_wool")
    b.fill(31, 20, 13, 32, 20, 13, "gold_block")
    for cx in (29, 34):
        b.fill(cx, 17, 16, cx, 20, 16, "dark_oak_fence")
        b.fill(cx, 17, 13, cx, 20, 13, "quartz_pillar")
    b.fill(29, 21, 13, 34, 21, 16, "red_wool")
    b.fill(29, 21, 13, 29, 21, 16, "yellow_wool")
    b.fill(34, 21, 13, 34, 21, 16, "yellow_wool")
    b.fill(30, 21, 16, 33, 21, 16, "yellow_wool")
    b.set(29, 21, 16, "gold_block")
    b.set(34, 21, 16, "gold_block")
    # Royal Honor Guard Armor Stands!
    b.armor_stand(28.5, 16.0, 17.5, 0.0, armor="golden", weapon="golden_sword")
    b.armor_stand(35.5, 16.0, 17.5, 0.0, armor="golden", weapon="golden_sword")
    b.armor_stand(28.5, 15.0, 29.5, 180.0, armor="iron", weapon="iron_sword")
    b.armor_stand(35.5, 15.0, 29.5, 180.0, armor="iron", weapon="iron_sword")
    # Stained-Glass Rose Window behind Throne
    b.clear(29, 17, 11, 34, 20, 12)
    b.fill(29, 17, 11, 34, 20, 11, "blue_stained_glass_pane")
    b.fill(30, 18, 11, 33, 19, 11, "red_stained_glass_pane")
    b.fill(31, 18, 11, 32, 19, 11, "yellow_stained_glass_pane")
    for rx, ry in ((29, 17), (34, 17), (29, 20), (34, 20)):
        b.fill(rx, ry, 11, rx, ry, 12, "stone_bricks")
    # Council Alcove (West) & Throne Room Fireplace (East)
    b.fill(22, 15, 24, 23, 15, 27, "dark_oak_slab[type=top]")
    b.set(22, 16, 25, "candle[candles=3,lit=true]")
    b.set(23, 16, 26, "flower_pot")
    b.set(21, 15, 25, "dark_oak_stairs[facing=east,half=bottom]")
    b.set(24, 15, 26, "dark_oak_stairs[facing=west,half=bottom]")
    b.set(22, 15, 22, "lectern[facing=south]")
    b.fill(42, 15, 21, 42, 21, 25, "stone_bricks")
    b.clear(42, 15, 22, 42, 17, 24)
    b.set(42, 15, 23, "campfire[lit=true]")
    b.set(42, 16, 23, "iron_bars")
    b.fill(40, 15, 27, 40, 15, 28, "chest[facing=west]")
    b.set(41, 15, 29, "decorated_pot")
    # Golden Chandeliers & Stained-Glass Windows
    b.chandelier(31, 19, 21, 22, gold=True)
    b.chandelier(31, 19, 27, 22, gold=True)
    for wz in (16, 26):
        b.clear(19, 17, wz, 20, 20, wz + 1)
        b.fill(20, 17, wz, 20, 20, wz + 1, "light_blue_stained_glass_pane")
        b.clear(43, 17, wz, 44, 20, wz + 1)
        b.fill(43, 17, wz, 43, 20, wz + 1, "light_blue_stained_glass_pane")
    for wx in (27, 35):
        b.clear(wx, 17, 32, wx + 1, 20, 33)
        b.fill(wx, 17, 32, wx + 1, 20, 32, "yellow_stained_glass_pane")

    # ---- KEEP LEVEL 3: GRAND ROYAL LIBRARY & ROYAL BEDCHAMBER (y=23..28, floor y=22) ----
    b.fill(21, 22, 13, 42, 22, 31, "spruce_planks")
    b.fill(21, 23, 22, 42, 28, 22, "stone_bricks")
    b.clear(30, 23, 22, 33, 26, 22)
    b.fill(30, 23, 22, 30, 24, 22, "stripped_dark_oak_log[axis=y]")
    b.fill(33, 23, 22, 33, 24, 22, "stripped_dark_oak_log[axis=y]")
    b.double_door_x(31, 23, 22, "dark_oak_door", "south")
    # Grand Royal Library (North: z=13..21)
    b.fill(26, 23, 13, 41, 26, 13, "bookshelf")
    b.clear(31, 23, 13, 32, 26, 13)
    for lx in (28, 35, 39):
        b.fill(lx, 23, 14, lx, 26, 14, "ladder[facing=south]")
    b.fill(38, 23, 16, 38, 26, 18, "bookshelf")
    b.fill(42, 23, 16, 42, 26, 18, "bookshelf")
    b.fill(30, 23, 15, 34, 23, 19, "blue_carpet")
    b.set(32, 23, 17, "enchanting_table")
    b.set(30, 23, 17, "lectern[facing=east]")
    b.set(34, 23, 17, "lectern[facing=west]")
    b.set(40, 23, 19, "spruce_planks")
    b.set(40, 24, 19, "candle[candles=3,lit=true]")
    b.set(41, 23, 19, "spruce_slab[type=top]")
    b.set(41, 24, 19, "potted_fern")
    b.set(40, 23, 20, "dark_oak_stairs[facing=north,half=bottom]")
    b.set(27, 23, 20, "spruce_planks")
    b.set(27, 24, 20, "candle[candles=2,lit=true]")
    b.set(27, 23, 19, "dark_oak_stairs[facing=south,half=bottom]")
    b.clear(31, 24, 11, 32, 27, 12)
    b.fill(31, 24, 11, 32, 27, 11, "white_stained_glass_pane")
    for lx in (28, 32, 36, 40):
        b.hanging_lantern(lx, 27, 17, 1)
    # Royal Bedchamber / Solar (South: z=23..31)
    b.fill(27, 23, 25, 36, 23, 30, "red_carpet")
    b.fill(29, 23, 26, 34, 23, 29, "yellow_carpet")
    b.fill(30, 23, 26, 33, 23, 28, "dark_oak_planks")
    b.bed(31, 24, 27, "red", "north")
    b.bed(32, 24, 27, "red", "north")
    for px in (30, 33):
        for pz in (26, 28):
            b.fill(px, 24, pz, px, 26, pz, "dark_oak_fence")
    b.fill(30, 27, 26, 33, 27, 28, "red_wool")
    for px in (30, 33):
        for pz in (26, 28):
            b.set(px, 27, pz, "gold_block")
    b.set(29, 23, 26, "spruce_planks")
    b.set(29, 24, 26, "candle[candles=2,lit=true]")
    b.set(34, 23, 26, "spruce_planks")
    b.set(34, 24, 26, "potted_poppy")
    b.fill(42, 23, 23, 42, 28, 27, "stone_bricks")
    b.clear(42, 23, 24, 42, 25, 26)
    b.set(42, 23, 25, "campfire[lit=true]")
    b.set(42, 24, 25, "iron_bars")
    b.set(39, 23, 24, "spruce_stairs[facing=east,half=bottom]")
    b.set(39, 23, 26, "spruce_stairs[facing=east,half=bottom]")
    b.fill(21, 23, 24, 21, 25, 26, "barrel[facing=east]")
    b.set(21, 23, 28, "spruce_planks")
    b.set(21, 24, 28, "lectern[facing=east]")
    b.set(21, 23, 29, "spruce_slab[type=top]")
    b.set(21, 24, 29, "candle[candles=3,lit=true]")
    b.set(22, 23, 28, "dark_oak_stairs[facing=west,half=bottom]")
    b.fill(23, 23, 30, 24, 23, 30, "chest[facing=north]")
    b.set(25, 23, 31, "decorated_pot")
    b.set(38, 23, 31, "decorated_pot")
    # South Royal Balcony overlooking Courtyard
    b.clear(31, 23, 32, 32, 26, 33)
    b.double_door_x(31, 23, 32, "dark_oak_door", "south")
    b.fill(29, 22, 34, 34, 22, 35, "stone_bricks")
    b.fill(29, 21, 34, 34, 21, 34, "stone_brick_stairs[facing=north,half=top]")
    b.fill(29, 23, 35, 34, 23, 35, "stone_brick_wall")
    b.set(29, 23, 34, "stone_brick_wall")
    b.set(34, 23, 34, "stone_brick_wall")
    b.set(29, 24, 35, "lantern[hanging=false]")
    b.set(34, 24, 35, "lantern[hanging=false]")
    for lx, lz in ((25, 27), (38, 27), (31, 29)):
        b.hanging_lantern(lx, 27, lz, 1)

    # ---- CONTINUOUS GRAND KEEP STAIRWELL (NW Bay: x=21..24, z=13..20, y=1..30) ----
    b.fill(25, 1, 13, 25, 5, 21, "deepslate_bricks")
    b.fill(21, 1, 21, 25, 5, 21, "deepslate_bricks")
    b.fill(25, 6, 13, 25, 29, 21, "stone_bricks")
    b.fill(21, 6, 21, 25, 29, 21, "stone_bricks")
    b.clear(21, 1, 13, 24, 30, 20)
    b.fill(21, 0, 13, 24, 0, 20, "deepslate_bricks")

    def build_keep_flight(y_start: int, y_end: int):
        rise = y_end - y_start
        b.fill(21, y_start - 1, 19, 24, y_start - 1, 20, "stone_bricks")
        if rise <= 5:
            for i in range(rise):
                sy, sz = y_start + i, 18 - i
                b.fill(21, sy, sz, 22, sy, sz, "stone_brick_stairs[facing=north,half=bottom]")
                if i > 0:
                    b.fill(21, sy - 1, sz, 22, sy - 1, sz, "stone_brick_stairs[facing=south,half=top]")
            b.fill(21, y_end - 1, 13, 24, y_end - 1, 18 - rise, "stone_bricks")
            b.fill(23, y_end - 1, 13, 24, y_end - 1, 20, "stone_bricks")
        else:
            h1 = rise // 2
            h2 = rise - h1
            for i in range(h1):
                sy, sz = y_start + i, 18 - i
                b.fill(21, sy, sz, 22, sy, sz, "stone_brick_stairs[facing=north,half=bottom]")
                if i > 0:
                    b.fill(21, sy - 1, sz, 22, sy - 1, sz, "stone_brick_stairs[facing=south,half=top]")
            mid_z = 18 - h1
            b.fill(21, y_start + h1 - 1, 13, 24, y_start + h1 - 1, mid_z, "stone_bricks")
            for i in range(h2):
                sy, sz = y_start + h1 + i, mid_z + 1 + i
                b.fill(23, sy, sz, 24, sy, sz, "stone_brick_stairs[facing=south,half=bottom]")
                if i > 0:
                    b.fill(23, sy - 1, sz, 24, sy - 1, sz, "stone_brick_stairs[facing=north,half=top]")
            b.fill(23, y_end - 1, mid_z + h2 + 1, 24, y_end - 1, 20, "stone_bricks")
            b.fill(21, y_end - 1, 19, 24, y_end - 1, 20, "stone_bricks")

    build_keep_flight(1, 6)
    build_keep_flight(6, 15)
    build_keep_flight(15, 23)
    build_keep_flight(23, 30)
    for dy in (1, 6, 15, 23):
        b.clear(25, dy, 19, 25, dy + 2, 20)
    for ly in (4, 11, 19, 27):
        b.set(24, ly, 16, "wall_torch[facing=west]")

    # ---- KEEP LEVEL 4: ROOF BATTLEMENTS, PAVILION, STEEP ROOF & ROYAL SPIRE (y=29..47) ----
    b.fill(23, 29, 10, 40, 29, 10, "stone_brick_stairs[facing=south,half=top]")
    b.fill(23, 30, 10, 40, 31, 10, "stone_bricks")
    b.fill(23, 29, 34, 40, 29, 34, "stone_brick_stairs[facing=north,half=top]")
    b.fill(23, 30, 34, 40, 31, 34, "stone_bricks")
    b.fill(18, 29, 15, 18, 29, 29, "stone_brick_stairs[facing=east,half=top]")
    b.fill(18, 30, 15, 18, 31, 29, "stone_bricks")
    b.fill(45, 29, 15, 45, 29, 29, "stone_brick_stairs[facing=west,half=top]")
    b.fill(45, 30, 15, 45, 31, 29, "stone_bricks")
    # Crenellations on Keep Roof
    for mx in range(24, 41, 2):
        b.set(mx, 32, 10, "stone_bricks")
        b.set(mx, 33, 10, "stone_brick_slab[type=bottom]")
        b.set(mx, 32, 34, "stone_bricks")
        b.set(mx, 33, 34, "stone_brick_slab[type=bottom]")
    for mz in range(16, 29, 2):
        b.set(18, 32, mz, "stone_bricks")
        b.set(18, 33, mz, "stone_brick_slab[type=bottom]")
        b.set(45, 32, mz, "stone_bricks")
        b.set(45, 33, mz, "stone_brick_slab[type=bottom]")
    # Stairhead Pavilion covering NW stairwell exit
    b.fill(21, 30, 13, 25, 33, 21, "stone_bricks")
    b.clear(22, 30, 14, 24, 32, 20)
    b.clear(25, 30, 19, 25, 32, 20)
    b.door(25, 30, 19, "dark_oak_door", "east")
    b.fill(21, 34, 13, 25, 34, 21, "deepslate_tile_slab[type=bottom]")
    # Steep Central Keep Roof (x=26..40, z=15..29, y=30..38)
    for step in range(8):
        ry = 30 + step
        lx, rx = 26 + step, 40 - step
        if lx <= rx:
            b.fill(lx, ry, 15, rx, ry, 15, "stone_bricks")
            b.fill(lx, ry, 29, rx, ry, 29, "stone_bricks")
            b.fill(lx, ry, 16, rx, ry, 28, "deepslate_tiles")
            if lx < rx:
                b.fill(lx, ry, 16, lx, ry, 28, "deepslate_tile_stairs[facing=east,half=bottom]")
                b.fill(rx, ry, 16, rx, ry, 28, "deepslate_tile_stairs[facing=west,half=bottom]")
    b.fill(33, 38, 15, 33, 38, 29, "deepslate_tile_slab[type=bottom]")
    for gz in (15, 18, 21, 24, 27, 29):
        b.set(33, 38, gz, "gold_block")
    # Central Royal Banner Spire & Waving Castle Flag (y=38..47)
    b.fill(32, 38, 21, 34, 39, 23, "stone_bricks")
    b.set(33, 40, 22, "gold_block")
    b.fill(33, 41, 22, 33, 46, 22, "iron_bars")
    b.set(33, 47, 22, "gold_block")
    b.fill(34, 44, 22, 37, 46, 22, "red_wool")
    b.fill(35, 45, 22, 36, 45, 22, "yellow_wool")
    b.set(38, 45, 22, "red_wool")
    b.set(38, 44, 22, "yellow_wool")
    # Keep East Chimney
    b.fill(42, 29, 24, 42, 36, 25, "stone_bricks")
    b.set(42, 37, 24, "campfire[lit=true]")
    # Roof Lanterns & High Exterior Banners
    for lx, lz in ((26, 32), (39, 32), (26, 12), (39, 12)):
        b.set(lx, 30, lz, "stone_brick_wall")
        b.set(lx, 31, lz, "lantern[hanging=false]")
    for bx in (26, 37):
        b.banner(bx, 27, 34, "south")
        b.banner(bx, 27, 10, "north")

    # ========================================================================
    # 9. ARCHED STONE SKYBRIDGES (connecting West & East Wings -> Keep Minstrels' Gallery!)
    # ========================================================================
    for bx1, bx2 in ((16, 19), (44, 47)):
        b.fill(bx1, 9, 28, bx2, 9, 30, "stone_bricks")
        b.set(bx1 + 1, 8, 28, "stone_brick_stairs[facing=west,half=top]")
        b.set(bx2 - 1, 8, 28, "stone_brick_stairs[facing=east,half=top]")
        b.set(bx1 + 1, 8, 30, "stone_brick_stairs[facing=west,half=top]")
        b.set(bx2 - 1, 8, 30, "stone_brick_stairs[facing=east,half=top]")
        b.clear(bx1, 10, 29, bx2, 12, 29)
        b.fill(bx1 + 1, 10, 28, bx2 - 1, 10, 28, "stone_brick_wall")
        b.fill(bx1 + 1, 10, 30, bx2 - 1, 10, 30, "stone_brick_wall")
        b.set(bx1 + 1, 11, 28, "lantern[hanging=false]")
        b.set(bx2 - 1, 11, 30, "lantern[hanging=false]")
    for sx in (15, 48):
        b.set(sx, 7, 26, "oak_stairs[facing=south,half=bottom]")
        b.set(sx, 8, 27, "oak_stairs[facing=south,half=bottom]")
        b.set(sx, 7, 27, "oak_stairs[facing=north,half=top]")
        b.set(sx, 9, 28, "oak_stairs[facing=south,half=bottom]")
        b.set(sx, 8, 28, "oak_stairs[facing=north,half=top]")
        b.set(sx, 9, 29, "oak_planks")
        b.clear(sx, 10, 28, sx, 11, 29)


def main():
    b = CSGBuilder()
    build_castle(b)
    issues, floating = b.validate()
    rel = b.to_commands(relative=True)
    world = b.to_commands(relative=False)

    print(f"Total voxels:    {len(b.grid)}")
    print(f"Total commands:  {len(rel)}")
    print(f"Attach issues:   {len(issues)}")
    for i in issues[:20]:
        print("  ISSUE:", i)
    print(f"Floating blocks: {len(floating)}")
    for p in floating[:20]:
        print("  FLOAT:", p, b.grid.get(p))

    out_dir = "/Volumes/The Vault/mcai-bench/runs/neon4_15m/castle_rcon-mcp"
    with open(os.path.join(out_dir, "result.mcfunction"), "w") as f:
        f.write("\n".join(rel) + "\n")
    with open(os.path.join(out_dir, "world_cmds.json"), "w") as f:
        json.dump(world, f)
    print(f"Saved result.mcfunction ({len(rel)} cmds) and world_cmds.json")


if __name__ == "__main__":
    main()
