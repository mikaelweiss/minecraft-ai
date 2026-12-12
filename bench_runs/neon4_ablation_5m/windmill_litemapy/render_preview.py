"""Render orthographic and 3/4 isometric previews of result.litematic as a PNG contact sheet."""

from __future__ import annotations

import math
import struct
import zlib
from pathlib import Path

from litemapy import Schematic

OUT_DIR = Path("/Volumes/The Vault/mcai-bench/runs/neon4_ablation_5m/windmill_litemapy")
LITEMATIC = OUT_DIR / "result.litematic"
PNG_OUT = OUT_DIR / "preview.png"

COLORS: dict[str, tuple[int, int, int]] = {
    "minecraft:white_concrete": (235, 238, 242),
    "minecraft:smooth_quartz": (244, 241, 235),
    "minecraft:quartz_block": (240, 237, 230),
    "minecraft:smooth_quartz_slab": (242, 239, 233),
    "minecraft:light_gray_concrete": (155, 160, 165),
    "minecraft:gray_concrete": (82, 88, 95),
    "minecraft:black_concrete": (28, 30, 35),
    "minecraft:cyan_concrete": (35, 138, 155),
    "minecraft:red_concrete": (195, 38, 34),
    "minecraft:red_stained_glass": (220, 45, 45),
    "minecraft:tinted_glass": (60, 68, 82),
    "minecraft:light_blue_stained_glass": (115, 180, 225),
    "minecraft:smooth_stone": (165, 167, 170),
    "minecraft:smooth_stone_slab": (170, 172, 175),
    "minecraft:polished_andesite": (140, 145, 145),
    "minecraft:polished_andesite_stairs": (140, 145, 145),
    "minecraft:polished_deepslate": (68, 71, 78),
    "minecraft:polished_deepslate_slab": (68, 71, 78),
    "minecraft:polished_deepslate_wall": (64, 67, 74),
    "minecraft:deepslate_tiles": (58, 60, 66),
    "minecraft:iron_block": (215, 218, 222),
    "minecraft:iron_bars": (130, 135, 142),
    "minecraft:iron_trapdoor": (205, 208, 212),
    "minecraft:iron_door": (195, 200, 206),
    "minecraft:waxed_copper_block": (195, 112, 82),
    "minecraft:waxed_oxidized_copper": (85, 165, 140),
    "minecraft:lightning_rod": (200, 120, 88),
    "minecraft:end_rod": (248, 245, 225),
    "minecraft:sea_lantern": (175, 235, 235),
    "minecraft:glowstone": (250, 215, 125),
    "minecraft:lantern": (245, 190, 95),
    "minecraft:daylight_detector": (45, 72, 128),
    "minecraft:heavy_weighted_pressure_plate": (200, 204, 210),
    "minecraft:ladder": (160, 125, 80),
    "minecraft:grass_block": (98, 158, 72),
    "minecraft:moss_block": (88, 142, 62),
    "minecraft:moss_carpet": (92, 148, 66),
    "minecraft:dirt": (134, 96, 67),
    "minecraft:coarse_dirt": (120, 88, 62),
    "minecraft:gravel": (135, 132, 128),
    "minecraft:stone": (128, 128, 128),
    "minecraft:andesite": (136, 138, 138),
    "minecraft:cobblestone": (118, 118, 118),
    "minecraft:oak_log": (110, 86, 56),
    "minecraft:birch_log": (222, 218, 210),
    "minecraft:oak_leaves": (66, 124, 48),
    "minecraft:birch_leaves": (92, 145, 68),
    "minecraft:fern": (76, 138, 56),
    "minecraft:tall_grass": (86, 148, 64),
    "minecraft:oxeye_daisy": (240, 240, 220),
    "minecraft:dandelion": (245, 220, 45),
    "minecraft:cornflower": (72, 115, 220),
    "minecraft:azure_bluet": (225, 232, 240),
    "minecraft:white_tulip": (242, 242, 245),
}


def write_png(path: Path, w: int, h: int, rgb: bytearray) -> None:
    def chunk(tag: bytes, data: bytes) -> bytes:
        return (
            struct.pack(">I", len(data))
            + tag
            + data
            + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)
        )

    raw = bytearray()
    stride = w * 3
    for y in range(h):
        raw.append(0)
        raw.extend(rgb[y * stride : (y + 1) * stride])
    ihdr = struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)
    png = (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", ihdr)
        + chunk(b"IDAT", zlib.compress(bytes(raw), 6))
        + chunk(b"IEND", b"")
    )
    path.write_bytes(png)


def render_view(
    blocks: list[tuple[int, int, int, tuple[int, int, int]]],
    pw: int,
    ph: int,
    yaw_deg: float,
    pitch_deg: float,
    scale: float,
    cx: float,
    cy: float,
    cz: float,
    bg_top: tuple[int, int, int] = (145, 195, 245),
    bg_bot: tuple[int, int, int] = (215, 235, 250),
) -> bytearray:
    buf = bytearray(pw * ph * 3)
    zbuf = [-1e9] * (pw * ph)

    # Sky gradient background
    for py in range(ph):
        t = py / max(1, ph - 1)
        r = int(bg_top[0] * (1 - t) + bg_bot[0] * t)
        g = int(bg_top[1] * (1 - t) + bg_bot[1] * t)
        b = int(bg_top[2] * (1 - t) + bg_bot[2] * t)
        row = bytes((r, g, b)) * pw
        buf[py * pw * 3 : (py + 1) * pw * 3] = row

    yaw = math.radians(yaw_deg)
    pitch = math.radians(pitch_deg)
    cyw, syw = math.cos(yaw), math.sin(yaw)
    cpt, spt = math.cos(pitch), math.sin(pitch)

    # Directional sunlight vector
    lx, ly, lz = 0.45, 0.78, 0.43

    rad_px = max(1, int(math.ceil(scale * 0.72)))
    half_w = pw * 0.5
    half_h = ph * 0.55

    for x, y, z, col in blocks:
        dx = x - cx
        dy = y - cy
        dz = z - cz

        # Rotate around Y (yaw)
        rx = dx * cyw + dz * syw
        rz = -dx * syw + dz * cyw
        # Rotate around X (pitch)
        ry = dy * cpt - rz * spt
        depth = dy * spt + rz * cpt

        sx = int(round(half_w + rx * scale))
        sy = int(round(half_h - ry * scale))
        if sx < -rad_px or sx >= pw + rad_px or sy < -rad_px or sy >= ph + rad_px:
            continue

        # Simple directional + ambient height shading
        shade = 0.72 + 0.28 * max(0.0, min(1.0, (y / 90.0) * 0.55 + 0.45))
        # Subtle sunward boost
        shade *= 0.92 + 0.14 * max(-0.4, min(0.8, (dx * lx + dy * ly + dz * lz) / 60.0))
        cr = max(0, min(255, int(col[0] * shade)))
        cg = max(0, min(255, int(col[1] * shade)))
        cb = max(0, min(255, int(col[2] * shade)))

        for oy in range(-rad_px, rad_px + 1):
            py = sy + oy
            if 0 <= py < ph:
                row_idx = py * pw
                for ox in range(-rad_px, rad_px + 1):
                    px = sx + ox
                    if 0 <= px < pw:
                        idx = row_idx + px
                        if depth > zbuf[idx]:
                            zbuf[idx] = depth
                            p3 = idx * 3
                            buf[p3] = cr
                            buf[p3 + 1] = cg
                            buf[p3 + 2] = cb
    return buf


def main() -> None:
    schem = Schematic.load(str(LITEMATIC))
    reg = next(iter(schem.regions.values()))
    w, h, l = reg.width, reg.height, reg.length

    # Collect surface-visible non-air blocks only (fast!)
    blocks: list[tuple[int, int, int, tuple[int, int, int]]] = []
    solid = bytearray(w * h * l)
    ids: list[str] = [""] * (w * h * l)

    def idx(x: int, y: int, z: int) -> int:
        return (x * h + y) * l + z

    for x in range(w):
        for y in range(h):
            for z in range(l):
                bid = reg[x, y, z].id
                if bid != "minecraft:air":
                    i = idx(x, y, z)
                    solid[i] = 1
                    ids[i] = bid

    for x in range(w):
        for y in range(h):
            for z in range(l):
                i = idx(x, y, z)
                if not solid[i]:
                    continue
                exposed = (
                    x == 0
                    or x == w - 1
                    or y == 0
                    or y == h - 1
                    or z == 0
                    or z == l - 1
                    or not solid[idx(x - 1, y, z)]
                    or not solid[idx(x + 1, y, z)]
                    or not solid[idx(x, y - 1, z)]
                    or not solid[idx(x, y + 1, z)]
                    or not solid[idx(x, y, z - 1)]
                    or not solid[idx(x, y, z + 1)]
                )
                if exposed:
                    col = COLORS.get(ids[i], (200, 100, 200))
                    blocks.append((x, y, z, col))

    print(f"Surface voxels: {len(blocks)}")

    pw, ph = 380, 380
    # 4 views: Front, Side, 3/4 Isometric Full, Close-up Base Isometric
    v1 = render_view(blocks, pw, ph, yaw_deg=0, pitch_deg=6, scale=3.5, cx=38, cy=45, cz=30)
    v2 = render_view(blocks, pw, ph, yaw_deg=-90, pitch_deg=6, scale=3.5, cx=38, cy=45, cz=30)
    v3 = render_view(blocks, pw, ph, yaw_deg=-35, pitch_deg=18, scale=3.3, cx=38, cy=44, cz=30)
    v4 = render_view(blocks, pw, ph, yaw_deg=-32, pitch_deg=26, scale=6.2, cx=38, cy=14, cz=33)

    # Combine into 2x2 grid
    gw, gh = pw * 2, ph * 2
    grid = bytearray(gw * gh * 3)
    panels = [(v1, 0, 0), (v2, pw, 0), (v3, 0, ph), (v4, pw, ph)]
    for panel, ox, oy in panels:
        for y in range(ph):
            src0 = y * pw * 3
            dst0 = ((oy + y) * gw + ox) * 3
            grid[dst0 : dst0 + pw * 3] = panel[src0 : src0 + pw * 3]

    write_png(PNG_OUT, gw, gh, grid)
    print(f"Wrote {PNG_OUT}")


if __name__ == "__main__":
    main()
