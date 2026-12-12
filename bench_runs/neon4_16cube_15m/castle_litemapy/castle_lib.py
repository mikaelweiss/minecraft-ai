import math
from litemapy import Region, BlockState, Schematic

W, H, L = 74, 48, 79

OPPOSITE = {
    "north": "south",
    "south": "north",
    "east": "west",
    "west": "east",
    "up": "down",
    "down": "up",
}

DIR_DELTA = {
    "north": (0, 0, -1),
    "south": (0, 0, 1),
    "east": (1, 0, 0),
    "west": (-1, 0, 0),
}

# 90 deg CCW (left) and CW (right) when looking in facing direction
LEFT_OF = {
    "north": "west",
    "south": "east",
    "east": "north",
    "west": "south",
}
RIGHT_OF = {
    "north": "east",
    "south": "west",
    "east": "south",
    "west": "north",
}

AIR = BlockState("minecraft:air")

NON_SOLID_IDS = {
    "minecraft:air",
    "minecraft:cave_air",
    "minecraft:void_air",
    "minecraft:water",
    "minecraft:torch",
    "minecraft:wall_torch",
    "minecraft:lantern",
    "minecraft:soul_lantern",
    "minecraft:red_carpet",
    "minecraft:yellow_carpet",
    "minecraft:white_carpet",
    "minecraft:brown_carpet",
    "minecraft:green_carpet",
    "minecraft:blue_carpet",
    "minecraft:gray_carpet",
    "minecraft:light_gray_carpet",
    "minecraft:short_grass",
    "minecraft:poppy",
    "minecraft:dandelion",
    "minecraft:oxeye_daisy",
    "minecraft:fern",
    "minecraft:sweet_berry_bush",
    "minecraft:flower_pot",
    "minecraft:potted_fern",
    "minecraft:potted_red_tulip",
    "minecraft:potted_oxeye_daisy",
    "minecraft:potted_spruce_sapling",
    "minecraft:potted_azalea_bush",
    "minecraft:white_candle",
    "minecraft:red_candle",
    "minecraft:yellow_candle",
    "minecraft:cake",
    "minecraft:oak_pressure_plate",
    "minecraft:stone_pressure_plate",
    "minecraft:lever",
    "minecraft:tripwire_hook",
    "minecraft:ladder",
    "minecraft:vine",
    "minecraft:red_wall_banner",
    "minecraft:yellow_wall_banner",
    "minecraft:blue_wall_banner",
    "minecraft:red_banner",
    "minecraft:yellow_banner",
    "minecraft:campfire",
    "minecraft:iron_bars",
    "minecraft:spruce_fence",
    "minecraft:dark_oak_fence",
    "minecraft:oak_fence",
    "minecraft:nether_brick_fence",
    "minecraft:bell",
    "minecraft:brewing_stand",
    "minecraft:grindstone",
    "minecraft:anvil",
    "minecraft:lectern",
    "minecraft:chest",
    "minecraft:enchanting_table",
    "minecraft:cauldron",
    "minecraft:water_cauldron",
}


def block_hash(x: int, y: int, z: int, seed: int = 1337) -> int:
    n = (x * 374761393 + y * 668265263 + z * 2147483647 + seed * 1597334677) & 0xFFFFFFFF
    n = ((n ^ (n >> 13)) * 1274126177) & 0xFFFFFFFF
    return (n ^ (n >> 16)) & 0xFFFFFFFF


class CastleWorld:
    def __init__(self, width=W, height=H, length=L):
        self.w = width
        self.h = height
        self.l = length
        self.reg = Region(0, 0, 0, width, height, length)
        self._cache: dict[tuple, BlockState] = {}

    def bs(self, block_id: str, **props: str) -> BlockState:
        if not block_id.startswith("minecraft:"):
            block_id = "minecraft:" + block_id
        key = (block_id, tuple(sorted(props.items())))
        val = self._cache.get(key)
        if val is None:
            val = BlockState(block_id, **props)
            self._cache[key] = val
        return val

    def in_bounds(self, x: int, y: int, z: int) -> bool:
        return 0 <= x < self.w and 0 <= y < self.h and 0 <= z < self.l

    def set(self, x: int, y: int, z: int, block_id: str | BlockState, **props: str):
        if not self.in_bounds(x, y, z):
            return
        if isinstance(block_id, BlockState):
            self.reg[x, y, z] = block_id
        else:
            self.reg[x, y, z] = self.bs(block_id, **props)

    def get(self, x: int, y: int, z: int) -> BlockState:
        if not self.in_bounds(x, y, z):
            return AIR
        return self.reg[x, y, z]

    def get_id(self, x: int, y: int, z: int) -> str:
        return self.get(x, y, z).id

    def is_air(self, x: int, y: int, z: int) -> bool:
        return self.get_id(x, y, z) == "minecraft:air"

    def is_full_solid(self, x: int, y: int, z: int) -> bool:
        if not self.in_bounds(x, y, z):
            return False
        b = self.get(x, y, z)
        bid = b.id
        if bid in NON_SOLID_IDS:
            return False
        if (
            bid.endswith("_stairs")
            or bid.endswith("_slab")
            or bid.endswith("_door")
            or bid.endswith("_trapdoor")
            or bid.endswith("_bed")
            or bid.endswith("_wall")
            or bid.endswith("_pane")
            or bid.endswith("_fence")
            or bid.endswith("_fence_gate")
            or bid.endswith("_banner")
            or bid.endswith("_carpet")
            or bid.endswith("_candle")
        ):
            return False
        return True

    def fill(self, x1: int, y1: int, z1: int, x2: int, y2: int, z2: int, block_fn, **props: str):
        xa, xb = min(x1, x2), max(x1, x2)
        ya, yb = min(y1, y2), max(y1, y2)
        za, zb = min(z1, z2), max(z1, z2)
        if callable(block_fn):
            for x in range(xa, xb + 1):
                for y in range(ya, yb + 1):
                    for z in range(za, zb + 1):
                        self.set(x, y, z, block_fn(x, y, z))
        else:
            state = block_fn if isinstance(block_fn, BlockState) else self.bs(block_fn, **props)
            for x in range(xa, xb + 1):
                for y in range(ya, yb + 1):
                    for z in range(za, zb + 1):
                        self.set(x, y, z, state)

    def clear(self, x1: int, y1: int, z1: int, x2: int, y2: int, z2: int):
        self.fill(x1, y1, z1, x2, y2, z2, AIR)

    def stone_masonry(self, x: int, y: int, z: int, wet_y: int = 8) -> BlockState:
        h = block_hash(x, y, z) % 100
        if y <= wet_y:
            if h < 22:
                return self.bs("mossy_stone_bricks")
            if h < 42:
                return self.bs("cobblestone")
            if h < 54:
                return self.bs("mossy_cobblestone")
            if h < 68:
                return self.bs("andesite")
            return self.bs("stone_bricks")
        if h < 62:
            return self.bs("stone_bricks")
        if h < 77:
            return self.bs("andesite")
        if h < 87:
            return self.bs("stone")
        if h < 95:
            return self.bs("cracked_stone_bricks")
        return self.bs("mossy_stone_bricks")

    def dungeon_stone(self, x: int, y: int, z: int) -> BlockState:
        h = block_hash(x, y, z, 991) % 100
        if h < 35:
            return self.bs("stone_bricks")
        if h < 58:
            return self.bs("cracked_stone_bricks")
        if h < 76:
            return self.bs("mossy_stone_bricks")
        if h < 90:
            return self.bs("cobblestone")
        return self.bs("deepslate_bricks")

    def courtyard_paving(self, x: int, y: int, z: int) -> BlockState:
        h = block_hash(x, y, z, 404) % 100
        if h < 42:
            return self.bs("cobblestone")
        if h < 66:
            return self.bs("andesite")
        if h < 82:
            return self.bs("stone")
        if h < 92:
            return self.bs("gravel")
        return self.bs("mossy_cobblestone")

    def slate_block(self, x: int, y: int, z: int) -> BlockState:
        h = block_hash(x, y, z, 777) % 100
        if h < 80:
            return self.bs("deepslate_tiles")
        if h < 92:
            return self.bs("cracked_deepslate_tiles")
        return self.bs("deepslate_bricks")

    def place_door(self, x: int, y: int, z: int, facing: str, hinge: str = "left", door_id: str = "spruce_door"):
        self.set(x, y, z, door_id, facing=facing, half="lower", hinge=hinge, open="false", powered="false")
        self.set(x, y + 1, z, door_id, facing=facing, half="upper", hinge=hinge, open="false", powered="false")

    def place_double_door(self, x1: int, y: int, z1: int, x2: int, z2: int, facing: str, door_id: str = "dark_oak_door"):
        """Place two adjacent doors with hinges guaranteed on the outer walls."""
        ldx, _, ldz = DIR_DELTA[LEFT_OF[facing]]
        if (x1 - x2) == ldx and (z1 - z2) == ldz:
            left_pos, right_pos = (x1, z1), (x2, z2)
        else:
            left_pos, right_pos = (x2, z2), (x1, z1)
        self.place_door(left_pos[0], y, left_pos[1], facing=facing, hinge="left", door_id=door_id)
        self.place_door(right_pos[0], y, right_pos[1], facing=facing, hinge="right", door_id=door_id)

    def place_chair(self, x: int, y: int, z: int, look_dir: str, stair_id: str = "spruce_stairs"):
        """Place a stair chair so the seated person looks in look_dir (backrest on opposite side)."""
        self.set(x, y, z, stair_id, facing=OPPOSITE[look_dir], half="bottom", shape="straight")

    def place_corbel(self, x: int, y: int, z: int, wall_dir: str, stair_id: str = "deepslate_brick_stairs"):
        """Place an upside-down stair corbel attached to wall in wall_dir."""
        self.set(x, y, z, stair_id, facing=wall_dir, half="top", shape="straight")

    def place_bed(self, foot_x: int, y: int, foot_z: int, head_dir: str, color: str = "red"):
        dx, _, dz = DIR_DELTA[head_dir]
        bed_id = f"{color}_bed"
        self.set(foot_x, y, foot_z, bed_id, facing=head_dir, part="foot", occupied="false")
        self.set(foot_x + dx, y, foot_z + dz, bed_id, facing=head_dir, part="head", occupied="false")

    def place_wall_torch(self, x: int, y: int, z: int, out_dir: str):
        dx, _, dz = DIR_DELTA[OPPOSITE[out_dir]]
        if self.is_full_solid(x + dx, y, z + dz):
            self.set(x, y, z, "wall_torch", facing=out_dir)

    def place_wall_banner(self, x: int, y: int, z: int, out_dir: str, color: str = "red"):
        dx, _, dz = DIR_DELTA[OPPOSITE[out_dir]]
        if self.is_full_solid(x + dx, y, z + dz):
            self.set(x, y, z, f"{color}_wall_banner", facing=out_dir)

    def place_lantern(self, x: int, y: int, z: int, hanging: bool = False, soul: bool = False):
        lid = "soul_lantern" if soul else "lantern"
        if hanging:
            above = self.get_id(x, y + 1, z)
            if above != "minecraft:air":
                self.set(x, y, z, lid, hanging="true", waterlogged="false")
        else:
            below = self.get_id(x, y - 1, z)
            if below != "minecraft:air":
                self.set(x, y, z, lid, hanging="false", waterlogged="false")

    def place_carpet(self, x: int, y: int, z: int, color: str = "red"):
        if self.get_id(x, y - 1, z) != "minecraft:air":
            self.set(x, y, z, f"{color}_carpet")

    def place_chandelier(self, cx: int, top_y: int, cz: int, drop: int = 2, soul: bool = False):
        """Hang a wrought-iron & lantern chandelier from top_y (solid ceiling block at top_y+1)."""
        for y in range(top_y, top_y - drop, -1):
            self.set(cx, y, cz, "iron_bars")
        cy = top_y - drop
        self.set(cx, cy, cz, "dark_oak_fence")
        for dx, dz in [(-1, 0), (1, 0), (0, -1), (0, 1)]:
            self.set(cx + dx, cy, cz + dz, "dark_oak_fence")
            self.place_lantern(cx + dx, cy - 1, cz + dz, hanging=True, soul=soul)
        self.place_lantern(cx, cy - 1, cz, hanging=True, soul=soul)

    def connect_all_blocks(self):
        """Post-process fences, iron bars, glass panes, walls, and stairs for crisp native connections."""
        w, h, l = self.w, self.h, self.l

        def can_connect_fence(nx, ny, nz, own_id):
            if not self.in_bounds(nx, ny, nz):
                return False
            bid = self.get_id(nx, ny, nz)
            if self.is_full_solid(nx, ny, nz):
                return True
            if bid == own_id or bid.endswith("_fence_gate"):
                return True
            if own_id == "minecraft:iron_bars" and (bid == "minecraft:iron_bars" or bid.endswith("_glass_pane")):
                return True
            if own_id.endswith("_glass_pane") and (bid.endswith("_glass_pane") or bid == "minecraft:iron_bars"):
                return True
            if own_id.endswith("_fence") and bid.endswith("_fence") and ("nether" in own_id) == ("nether" in bid):
                return True
            return False

        def can_connect_wall(nx, ny, nz):
            if not self.in_bounds(nx, ny, nz):
                return False
            bid = self.get_id(nx, ny, nz)
            return self.is_full_solid(nx, ny, nz) or bid.endswith("_wall") or bid == "minecraft:iron_bars" or bid.endswith("_fence_gate")

        for x in range(w):
            for y in range(h):
                for z in range(l):
                    b = self.reg[x, y, z]
                    bid = b.id
                    if bid == "minecraft:air":
                        continue

                    if bid.endswith("_fence") or bid == "minecraft:iron_bars" or bid.endswith("_glass_pane"):
                        n = "true" if can_connect_fence(x, y, z - 1, bid) else "false"
                        s = "true" if can_connect_fence(x, y, z + 1, bid) else "false"
                        e = "true" if can_connect_fence(x + 1, y, z, bid) else "false"
                        we = "true" if can_connect_fence(x - 1, y, z, bid) else "false"
                        self.reg[x, y, z] = self.bs(bid, north=n, south=s, east=e, west=we, waterlogged="false")

                    elif bid.endswith("_wall"):
                        above = self.get_id(x, y + 1, z)
                        above_solid = self.is_full_solid(x, y + 1, z) or above.endswith("_wall") or above.endswith("_slab") or above.endswith("_stairs")
                        def side_state(nx, ny, nz):
                            if not can_connect_wall(nx, ny, nz):
                                return "none"
                            if above_solid and (self.is_full_solid(nx, ny + 1, nz) or self.get_id(nx, ny + 1, nz).endswith("_wall")):
                                return "tall"
                            return "low"
                        n = side_state(x, y, z - 1)
                        s = side_state(x, y, z + 1)
                        e = side_state(x + 1, y, z)
                        we = side_state(x - 1, y, z)
                        straight_ns = (n != "none" and s != "none" and e == "none" and we == "none")
                        straight_ew = (e != "none" and we != "none" and n == "none" and s == "none")
                        has_top_prop = above in ("minecraft:lantern", "minecraft:soul_lantern", "minecraft:torch", "minecraft:spruce_fence", "minecraft:dark_oak_fence")
                        up = "true" if (has_top_prop or not (straight_ns or straight_ew)) else "false"
                        self.reg[x, y, z] = self.bs(bid, north=n, south=s, east=e, west=we, up=up, waterlogged="false")

                    elif bid.endswith("_stairs"):
                        facing = b["facing"]
                        half = b["half"]
                        shape = "straight"
                        fdx, _, fdz = DIR_DELTA[facing]
                        bdx, _, bdz = DIR_DELTA[OPPOSITE[facing]]
                        # Outer corner check (block in front is perpendicular stair)
                        front = self.get(x + fdx, y, z + fdz)
                        back = self.get(x + bdx, y, z + bdz)
                        if front.id.endswith("_stairs") and front["half"] == half:
                            ff = front["facing"]
                            if ff == LEFT_OF[facing]:
                                shape = "outer_left"
                            elif ff == RIGHT_OF[facing]:
                                shape = "outer_right"
                        elif back.id.endswith("_stairs") and back["half"] == half:
                            bf = back["facing"]
                            if bf == LEFT_OF[facing]:
                                shape = "inner_left"
                            elif bf == RIGHT_OF[facing]:
                                shape = "inner_right"
                        self.reg[x, y, z] = self.bs(bid, facing=facing, half=half, shape=shape, waterlogged="false")

    def save(self, path: str):
        schem = self.reg.as_schematic(
            name="Royal_Stone_Castle",
            author="CastleBuilder",
            description="Grand Medieval Castle with moat, gatehouse, 4 towers, curtain walls, courtyard, dungeon, great hall, throne room, library, royal suite, kitchen, pantry, armory, and barracks.",
        )
        schem.save(path)
