import math
import mcschematic

OUT_DIR = "/Volumes/The Vault/mcai-bench/runs/neon4_ablation_5m/windmill_mcschematic-full"

# World coordinate grid (all x, y, z >= 0)
W = 45   # X: 0..44
D = 37   # Z: 0..36
H = 66   # Y: 0..65

CX = 22  # Tower & rotor center X
CZ = 16  # Tower center Z
Y_GROUND = 2

# Hub & rotor geometry
HUB_Y = 43
BLADE_Z = 24
BLADE_LEN = 20.5


def clamp(v, lo, hi):
    return max(lo, min(hi, v))


class Builder:
    def __init__(self):
        self.blocks = {}

    def set(self, x, y, z, block):
        xi, yi, zi = int(round(x)), int(round(y)), int(round(z))
        if 0 <= xi < W and 0 <= yi < H and 0 <= zi < D:
            self.blocks[(xi, yi, zi)] = block

    def get(self, x, y, z):
        return self.blocks.get((int(round(x)), int(round(y)), int(round(z))), "minecraft:air")

    def fill(self, x0, y0, z0, x1, y1, z1, block):
        for x in range(min(x0, x1), max(x0, x1) + 1):
            for y in range(min(y0, y1), max(y0, y1) + 1):
                for z in range(min(z0, z1), max(z0, z1) + 1):
                    self.set(x, y, z, block)

    def clear(self, x0, y0, z0, x1, y1, z1):
        self.fill(x0, y0, z0, x1, y1, z1, "minecraft:air")

    def build_terrain_and_plaza(self):
        # Solid base layers y=0..2
        for x in range(W):
            for z in range(D):
                self.set(x, 0, z, "minecraft:stone")
                self.set(x, 1, z, "minecraft:dirt")
                n = math.sin(x * 0.29) * math.cos(z * 0.25) + math.sin((x + z) * 0.17)
                if n > 0.72:
                    self.set(x, Y_GROUND, z, "minecraft:moss_block")
                else:
                    self.set(x, Y_GROUND, z, "minecraft:grass_block")

        # Gentle sculpted meadow berms in rear corners
        for x in range(W):
            for z in range(D):
                d_left = math.hypot((x - 3) * 0.65, (z - 3) * 0.85)
                d_right = math.hypot((x - 41) * 0.65, (z - 3) * 0.85)
                if d_left < 6.4 or d_right < 6.4:
                    self.set(x, Y_GROUND, z, "minecraft:dirt")
                    self.set(x, Y_GROUND + 1, z, "minecraft:grass_block")
                if d_left < 3.2 or d_right < 3.2:
                    self.set(x, Y_GROUND + 1, z, "minecraft:dirt")
                    self.set(x, Y_GROUND + 2, z, "minecraft:grass_block")

        # Main architectural concrete plaza (chamfered modern terrace)
        for x in range(6, 39):
            for z in range(7, 29):
                dx = abs(x - CX)
                dz = abs(z - 17)
                if dx + dz <= 22 and dx <= 16 and dz <= 11:
                    self.set(x, 1, z, "minecraft:stone")
                    if dx == 16 or dz == 11 or dx + dz == 22:
                        self.set(x, Y_GROUND, z, "minecraft:gray_concrete")
                    elif (x - CX) % 4 == 0 or (z - CZ) % 4 == 0:
                        self.set(x, Y_GROUND, z, "minecraft:smooth_stone")
                    else:
                        self.set(x, Y_GROUND, z, "minecraft:polished_andesite")

        # Raised octagonal foundation terrace around pavilion & tower (y=3 edge)
        for x in range(10, 35):
            for z in range(9, 25):
                dx = abs(x - CX)
                dz = abs(z - CZ)
                if dx <= 12 and dz <= 8 and (dx * 0.7 + dz <= 12.5):
                    self.set(x, Y_GROUND, z, "minecraft:smooth_stone")
                    if dx == 12 or dz == 8 or (dx * 0.7 + dz > 11.7):
                        self.set(x, Y_GROUND + 1, z, "minecraft:smooth_stone_slab[type=bottom]")

        # Reinforced circular pedestal base directly under tower (fits cleanly inside pavilion footprint)
        for x in range(CX - 5, CX + 6):
            for z in range(CZ - 5, CZ + 6):
                r = math.hypot(x - CX, z - CZ)
                if r <= 4.9:
                    self.set(x, Y_GROUND, z, "minecraft:gray_concrete")
                    self.set(x, Y_GROUND + 1, z, "minecraft:light_gray_concrete")

        # Front architectural walkway & service drive (z=28..36)
        for z in range(28, D):
            for x in range(CX - 3, CX + 4):
                self.set(x, 1, z, "minecraft:stone")
                if x in (CX - 3, CX + 3):
                    self.set(x, Y_GROUND, z, "minecraft:polished_deepslate")
                elif x == CX and z % 2 == 0:
                    self.set(x, Y_GROUND, z, "minecraft:smooth_quartz")
                elif (x + z) % 3 == 0:
                    self.set(x, Y_GROUND, z, "minecraft:andesite")
                else:
                    self.set(x, Y_GROUND, z, "minecraft:smooth_stone")

        # Compact EV / maintenance service bay off right side of driveway (x=26..31, z=30..34)
        for x in range(26, 32):
            for z in range(30, 35):
                self.set(x, 1, z, "minecraft:stone")
                if x == 31 or z in (30, 34):
                    self.set(x, Y_GROUND, z, "minecraft:gray_concrete")
                else:
                    self.set(x, Y_GROUND, z, "minecraft:polished_deepslate")
        # White stall line
        for z in range(31, 34):
            self.set(26, Y_GROUND, z, "minecraft:white_concrete")
        # Sleek EV charging pedestal at x=31, z=32
        self.set(31, Y_GROUND + 1, 32, "minecraft:white_concrete")
        self.set(31, Y_GROUND + 2, 32, "minecraft:cyan_concrete")
        self.set(31, Y_GROUND + 3, 32, "minecraft:polished_deepslate_slab[type=bottom]")

        # Low landscaped planter borders flanking front terrace steps
        for x in range(13, 18):
            self.set(x, Y_GROUND + 1, 24, "minecraft:polished_deepslate")
            self.set(x, Y_GROUND + 2, 24, "minecraft:azalea_leaves[persistent=true]" if x % 2 == 0 else "minecraft:flowering_azalea_leaves[persistent=true]")
        for x in range(26, 28):
            self.set(x, Y_GROUND + 1, 24, "minecraft:polished_deepslate")
            self.set(x, Y_GROUND + 2, 24, "minecraft:azalea_leaves[persistent=true]")

        # Sleek modern path bollard lights
        bollards = [
            (CX - 4, 34), (CX - 4, 30),
            (CX + 4, 35),
            (10, 26), (34, 26),
            (8, 12), (36, 12),
        ]
        for bx, bz in bollards:
            base_y = Y_GROUND
            if self.get(bx, Y_GROUND + 1, bz) != "minecraft:air":
                base_y = Y_GROUND + 1
            self.set(bx, base_y + 1, bz, "minecraft:polished_deepslate_wall")
            self.set(bx, base_y + 2, bz, "minecraft:lantern[hanging=false]")

    def build_pavilion(self):
        """Modern cantilevered concrete, warm oak, and panoramic glass control & visitor pavilion."""
        x0, x1 = 11, 33
        z0, z1 = 10, 21
        y_floor = 3
        y_ceil = 8

        # Polished stone & quartz interior floor
        self.fill(x0, y_floor, z0, x1, y_floor, z1, "minecraft:polished_andesite")
        self.fill(x0 + 1, y_floor, z0 + 1, x1 - 1, y_floor, z1 - 1, "minecraft:smooth_quartz")
        self.clear(x0 + 1, y_floor + 1, z0 + 1, x1 - 1, y_ceil - 1, z1 - 1)

        # Charcoal steel structural columns
        cols = [
            (x0, z0), (x1, z0), (x0, z1), (x1, z1),
            (16, z0), (28, z0), (16, z1), (28, z1),
            (x0, 15), (x1, 15),
        ]
        for cx, cz in cols:
            self.fill(cx, y_floor, cz, cx, y_ceil, cz, "minecraft:gray_concrete")

        # Expansive panoramic glass curtain walls (floor-to-ceiling feel with slim base sill)
        for x in range(x0 + 1, x1):
            for z in (z0, z1):
                if (x, z) in cols:
                    continue
                self.set(x, y_floor + 1, z, "minecraft:light_gray_stained_glass")
                for y in range(y_floor + 2, y_ceil):
                    self.set(x, y, z, "minecraft:light_gray_stained_glass")

        for z in range(z0 + 1, z1):
            for x in (x0, x1):
                if (x, z) in cols:
                    continue
                # Low concrete knee wall on side wings for interior desk/bench backing
                self.set(x, y_floor + 1, z, "minecraft:light_gray_concrete")
                for y in range(y_floor + 2, y_ceil):
                    self.set(x, y, z, "minecraft:light_gray_stained_glass")

        # Warm Nordic vertical oak architectural louvers framing the front-left & rear corners
        for y in range(y_floor + 1, y_ceil):
            for lx in (12, 14):
                self.set(lx, y, z1, "minecraft:stripped_oak_log[axis=y]")
                self.set(lx, y, z0, "minecraft:stripped_oak_log[axis=y]")
            self.set(32, y, z1, "minecraft:stripped_oak_log[axis=y]")
            self.set(32, y, z0, "minecraft:stripped_oak_log[axis=y]")

        # Main visitor & technician double glass-framed entrance on right-front wing (x=29..30, z=21)
        self.clear(29, y_floor + 1, z1, 30, y_floor + 3, z1)
        self.set(29, y_floor + 1, z1, "minecraft:dark_oak_door[facing=north,half=lower,hinge=left,open=false]")
        self.set(29, y_floor + 2, z1, "minecraft:dark_oak_door[facing=north,half=upper,hinge=left,open=false]")
        self.set(30, y_floor + 1, z1, "minecraft:dark_oak_door[facing=north,half=lower,hinge=right,open=false]")
        self.set(30, y_floor + 2, z1, "minecraft:dark_oak_door[facing=north,half=upper,hinge=right,open=false]")
        self.set(29, y_floor + 3, z1, "minecraft:light_gray_stained_glass")
        self.set(30, y_floor + 3, z1, "minecraft:light_gray_stained_glass")

        # Entry terrace steps + sleek cantilevered entrance canopy over doorway (x=28..31, z=22..24)
        self.fill(28, y_floor, z1 + 1, 31, y_floor, z1 + 2, "minecraft:smooth_stone")
        self.fill(28, y_floor, z1 + 3, 31, y_floor, z1 + 3, "minecraft:smooth_stone_slab[type=bottom]")
        # Slim steel canopy support posts at z=23
        for y in range(y_floor + 1, y_ceil):
            self.set(28, y, z1 + 2, "minecraft:iron_bars")
            self.set(31, y, z1 + 2, "minecraft:iron_bars")
        # Canopy roof with symmetric recessed lighting & warm oak soffit
        self.fill(28, y_ceil, z1 + 1, 31, y_ceil, z1 + 3, "minecraft:gray_concrete")
        self.set(29, y_ceil, z1 + 1, "minecraft:oak_planks")
        self.set(30, y_ceil, z1 + 1, "minecraft:oak_planks")
        self.set(29, y_ceil, z1 + 2, "minecraft:sea_lantern")
        self.set(30, y_ceil, z1 + 2, "minecraft:sea_lantern")

        # Cantilevered flat architectural roof with crisp charcoal fascia + white deck
        self.fill(x0 - 1, y_ceil, z0 - 1, x1 + 1, y_ceil, z1 + 1, "minecraft:gray_concrete")
        self.fill(x0, y_ceil, z0, x1, y_ceil, z1, "minecraft:white_concrete")
        # Warm oak underside trim strip just inside front soffit
        for x in range(x0, x1 + 1):
            self.set(x, y_ceil, z1 + 1, "minecraft:gray_concrete")
            self.set(x, y_ceil + 1, z0 - 1, "minecraft:polished_deepslate_slab[type=bottom]")
            self.set(x, y_ceil + 1, z1 + 1, "minecraft:polished_deepslate_slab[type=bottom]")
        for z in range(z0 - 1, z1 + 2):
            self.set(x0 - 1, y_ceil + 1, z, "minecraft:polished_deepslate_slab[type=bottom]")
            self.set(x1 + 1, y_ceil + 1, z, "minecraft:polished_deepslate_slab[type=bottom]")
        # Extend parapet cap over canopy
        for x in range(28, 32):
            self.set(x, y_ceil + 1, z1 + 3, "minecraft:polished_deepslate_slab[type=bottom]")
        self.set(28, y_ceil + 1, z1 + 2, "minecraft:polished_deepslate_slab[type=bottom]")
        self.set(31, y_ceil + 1, z1 + 2, "minecraft:polished_deepslate_slab[type=bottom]")

        # Rooftop solar photovoltaic arrays on both wings (y=9)
        for sx in range(12, 17):
            for sz in range(12, 19):
                if sz in (12, 13, 15, 16, 18):
                    self.set(sx, y_ceil + 1, sz, "minecraft:daylight_detector[inverted=true]")
        for sx in range(28, 33):
            for sz in range(12, 19):
                if sz in (12, 13, 15, 16, 18):
                    self.set(sx, y_ceil + 1, sz, "minecraft:daylight_detector[inverted=true]")

        # Recessed interior ceiling lighting
        for lx, lz in [(13, 13), (13, 18), (30, 13), (30, 18), (22, 11), (22, 20)]:
            self.set(lx, y_ceil, lz, "minecraft:sea_lantern")

        # Left wing: SCADA Operations Console Desk, telemetry wall, and switchgear racks
        for z in range(12, 16):
            self.set(12, y_floor + 1, z, "minecraft:quartz_stairs[facing=east,half=top]")
            self.set(12, y_floor + 2, z, "minecraft:black_concrete")
        self.set(12, y_floor + 3, 13, "minecraft:cyan_concrete")
        self.set(12, y_floor + 3, 14, "minecraft:cyan_concrete")
        self.set(13, y_floor + 1, 13, "minecraft:dark_oak_stairs[facing=west,half=bottom]")
        self.set(13, y_floor + 1, 14, "minecraft:dark_oak_stairs[facing=west,half=bottom]")
        for x in (13, 14, 15):
            self.set(x, y_floor + 1, 11, "minecraft:iron_block")
            self.set(x, y_floor + 2, 11, "minecraft:observer[facing=south]")
            self.set(x, y_floor + 3, 11, "minecraft:iron_block")

        # Right wing: Visitor exhibition seating, oak display counter, and indoor greenery
        self.set(31, y_floor + 1, 12, "minecraft:stripped_oak_log[axis=y]")
        self.set(31, y_floor + 1, 13, "minecraft:oak_stairs[facing=west,half=bottom]")
        self.set(31, y_floor + 1, 14, "minecraft:oak_stairs[facing=west,half=bottom]")
        self.set(31, y_floor + 1, 15, "minecraft:stripped_oak_log[axis=y]")
        self.set(32, y_floor + 1, 19, "minecraft:polished_deepslate")
        self.set(32, y_floor + 2, 19, "minecraft:flowering_azalea_leaves[persistent=true]")

    def build_substation(self):
        """Industrial step-up transformer pad on the west side of the plaza."""
        self.fill(3, 1, 14, 8, 1, 21, "minecraft:stone")
        self.fill(3, Y_GROUND, 14, 8, Y_GROUND, 21, "minecraft:gray_concrete")
        self.fill(4, Y_GROUND, 15, 7, Y_GROUND, 20, "minecraft:smooth_stone")

        # Perimeter connected iron_bars security fence
        for y in (Y_GROUND + 1, Y_GROUND + 2):
            for x in range(4, 8):
                self.set(x, y, 14, "minecraft:iron_bars[east=true,west=true]")
                self.set(x, y, 21, "minecraft:iron_bars[east=true,west=true]")
            for z in range(15, 21):
                self.set(3, y, z, "minecraft:iron_bars[north=true,south=true]")
                if z not in (18, 19):
                    n_conn = "true" if z - 1 not in (18, 19) else "false"
                    s_conn = "true" if z + 1 not in (18, 19) else "false"
                    self.set(8, y, z, f"minecraft:iron_bars[north={n_conn},south={s_conn}]")
            # Corners
            self.set(3, y, 14, "minecraft:iron_bars[east=true,south=true]")
            self.set(8, y, 14, "minecraft:iron_bars[west=true,south=true]")
            self.set(3, y, 21, "minecraft:iron_bars[east=true,north=true]")
            self.set(8, y, 21, "minecraft:iron_bars[west=true,north=true]")

        # Step-up transformer body + copper cooling fins + HV bushings
        self.fill(5, Y_GROUND + 1, 16, 6, Y_GROUND + 2, 18, "minecraft:waxed_oxidized_copper")
        self.fill(5, Y_GROUND + 3, 16, 6, Y_GROUND + 3, 18, "minecraft:gray_concrete")
        for z in (16, 18):
            self.set(4, Y_GROUND + 1, z, "minecraft:waxed_copper_block")
            self.set(4, Y_GROUND + 2, z, "minecraft:waxed_copper_block")
        for z in (16, 17, 18):
            self.set(5, Y_GROUND + 4, z, "minecraft:lightning_rod[facing=up]")
        self.set(6, Y_GROUND + 4, 17, "minecraft:end_rod[facing=up]")

    def tower_radius(self, y):
        """Clean stepped cylindrical tubular steel tower profile (no stray 1-block cardinal spikes)."""
        if y <= 11:
            return 4.35   # Diameter 9, crisp 3-wide octagonal-cylindrical base
        elif y <= 20:
            return 3.62   # Diameter 7, full rounded cylinder
        elif y <= 29:
            return 3.22   # Diameter 7, sleek chamfered cylinder
        elif y <= 38:
            return 2.55   # Diameter 5, full rounded upper shaft
        else:
            return 2.25   # Top yaw bearing collar

    def build_tower(self):
        """Sleek tapered white tubular steel tower with welded flange seams and internal ladder shaft."""
        for y in range(3, 41):
            r_out = self.tower_radius(y)
            r_in = max(1.15, r_out - 1.15)
            is_flange = y in (12, 21, 30)
            is_roof_collar = y == 9
            is_yaw_ring = y in (39, 40)

            for x in range(CX - 6, CX + 7):
                for z in range(CZ - 6, CZ + 7):
                    d = math.hypot(x - CX, z - CZ)
                    if d <= r_out:
                        if d < r_in and y < 40:
                            self.set(x, y, z, "minecraft:air")
                        else:
                            if is_yaw_ring:
                                self.set(x, y, z, "minecraft:gray_concrete" if y == 40 else "minecraft:light_gray_concrete")
                            elif is_roof_collar:
                                # Clean architectural charcoal flashing ring where tower exits pavilion roof
                                self.set(x, y, z, "minecraft:gray_concrete")
                            elif is_flange:
                                # Subtle horizontal welded tubular section seam
                                self.set(x, y, z, "minecraft:smooth_quartz")
                            else:
                                self.set(x, y, z, "minecraft:white_concrete")

        # Weatherproof flashing collar flange slightly outside tower on pavilion roof (y=9)
        for x in range(CX - 5, CX + 6):
            for z in range(CZ - 5, CZ + 6):
                d = math.hypot(x - CX, z - CZ)
                if 3.9 < d <= 4.75:
                    self.set(x, 9, z, "minecraft:polished_deepslate_slab[type=bottom]")

        # Steel entry doorway into the hollow tower from inside the right pavilion wing
        for x in range(CX + 2, CX + 6):
            self.set(x, 3, CZ, "minecraft:smooth_stone")
            for y in (4, 5, 6):
                self.set(x, y, CZ, "minecraft:air")
        for dz in (-1, 1):
            for y in (4, 5, 6):
                self.set(CX + 4, y, CZ + dz, "minecraft:gray_concrete")
        self.set(CX + 4, 6, CZ, "minecraft:gray_concrete")
        self.set(CX + 4, 4, CZ, "minecraft:iron_door[facing=west,half=lower,hinge=left,open=false]")
        self.set(CX + 4, 5, CZ, "minecraft:iron_door[facing=west,half=upper,hinge=left,open=false]")
        self.set(CX + 5, 5, CZ - 1, "minecraft:stone_button[face=wall,facing=east]")

        # Continuous vertical maintenance ladder with solid concrete spine backing & flush recessed lighting
        for y in range(4, 41):
            if y in (13, 21, 29, 37):
                # Flush light embedded directly into the solid backing column (0 floating blocks!)
                self.set(CX, y, CZ - 2, "minecraft:sea_lantern")
            else:
                self.set(CX, y, CZ - 2, "minecraft:light_gray_concrete")
            self.set(CX, y, CZ - 1, "minecraft:ladder[facing=south]")

        # Intermediate maintenance deck landings at y=11, 19, 27, 35
        for py in (11, 19, 27, 35):
            r_in = self.tower_radius(py) - 1.0
            for x in range(CX - 3, CX + 4):
                for z in range(CZ - 3, CZ + 4):
                    if math.hypot(x - CX, z - CZ) < r_in:
                        if (x, z) != (CX, CZ - 1):
                            self.set(x, py, z, "minecraft:smooth_stone_slab[type=top]")

        # Base floor inside tower
        for x in range(CX - 3, CX + 4):
            for z in range(CZ - 3, CZ + 4):
                if math.hypot(x - CX, z - CZ) <= 3.5:
                    self.set(x, 3, z, "minecraft:polished_andesite")

    def build_nacelle_and_spinner(self):
        """Aerodynamic modern fiberglass nacelle housing, internal generator room, rooftop sensors & red aviation beacon, and bullet spinner."""
        for z in range(8, 23):
            if z == 8:
                rx, ry = 1.4, 1.4
            elif z == 9:
                rx, ry = 2.15, 2.05
            elif z == 10:
                rx, ry = 2.75, 2.55
            elif z <= 19:
                rx, ry = 3.15, 2.95
            elif z == 20:
                rx, ry = 2.85, 2.75
            elif z == 21:
                rx, ry = 2.45, 2.45
            else:
                rx, ry = 2.05, 2.05

            for x in range(CX - 4, CX + 5):
                for y in range(HUB_Y - 3, HUB_Y + 4):
                    dx = (x - CX) / rx
                    dy = (y - HUB_Y) / ry
                    dist = (abs(dx) ** 2.6 + abs(dy) ** 2.6) ** (1.0 / 2.6)
                    if dist <= 1.0:
                        if 12 <= z <= 19 and dist <= 0.62 and y >= HUB_Y - 1:
                            self.set(x, y, z, "minecraft:air")
                        else:
                            if y == HUB_Y and abs(x - CX) >= 2 and 11 <= z <= 19:
                                if z in (11, 12, 13, 14):
                                    self.set(x, y, z, "minecraft:gray_concrete")
                                else:
                                    self.set(x, y, z, "minecraft:light_gray_concrete")
                            elif y == HUB_Y - 3:
                                self.set(x, y, z, "minecraft:light_gray_concrete")
                            elif z == 22:
                                self.set(x, y, z, "minecraft:gray_concrete")
                            else:
                                self.set(x, y, z, "minecraft:white_concrete")

        # Keep tower ladder hatch opening cleanly into the nacelle floor
        self.set(CX, 40, CZ - 1, "minecraft:ladder[facing=south]")
        self.set(CX, 41, CZ - 1, "minecraft:air")
        self.set(CX, 42, CZ - 1, "minecraft:air")

        # Nacelle interior machinery: copper generator coils, gearbox, main drive shaft, lighting
        self.fill(CX - 1, HUB_Y - 2, 12, CX + 1, HUB_Y - 2, 19, "minecraft:polished_andesite")
        self.set(CX, HUB_Y - 2, CZ - 1, "minecraft:air")
        self.fill(CX - 1, HUB_Y - 1, 12, CX + 1, HUB_Y + 1, 13, "minecraft:waxed_copper_block")
        self.set(CX, HUB_Y, 14, "minecraft:iron_block")
        for z in range(16, 21):
            self.set(CX, HUB_Y, z, "minecraft:iron_block")
        self.set(CX, HUB_Y + 1, 17, "minecraft:sea_lantern")

        # Rear nacelle service observation window & cooling grille
        self.set(CX, HUB_Y, 8, "minecraft:gray_concrete")
        self.set(CX, HUB_Y + 1, 9, "minecraft:black_stained_glass")
        self.set(CX - 1, HUB_Y, 9, "minecraft:gray_concrete")
        self.set(CX + 1, HUB_Y, 9, "minecraft:gray_concrete")

        # Sleek beveled top aerodynamic chamfers along nacelle roof
        for z in range(10, 21):
            self.set(CX - 2, HUB_Y + 3, z, "minecraft:smooth_quartz_slab[type=bottom]")
            self.set(CX + 2, HUB_Y + 3, z, "minecraft:smooth_quartz_slab[type=bottom]")

        # Nacelle rooftop connected steel safety handrails
        for z in range(13, 19):
            n_c = "true" if z > 13 else "false"
            s_c = "true" if z < 18 else "false"
            self.set(CX - 1, HUB_Y + 4, z, f"minecraft:iron_bars[north={n_c},south={s_c}]")
            self.set(CX + 1, HUB_Y + 4, z, f"minecraft:iron_bars[north={n_c},south={s_c}]")

        # Rear meteorological anemometer & lightning mast (z=10)
        self.set(CX, HUB_Y + 3, 10, "minecraft:gray_concrete")
        self.set(CX, HUB_Y + 4, 10, "minecraft:iron_bars")
        self.set(CX, HUB_Y + 5, 10, "minecraft:iron_bars")
        self.set(CX, HUB_Y + 6, 10, "minecraft:lightning_rod[facing=up]")
        self.set(CX - 1, HUB_Y + 5, 10, "minecraft:end_rod[facing=west]")
        self.set(CX + 1, HUB_Y + 5, 10, "minecraft:end_rod[facing=east]")

        # Crisp red aviation obstruction warning beacon (z=13)
        self.set(CX, HUB_Y + 3, 13, "minecraft:gray_concrete")
        self.set(CX, HUB_Y + 4, 13, "minecraft:iron_bars")
        self.set(CX, HUB_Y + 5, 13, "minecraft:red_concrete")
        self.set(CX, HUB_Y + 6, 13, "minecraft:red_stained_glass")

        # Aerodynamic bullet-shaped Nose Cone (Spinner) at z=23..27
        spinner_profile = [
            (23, 2.30),
            (24, 2.25),
            (25, 1.90),
            (26, 1.45),
            (27, 0.85),
        ]
        for z, r in spinner_profile:
            for x in range(CX - 3, CX + 4):
                for y in range(HUB_Y - 3, HUB_Y + 4):
                    d = math.hypot(x - CX, y - HUB_Y)
                    if d <= r:
                        if z == 23 and d > 1.75:
                            self.set(x, y, z, "minecraft:light_gray_concrete")
                        else:
                            self.set(x, y, z, "minecraft:white_concrete")

    def build_blades(self):
        """Three sleek tapered, pitched modern wind turbine blades spaced 120 degrees apart with red aviation wingtips."""
        # Angles chosen so ALL THREE blades have crisp, unobstructed silhouettes in Front, Side, ISO SE, and ISO NW views!
        angles_deg = [350.0, 110.0, 230.0]

        for deg in angles_deg:
            rad = math.radians(deg)
            ux = math.sin(rad)
            uy = math.cos(rad)
            px = math.cos(rad)
            py = -math.sin(rad)

            steps = 240
            for i in range(steps + 1):
                s = (i / steps) * BLADE_LEN
                t = s / BLADE_LEN

                if s < 1.6:
                    continue

                if t < 0.13:
                    chord_lead = 0.62
                    chord_trail = 0.62
                    thick = 0.68
                    twist_z = 0.0
                else:
                    u = (t - 0.13) / 0.87
                    shoulder = math.sin(min(1.0, u * 4.2) * (math.pi / 2.0))
                    taper = (1.0 - u) ** 0.90
                    chord_lead = 0.42 * taper + 0.14
                    chord_trail = (2.25 * shoulder * taper) + 0.14
                    thick = 0.72 * (1.0 - 0.68 * u)
                    twist_z = -0.36 * (1.0 - 0.35 * u)

                z_center = BLADE_Z + 0.03 * s

                c_steps = max(2, int((chord_lead + chord_trail) * 4))
                for ci in range(c_steps + 1):
                    c = -chord_lead + (chord_lead + chord_trail) * (ci / c_steps)
                    c_norm = (c + chord_lead) / max(0.01, chord_lead + chord_trail)
                    local_thick = thick * (math.sin(clamp(c_norm, 0.0, 1.0) * math.pi) ** 0.65)
                    dz_pitch = c * twist_z

                    t_samples = [-local_thick, 0.0, local_thick] if local_thick > 0.35 else [0.0]
                    for tz in t_samples:
                        bx = CX + ux * s + px * c
                        by = HUB_Y + uy * s + py * c
                        bz = z_center + dz_pitch + tz

                        if s < 2.85:
                            mat = "minecraft:light_gray_concrete"
                        elif (0.78 <= t <= 0.85) or (t >= 0.92):
                            mat = "minecraft:red_concrete"
                        elif c_norm > 0.80 and t < 0.75:
                            mat = "minecraft:smooth_quartz"
                        else:
                            mat = "minecraft:white_concrete"

                        self.set(bx, by, bz, mat)

            # Guarantee unbroken 6-connected structural rib from spinner to blade tip
            prev = None
            for i in range(steps + 1):
                s = (i / steps) * BLADE_LEN
                if s < 1.8:
                    continue
                t = s / BLADE_LEN
                bx = int(round(CX + ux * s))
                by = int(round(HUB_Y + uy * s))
                bz = int(round(BLADE_Z + 0.03 * s))
                mat = "minecraft:red_concrete" if ((0.78 <= t <= 0.85) or (t >= 0.92)) else (
                    "minecraft:light_gray_concrete" if s < 2.85 else "minecraft:white_concrete"
                )
                if prev is not None:
                    px0, py0, pz0 = prev
                    if abs(bx - px0) + abs(by - py0) + abs(bz - pz0) > 1:
                        self.set(bx, py0, pz0, mat)
                        if bz != pz0:
                            self.set(bx, by, pz0, mat)
                self.set(bx, by, bz, mat)
                prev = (bx, by, bz)

    def build_landscaping_details(self):
        """Modern architectural birch trees, meadow wildflowers, outdoor info kiosk, and wind telemetry mast."""
        trees = [
            (4, 5, 5, "birch"),
            (40, 5, 6, "birch"),
            (39, 29, 5, "oak"),
            (5, 31, 4, "birch"),
        ]
        for tx, tz, th, species in trees:
            gy = Y_GROUND
            for y in range(Y_GROUND + 3, Y_GROUND - 1, -1):
                if self.get(tx, y, tz) in ("minecraft:grass_block", "minecraft:moss_block", "minecraft:dirt"):
                    gy = y
                    break
            log_blk = f"minecraft:{species}_log[axis=y]"
            leaf_blk = f"minecraft:{species}_leaves[persistent=true]"
            for y in range(gy + 1, gy + 1 + th):
                self.set(tx, y, tz, log_blk)
            top_y = gy + th
            for dx in range(-2, 3):
                for dy in range(-2, 3):
                    for dz in range(-2, 3):
                        # Organic rounded crown
                        r = math.hypot(dx, dz) + abs(dy) * 0.9
                        jitter = ((tx * 7 + dx * 3 + dz * 5 + dy * 11) % 5) * 0.08
                        if r <= 2.45 + jitter and (dy > -2 or abs(dx) + abs(dz) <= 2):
                            lx, ly, lz = tx + dx, top_y + dy, tz + dz
                            if self.get(lx, ly, lz) == "minecraft:air":
                                self.set(lx, ly, lz, leaf_blk)

        # Wind-park micro-telemetry weather mast near right-front plaza corner (x=37, z=24)
        self.set(37, Y_GROUND, 24, "minecraft:smooth_stone")
        self.set(37, Y_GROUND + 1, 24, "minecraft:polished_deepslate_wall")
        self.set(37, Y_GROUND + 2, 24, "minecraft:iron_bars")
        self.set(37, Y_GROUND + 3, 24, "minecraft:iron_bars")
        self.set(37, Y_GROUND + 4, 24, "minecraft:iron_bars")
        self.set(37, Y_GROUND + 5, 24, "minecraft:lightning_rod[facing=up]")
        self.set(36, Y_GROUND + 3, 24, "minecraft:white_concrete")
        self.set(36, Y_GROUND + 4, 24, "minecraft:daylight_detector[inverted=true]")

        # Natural meadow wildflowers & short grass
        flowers = [
            "minecraft:short_grass",
            "minecraft:short_grass",
            "minecraft:short_grass",
            "minecraft:oxeye_daisy",
            "minecraft:cornflower",
            "minecraft:white_tulip",
        ]
        for x in range(1, W - 1):
            for z in range(1, D - 1):
                h = (x * 73856093 ^ z * 19349663) & 0xFFFF
                if h % 10 != 0:
                    continue
                for y in range(Y_GROUND + 2, Y_GROUND - 1, -1):
                    below = self.get(x, y, z)
                    above = self.get(x, y + 1, z)
                    if below in ("minecraft:grass_block", "minecraft:moss_block") and above == "minecraft:air":
                        self.set(x, y + 1, z, flowers[(h // 10) % len(flowers)])
                        break

        # Outdoor modern architectural turbine display kiosk beside walkway (x=15..16, z=29)
        self.set(15, Y_GROUND + 1, 29, "minecraft:polished_deepslate_wall")
        self.set(16, Y_GROUND + 1, 29, "minecraft:polished_deepslate_wall")
        self.set(15, Y_GROUND + 2, 29, "minecraft:black_concrete")
        self.set(16, Y_GROUND + 2, 29, "minecraft:cyan_concrete")
        self.set(15, Y_GROUND + 3, 29, "minecraft:polished_deepslate_slab[type=bottom]")
        self.set(16, Y_GROUND + 3, 29, "minecraft:polished_deepslate_slab[type=bottom]")

    def save(self, name="result"):
        schem = mcschematic.MCSchematic()
        count = 0
        for (x, y, z), block in self.blocks.items():
            if block != "minecraft:air":
                schem.setBlock((x, y, z), block)
                count += 1
        schem.save(OUT_DIR, name, mcschematic.Version.JE_1_21_5)
        print(f"Saved {name}.schem with {count} non-air blocks (bounds 0..{W-1}, 0..{H-1}, 0..{D-1})")


def main():
    b = Builder()
    b.build_terrain_and_plaza()
    b.build_pavilion()
    b.build_substation()
    b.build_tower()
    b.build_nacelle_and_spinner()
    b.build_blades()
    b.build_landscaping_details()
    b.save("result")


if __name__ == "__main__":
    main()
