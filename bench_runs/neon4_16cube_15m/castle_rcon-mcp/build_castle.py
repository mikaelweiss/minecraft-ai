#!/usr/bin/env python3
"""Procedural Minecraft Java 26.4 Castle Generator (64x64 footprint, local 0..63).

Records compact CSG commands (fill / setblock / summon) while maintaining a full
3D voxel mirror for exhaustive automated validation.

Outputs:
  - result.mcfunction (relative ~x ~y ~z commands)
  - batches.json (absolute world-coordinate command batches for MCP run_batch)
"""

import json
import os

ORIGIN_X, ORIGIN_Y, ORIGIN_Z = 48, -60, 16
MIN_X, MAX_X = 0, 63
MIN_Z, MAX_Z = 0, 63
MIN_Y, MAX_Y = -2, 46

OPP = {"north": "south", "south": "north", "east": "west", "west": "east"}
DIR_VEC = {"north": (0, 0, -1), "south": (0, 0, 1), "east": (1, 0, 0), "west": (-1, 0, 0)}

ROYAL_BANNER_NBT = '{patterns:[{pattern:"minecraft:cross",color:"yellow"},{pattern:"minecraft:border",color:"black"}]}'
BLUE_BANNER_NBT = '{patterns:[{pattern:"minecraft:chevron",color:"yellow"},{pattern:"minecraft:border",color:"light_gray"}]}'
GOLD_BANNER_NBT = '{patterns:[{pattern:"minecraft:rhombus",color:"red"},{pattern:"minecraft:border",color:"black"}]}'


def base_id(block: str) -> str:
    return block.split("{", 1)[0].split("[", 1)[0]


def is_solid_support(block: str) -> bool:
    b = base_id(block)
    if b in (
        "minecraft:air", "minecraft:water", "minecraft:cobweb", "minecraft:iron_bars",
        "minecraft:ladder", "minecraft:wall_torch", "minecraft:torch", "minecraft:lantern",
        "minecraft:soul_lantern", "minecraft:tripwire_hook", "minecraft:lever",
        "minecraft:stone_button", "minecraft:oak_button", "minecraft:cake",
        "minecraft:brewing_stand", "minecraft:skeleton_skull", "minecraft:bell",
        "minecraft:campfire", "minecraft:lightning_rod",
    ):
        return False
    if (
        b.endswith("_carpet") or b.endswith("_door") or b.endswith("_bed")
        or b.endswith("_banner") or b.endswith("_wall_banner")
        or b.endswith("_candle") or b.startswith("minecraft:potted_")
        or b.endswith("_pane")
    ):
        return False
    return True


class CastleBuilder:
    def __init__(self):
        self.grid = {}
        self.ops = []          # CSG structural ops
        self.detail_ops = []   # Phase 2 attachable/fragile ops (doors, beds, banners, lanterns, torches)
        self.entities = []
        self.stairs_check = []
        self.door_checks = []

    def in_bounds(self, x: int, y: int, z: int) -> bool:
        return MIN_X <= x <= MAX_X and MIN_Y <= y <= MAX_Y and MIN_Z <= z <= MAX_Z

    def _update_grid(self, x1, y1, z1, x2, y2, z2, block: str):
        for x in range(x1, x2 + 1):
            for y in range(y1, y2 + 1):
                for z in range(z1, z2 + 1):
                    assert self.in_bounds(x, y, z), f"OOB: {(x, y, z)} -> {block}"
                    self.grid[(x, y, z)] = block

    def set(self, x: int, y: int, z: int, block: str, detail: bool = False):
        assert self.in_bounds(x, y, z), f"OOB: {(x, y, z)} -> {block}"
        self.grid[(x, y, z)] = block
        self.ops.append(("setblock", x, y, z, block))

    def get(self, x: int, y: int, z: int) -> str:
        if (x, y, z) in self.grid:
            return self.grid[(x, y, z)]
        if y == -1:
            return "minecraft:grass_block"
        if y < -1:
            return "minecraft:dirt"
        return "minecraft:air"

    def fill(self, x1: int, y1: int, z1: int, x2: int, y2: int, z2: int, block: str, detail: bool = False):
        xa, xb = min(x1, x2), max(x1, x2)
        ya, yb = min(y1, y2), max(y1, y2)
        za, zb = min(z1, z2), max(z1, z2)
        self._update_grid(xa, ya, za, xb, yb, zb, block)
        if xa == xb and ya == yb and za == zb:
            self.ops.append(("setblock", xa, ya, za, block))
            return
        area = (xb - xa + 1) * (zb - za + 1)
        max_h = max(1, 24000 // area)
        y = ya
        while y <= yb:
            y_end = min(yb, y + max_h - 1)
            self.ops.append(("fill", xa, y, za, xb, y_end, zb, block))
            y = y_end + 1

    def clear(self, x1: int, y1: int, z1: int, x2: int, y2: int, z2: int):
        self.fill(x1, y1, z1, x2, y2, z2, "minecraft:air")

    # ---- Architectural Detail Helpers ----
    def door_single(self, x: int, y: int, z: int, facing: str, hinge: str = "left",
                    material: str = "dark_oak_door", open_state: str = "false"):
        self.set(x, y, z, f"minecraft:{material}[facing={facing},half=lower,hinge={hinge},open={open_state}]", detail=True)
        self.set(x, y + 1, z, f"minecraft:{material}[facing={facing},half=upper,hinge={hinge},open={open_state}]", detail=True)
        self.door_checks.append((x, y, z, facing, hinge))

    def door_double(self, x1: int, y: int, z1: int, x2: int, z2: int, facing: str,
                    material: str = "dark_oak_door", open_state: str = "false"):
        if facing == "north":
            lx, rx = min(x1, x2), max(x1, x2)
            assert z1 == z2 and rx == lx + 1
            self.door_single(lx, y, z1, "north", "left", material, open_state)
            self.door_single(rx, y, z1, "north", "right", material, open_state)
        elif facing == "south":
            wx, ex = min(x1, x2), max(x1, x2)
            assert z1 == z2 and ex == wx + 1
            self.door_single(wx, y, z1, "south", "right", material, open_state)
            self.door_single(ex, y, z1, "south", "left", material, open_state)
        elif facing == "east":
            nz, sz = min(z1, z2), max(z1, z2)
            assert x1 == x2 and sz == nz + 1
            self.door_single(x1, y, nz, "east", "left", material, open_state)
            self.door_single(x1, y, sz, "east", "right", material, open_state)
        elif facing == "west":
            nz, sz = min(z1, z2), max(z1, z2)
            assert x1 == x2 and sz == nz + 1
            self.door_single(x1, y, nz, "west", "right", material, open_state)
            self.door_single(x1, y, sz, "west", "left", material, open_state)

    def bed(self, fx: int, y: int, fz: int, head_dir: str, color: str = "red"):
        dx, _, dz = DIR_VEC[head_dir]
        self.set(fx, y, fz, f"minecraft:{color}_bed[facing={head_dir},part=foot]", detail=True)
        self.set(fx + dx, y, fz + dz, f"minecraft:{color}_bed[facing={head_dir},part=head]", detail=True)

    def chair(self, x: int, y: int, z: int, look_dir: str, material: str = "spruce_stairs"):
        self.set(x, y, z, f"minecraft:{material}[facing={OPP[look_dir]},half=bottom]")

    def wall_torch(self, x: int, y: int, z: int, facing: str):
        self.set(x, y, z, f"minecraft:wall_torch[facing={facing}]", detail=True)

    def wall_banner(self, x: int, y: int, z: int, facing: str, color: str = "red", nbt: str = ROYAL_BANNER_NBT):
        self.set(x, y, z, f"minecraft:{color}_wall_banner[facing={facing}]{nbt}", detail=True)

    def hanging_lantern(self, x: int, y: int, z: int, chain_top_y: int = None, soul: bool = False):
        if chain_top_y is not None and chain_top_y >= y + 1:
            self.fill(x, y + 1, z, x, chain_top_y, z, "minecraft:iron_chain[axis=y]")
        lan = "minecraft:soul_lantern[hanging=true]" if soul else "minecraft:lantern[hanging=true]"
        self.set(x, y, z, lan, detail=True)

    def standing_lantern(self, x: int, y: int, z: int, soul: bool = False):
        lan = "minecraft:soul_lantern[hanging=false]" if soul else "minecraft:lantern[hanging=false]"
        self.set(x, y, z, lan, detail=True)

    def armor_stand(self, x: int, y: int, z: int, yaw: float, tier: str = "iron", weapon: str = "iron_sword"):
        eq = {
            "head": f"minecraft:{tier}_helmet",
            "chest": f"minecraft:{tier}_chestplate",
            "legs": f"minecraft:{tier}_leggings",
            "feet": f"minecraft:{tier}_boots",
            "mainhand": f"minecraft:{weapon}",
        }
        eq_nbt = ",".join(f'{k}:{{id:"{v}",count:1}}' for k, v in eq.items())
        nbt = f'{{NoBasePlate:0b,ShowArms:1b,Invulnerable:1b,Rotation:[{yaw}f,0f],equipment:{{{eq_nbt}}}}}'
        self.entities.append((x + 0.5, float(y), z + 0.5, "minecraft:armor_stand", nbt))

    def build_staircase(self, x0: int, y0: int, z0: int, climb_dir: str, steps: int, width: int,
                        material: str = "stone_brick_stairs", support_block: str = "minecraft:stone_bricks",
                        clear_headroom: int = 4, desc: str = "stair"):
        dx, _, dz = DIR_VEC[climb_dir]
        px, pz = (0, 1) if dx != 0 else (1, 0)
        for i in range(steps):
            sx, sy, sz = x0 + dx * i, y0 + i, z0 + dz * i
            ex, ez = sx + px * (width - 1), sz + pz * (width - 1)
            if sy - 1 >= 0:
                self.fill(sx, sy - 1, sz, ex, sy - 1, ez, support_block)
            self.fill(sx, sy, sz, ex, sy, ez, f"minecraft:{material}[facing={climb_dir},half=bottom]")
            self.clear(sx, sy + 1, sz, ex, sy + clear_headroom, ez)
            for w in range(width):
                self.stairs_check.append((sx + px * w, sy, sz + pz * w, desc))

    # =========================================================================
    # SECTION 1: GROUND, MOAT, EMBANKMENT & SOUTH APPROACH BRIDGE
    # =========================================================================
    def build_terrain_and_moat(self):
        self.clear(0, 0, 0, 63, MAX_Y, 63)
        # Moat bed (y=-2) & water (y=-1) around perimeter x=1..62, z=1..62
        self.fill(1, -2, 1, 62, -2, 62, "minecraft:cobblestone")
        self.fill(1, -1, 1, 62, -1, 62, "minecraft:water[level=0]")
        # Inner bailey foundation island (x=5..58, z=5..58)
        self.fill(5, -2, 5, 58, -1, 58, "minecraft:tuff_bricks")
        self.fill(5, 0, 5, 58, 0, 58, "minecraft:mossy_stone_bricks")
        self.fill(6, 0, 6, 57, 0, 57, "minecraft:cobblestone")
        # Decorative weathered cobble/andesite patches in courtyard
        for px, pz in ((15, 45), (21, 38), (38, 39), (44, 48), (22, 16), (40, 16), (31, 47)):
            self.fill(px, 0, pz, px + 2, 0, pz + 2, "minecraft:andesite")

        # South Approach Bridge across moat (x=28..35, z=59..63)
        self.fill(29, 0, 59, 34, 0, 63, "minecraft:stone_bricks")
        self.fill(30, 0, 59, 33, 0, 63, "minecraft:polished_andesite")
        self.fill(29, -1, 63, 34, -1, 63, "minecraft:stone_bricks")
        for bx in (28, 35):
            self.fill(bx, -2, 59, bx, 0, 63, "minecraft:tuff_bricks")
            self.fill(bx, 1, 59, bx, 1, 63, "minecraft:stone_brick_wall")
            for bz in (59, 61, 63):
                self.set(bx, 1, bz, "minecraft:stone_bricks")
                self.set(bx, 2, bz, "minecraft:stone_brick_wall")
            self.standing_lantern(bx, 3, 63)

    # =========================================================================
    # SECTION 2: CURTAIN WALLS & CONTINUOUS WALL-WALK
    # =========================================================================
    def build_curtain_walls(self):
        def wall_seg(x1, z1, x2, z2, outer_side):
            self.fill(x1, 0, z1, x2, 12, z2, "minecraft:stone_bricks")
            self.fill(x1, 0, z1, x2, 1, z2, "minecraft:tuff_bricks")
            self.fill(x1, 2, z1, x2, 2, z2, "minecraft:mossy_stone_bricks")
            self.fill(x1, 12, z1, x2, 12, z2, "minecraft:tuff_bricks")
            if outer_side in ("west", "east"):
                ox = x1 if outer_side == "west" else x2
                ix = x2 if outer_side == "west" else x1
                wx1, wx2 = min(ox, ix) + 1, max(ox, ix) - 1
                self.fill(wx1, 12, z1, wx2, 12, z2, "minecraft:polished_andesite")
                self.fill(ox, 13, z1, ox, 13, z2, "minecraft:stone_bricks")
                self.fill(ox, 14, z1, ox, 14, z2, "minecraft:stone_brick_slab[type=bottom]")
                self.fill(ix, 13, z1, ix, 13, z2, "minecraft:stone_brick_wall")
                bx = ox - 1 if outer_side == "west" else ox + 1
                in_face = "east" if outer_side == "west" else "west"
                for z in range(z1, z2 + 1, 2):
                    self.set(ox, 14, z, "minecraft:stone_bricks")
                for z in range(z1 + 3, z2 - 1, 8):
                    self.fill(bx, -2, z, bx, 10, z, "minecraft:tuff_bricks")
                    self.set(bx, 11, z, f"minecraft:stone_brick_stairs[facing={OPP[outer_side]},half=bottom]")
                for z in range(z1 + 7, z2 - 2, 8):
                    self.fill(ox, 8, z, ox, 10, z, "minecraft:tuff_brick_wall")
                    self.wall_torch(wx1 if outer_side == "west" else wx2, 14, z - 1 if (z - 1) % 2 == 0 else z - 2, in_face)
                for z in range(z1 + 7, z2 - 2, 16):
                    self.wall_banner(bx, 12, z, outer_side, "red", ROYAL_BANNER_NBT)
            else:
                oz = z1 if outer_side == "north" else z2
                iz = z2 if outer_side == "north" else z1
                wz1, wz2 = min(oz, iz) + 1, max(oz, iz) - 1
                self.fill(x1, 12, wz1, x2, 12, wz2, "minecraft:polished_andesite")
                self.fill(x1, 13, oz, x2, 13, oz, "minecraft:stone_bricks")
                self.fill(x1, 14, oz, x2, 14, oz, "minecraft:stone_brick_slab[type=bottom]")
                self.fill(x1, 13, iz, x2, 13, iz, "minecraft:stone_brick_wall")
                bz = oz - 1 if outer_side == "north" else oz + 1
                in_face = "south" if outer_side == "north" else "north"
                for x in range(x1, x2 + 1, 2):
                    self.set(x, 14, oz, "minecraft:stone_bricks")
                for x in range(x1 + 3, x2 - 1, 8):
                    self.fill(x, -2, bz, x, 10, bz, "minecraft:tuff_bricks")
                    self.set(x, 11, bz, f"minecraft:stone_brick_stairs[facing={OPP[outer_side]},half=bottom]")
                for x in range(x1 + 7, x2 - 2, 8):
                    self.fill(x, 8, oz, x, 10, oz, "minecraft:tuff_brick_wall")
                    self.wall_torch(x - 1 if (x - 1) % 2 == 0 else x - 2, 14, wz1 if outer_side == "north" else wz2, in_face)
                for x in range(x1 + 7, x2 - 2, 16):
                    self.wall_banner(x, 12, bz, outer_side, "red", ROYAL_BANNER_NBT)

        wall_seg(5, 12, 8, 51, "west")
        wall_seg(55, 12, 58, 51, "east")
        wall_seg(12, 5, 51, 8, "north")
        wall_seg(12, 55, 24, 58, "south")
        wall_seg(39, 55, 51, 58, "south")

        # North Watch Barbican Turret (x=29..34, z=4..8, y=-2..21)
        self.fill(29, -2, 4, 34, 18, 8, "minecraft:stone_bricks")
        self.fill(29, 0, 4, 34, 1, 8, "minecraft:tuff_bricks")
        self.fill(29, 18, 4, 34, 18, 8, "minecraft:tuff_bricks")
        self.clear(30, 13, 5, 33, 17, 7)
        self.fill(30, 12, 5, 33, 12, 7, "minecraft:spruce_planks")
        self.clear(29, 13, 6, 34, 15, 7)
        self.fill(31, 14, 4, 32, 15, 4, "minecraft:tuff_brick_wall")
        # Battlements on North Barbican
        self.fill(29, 19, 4, 34, 19, 8, "minecraft:stone_bricks")
        self.clear(30, 19, 5, 33, 19, 7)
        for x, z in ((29, 4), (31, 4), (33, 4), (29, 6), (34, 6), (29, 8), (31, 8), (33, 8)):
            self.set(x, 20, z, "minecraft:stone_bricks")
            self.set(x, 21, z, "minecraft:stone_brick_slab[type=bottom]")
        self.hanging_lantern(31, 16, 6, 17)
        self.wall_banner(31, 16, 3, "north", "red", ROYAL_BANNER_NBT)
        self.wall_banner(32, 16, 3, "north", "red", ROYAL_BANNER_NBT)

    # =========================================================================
    # SECTION 3: FOUR OCTAGONAL-ROUND CORNER TOWERS WITH CONICAL SPIRES
    # =========================================================================
    def build_corner_towers(self):
        towers = [
            (8, 8, "south", "east"),
            (55, 8, "south", "west"),
            (8, 55, "north", "east"),
            (55, 55, "north", "west"),
        ]
        for cx, cz, wall_z_dir, wall_x_dir in towers:
            # Build 11x11 octagonal prism cleanly with 3 overlapping rectangular fills!
            # Box A: dx in -5..5, dz in -2..2
            # Box B: dx in -2..2, dz in -5..5
            # Box C: dx in -4..4, dz in -3..3 & dx in -3..3, dz in -4..4
            for (rx, rz) in ((5, 2), (2, 5), (4, 3), (3, 4)):
                self.fill(cx - rx, -2, cz - rz, cx + rx, 22, cz + rz, "minecraft:stone_bricks")
                self.fill(cx - rx, -2, cz - rz, cx + rx, 1, cz + rz, "minecraft:tuff_bricks")
                self.fill(cx - rx, 2, cz - rz, cx + rx, 2, cz + rz, "minecraft:mossy_stone_bricks")
                for yb in (6, 12, 18, 21):
                    self.fill(cx - rx, yb, cz - rz, cx + rx, yb, cz + rz, "minecraft:tuff_bricks")
                self.fill(cx - rx, 22, cz - rz, cx + rx, 22, cz + rz, "minecraft:polished_andesite")
                self.fill(cx - rx, 23, cz - rz, cx + rx, 23, cz + rz, "minecraft:stone_bricks")
            # Clear interior cylinder (radius 4 -> 3 overlapping inner boxes) & place floors at y=6,12,18,22
            for (rx, rz) in ((4, 1), (1, 4), (3, 2), (2, 3)):
                self.clear(cx - rx, 1, cz - rz, cx + rx, 23, cz + rz)
                for fy in (6, 12, 18, 22):
                    self.fill(cx - rx, fy, cz - rz, cx + rx, fy, cz + rz, "minecraft:spruce_planks")
            # Crenellations around octagonal rim at y=24..25
            merlons = [
                (-5, -2), (-5, 0), (-5, 2), (5, -2), (5, 0), (5, 2),
                (-2, -5), (0, -5), (2, -5), (-2, 5), (0, 5), (2, 5),
                (-4, -3), (-3, -4), (4, -3), (3, -4), (-4, 3), (-3, 4), (4, 3), (3, 4),
            ]
            for mdx, mdz in merlons:
                self.set(cx + mdx, 24, cz + mdz, "minecraft:stone_bricks")

            # Conical Deepslate Tile Spire (y=25..33) + Copper Finial (y=34..36)
            for (sy, rx, rz, blk) in (
                (25, 4, 2, "minecraft:deepslate_tiles"), (25, 2, 4, "minecraft:deepslate_tiles"), (25, 3, 3, "minecraft:deepslate_tiles"),
                (26, 3, 2, "minecraft:polished_deepslate"), (26, 2, 3, "minecraft:polished_deepslate"),
                (27, 3, 1, "minecraft:deepslate_tiles"), (27, 1, 3, "minecraft:deepslate_tiles"), (27, 2, 2, "minecraft:deepslate_tiles"),
                (28, 2, 2, "minecraft:deepslate_tiles"),
                (29, 2, 1, "minecraft:polished_deepslate"), (29, 1, 2, "minecraft:polished_deepslate"),
                (30, 1, 1, "minecraft:deepslate_tiles"),
                (31, 1, 1, "minecraft:deepslate_tiles"),
                (32, 0, 0, "minecraft:deepslate_tiles"),
                (33, 0, 0, "minecraft:deepslate_tile_wall"),
            ):
                self.fill(cx - rx, sy, cz - rz, cx + rx, sy, cz + rz, blk)
            self.set(cx, 34, cz, "minecraft:waxed_oxidized_copper")
            self.set(cx, 35, cz, "minecraft:iron_bars")
            self.set(cx, 36, cz, "minecraft:lightning_rod[facing=up]")

            # Arrow slits & Exterior Royal Banners
            out_z = -5 if wall_z_dir == "south" else 5
            out_x = -5 if wall_x_dir == "east" else 5
            self.fill(cx, 8, cz + out_z, cx, 9, cz + out_z, "minecraft:tuff_brick_wall")
            self.fill(cx, 15, cz + out_z, cx, 16, cz + out_z, "minecraft:tuff_brick_wall")
            self.fill(cx + out_x, 8, cz, cx + out_x, 9, cz, "minecraft:tuff_brick_wall")
            self.fill(cx + out_x, 15, cz, cx + out_x, 16, cz, "minecraft:tuff_brick_wall")
            self.wall_banner(cx, 20, cz + (out_z - 1 if out_z < 0 else out_z + 1),
                             "north" if out_z < 0 else "south", "red", ROYAL_BANNER_NBT)
            self.wall_banner(cx + (out_x - 1 if out_x < 0 else out_x + 1), 20, cz,
                             "west" if out_x < 0 else "east", "red", ROYAL_BANNER_NBT)

            # Wall-Walk arched openings into tower at y=13..15
            wx_walk = cx - 1 if cx < 30 else cx + 1
            wz_walk = cz - 1 if cz < 30 else cz + 1
            self.clear(min(cx, wx_walk), 13, cz + (4 if wall_z_dir == "south" else -5),
                       max(cx, wx_walk), 15, cz + (5 if wall_z_dir == "south" else -4))
            self.clear(cx + (4 if wall_x_dir == "east" else -5), 13, min(cz, wz_walk),
                       cx + (5 if wall_x_dir == "east" else -4), 15, max(cz, wz_walk))

            # Courtyard ground-floor door into tower (y=1..2)
            in_z_step = 1 if wall_z_dir == "south" else -1
            in_x_step = 1 if wall_x_dir == "east" else -1
            dx_door = cx + in_x_step * 2
            dz_door = cz + in_z_step * 5
            self.clear(dx_door, 1, dz_door - in_z_step, dx_door, 2, dz_door)
            self.door_single(dx_door, 1, dz_door, OPP[wall_z_dir], "left", "spruce_door")

            # Central pillar + full-height ladder shaft (y=1..22)
            self.fill(cx, 1, cz, cx, 22, cz, "minecraft:stone_bricks")
            lx = cx + in_x_step
            self.fill(lx, 1, cz, lx, 22, cz, f"minecraft:ladder[facing={wall_x_dir}]", detail=True)
            self.set(lx, 23, cz, "minecraft:air")
            # Interior tower furnishings & hanging lanterns
            self.fill(cx - in_x_step * 2, 1, cz - in_z_step * 2, cx - in_x_step * 2, 2, cz - in_z_step * 2, "minecraft:barrel[facing=up]")
            self.set(cx - in_x_step * 2, 7, cz - in_z_step * 2, f"minecraft:chest[facing={wall_x_dir}]")
            self.set(cx - in_x_step * 2, 19, cz - in_z_step * 2, f"minecraft:lectern[facing={wall_x_dir},has_book=true]")
            for ly, top_y in ((4, 5), (10, 11), (16, 17), (21, 21)):
                self.hanging_lantern(cx - in_x_step * 2, ly, cz, top_y)

    # =========================================================================
    # SECTION 4: GRAND SOUTH GATEHOUSE (x=24..39, z=52..60)
    # =========================================================================
    def build_gatehouse(self):
        for tx1, tx2 in ((24, 28), (35, 39)):
            self.fill(tx1, -2, 52, tx2, 21, 60, "minecraft:stone_bricks")
            self.fill(tx1, -2, 52, tx2, 1, 60, "minecraft:tuff_bricks")
            self.fill(tx1, 2, 52, tx2, 2, 60, "minecraft:mossy_stone_bricks")
            for yb in (7, 12, 20):
                self.fill(tx1, yb, 52, tx2, yb, 60, "minecraft:tuff_bricks")
            self.clear(tx1, 1, 60, tx1, 22, 60)
            self.clear(tx2, 1, 60, tx2, 22, 60)
            for floor_y, ceil_y in ((1, 5), (7, 11), (13, 19)):
                self.fill(tx1 + 1, floor_y - 1, 53, tx2 - 1, floor_y - 1, 58, "minecraft:spruce_planks")
                self.clear(tx1 + 1, floor_y, 53, tx2 - 1, ceil_y, 58)
            self.fill(tx1, 21, 52, tx2, 21, 59, "minecraft:polished_andesite")
            self.fill(tx1, 22, 52, tx2, 22, 59, "minecraft:stone_bricks")
            self.clear(tx1 + 1, 22, 53, tx2 - 1, 22, 58)
            for x in (tx1, tx1 + 2, tx2):
                for z in (52, 59):
                    self.set(x, 23, z, "minecraft:stone_bricks")
                    self.set(x, 24, z, "minecraft:stone_brick_slab[type=bottom]")
            # Pyramidal deepslate roof (y=24..28) + copper finial
            self.fill(tx1, 24, 53, tx2, 24, 58, "minecraft:deepslate_tiles")
            self.fill(tx1 + 1, 25, 54, tx2 - 1, 26, 57, "minecraft:deepslate_tiles")
            self.fill(tx1 + 2, 27, 55, tx2 - 2, 28, 56, "minecraft:polished_deepslate")
            cx = (tx1 + tx2) // 2
            self.set(cx, 29, 55, "minecraft:waxed_oxidized_copper")
            self.set(cx, 30, 55, "minecraft:lightning_rod[facing=up]")
            # Arrow slits & banners
            for ay in (3, 9, 15):
                self.fill(cx, ay, 60, cx, ay + 1, 60, "minecraft:tuff_brick_wall")
            self.wall_banner(cx, 19, 60, "south", "red", ROYAL_BANNER_NBT)
            # Ladder shaft & courtyard door
            lx = tx1 + 1 if tx1 == 24 else tx2 - 1
            lface = "east" if tx1 == 24 else "west"
            self.fill(lx, 1, 54, lx, 21, 54, f"minecraft:ladder[facing={lface}]", detail=True)
            self.set(lx, 22, 54, "minecraft:air")
            self.clear(cx, 1, 52, cx, 2, 52)
            self.door_single(cx, 1, 52, "south", "left", "spruce_door")
            self.hanging_lantern(cx, 4, 56, 5)
            self.hanging_lantern(cx, 10, 56, 11)
            self.hanging_lantern(cx, 17, 56, 19)

        # Central Gatehouse Block (x=29..34, z=52..59)
        self.fill(29, 0, 52, 34, 12, 59, "minecraft:stone_bricks")
        self.fill(29, 0, 52, 34, 0, 59, "minecraft:stone_bricks")
        self.fill(30, 0, 52, 33, 0, 59, "minecraft:polished_andesite")
        # Vaulted Gate Archway Passage
        self.clear(29, 1, 52, 34, 5, 59)
        self.clear(30, 6, 52, 33, 6, 59)
        for az in (59, 56, 52):
            self.set(29, 5, az, "minecraft:stone_brick_stairs[facing=west,half=top]")
            self.set(34, 5, az, "minecraft:stone_brick_stairs[facing=east,half=top]")
            self.set(30, 6, az, "minecraft:stone_brick_stairs[facing=west,half=top]")
            self.set(33, 6, az, "minecraft:stone_brick_stairs[facing=east,half=top]")
            self.fill(31, 6, az, 32, 6, az, "minecraft:stone_brick_slab[type=top]")
        # Raised Iron Portcullis at z=58
        self.fill(29, 5, 58, 34, 5, 58, "minecraft:iron_bars")
        self.fill(30, 4, 58, 33, 4, 58, "minecraft:iron_bars")
        # Recessed Framed Double Gate Doors at z=53
        self.fill(29, 1, 53, 30, 5, 53, "minecraft:stone_bricks")
        self.fill(33, 1, 53, 34, 5, 53, "minecraft:stone_bricks")
        self.fill(31, 3, 53, 32, 4, 53, "minecraft:chiseled_stone_bricks")
        self.fill(31, 5, 53, 32, 5, 53, "minecraft:iron_bars")
        self.door_double(31, 1, 53, 32, 53, "north", "dark_oak_door", "false")
        self.hanging_lantern(31, 5, 55, 6)
        self.hanging_lantern(32, 5, 55, 6)
        # Exterior Gatehouse Heraldry
        self.fill(31, 8, 60, 32, 8, 60, "minecraft:chiseled_tuff_bricks")
        self.wall_banner(30, 12, 60, "south", "red", ROYAL_BANNER_NBT)
        self.wall_banner(33, 12, 60, "south", "red", ROYAL_BANNER_NBT)

        # Gatehouse Level 2: Portcullis Winch & Guard Chamber (y=8..11)
        self.fill(29, 7, 53, 34, 7, 58, "minecraft:spruce_planks")
        self.clear(29, 8, 53, 34, 11, 58)
        self.clear(28, 8, 55, 28, 9, 56)
        self.clear(35, 8, 55, 35, 9, 56)
        self.fill(29, 10, 57, 34, 10, 57, "minecraft:stripped_spruce_log[axis=x]")
        self.fill(30, 8, 57, 30, 9, 57, "minecraft:iron_chain[axis=y]")
        self.fill(33, 8, 57, 33, 9, 57, "minecraft:iron_chain[axis=y]")
        self.set(31, 8, 57, "minecraft:grindstone[face=floor,facing=north]")
        self.set(32, 8, 57, "minecraft:chest[facing=north]")
        self.fill(31, 7, 55, 32, 7, 55, "minecraft:copper_grate")
        self.fill(31, 8, 54, 32, 8, 54, "minecraft:spruce_slab[type=top]")
        self.fill(31, 9, 59, 32, 9, 59, "minecraft:tuff_brick_wall")
        self.hanging_lantern(31, 11, 55)
        self.hanging_lantern(32, 11, 55)

        # Gatehouse Roof Walk (y=13, flush with South Wall-Walk!)
        self.fill(29, 12, 52, 34, 12, 59, "minecraft:polished_andesite")
        self.clear(24, 13, 56, 39, 15, 57)
        self.fill(29, 13, 59, 34, 13, 59, "minecraft:stone_bricks")
        self.fill(29, 14, 59, 34, 14, 59, "minecraft:stone_brick_slab[type=bottom]")
        for x in (30, 32, 34):
            self.set(x, 14, 59, "minecraft:stone_bricks")
            self.set(x, 15, 59, "minecraft:stone_brick_slab[type=bottom]")
        self.fill(29, 13, 52, 34, 13, 52, "minecraft:stone_brick_wall")
        self.set(30, 13, 58, "minecraft:tuff_bricks")
        self.set(30, 14, 58, "minecraft:campfire[facing=south,lit=true]")
        self.set(33, 13, 58, "minecraft:tuff_bricks")
        self.set(33, 14, 58, "minecraft:campfire[facing=south,lit=true]")

    # =========================================================================
    # SECTION 5: WEST BAILEY WING (ARMORY/FORGE + GUARD BARRACKS + CAPTAIN'S LOFT)
    # =========================================================================
    def build_west_bailey_wing(self):
        # Ground & 2nd floor shells
        self.fill(9, 0, 20, 17, 6, 49, "minecraft:stone_bricks")
        self.fill(9, 7, 20, 17, 11, 49, "minecraft:pale_oak_planks")
        # Dark oak Tudor timber beams
        for y in (7, 11):
            self.fill(9, y, 20, 17, y, 49, "minecraft:dark_oak_planks")
        for tz in range(20, 50, 5):
            self.fill(17, 1, tz, 17, 11, tz, "minecraft:stripped_dark_oak_log[axis=y]")
        for tx in (9, 13, 17):
            self.fill(tx, 7, 20, tx, 11, 20, "minecraft:dark_oak_planks")
            self.fill(tx, 7, 49, tx, 11, 49, "minecraft:dark_oak_planks")
        # Clear interiors + spruce floor slabs
        self.clear(9, 1, 21, 16, 5, 48)
        self.fill(9, 6, 21, 16, 6, 48, "minecraft:spruce_planks")
        self.clear(9, 7, 21, 16, 11, 48)
        self.fill(9, 12, 20, 17, 12, 49, "minecraft:spruce_planks")

        # Pitched Deepslate Tile Roof (clean 1-fill-per-strip along Z!)
        self.fill(9, 12, 20, 9, 12, 49, "minecraft:deepslate_tile_stairs[facing=east,half=bottom]")
        self.fill(10, 12, 20, 10, 12, 49, "minecraft:deepslate_tiles")
        self.fill(10, 13, 20, 10, 13, 49, "minecraft:deepslate_tile_stairs[facing=east,half=bottom]")
        self.fill(11, 13, 20, 11, 13, 49, "minecraft:deepslate_tiles")
        self.fill(11, 14, 20, 11, 14, 49, "minecraft:deepslate_tile_stairs[facing=east,half=bottom]")
        self.fill(12, 14, 20, 14, 14, 49, "minecraft:deepslate_tiles")
        self.fill(13, 14, 20, 13, 14, 49, "minecraft:polished_deepslate")
        self.fill(13, 15, 20, 13, 15, 49, "minecraft:deepslate_tile_slab[type=bottom]")
        self.fill(15, 14, 20, 15, 14, 49, "minecraft:deepslate_tile_stairs[facing=west,half=bottom]")
        self.fill(15, 13, 20, 15, 13, 49, "minecraft:deepslate_tiles")
        self.fill(16, 13, 20, 16, 13, 49, "minecraft:deepslate_tile_stairs[facing=west,half=bottom]")
        self.fill(16, 12, 20, 16, 12, 49, "minecraft:deepslate_tiles")
        self.fill(17, 12, 20, 17, 12, 49, "minecraft:deepslate_tile_stairs[facing=west,half=bottom]")
        for gz in (20, 49):
            self.fill(10, 12, gz, 16, 12, gz, "minecraft:dark_oak_planks")
            self.fill(11, 13, gz, 15, 13, gz, "minecraft:pale_oak_planks")
            self.fill(12, 14, gz, 14, 14, gz, "minecraft:dark_oak_planks")

        # Room Dividers & Doors
        self.fill(9, 1, 36, 16, 5, 36, "minecraft:stone_bricks")
        self.clear(13, 1, 36, 14, 2, 36)
        self.door_double(13, 1, 36, 14, 36, "south", "spruce_door")
        self.fill(9, 7, 36, 16, 11, 36, "minecraft:spruce_planks")
        self.clear(13, 7, 36, 14, 8, 36)
        self.door_double(13, 7, 36, 14, 36, "south", "spruce_door")

        # Courtyard Double Doors on East wall (x=17)
        self.clear(17, 1, 42, 17, 2, 43)
        self.door_double(17, 1, 42, 17, 43, "west", "dark_oak_door")
        self.standing_lantern(18, 1, 41)
        self.standing_lantern(18, 1, 44)
        self.clear(17, 1, 27, 17, 2, 28)
        self.door_double(17, 1, 27, 17, 28, "west", "spruce_door")
        self.standing_lantern(18, 1, 26)
        self.standing_lantern(18, 1, 29)

        # Windows along East facade (x=17)
        for z1, z2 in ((23, 24), (32, 33), (39, 39), (46, 46)):
            self.fill(17, 2, z1, 17, 3, z2, "minecraft:light_gray_stained_glass_pane")
            self.fill(17, 8, z1, 17, 9, z2, "minecraft:light_gray_stained_glass_pane")

        # ---- ARMORY & BLACKSMITH FORGE (z=37..48, y=1..5) ----
        self.fill(9, 1, 45, 11, 5, 48, "minecraft:stone_bricks")
        self.clear(10, 1, 46, 11, 2, 47)
        self.set(10, 1, 46, "minecraft:blast_furnace[facing=east,lit=true]")
        self.set(10, 1, 47, "minecraft:campfire[facing=east,lit=true]")
        self.fill(11, 3, 46, 11, 3, 47, "minecraft:stone_brick_stairs[facing=west,half=top]")
        self.fill(9, 6, 46, 10, 16, 47, "minecraft:cobblestone")
        self.set(9, 17, 46, "minecraft:cobblestone_wall")
        self.set(10, 17, 47, "minecraft:cobblestone_wall")
        self.set(13, 1, 46, "minecraft:anvil[facing=north]")
        self.set(13, 1, 47, "minecraft:water_cauldron[level=3]")
        self.set(15, 1, 47, "minecraft:grindstone[face=floor,facing=north]")
        self.set(15, 1, 46, "minecraft:smithing_table")
        self.set(15, 1, 45, "minecraft:crafting_table")
        self.fill(9, 1, 38, 9, 1, 44, "minecraft:polished_andesite")
        self.armor_stand(10, 1, 38, -90.0, "iron", "iron_sword")
        self.armor_stand(10, 1, 40, -90.0, "chainmail", "iron_axe")
        self.armor_stand(10, 1, 42, -90.0, "iron", "bow")
        self.armor_stand(10, 1, 44, -90.0, "diamond", "diamond_sword")
        self.fill(10, 1, 37, 11, 1, 37, "minecraft:barrel[facing=south]")
        self.set(10, 2, 37, "minecraft:barrel[facing=south]")
        self.set(15, 1, 37, "minecraft:chest[facing=south]")
        self.set(16, 1, 37, "minecraft:stonecutter[facing=south]")
        self.hanging_lantern(13, 4, 40, 5)
        self.hanging_lantern(13, 4, 44, 5)
        self.wall_banner(9, 4, 41, "east", "red", ROYAL_BANNER_NBT)

        # ---- GUARD BARRACKS (z=21..35, y=1..5) ----
        for bz in (22, 24, 26, 28):
            self.bed(10, 1, bz, "west", "blue")
        self.set(11, 1, 22, "minecraft:chest[facing=east]")
        self.set(11, 1, 26, "minecraft:chest[facing=east]")
        self.bed(14, 1, 22, "north", "blue")
        self.bed(16, 1, 22, "north", "blue")
        self.set(15, 1, 21, "minecraft:barrel[facing=south]")
        self.standing_lantern(15, 2, 21)
        self.set(13, 1, 25, "minecraft:spruce_stairs[facing=north,half=top]")
        self.set(13, 1, 26, "minecraft:spruce_stairs[facing=south,half=top]")
        self.set(13, 2, 25, "minecraft:yellow_candle[candles=2,lit=true]", detail=True)
        self.chair(14, 1, 25, "west")
        self.chair(14, 1, 26, "west")
        self.armor_stand(15, 1, 33, 180.0, "iron", "iron_sword")
        self.set(16, 1, 34, "minecraft:chest[facing=west]")
        self.set(16, 1, 35, "minecraft:barrel[facing=west]")
        # Walkable Staircase: Barracks (y=1) -> Captain's Quarters (y=7)
        self.build_staircase(9, 1, 35, "north", 6, 2, "spruce_stairs", "minecraft:spruce_planks", 4, "west_wing_stair")
        self.fill(11, 7, 30, 11, 7, 35, "minecraft:spruce_fence")
        self.hanging_lantern(13, 4, 24, 5)
        self.hanging_lantern(13, 4, 31, 5)

        # ---- 2ND FLOOR: CAPTAIN'S QUARTERS (z=21..35) & TACTICAL LOFT (z=37..48) ----
        self.fill(12, 7, 23, 15, 7, 27, "minecraft:red_carpet", detail=True)
        self.bed(14, 7, 22, "north", "red")
        self.bed(15, 7, 22, "north", "red")
        self.set(13, 7, 21, "minecraft:bookshelf")
        self.set(16, 7, 21, "minecraft:chest[facing=south]")
        self.set(10, 7, 21, "minecraft:bookshelf")
        self.set(11, 7, 21, "minecraft:chiseled_bookshelf[facing=south,slot_0_occupied=true,slot_2_occupied=true,slot_4_occupied=true]")
        self.set(11, 7, 24, "minecraft:lectern[facing=east,has_book=true]")
        self.chair(12, 7, 24, "west")
        self.armor_stand(16, 7, 25, 90.0, "golden", "golden_sword")
        self.hanging_lantern(13, 10, 25, 11)
        self.hanging_lantern(13, 10, 32, 11)

        # Tactical Guard Loft
        self.fill(12, 7, 41, 14, 7, 43, "minecraft:dark_oak_planks")
        self.set(13, 7, 42, "minecraft:cartography_table")
        self.fill(12, 8, 41, 14, 8, 43, "minecraft:green_carpet", detail=True)
        self.set(13, 8, 41, "minecraft:blue_carpet", detail=True)
        self.set(12, 8, 42, "minecraft:brown_carpet", detail=True)
        self.set(13, 8, 42, "minecraft:air")
        self.set(14, 8, 42, "minecraft:yellow_candle[candles=2,lit=true]", detail=True)
        self.chair(13, 7, 40, "south")
        self.chair(13, 7, 44, "north")
        self.chair(11, 7, 42, "east")
        self.chair(15, 7, 42, "west")
        self.fill(15, 7, 37, 16, 7, 37, "minecraft:bookshelf")
        self.set(16, 7, 47, "minecraft:chest[facing=west]")
        self.set(15, 7, 48, "minecraft:barrel[facing=north]")
        self.hanging_lantern(13, 10, 42, 11)
        self.wall_banner(16, 10, 40, "west", "red", ROYAL_BANNER_NBT)

    # =========================================================================
    # SECTION 6: EAST BAILEY WING (KITCHEN/PANTRY + PROVISIONS + CHAPEL/SCRIPTORIUM)
    # =========================================================================
    def build_east_bailey_wing(self):
        self.fill(46, 0, 20, 54, 6, 49, "minecraft:stone_bricks")
        self.fill(46, 7, 20, 54, 11, 49, "minecraft:pale_oak_planks")
        for y in (7, 11):
            self.fill(46, y, 20, 54, y, 49, "minecraft:dark_oak_planks")
        for tz in range(20, 50, 5):
            self.fill(46, 1, tz, 46, 11, tz, "minecraft:stripped_dark_oak_log[axis=y]")
        for tx in (46, 50, 54):
            self.fill(tx, 7, 20, tx, 11, 20, "minecraft:dark_oak_planks")
            self.fill(tx, 7, 49, tx, 11, 49, "minecraft:dark_oak_planks")
        self.clear(47, 1, 21, 54, 5, 48)
        self.fill(47, 6, 21, 54, 6, 48, "minecraft:spruce_planks")
        self.clear(47, 7, 21, 54, 11, 48)
        self.fill(46, 12, 20, 54, 12, 49, "minecraft:spruce_planks")

        # Pitched Deepslate Tile Roof (1 fill per strip along Z!)
        self.fill(46, 12, 20, 46, 12, 49, "minecraft:deepslate_tile_stairs[facing=east,half=bottom]")
        self.fill(47, 12, 20, 47, 12, 49, "minecraft:deepslate_tiles")
        self.fill(47, 13, 20, 47, 13, 49, "minecraft:deepslate_tile_stairs[facing=east,half=bottom]")
        self.fill(48, 13, 20, 48, 13, 49, "minecraft:deepslate_tiles")
        self.fill(48, 14, 20, 48, 14, 49, "minecraft:deepslate_tile_stairs[facing=east,half=bottom]")
        self.fill(49, 14, 20, 51, 14, 49, "minecraft:deepslate_tiles")
        self.fill(50, 14, 20, 50, 14, 49, "minecraft:polished_deepslate")
        self.fill(50, 15, 20, 50, 15, 49, "minecraft:deepslate_tile_slab[type=bottom]")
        self.fill(52, 14, 20, 52, 14, 49, "minecraft:deepslate_tile_stairs[facing=west,half=bottom]")
        self.fill(52, 13, 20, 52, 13, 49, "minecraft:deepslate_tiles")
        self.fill(53, 13, 20, 53, 13, 49, "minecraft:deepslate_tile_stairs[facing=west,half=bottom]")
        self.fill(53, 12, 20, 53, 12, 49, "minecraft:deepslate_tiles")
        self.fill(54, 12, 20, 54, 12, 49, "minecraft:deepslate_tile_stairs[facing=west,half=bottom]")
        for gz in (20, 49):
            self.fill(47, 12, gz, 53, 12, gz, "minecraft:dark_oak_planks")
            self.fill(48, 13, gz, 52, 13, gz, "minecraft:pale_oak_planks")
            self.fill(49, 14, gz, 51, 14, gz, "minecraft:dark_oak_planks")

        # Dividers & Courtyard Doors
        self.fill(47, 1, 35, 54, 5, 35, "minecraft:stone_bricks")
        self.clear(49, 1, 35, 50, 2, 35)
        self.door_double(49, 1, 35, 50, 35, "south", "spruce_door")
        self.fill(47, 7, 35, 54, 11, 35, "minecraft:spruce_planks")
        self.clear(49, 7, 35, 50, 8, 35)
        self.door_double(49, 7, 35, 50, 35, "south", "spruce_door")

        self.clear(46, 1, 41, 46, 2, 42)
        self.door_double(46, 1, 41, 46, 42, "east", "dark_oak_door")
        self.standing_lantern(45, 1, 40)
        self.standing_lantern(45, 1, 43)
        self.clear(46, 1, 27, 46, 2, 28)
        self.door_double(46, 1, 27, 46, 28, "east", "spruce_door")
        self.standing_lantern(45, 1, 26)
        self.standing_lantern(45, 1, 29)

        for z1, z2, pane2 in (
            (23, 24, "minecraft:light_gray_stained_glass_pane"),
            (31, 32, "minecraft:light_gray_stained_glass_pane"),
            (38, 38, "minecraft:yellow_stained_glass_pane"),
            (45, 46, "minecraft:yellow_stained_glass_pane"),
        ):
            self.fill(46, 2, z1, 46, 3, z2, "minecraft:light_gray_stained_glass_pane")
            self.fill(46, 8, z1, 46, 9, z2, pane2)

        # ---- ROYAL KITCHEN & PANTRY (z=36..48, y=1..5) ----
        self.fill(47, 0, 36, 54, 0, 48, "minecraft:stone_bricks")
        self.fill(47, 0, 36, 47, 0, 48, "minecraft:polished_andesite")
        self.fill(54, 0, 36, 54, 0, 48, "minecraft:polished_andesite")
        self.fill(47, 0, 36, 54, 0, 36, "minecraft:polished_andesite")
        self.fill(47, 0, 44, 54, 0, 44, "minecraft:polished_andesite")
        self.fill(53, 1, 37, 54, 5, 42, "minecraft:bricks")
        self.clear(53, 1, 38, 53, 2, 41)
        self.set(53, 1, 38, "minecraft:smoker[facing=west,lit=true]")
        self.set(53, 1, 39, "minecraft:campfire[facing=west,lit=true]")
        self.set(53, 1, 40, "minecraft:furnace[facing=west,lit=true]")
        self.set(53, 1, 41, "minecraft:smoker[facing=west,lit=true]")
        self.fill(53, 3, 38, 53, 3, 41, "minecraft:brick_stairs[facing=east,half=top]")
        self.fill(53, 6, 39, 54, 16, 40, "minecraft:bricks")
        self.set(53, 17, 39, "minecraft:brick_wall")
        self.set(54, 17, 40, "minecraft:brick_wall")
        # Prep Island
        self.fill(49, 1, 39, 50, 1, 41, "minecraft:spruce_planks")
        self.set(49, 1, 39, "minecraft:crafting_table")
        self.set(50, 2, 39, "minecraft:cake", detail=True)
        self.set(49, 2, 40, "minecraft:decorated_pot[facing=west]", detail=True)
        self.set(50, 2, 41, "minecraft:yellow_candle[candles=2,lit=true]", detail=True)
        # Sink & Pantry Alcove
        self.set(51, 1, 36, "minecraft:water_cauldron[level=3]")
        self.set(51, 2, 36, "minecraft:tripwire_hook[facing=south]", detail=True)
        self.set(52, 1, 36, "minecraft:barrel[facing=south]")
        self.fill(47, 1, 44, 54, 5, 44, "minecraft:spruce_planks")
        self.clear(49, 1, 44, 51, 3, 44)
        self.fill(47, 1, 48, 48, 2, 48, "minecraft:barrel[facing=north]")
        self.fill(52, 1, 48, 54, 2, 48, "minecraft:barrel[facing=north]")
        self.set(49, 1, 48, "minecraft:chest[facing=north]")
        self.set(50, 1, 48, "minecraft:chest[facing=north]")
        self.set(51, 1, 48, "minecraft:hay_block[axis=y]")
        self.set(51, 2, 48, "minecraft:pumpkin")
        self.set(47, 1, 46, "minecraft:hay_block[axis=y]")
        self.set(47, 2, 46, "minecraft:melon")
        self.set(47, 1, 47, "minecraft:melon")
        self.fill(54, 1, 46, 54, 2, 46, "minecraft:barrel[facing=west]")
        self.set(54, 1, 47, "minecraft:decorated_pot[facing=west]", detail=True)
        self.hanging_lantern(50, 4, 38, 5)
        self.hanging_lantern(50, 4, 46, 5)

        # ---- PROVISION CELLAR & SERVICE HALL (z=21..34, y=1..5) ----
        self.fill(47, 1, 21, 52, 1, 21, "minecraft:barrel[facing=south]")
        self.set(48, 2, 21, "minecraft:barrel[facing=south]")
        self.set(50, 2, 21, "minecraft:barrel[facing=south]")
        self.set(47, 1, 23, "minecraft:loom[facing=east]")
        self.set(47, 1, 24, "minecraft:crafting_table")
        self.set(48, 1, 32, "minecraft:chest[facing=north]")
        self.set(49, 1, 32, "minecraft:chest[facing=north]")
        self.build_staircase(53, 1, 34, "north", 6, 2, "spruce_stairs", "minecraft:spruce_planks", 4, "east_wing_stair")
        self.fill(52, 7, 29, 52, 7, 34, "minecraft:spruce_fence")
        self.hanging_lantern(50, 4, 24, 5)
        self.hanging_lantern(50, 4, 31, 5)

        # ---- 2ND FLOOR: ROYAL CHAPEL (z=36..48) & SCRIPTORIUM (z=21..34) ----
        self.fill(50, 7, 37, 51, 7, 45, "minecraft:red_carpet", detail=True)
        self.fill(48, 7, 47, 53, 7, 48, "minecraft:polished_andesite")
        self.fill(50, 8, 48, 51, 8, 48, "minecraft:chiseled_stone_bricks")
        self.set(50, 9, 48, "minecraft:yellow_candle[candles=3,lit=true]", detail=True)
        self.set(51, 9, 48, "minecraft:lectern[facing=north,has_book=true]")
        self.fill(50, 9, 49, 50, 11, 49, "minecraft:gold_block")
        self.fill(49, 10, 49, 51, 10, 49, "minecraft:gold_block")
        for pz in (39, 41, 43):
            self.fill(48, 7, pz, 49, 7, pz, "minecraft:dark_oak_stairs[facing=north,half=bottom]")
            self.chair(52, 7, pz, "south", "dark_oak_stairs")
        self.set(50, 11, 46, "minecraft:bell[attachment=ceiling,facing=north]", detail=True)
        self.hanging_lantern(50, 10, 40, 11)
        self.hanging_lantern(50, 10, 44, 11)

        # Scribe's Scriptorium
        self.fill(48, 7, 23, 51, 7, 27, "minecraft:blue_carpet", detail=True)
        self.fill(47, 7, 21, 53, 9, 21, "minecraft:bookshelf")
        self.set(48, 8, 21, "minecraft:chiseled_bookshelf[facing=south,slot_0_occupied=true,slot_1_occupied=true,slot_3_occupied=true]")
        self.set(50, 8, 21, "minecraft:chiseled_bookshelf[facing=south,slot_0_occupied=true,slot_2_occupied=true,slot_5_occupied=true]")
        self.set(48, 7, 24, "minecraft:lectern[facing=east,has_book=true]")
        self.chair(49, 7, 24, "west")
        self.set(48, 7, 26, "minecraft:lectern[facing=east,has_book=true]")
        self.chair(49, 7, 26, "west")
        self.set(51, 7, 24, "minecraft:spruce_planks")
        self.set(51, 8, 24, "minecraft:yellow_candle[candles=3,lit=true]", detail=True)
        self.set(51, 7, 25, "minecraft:cartography_table")
        self.set(47, 7, 30, "minecraft:brewing_stand", detail=True)
        self.set(47, 7, 31, "minecraft:bookshelf")
        self.hanging_lantern(50, 10, 24, 11)
        self.hanging_lantern(50, 10, 30, 11)

    # =========================================================================
    # SECTION 7: THE GRAND CENTRAL KEEP (x=21..42, z=12..35, y=0..44)
    # =========================================================================
    def build_keep(self):
        # Outer Structural Shell (2-block walls)
        self.fill(21, -1, 12, 42, 31, 35, "minecraft:stone_bricks")
        self.fill(21, 0, 12, 42, 1, 35, "minecraft:tuff_bricks")
        self.fill(21, 2, 12, 42, 2, 35, "minecraft:mossy_stone_bricks")
        for yb in (6, 16, 24, 31):
            self.fill(21, yb, 12, 42, yb, 35, "minecraft:tuff_bricks")
        # Clear interior core
        self.clear(23, 1, 14, 40, 30, 33)

        # Exterior Buttresses
        for bz in (17, 23, 29):
            self.fill(20, 0, bz, 20, 27, bz, "minecraft:tuff_bricks")
            self.set(20, 28, bz, "minecraft:stone_brick_stairs[facing=east,half=bottom]")
            self.fill(43, 0, bz, 43, 27, bz, "minecraft:tuff_bricks")
            self.set(43, 28, bz, "minecraft:stone_brick_stairs[facing=west,half=bottom]")
        for bx in (26, 37):
            self.fill(bx, 0, 11, bx, 27, 11, "minecraft:tuff_bricks")
            self.set(bx, 28, 11, "minecraft:stone_brick_stairs[facing=south,half=bottom]")
            self.fill(bx, 0, 36, bx, 27, 36, "minecraft:tuff_bricks")
            self.set(bx, 28, 36, "minecraft:stone_brick_stairs[facing=north,half=bottom]")
        # Tasteful weathered masonry patches on Keep facades
        for mx, my, mz in ((24, 10, 35), (38, 12, 35), (27, 20, 35), (35, 22, 12), (21, 14, 21), (42, 18, 27)):
            self.fill(mx, my, mz, mx, my + 1, mz, "minecraft:cracked_stone_bricks")

        # Floor Slabs
        self.fill(23, 0, 14, 40, 0, 33, "minecraft:deepslate_bricks")  # Dungeon floor
        self.fill(30, 0, 14, 33, 0, 33, "minecraft:cracked_stone_bricks")
        self.fill(23, 6, 14, 40, 6, 33, "minecraft:spruce_planks")     # Great Hall floor
        self.fill(29, 6, 14, 34, 6, 33, "minecraft:polished_andesite")
        self.fill(23, 6, 14, 24, 6, 33, "minecraft:polished_andesite")
        self.fill(39, 6, 14, 40, 6, 33, "minecraft:polished_andesite")
        self.fill(23, 16, 14, 40, 16, 33, "minecraft:spruce_planks")   # Floor 2
        self.fill(23, 24, 14, 40, 24, 33, "minecraft:spruce_planks")   # Floor 3
        self.fill(21, 31, 12, 42, 31, 35, "minecraft:stone_bricks")    # Roof deck

        # ---- KEEP WINDOWS ----
        for z1, z2 in ((19, 20), (25, 26)):
            self.clear(21, 9, z1, 22, 12, z2)
            self.fill(22, 9, z1, 22, 10, z2, "minecraft:light_gray_stained_glass_pane")
            self.fill(22, 11, z1, 22, 11, z2, "minecraft:red_stained_glass_pane")
            self.fill(22, 12, z1, 22, 12, z2, "minecraft:yellow_stained_glass_pane")
            self.fill(21, 13, z1, 21, 13, z2, "minecraft:stone_brick_stairs[facing=east,half=top]")
            self.clear(41, 9, z1, 42, 12, z2)
            self.fill(41, 9, z1, 41, 10, z2, "minecraft:light_gray_stained_glass_pane")
            self.fill(41, 11, z1, 41, 11, z2, "minecraft:red_stained_glass_pane")
            self.fill(41, 12, z1, 41, 12, z2, "minecraft:yellow_stained_glass_pane")
            self.fill(42, 13, z1, 42, 13, z2, "minecraft:stone_brick_stairs[facing=west,half=top]")
        for x1, x2 in ((28, 28), (31, 32), (35, 35)):
            self.clear(x1, 9, 12, x2, 13, 13)
            self.fill(x1, 9, 13, x2, 13, 13, "minecraft:red_stained_glass_pane")
        self.fill(31, 11, 13, 32, 13, 13, "minecraft:yellow_stained_glass_pane")

        # Throne Room Stained-Glass Rose Window (North wall z=12..13, x=29..34, y=19..22)
        self.clear(30, 19, 12, 33, 22, 13)
        self.clear(29, 20, 12, 34, 21, 13)
        self.fill(30, 19, 13, 33, 22, 13, "minecraft:blue_stained_glass_pane")
        self.fill(29, 20, 13, 34, 21, 13, "minecraft:red_stained_glass_pane")
        self.fill(31, 20, 13, 32, 21, 13, "minecraft:yellow_stained_glass_pane")

        # Floor 2 & 3 Mullioned Windows
        for wy1, wy2 in ((19, 21), (27, 29)):
            for z1, z2 in ((19, 20), (28, 29)):
                self.clear(21, wy1, z1, 22, wy2, z2)
                self.fill(22, wy1, z1, 22, wy2, z2, "minecraft:light_gray_stained_glass_pane")
                self.clear(41, wy1, z1, 42, wy2, z2)
                self.fill(41, wy1, z1, 41, wy2, z2, "minecraft:light_gray_stained_glass_pane")
            for x1, x2 in ((28, 29), (34, 35)):
                self.clear(x1, wy1, 34, x2, wy2, 35)
                self.fill(x1, wy1, 34, x2, wy2, 34, "minecraft:light_gray_stained_glass_pane")
        for x1, x2 in ((28, 29), (34, 35)):
            self.clear(x1, 27, 12, x2, 29, 13)
            self.fill(x1, 27, 13, x2, 29, 13, "minecraft:light_gray_stained_glass_pane")

        # =====================================================================
        # FLOOR 0: DUNGEON & PRISON CELLS (y=1..5)
        # =====================================================================
        self.clear(31, 1, 12, 32, 3, 13)
        self.door_double(31, 1, 12, 32, 12, "south", "dark_oak_door")
        self.standing_lantern(30, 1, 11, soul=True)
        self.standing_lantern(33, 1, 11, soul=True)
        for sz in (16, 21, 26, 31):
            self.hanging_lantern(31, 4, sz, 5, soul=True)
            self.hanging_lantern(32, 4, sz, 5, soul=True)

        cell_specs = [
            (23, 29, 14, 19, 29, "west"),
            (23, 29, 20, 25, 29, "west"),
            (34, 40, 14, 19, 34, "east"),
            (34, 40, 20, 25, 34, "east"),
        ]
        for cx1, cx2, cz1, cz2, front_x, side in cell_specs:
            self.fill(cx1, 1, cz1, cx2, 5, cz1, "minecraft:deepslate_bricks")
            self.fill(cx1, 1, cz2, cx2, 5, cz2, "minecraft:deepslate_bricks")
            self.fill(front_x, 1, cz1 + 1, front_x, 4, cz2 - 1, "minecraft:iron_bars")
            self.fill(front_x, 5, cz1 + 1, front_x, 5, cz2 - 1, "minecraft:stone_bricks")
            door_z = (cz1 + cz2) // 2
            self.fill(front_x, 1, door_z - 1, front_x, 2, door_z - 1, "minecraft:stone_bricks")
            self.fill(front_x, 1, door_z + 1, front_x, 2, door_z + 1, "minecraft:stone_bricks")
            self.set(front_x, 3, door_z, "minecraft:stone_bricks")
            self.clear(front_x, 1, door_z, front_x, 2, door_z)
            self.door_single(front_x, 1, door_z, side, "left", "iron_door")
            btn_x = front_x + 1 if side == "west" else front_x - 1
            btn_face = "east" if side == "west" else "west"
            self.set(btn_x, 2, door_z - 1, f"minecraft:stone_button[face=wall,facing={btn_face}]", detail=True)
            back_x = cx1 if side == "west" else cx2
            self.fill(back_x, 1, cz1 + 1, back_x, 1, cz1 + 2, "minecraft:hay_block[axis=x]")
            self.set(back_x, 1, cz2 - 1, "minecraft:cauldron")
            self.set(back_x, 5, cz1 + 1, "minecraft:cobweb", detail=True)
            ch_x = cx1 + 2 if side == "west" else cx2 - 2
            self.fill(ch_x, 4, cz1 + 2, ch_x, 5, cz1 + 2, "minecraft:iron_chain[axis=y]")
            ext_x1, ext_x2 = (21, 22) if side == "west" else (41, 42)
            self.fill(ext_x1, 4, door_z, ext_x2, 4, door_z, "minecraft:iron_bars")

        # Jailer's Guardroom (East South: x=34..40, z=26..33)
        self.fill(34, 1, 26, 40, 5, 26, "minecraft:stone_bricks")
        self.clear(36, 1, 26, 37, 2, 26)
        self.door_double(36, 1, 26, 37, 26, "south", "spruce_door")
        self.fill(38, 1, 29, 38, 1, 30, "minecraft:dark_oak_planks")
        self.standing_lantern(38, 2, 29, soul=True)
        self.set(39, 1, 29, "minecraft:lectern[facing=west,has_book=true]")
        self.chair(37, 1, 30, "east", "dark_oak_stairs")
        self.set(39, 1, 32, "minecraft:chest[facing=north]")
        self.set(40, 1, 32, "minecraft:barrel[facing=west]")
        self.set(35, 1, 32, "minecraft:anvil[facing=north]")
        self.fill(35, 4, 32, 35, 5, 32, "minecraft:iron_chain[axis=y]")
        self.set(40, 1, 28, "minecraft:tuff_bricks")
        self.set(40, 2, 28, "minecraft:skeleton_skull[rotation=4]", detail=True)
        self.armor_stand(35, 1, 28, -90.0, "iron", "iron_axe")
        self.hanging_lantern(37, 4, 30, 5, soul=True)

        # Internal Stone Staircase: Dungeon (y=1) -> Great Hall (y=7)
        self.build_staircase(23, 1, 27, "south", 6, 2, "stone_brick_stairs", "minecraft:stone_bricks", 4, "dungeon_to_hall")
        self.fill(23, 6, 33, 25, 6, 33, "minecraft:polished_andesite")
        self.fill(25, 7, 27, 25, 7, 32, "minecraft:stone_brick_wall")

        # =====================================================================
        # FLOOR 1: THE GREAT HALL (y=7..16)
        # =====================================================================
        # Grand South Exterior Staircase (x=29..34, z=36..41)
        self.build_staircase(29, 1, 41, "north", 6, 6, "stone_brick_stairs", "minecraft:stone_bricks", 5, "keep_exterior_grand")
        for i in range(6):
            sz, sy = 41 - i, 1 + i
            for bx in (28, 35):
                self.fill(bx, 0, sz, bx, sy, sz, "minecraft:stone_bricks")
                self.set(bx, sy + 1, sz, "minecraft:stone_brick_wall")
        self.set(28, 2, 41, "minecraft:tuff_bricks")
        self.standing_lantern(28, 3, 41)
        self.set(35, 2, 41, "minecraft:tuff_bricks")
        self.standing_lantern(35, 3, 41)
        self.fill(28, 0, 36, 35, 6, 36, "minecraft:stone_bricks")
        self.fill(29, 6, 36, 34, 6, 36, "minecraft:polished_andesite")
        self.clear(29, 7, 36, 34, 11, 36)
        self.set(28, 7, 36, "minecraft:tuff_bricks")
        self.set(28, 8, 36, "minecraft:campfire[facing=south,lit=true]")
        self.set(35, 7, 36, "minecraft:tuff_bricks")
        self.set(35, 8, 36, "minecraft:campfire[facing=south,lit=true]")

        # Grand Framed Double Doors into Great Hall
        self.clear(31, 7, 34, 32, 9, 35)
        self.set(30, 9, 35, "minecraft:stone_brick_stairs[facing=west,half=top]")
        self.set(33, 9, 35, "minecraft:stone_brick_stairs[facing=east,half=top]")
        self.fill(31, 10, 35, 32, 10, 35, "minecraft:chiseled_stone_bricks")
        self.door_double(31, 7, 35, 32, 35, "north", "dark_oak_door")
        self.wall_banner(29, 13, 36, "south", "red", ROYAL_BANNER_NBT)
        self.wall_banner(34, 13, 36, "south", "red", ROYAL_BANNER_NBT)

        # Royal Carpet Runner
        self.fill(30, 7, 18, 30, 7, 33, "minecraft:yellow_carpet", detail=True)
        self.fill(31, 7, 18, 32, 7, 33, "minecraft:red_carpet", detail=True)
        self.fill(33, 7, 18, 33, 7, 33, "minecraft:yellow_carpet", detail=True)

        # High Table Dais
        self.fill(27, 7, 14, 37, 7, 17, "minecraft:polished_andesite")
        self.fill(28, 7, 17, 36, 7, 17, "minecraft:stone_brick_stairs[facing=north,half=bottom]")
        self.fill(29, 8, 16, 34, 8, 16, "minecraft:dark_oak_slab[type=top]")
        self.fill(29, 8, 15, 34, 8, 15, "minecraft:dark_oak_stairs[facing=north,half=bottom]")
        self.set(30, 9, 16, "minecraft:yellow_candle[candles=3,lit=true]", detail=True)
        self.set(31, 9, 16, "minecraft:cake", detail=True)
        self.set(32, 9, 16, "minecraft:potted_red_tulip", detail=True)
        self.set(33, 9, 16, "minecraft:yellow_candle[candles=3,lit=true]", detail=True)
        self.wall_banner(27, 12, 14, "south", "red", ROYAL_BANNER_NBT)
        self.wall_banner(36, 12, 14, "south", "red", ROYAL_BANNER_NBT)
        self.armor_stand(27, 8, 15, 0.0, "iron", "iron_sword")
        self.armor_stand(36, 8, 15, 0.0, "iron", "iron_sword")

        # Two Long Banquet Tables
        for tx0, tx1 in ((27, 28), (35, 36)):
            self.fill(tx0, 7, 20, tx0, 7, 27, "minecraft:spruce_stairs[facing=east,half=top]")
            self.fill(tx1, 7, 20, tx1, 7, 27, "minecraft:spruce_stairs[facing=west,half=top]")
            for z in (21, 24, 26):
                self.chair(tx0 - 1, 7, z, "east", "spruce_stairs")
                self.chair(tx1 + 1, 7, z, "west", "spruce_stairs")
            self.set(tx0, 8, 21, "minecraft:yellow_candle[candles=2,lit=true]", detail=True)
            self.set(tx1, 8, 23, "minecraft:cake", detail=True)
            self.set(tx0, 8, 25, "minecraft:potted_azure_bluet", detail=True)
            self.set(tx1, 8, 26, "minecraft:yellow_candle[candles=2,lit=true]", detail=True)

        # Roaring Great Hearth Fireplace on East Wall
        self.fill(40, 7, 22, 41, 15, 25, "minecraft:tuff_bricks")
        self.clear(40, 7, 23, 41, 9, 24)
        self.fill(41, 7, 23, 41, 7, 24, "minecraft:campfire[facing=west,lit=true]")
        self.fill(40, 7, 23, 40, 7, 24, "minecraft:iron_bars")
        self.fill(40, 10, 23, 40, 10, 24, "minecraft:stone_brick_stairs[facing=east,half=top]")
        self.wall_banner(39, 13, 23, "west", "yellow", GOLD_BANNER_NBT)
        self.wall_banner(39, 13, 24, "west", "yellow", GOLD_BANNER_NBT)

        # Hammerbeam Trusses & Hanging Grand Chandeliers
        for tz in (18, 22, 26):
            self.fill(23, 15, tz, 40, 15, tz, "minecraft:stripped_dark_oak_log[axis=x]")
            self.fill(23, 14, tz, 24, 14, tz, "minecraft:dark_oak_stairs[facing=west,half=top]")
            self.fill(39, 14, tz, 40, 14, tz, "minecraft:dark_oak_stairs[facing=east,half=top]")
            self.fill(31, 13, tz, 32, 14, tz, "minecraft:iron_chain[axis=y]")
            self.fill(30, 12, tz, 33, 12, tz, "minecraft:dark_oak_fence")
            for cx in (30, 31, 32, 33):
                self.hanging_lantern(cx, 11, tz)

        # Minstrel's Mezzanine Gallery (y=12 deck, y=13 walkable)
        self.fill(23, 12, 30, 40, 12, 33, "minecraft:spruce_planks")
        self.fill(23, 13, 30, 40, 13, 30, "minecraft:dark_oak_fence")
        for gx in (29, 34):
            self.fill(gx, 7, 30, gx, 11, 30, "minecraft:stripped_dark_oak_log[axis=y]")
            self.set(gx, 11, 31, "minecraft:dark_oak_stairs[facing=north,half=top]")
        # Balcony Doors exiting West & East from Gallery
        self.clear(21, 13, 31, 22, 14, 32)
        self.door_double(21, 13, 31, 21, 32, "west", "spruce_door")
        self.clear(41, 13, 31, 42, 14, 32)
        self.door_double(42, 13, 31, 42, 32, "east", "spruce_door")
        self.hanging_lantern(31, 15, 32)
        self.hanging_lantern(32, 15, 32)

        # Grand Staircase: Floor 1 -> Floor 2
        self.build_staircase(23, 7, 15, "south", 10, 2, "stone_brick_stairs", "minecraft:stone_bricks", 4, "hall_to_throne")
        self.fill(25, 17, 15, 25, 17, 24, "minecraft:dark_oak_fence")
        self.fill(23, 17, 14, 25, 17, 14, "minecraft:dark_oak_fence")
        # Gallery Staircase: Gallery (y=13) -> Floor 2 (y=17)
        self.build_staircase(39, 13, 29, "north", 4, 2, "spruce_stairs", "minecraft:spruce_planks", 4, "gallery_to_f2")
        self.clear(39, 13, 30, 40, 15, 30)
        self.fill(38, 17, 26, 38, 17, 29, "minecraft:dark_oak_fence")

        # =====================================================================
        # FLOOR 2: THRONE ROOM (z=14..24) & ROYAL LIBRARY (z=26..33)
        # =====================================================================
        self.fill(26, 17, 25, 40, 23, 25, "minecraft:stone_bricks")
        self.clear(31, 17, 25, 32, 19, 25)
        self.set(31, 19, 25, "minecraft:stone_brick_stairs[facing=west,half=top]")
        self.set(32, 19, 25, "minecraft:stone_brick_stairs[facing=east,half=top]")
        self.door_double(31, 17, 25, 32, 25, "north", "dark_oak_door")
        self.clear(23, 17, 25, 25, 19, 25)

        # ---- THRONE ROOM ----
        self.fill(26, 16, 14, 40, 16, 24, "minecraft:dark_oak_planks")
        self.fill(28, 16, 14, 35, 16, 24, "minecraft:polished_andesite")
        self.fill(26, 16, 19, 40, 16, 19, "minecraft:polished_andesite")
        self.fill(26, 16, 23, 40, 16, 23, "minecraft:polished_andesite")
        self.fill(30, 17, 18, 30, 17, 24, "minecraft:yellow_carpet", detail=True)
        self.fill(31, 17, 18, 32, 17, 24, "minecraft:red_carpet", detail=True)
        self.fill(33, 17, 18, 33, 17, 24, "minecraft:yellow_carpet", detail=True)
        for px in (28, 35):
            for pz in (19, 23):
                self.fill(px, 17, pz, px, 23, pz, "minecraft:polished_andesite")
                self.set(px, 17, pz, "minecraft:chiseled_stone_bricks")
                self.set(px, 23, pz, "minecraft:chiseled_stone_bricks")
                ix = px + 1 if px == 28 else px - 1
                self.set(ix, 22, pz, "minecraft:dark_oak_fence")
                self.hanging_lantern(ix, 21, pz)
        # 2-Step Royal Dais & Gilded Throne facing SOUTH
        self.fill(28, 17, 14, 35, 17, 17, "minecraft:polished_andesite")
        self.fill(29, 17, 17, 34, 17, 17, "minecraft:stone_brick_stairs[facing=north,half=bottom]")
        self.fill(29, 18, 14, 34, 18, 16, "minecraft:polished_andesite")
        self.fill(30, 18, 16, 33, 18, 16, "minecraft:stone_brick_stairs[facing=north,half=bottom]")
        self.fill(31, 19, 14, 32, 21, 14, "minecraft:gold_block")
        self.fill(31, 20, 14, 32, 20, 14, "minecraft:red_wool")
        self.fill(31, 19, 15, 32, 19, 15, "minecraft:red_nether_brick_stairs[facing=north,half=bottom]")
        self.set(30, 19, 15, "minecraft:gold_block")
        self.set(33, 19, 15, "minecraft:gold_block")
        self.fill(29, 19, 14, 29, 22, 14, "minecraft:stripped_dark_oak_log[axis=y]")
        self.fill(34, 19, 14, 34, 22, 14, "minecraft:stripped_dark_oak_log[axis=y]")
        self.fill(29, 23, 14, 34, 23, 15, "minecraft:red_wool")
        self.armor_stand(29, 18, 16, 0.0, "golden", "golden_sword")
        self.armor_stand(34, 18, 16, 0.0, "diamond", "diamond_sword")
        self.fill(26, 17, 20, 26, 17, 22, "minecraft:dark_oak_stairs[facing=west,half=bottom]")
        self.fill(37, 17, 20, 37, 17, 22, "minecraft:dark_oak_stairs[facing=east,half=bottom]")
        self.wall_banner(27, 21, 14, "south", "red", ROYAL_BANNER_NBT)
        self.wall_banner(36, 21, 14, "south", "red", ROYAL_BANNER_NBT)
        self.hanging_lantern(31, 21, 21, 23)
        self.hanging_lantern(32, 21, 21, 23)

        # ---- ROYAL LIBRARY & ENCHANTING STUDY (z=26..33) ----
        self.fill(27, 17, 27, 35, 17, 31, "minecraft:blue_carpet", detail=True)
        self.fill(29, 17, 28, 33, 17, 30, "minecraft:red_carpet", detail=True)
        for bx1, bx2 in ((23, 27), (30, 33), (36, 38)):
            self.fill(bx1, 17, 33, bx2, 21, 33, "minecraft:bookshelf")
        for bx in (24, 26, 31, 32, 37):
            self.set(bx, 18, 33, "minecraft:chiseled_bookshelf[facing=north,slot_0_occupied=true,slot_2_occupied=true,slot_4_occupied=true,slot_5_occupied=true]")
        self.fill(27, 17, 26, 29, 20, 26, "minecraft:bookshelf")
        self.fill(34, 17, 26, 36, 20, 26, "minecraft:bookshelf")
        self.fill(29, 17, 29, 30, 17, 29, "minecraft:dark_oak_planks")
        self.set(29, 18, 29, "minecraft:yellow_candle[candles=3,lit=true]", detail=True)
        self.set(30, 18, 29, "minecraft:potted_blue_orchid", detail=True)
        self.chair(29, 17, 30, "north", "spruce_stairs")
        self.chair(30, 17, 28, "south", "spruce_stairs")
        self.set(33, 17, 29, "minecraft:lectern[facing=west,has_book=true]")
        self.chair(32, 17, 29, "east", "spruce_stairs")
        # Enchanting Nook
        self.set(37, 17, 31, "minecraft:enchanting_table")
        self.fill(38, 17, 30, 38, 18, 32, "minecraft:bookshelf")
        # Alchemist Desk
        self.set(23, 17, 30, "minecraft:dark_oak_planks")
        self.set(23, 18, 30, "minecraft:brewing_stand", detail=True)
        self.set(23, 17, 31, "minecraft:water_cauldron[level=3]")
        self.hanging_lantern(28, 21, 29, 23)
        self.hanging_lantern(34, 21, 29, 23)

        # Staircase: Floor 2 -> Floor 3
        self.build_staircase(39, 17, 15, "south", 8, 2, "stone_brick_stairs", "minecraft:stone_bricks", 4, "throne_to_royal")
        self.fill(38, 25, 15, 38, 25, 22, "minecraft:dark_oak_fence")
        self.fill(39, 25, 14, 40, 25, 14, "minecraft:dark_oak_fence")

        # =====================================================================
        # FLOOR 3: ROYAL BEDCHAMBER (z=14..23) & COUNCIL WAR ROOM (z=25..33)
        # =====================================================================
        self.fill(23, 25, 24, 38, 30, 24, "minecraft:spruce_planks")
        self.clear(31, 25, 24, 32, 26, 24)
        self.door_double(31, 25, 24, 32, 24, "north", "dark_oak_door")
        self.clear(39, 25, 24, 40, 27, 24)

        # ---- ROYAL BEDCHAMBER ----
        self.fill(27, 25, 16, 35, 25, 22, "minecraft:red_carpet", detail=True)
        self.fill(29, 25, 17, 33, 25, 21, "minecraft:yellow_carpet", detail=True)
        self.bed(31, 25, 15, "north", "red")
        self.bed(32, 25, 15, "north", "red")
        for px in (30, 33):
            for pz in (14, 16):
                self.fill(px, 25, pz, px, 28, pz, "minecraft:dark_oak_fence")
        self.fill(30, 29, 14, 33, 29, 16, "minecraft:red_wool")
        self.set(29, 25, 14, "minecraft:dark_oak_planks")
        self.standing_lantern(29, 26, 14)
        self.set(34, 25, 14, "minecraft:dark_oak_planks")
        self.set(34, 26, 14, "minecraft:potted_poppy", detail=True)
        self.fill(23, 25, 18, 23, 30, 20, "minecraft:stone_bricks")
        self.set(23, 25, 19, "minecraft:campfire[facing=east,lit=true]")
        self.set(23, 26, 19, "minecraft:air")
        self.set(23, 27, 19, "minecraft:stone_brick_stairs[facing=west,half=top]")
        self.set(25, 25, 14, "minecraft:chest[facing=south]")
        self.set(26, 25, 14, "minecraft:chest[facing=south]")
        self.fill(36, 25, 14, 37, 25, 14, "minecraft:bookshelf")
        self.set(36, 25, 18, "minecraft:lectern[facing=west,has_book=true]")
        self.chair(35, 25, 18, "east", "dark_oak_stairs")
        self.armor_stand(25, 25, 22, 180.0, "diamond", "diamond_sword")
        self.hanging_lantern(31, 29, 20, 30)
        self.hanging_lantern(32, 29, 20, 30)

        # ---- COUNCIL WAR ROOM ----
        self.fill(30, 25, 28, 35, 25, 30, "minecraft:dark_oak_planks")
        self.set(32, 25, 29, "minecraft:cartography_table")
        self.fill(30, 26, 28, 35, 26, 30, "minecraft:green_carpet", detail=True)
        self.fill(32, 26, 28, 33, 26, 29, "minecraft:blue_carpet", detail=True)
        self.fill(31, 26, 30, 32, 26, 30, "minecraft:brown_carpet", detail=True)
        self.set(30, 26, 28, "minecraft:yellow_candle[candles=2,lit=true]", detail=True)
        self.set(35, 26, 30, "minecraft:yellow_candle[candles=2,lit=true]", detail=True)
        for cx in (31, 33, 34):
            self.chair(cx, 25, 27, "south", "dark_oak_stairs")
            self.chair(cx, 25, 31, "north", "dark_oak_stairs")
        self.chair(29, 25, 29, "east", "dark_oak_stairs")
        self.chair(36, 25, 29, "west", "dark_oak_stairs")
        self.fill(38, 25, 32, 39, 25, 32, "minecraft:bookshelf")
        self.set(40, 25, 32, "minecraft:chest[facing=north]")
        self.wall_banner(31, 29, 33, "north", "red", ROYAL_BANNER_NBT)
        self.wall_banner(32, 29, 33, "north", "blue", BLUE_BANNER_NBT)
        self.hanging_lantern(31, 29, 29, 30)
        self.hanging_lantern(34, 29, 29, 30)

        # Staircase: Floor 3 -> Keep Roof Battlements (y=32)
        self.build_staircase(23, 25, 26, "south", 7, 2, "stone_brick_stairs", "minecraft:stone_bricks", 4, "royal_to_roof")

        # =====================================================================
        # KEEP ROOF BATTLEMENTS (y=32..36) & 4 TALL CORNER TURRETS (y=0..44)
        # =====================================================================
        self.fill(22, 32, 28, 26, 35, 34, "minecraft:stone_bricks")
        self.clear(23, 32, 29, 25, 34, 33)
        for i in range(4, 7):
            self.clear(23, 26 + i, 26 + i, 24, 29 + i, 26 + i)
        self.fill(22, 36, 28, 26, 36, 34, "minecraft:deepslate_tiles")
        self.clear(26, 32, 31, 26, 33, 32)
        self.door_double(26, 32, 31, 26, 32, "east", "spruce_door")
        self.hanging_lantern(25, 34, 32, 35)

        # Keep Roof Perimeter Crenellations
        for z in (12, 35):
            self.fill(21, 32, z, 42, 32, z, "minecraft:stone_bricks")
            self.fill(21, 33, z, 42, 33, z, "minecraft:stone_brick_slab[type=bottom]")
            for x in range(22, 43, 2):
                self.set(x, 33, z, "minecraft:stone_bricks")
        for x in (21, 42):
            self.fill(x, 32, 12, x, 32, 35, "minecraft:stone_bricks")
            self.fill(x, 33, 12, x, 33, 35, "minecraft:stone_brick_slab[type=bottom]")
            for z in range(12, 36, 2):
                self.set(x, 33, z, "minecraft:stone_bricks")

        # Signal Brazier & Waving Royal Flagpole
        self.fill(30, 32, 21, 33, 32, 24, "minecraft:polished_andesite")
        self.fill(31, 33, 22, 32, 33, 22, "minecraft:tuff_bricks")
        self.fill(31, 34, 22, 32, 34, 22, "minecraft:campfire[facing=south,lit=true]")
        for lx, lz in ((30, 21), (33, 21), (30, 24), (33, 24)):
            self.standing_lantern(lx, 33, lz)
        self.fill(31, 32, 16, 31, 41, 16, "minecraft:spruce_fence")
        self.set(31, 42, 16, "minecraft:gold_block")
        self.fill(32, 38, 16, 35, 40, 16, "minecraft:red_wool")
        self.fill(32, 39, 16, 35, 39, 16, "minecraft:yellow_wool")
        self.fill(33, 38, 16, 33, 40, 16, "minecraft:yellow_wool")

        # 4 Soaring Octagonal Keep Corner Turrets (y=0..44)
        for tx, tz in ((21, 12), (42, 12), (21, 35), (42, 35)):
            # Solid turret lower shafts outside Keep interior
            for (rx, rz) in ((2, 1), (1, 2)):
                self.fill(tx - rx, 32, tz - rz, tx + rx, 37, tz + rz, "minecraft:stone_bricks")
                self.fill(tx - rx, 32, tz - rz, tx + rx, 32, tz + rz, "minecraft:polished_andesite")
                self.fill(tx - rx, 36, tz - rz, tx + rx, 36, tz + rz, "minecraft:tuff_bricks")
                self.fill(tx - rx, 37, tz - rz, tx + rx, 37, tz + rz, "minecraft:deepslate_tiles")
            # Clear lookout core + 4 lookout windows
            self.clear(tx - 1, 33, tz - 1, tx + 1, 36, tz + 1)
            self.set(tx, 34, tz - 2, "minecraft:air")
            self.set(tx, 34, tz + 2, "minecraft:air")
            self.set(tx - 2, 34, tz, "minecraft:air")
            self.set(tx + 2, 34, tz, "minecraft:air")
            # Corner exterior shaft reinforcement from y=0..31 (strictly outside Keep interior!)
            ox_lo = tx - 2 if tx == 21 else tx
            ox_hi = tx if tx == 21 else tx + 2
            oz_lo = tz - 2 if tz == 12 else tz
            oz_hi = tz if tz == 12 else tz + 2
            self.fill(ox_lo, 0, oz_lo, ox_hi, 31, oz_hi, "minecraft:tuff_bricks")
            self.clear(tx - 2 if tx == 21 else tx + 2, 0, tz - 2 if tz == 12 else tz + 2,
                       tx - 2 if tx == 21 else tx + 2, 31, tz - 2 if tz == 12 else tz + 2)
            # Turret lantern + steep deepslate spire (y=38..44)
            self.hanging_lantern(tx, 35, tz, 36)
            self.fill(tx - 2, 38, tz, tx + 2, 38, tz, "minecraft:deepslate_tiles")
            self.fill(tx, 38, tz - 2, tx, 38, tz + 2, "minecraft:deepslate_tiles")
            self.fill(tx - 1, 38, tz - 1, tx + 1, 39, tz + 1, "minecraft:deepslate_tiles")
            self.fill(tx - 1, 40, tz, tx + 1, 40, tz, "minecraft:polished_deepslate")
            self.fill(tx, 40, tz - 1, tx, 40, tz + 1, "minecraft:polished_deepslate")
            self.set(tx, 41, tz, "minecraft:deepslate_tiles")
            self.set(tx, 42, tz, "minecraft:deepslate_tile_wall")
            self.set(tx, 43, tz, "minecraft:waxed_oxidized_copper")
            self.set(tx, 44, tz, "minecraft:lightning_rod[facing=up]")

    # =========================================================================
    # SECTION 8: BALCONIES & COURTYARD (WELL, GARDEN, PATHS, LAMP-POSTS)
    # =========================================================================
    def build_balconies_and_courtyard(self):
        # Scenic Corbelled Balconies outside Keep Minstrel's Gallery (y=12..13)
        for bx1, bx2, edge_x, corbel_x, cface in (
            (19, 20, 19, 20, "east"),
            (43, 44, 44, 43, "west"),
        ):
            self.fill(bx1, 12, 30, bx2, 12, 33, "minecraft:polished_andesite")
            self.fill(edge_x, 13, 30, edge_x, 13, 33, "minecraft:stone_brick_wall")
            for cz in (30, 33):
                self.set(corbel_x, 11, cz, f"minecraft:stone_brick_stairs[facing={cface},half=top]")
                self.set(edge_x, 13, cz, "minecraft:stone_bricks")
                self.set(corbel_x, 13, cz, "minecraft:stone_brick_wall")
                self.standing_lantern(edge_x, 14, cz)

        # Paved Courtyard Avenues & Alleys
        self.fill(29, 0, 42, 34, 0, 51, "minecraft:stone_bricks")
        self.fill(30, 0, 42, 33, 0, 51, "minecraft:polished_andesite")
        self.fill(18, 0, 41, 28, 0, 44, "minecraft:stone_bricks")
        self.fill(35, 0, 41, 45, 0, 44, "minecraft:stone_bricks")
        self.fill(18, 0, 11, 20, 0, 51, "minecraft:stone_bricks")
        self.fill(43, 0, 11, 45, 0, 51, "minecraft:stone_bricks")
        self.fill(14, 0, 9, 49, 0, 11, "minecraft:stone_bricks")

        # Covered Medieval Stone Well (West-South Plaza: x=22..25, z=46..49)
        self.fill(22, 0, 46, 25, 0, 49, "minecraft:cobblestone")
        self.fill(23, -2, 47, 24, -2, 48, "minecraft:cobblestone")
        self.fill(23, -1, 47, 24, 0, 48, "minecraft:water[level=0]")
        self.fill(22, 1, 46, 25, 1, 49, "minecraft:stone_brick_slab[type=bottom]")
        self.clear(23, 1, 47, 24, 1, 48)
        for px in (22, 25):
            for pz in (46, 49):
                self.set(px, 1, pz, "minecraft:stone_bricks")
                self.fill(px, 2, pz, px, 3, pz, "minecraft:spruce_fence")
        self.fill(22, 4, 46, 25, 4, 49, "minecraft:spruce_slab[type=bottom]")
        self.fill(23, 4, 47, 24, 4, 48, "minecraft:spruce_planks")
        self.fill(23, 5, 47, 24, 5, 48, "minecraft:spruce_slab[type=bottom]")
        self.fill(23, 2, 47, 23, 3, 47, "minecraft:iron_chain[axis=y]")
        self.hanging_lantern(24, 3, 48)

        # Courtyard Trimmed Hedge Garden & Flower Parterre (East-South Plaza: x=38..41, z=46..49)
        self.fill(38, 0, 46, 41, 0, 49, "minecraft:grass_block")
        self.fill(38, 1, 46, 41, 1, 49, "minecraft:oak_leaves[persistent=true]")
        self.fill(39, 1, 47, 40, 1, 48, "minecraft:polished_andesite")
        self.set(39, 2, 47, "minecraft:stone_brick_wall")
        self.standing_lantern(39, 3, 47)
        self.set(40, 2, 48, "minecraft:potted_red_tulip", detail=True)
        self.set(39, 2, 48, "minecraft:potted_oxeye_daisy", detail=True)
        self.set(40, 2, 47, "minecraft:potted_cornflower", detail=True)

        # Courtyard Lamp-Posts
        for lx, lz in ((27, 45), (36, 45), (27, 50), (36, 50), (19, 35), (44, 35), (19, 20), (44, 20), (25, 10), (38, 10)):
            self.set(lx, 1, lz, "minecraft:stone_brick_wall")
            self.fill(lx, 2, lz, lx, 3, lz, "minecraft:spruce_fence")
            self.standing_lantern(lx, 4, lz)

        # Archery Training Targets (South-West Bailey)
        self.set(15, 1, 52, "minecraft:hay_block[axis=y]")
        self.set(15, 2, 52, "minecraft:target")
        self.set(16, 1, 52, "minecraft:hay_block[axis=y]")
        self.set(16, 1, 53, "minecraft:barrel[facing=up]")

    # =========================================================================
    # VALIDATOR
    # =========================================================================
    def validate(self):
        errors = []
        for (x, y, z), blk in self.grid.items():
            if not self.in_bounds(x, y, z):
                errors.append(f"OOB: {(x, y, z)}")
            b = base_id(blk)
            if b in ("minecraft:lantern", "minecraft:soul_lantern"):
                if "hanging=true" in blk:
                    above = self.get(x, y + 1, z)
                    ab = base_id(above)
                    if not (is_solid_support(above) or ab in ("minecraft:iron_chain", "minecraft:dark_oak_fence", "minecraft:spruce_fence", "minecraft:oak_fence", "minecraft:iron_bars", "minecraft:stone_brick_wall")):
                        errors.append(f"Floating hanging lantern at {(x,y,z)}, above={above}")
                else:
                    below = self.get(x, y - 1, z)
                    if not is_solid_support(below):
                        errors.append(f"Floating standing lantern at {(x,y,z)}, below={below}")
            elif b in ("minecraft:wall_torch", "minecraft:soul_wall_torch"):
                face = blk.split("facing=")[1].split("]")[0].split(",")[0]
                dx, _, dz = DIR_VEC[OPP[face]]
                if not is_solid_support(self.get(x + dx, y, z + dz)):
                    errors.append(f"Unsupported wall_torch at {(x,y,z)} facing={face}")
            elif b.endswith("_wall_banner"):
                face = blk.split("facing=")[1].split("]")[0].split(",")[0]
                dx, _, dz = DIR_VEC[OPP[face]]
                if not is_solid_support(self.get(x + dx, y, z + dz)):
                    errors.append(f"Unsupported wall_banner at {(x,y,z)} facing={face}, behind={self.get(x+dx,y,z+dz)}")
            elif b == "minecraft:ladder":
                face = blk.split("facing=")[1].split("]")[0].split(",")[0]
                dx, _, dz = DIR_VEC[OPP[face]]
                if not is_solid_support(self.get(x + dx, y, z + dz)):
                    errors.append(f"Unsupported ladder at {(x,y,z)} facing={face}")
            elif b.endswith("_door") and "half=lower" in blk:
                below = self.get(x, y - 1, z)
                above = self.get(x, y + 1, z)
                if not is_solid_support(below):
                    errors.append(f"Unsupported door at {(x,y,z)}, below={below}")
                if base_id(above) != b or "half=upper" not in above:
                    errors.append(f"Incomplete door at {(x,y,z)}, above={above}")
            elif b.endswith("_carpet") or b.endswith("_candle") or b.startswith("minecraft:potted_") or b == "minecraft:cake":
                if not is_solid_support(self.get(x, y - 1, z)):
                    errors.append(f"Unsupported {b} at {(x,y,z)}, below={self.get(x,y-1,z)}")
            elif b == "minecraft:bell" and "attachment=ceiling" in blk:
                if not is_solid_support(self.get(x, y + 1, z)):
                    errors.append(f"Unsupported bell at {(x,y,z)}, above={self.get(x,y+1,z)}")
            elif "_leaves" in b and "persistent=true" not in blk:
                errors.append(f"Non-persistent leaves at {(x,y,z)}")

        for (sx, sy, sz, desc) in self.stairs_check:
            for dy in (1, 2, 3):
                above = self.get(sx, sy + dy, sz)
                if base_id(above) != "minecraft:air":
                    errors.append(f"Low headroom ({desc}) at {(sx, sy+dy, sz)}: {above}")
        return errors

    def compile_commands(self):
        rel_cmds = []
        abs_cmds = [f"kill @e[type=minecraft:armor_stand,x={ORIGIN_X},y={ORIGIN_Y},z={ORIGIN_Z},dx=64,dy=50,dz=64]"]

        # Emit structural ops then detail ops (skipping overwritten dead ops isn't needed; order guarantees exact final state!)
        for op in self.ops + self.detail_ops:
            if op[0] == "fill":
                _, x1, y1, z1, x2, y2, z2, blk = op
                rel_cmds.append(f"fill ~{x1} ~{y1} ~{z1} ~{x2} ~{y2} ~{z2} {blk}")
                abs_cmds.append(f"fill {ORIGIN_X+x1} {ORIGIN_Y+y1} {ORIGIN_Z+z1} {ORIGIN_X+x2} {ORIGIN_Y+y2} {ORIGIN_Z+z2} {blk}")
            elif op[0] == "setblock":
                _, x, y, z, blk = op
                rel_cmds.append(f"setblock ~{x} ~{y} ~{z} {blk}")
                abs_cmds.append(f"setblock {ORIGIN_X+x} {ORIGIN_Y+y} {ORIGIN_Z+z} {blk}")

        for (rx, ry, rz, etype, nbt) in self.entities:
            rel_cmds.append(f"summon {etype} ~{rx} ~{ry} ~{rz} {nbt}")
            abs_cmds.append(f"summon {etype} {ORIGIN_X+rx} {ORIGIN_Y+ry} {ORIGIN_Z+rz} {nbt}")

        return rel_cmds, abs_cmds


def main():
    cb = CastleBuilder()
    cb.build_terrain_and_moat()
    cb.build_curtain_walls()
    cb.build_corner_towers()
    cb.build_gatehouse()
    cb.build_west_bailey_wing()
    cb.build_east_bailey_wing()
    cb.build_keep()
    cb.build_balconies_and_courtyard()

    errors = cb.validate()
    if errors:
        print(f"VALIDATION FAILED ({len(errors)} errors):")
        for e in errors[:40]:
            print("  -", e)
        raise SystemExit(1)

    rel_cmds, abs_cmds = cb.compile_commands()
    out_dir = os.path.dirname(os.path.abspath(__file__))
    mcfunc_path = os.path.join(out_dir, "result.mcfunction")
    with open(mcfunc_path, "w") as f:
        f.write("\n".join(rel_cmds) + "\n")

    batch_size = 500
    batches = [abs_cmds[i:i + batch_size] for i in range(0, len(abs_cmds), batch_size)]
    batches_path = os.path.join(out_dir, "batches.json")
    with open(batches_path, "w") as f:
        json.dump(batches, f)

    print("VALIDATION PASSED! 0 errors.")
    print(f"Total grid blocks: {len(cb.grid):,}")
    print(f"Total entities:    {len(cb.entities)}")
    print(f"Relative cmds:     {len(rel_cmds):,} -> {mcfunc_path}")
    print(f"Absolute batches:  {len(batches)} (size <= {batch_size}) -> {batches_path}")


if __name__ == "__main__":
    main()
