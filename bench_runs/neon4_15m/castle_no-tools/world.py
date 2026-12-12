from collections import deque
import random

MAX_FILL_VOLUME = 32768

# Blocks that should be placed in later passes so they never pop off or leak
WATER_BLOCKS = {"water"}

PASS_DECOR_STRUCTURAL = (
    "_stairs", "_slab", "_wall", "_fence", "_fence_gate", "_trapdoor",
    "iron_bars", "glass_pane", "_stained_glass_pane", "_pressure_plate",
)

PASS_ATTACHED_PREFIXES = (
    "torch", "wall_torch", "soul_torch", "soul_wall_torch",
    "lantern", "soul_lantern", "ladder", "lever", "tripwire_hook",
    "bell", "candle", "cake", "flower_pot", "potted_",
    "red_tulip", "blue_orchid", "allium", "poppy", "dandelion", "cornflower",
    "lily_pad", "short_grass", "fern", "oxeye_daisy", "white_tulip",
    "cobweb", "rail", "activator_rail", "brewing_stand",
)

PASS_ATTACHED_SUFFIXES = (
    "_door", "_bed", "_banner", "_wall_banner", "_carpet", "_candle",
    "_button", "_sign", "_wall_sign", "_hanging_sign",
)

NON_SOLID_FOR_WALK = {
    "air", "cave_air", "torch", "wall_torch", "soul_torch", "soul_wall_torch",
    "red_carpet", "yellow_carpet", "blue_carpet", "white_carpet", "gray_carpet",
    "green_carpet", "brown_carpet", "light_gray_carpet", "black_carpet",
    "red_banner", "red_wall_banner", "yellow_banner", "yellow_wall_banner",
    "blue_banner", "blue_wall_banner", "white_banner", "white_wall_banner",
    "short_grass", "fern", "red_tulip", "blue_orchid", "allium", "poppy",
    "dandelion", "cornflower", "oxeye_daisy", "white_tulip", "cobweb",
    "tripwire_hook", "lever", "stone_button", "oak_button", "spruce_button",
    "lantern", "soul_lantern", "ladder",
}

OPPOSITE_DIR = {
    "north": (0, 0, 1),
    "south": (0, 0, -1),
    "east": (-1, 0, 0),
    "west": (1, 0, 0),
}

DIR_DELTA = {
    "north": (0, 0, -1),
    "south": (0, 0, 1),
    "east": (1, 0, 0),
    "west": (-1, 0, 0),
}


def base_block_id(block_str: str) -> str:
    s = block_str
    if s.startswith("minecraft:"):
        s = s[len("minecraft:"):]
    for sep in ("[", "{"):
        idx = s.find(sep)
        if idx != -1:
            s = s[:idx]
    return s


def parse_props(block_str: str) -> dict:
    start = block_str.find("[")
    end = block_str.find("]")
    if start == -1 or end == -1 or end < start:
        return {}
    inner = block_str[start + 1:end]
    props = {}
    for part in inner.split(","):
        if "=" in part:
            k, v = part.split("=", 1)
            props[k.strip()] = v.strip()
    return props


def is_air(block_str: str) -> bool:
    if not block_str:
        return True
    bid = base_block_id(block_str)
    return bid in ("air", "cave_air", "void_air")


def is_walkable_space(block_str: str) -> bool:
    if is_air(block_str):
        return True
    bid = base_block_id(block_str)
    if bid in NON_SOLID_FOR_WALK:
        return True
    if bid.endswith("_door") or bid.endswith("_fence_gate"):
        return True
    if bid.endswith("_pressure_plate") or bid.endswith("_banner") or bid.endswith("_carpet"):
        return True
    return False


def is_solid_support(block_str: str) -> bool:
    if is_air(block_str):
        return False
    bid = base_block_id(block_str)
    if bid in ("water", "lava", "air", "torch", "wall_torch", "soul_torch",
               "soul_wall_torch", "cobweb", "short_grass", "fern", "lily_pad"):
        return False
    if bid.endswith("_carpet") or bid.endswith("_banner") or bid.endswith("_door"):
        return False
    return True


class CastleWorld:
    def __init__(self, width: int, height: int, depth: int, seed: int = 42):
        self.width = width
        self.height = height
        self.depth = depth
        self.rng = random.Random(seed)
        self.grid = {}
        self.entities = []
        self.protected = set()

    def _norm(self, block: str) -> str:
        if not block.startswith("minecraft:"):
            return "minecraft:" + block
        return block

    def in_bounds(self, x: int, y: int, z: int) -> bool:
        return 0 <= x < self.width and 0 <= y < self.height and 0 <= z < self.depth

    def get(self, x: int, y: int, z: int) -> str:
        return self.grid.get((x, y, z), "minecraft:air")

    def set(self, x: int, y: int, z: int, block: str, protect: bool = False):
        x, y, z = int(x), int(y), int(z)
        if not self.in_bounds(x, y, z):
            raise ValueError(f"Out of bounds: ({x}, {y}, {z}) not in ({self.width}, {self.height}, {self.depth})")
        b = self._norm(block)
        if is_air(b):
            self.grid.pop((x, y, z), None)
        else:
            self.grid[(x, y, z)] = b
        if protect:
            self.protected.add((x, y, z))

    def clear(self, x1: int, y1: int, z1: int, x2: int, y2: int, z2: int):
        x1, x2 = min(x1, x2), max(x1, x2)
        y1, y2 = min(y1, y2), max(y1, y2)
        z1, z2 = min(z1, z2), max(z1, z2)
        for x in range(x1, x2 + 1):
            for y in range(y1, y2 + 1):
                for z in range(z1, z2 + 1):
                    self.grid.pop((x, y, z), None)

    def fill(self, x1: int, y1: int, z1: int, x2: int, y2: int, z2: int, block: str):
        x1, x2 = min(x1, x2), max(x1, x2)
        y1, y2 = min(y1, y2), max(y1, y2)
        z1, z2 = min(z1, z2), max(z1, z2)
        b = self._norm(block)
        air = is_air(b)
        for x in range(x1, x2 + 1):
            for y in range(y1, y2 + 1):
                for z in range(z1, z2 + 1):
                    if not self.in_bounds(x, y, z):
                        raise ValueError(f"Fill out of bounds at ({x}, {y}, {z})")
                    if air:
                        self.grid.pop((x, y, z), None)
                    else:
                        self.grid[(x, y, z)] = b

    def fill_mix(self, x1: int, y1: int, z1: int, x2: int, y2: int, z2: int, palette):
        """palette: list of (block_name, weight)"""
        x1, x2 = min(x1, x2), max(x1, x2)
        y1, y2 = min(y1, y2), max(y1, y2)
        z1, z2 = min(z1, z2), max(z1, z2)
        blocks = [self._norm(b) for b, _ in palette]
        weights = [w for _, w in palette]
        for x in range(x1, x2 + 1):
            for y in range(y1, y2 + 1):
                for z in range(z1, z2 + 1):
                    b = self.rng.choices(blocks, weights=weights, k=1)[0]
                    self.set(x, y, z, b)

    def stone_wall_block(self, y: int, base_y: int = 5) -> str:
        if y <= base_y:
            return self.rng.choices(
                ["deepslate_bricks", "cobbled_deepslate", "cracked_deepslate_bricks",
                 "mossy_stone_bricks", "stone_bricks"],
                weights=[35, 25, 15, 15, 10],
                k=1,
            )[0]
        elif y <= base_y + 2:
            return self.rng.choices(
                ["stone_bricks", "mossy_stone_bricks", "cracked_stone_bricks", "andesite", "cobblestone"],
                weights=[55, 18, 13, 10, 4],
                k=1,
            )[0]
        else:
            return self.rng.choices(
                ["stone_bricks", "cracked_stone_bricks", "andesite", "mossy_stone_bricks", "cobblestone"],
                weights=[70, 14, 10, 4, 2],
                k=1,
            )[0]

    def fill_masonry(self, x1: int, y1: int, z1: int, x2: int, y2: int, z2: int, base_y: int = 5):
        """Fill solid stone_bricks core; call apply_stone_weathering() later to texture exposed faces only."""
        self.fill(x1, y1, z1, x2, y2, z2, "stone_bricks")

    def apply_stone_weathering(self, water_y: int = 5):
        """Add realistic medieval weathering ONLY to exposed stone_bricks faces, keeping cores compressible."""
        updates = []
        for (x, y, z), block in self.grid.items():
            if block != "minecraft:stone_bricks":
                continue
            # Check if exposed on any 6-neighbor face to air or water
            exposed = False
            for dx, dy, dz in ((1,0,0),(-1,0,0),(0,1,0),(0,-1,0),(0,0,1),(0,0,-1)):
                nx, ny, nz = x + dx, y + dy, z + dz
                if not self.in_bounds(nx, ny, nz):
                    exposed = True
                    break
                nb = self.get(nx, ny, nz)
                if is_air(nb) or base_block_id(nb) == "water":
                    exposed = True
                    break
            if not exposed:
                continue
            r = self.rng.random()
            if y <= water_y:
                if r < 0.22:
                    updates.append((x, y, z, "minecraft:mossy_stone_bricks"))
                elif r < 0.34:
                    updates.append((x, y, z, "minecraft:cracked_stone_bricks"))
            else:
                if r < 0.11:
                    updates.append((x, y, z, "minecraft:cracked_stone_bricks"))
                elif r < 0.17:
                    updates.append((x, y, z, "minecraft:andesite"))
                elif r < 0.20 and y <= 14:
                    updates.append((x, y, z, "minecraft:mossy_stone_bricks"))
        for x, y, z, b in updates:
            self.grid[(x, y, z)] = b

    def place_door(self, x: int, y: int, z: int, door_type: str, facing: str, hinge: str = "left", open_state: str = "false"):
        self.set(x, y, z, f"{door_type}[facing={facing},half=lower,hinge={hinge},open={open_state}]")
        self.set(x, y + 1, z, f"{door_type}[facing={facing},half=upper,hinge={hinge},open={open_state}]")

    def place_double_door(self, x: int, y: int, z: int, door_type: str, facing: str):
        """
        Places a valid pair of double doors.
        For facing north/south, spans (x, z) and (x+1, z).
        For facing east/west, spans (x, z) and (x, z+1).
        """
        if facing == "north":
            self.place_door(x, y, z, door_type, "north", "left")
            self.place_door(x + 1, y, z, door_type, "north", "right")
        elif facing == "south":
            self.place_door(x, y, z, door_type, "south", "right")
            self.place_door(x + 1, y, z, door_type, "south", "left")
        elif facing == "east":
            self.place_door(x, y, z, door_type, "east", "left")
            self.place_door(x, y, z + 1, door_type, "east", "right")
        elif facing == "west":
            self.place_door(x, y, z, door_type, "west", "right")
            self.place_door(x, y, z + 1, door_type, "west", "left")
        else:
            raise ValueError(f"Invalid door facing: {facing}")

    def place_bed(self, x: int, y: int, z: int, color: str, facing: str):
        """Foot at (x, y, z), head 1 block in `facing` direction."""
        dx, _, dz = DIR_DELTA[facing]
        self.set(x, y, z, f"{color}_bed[facing={facing},part=foot]")
        self.set(x + dx, y, z + dz, f"{color}_bed[facing={facing},part=head]")

    def place_wall_torch(self, x: int, y: int, z: int, facing: str, soul: bool = False):
        t = "soul_wall_torch" if soul else "wall_torch"
        self.set(x, y, z, f"{t}[facing={facing}]")

    def place_wall_banner(self, x: int, y: int, z: int, color: str, facing: str, nbt: str = ""):
        self.set(x, y, z, f"{color}_wall_banner[facing={facing}]{nbt}")

    def place_lantern(self, x: int, y: int, z: int, hanging: bool = True, soul: bool = False):
        lt = "soul_lantern" if soul else "lantern"
        h = "true" if hanging else "false"
        self.set(x, y, z, f"{lt}[hanging={h}]")

    def add_armor_stand(self, x: float, y: float, z: float, yaw: float, armor_tier: str = "iron", weapon: str = "iron_sword"):
        equip = (
            f'equipment:{{'
            f'head:{{id:"minecraft:{armor_tier}_helmet",count:1}},'
            f'chest:{{id:"minecraft:{armor_tier}_chestplate",count:1}},'
            f'legs:{{id:"minecraft:{armor_tier}_leggings",count:1}},'
            f'feet:{{id:"minecraft:{armor_tier}_boots",count:1}}'
        )
        if weapon:
            equip += f',mainhand:{{id:"minecraft:{weapon}",count:1}}'
        equip += "}"
        nbt = f"{{ShowArms:1b,Invulnerable:1b,Rotation:[{yaw:.1f}f,0.0f],{equip}}}"
        self.entities.append(f"summon minecraft:armor_stand ~{x:.2f} ~{y:.2f} ~{z:.2f} {nbt}")

    def validate(self):
        errors = []
        warnings = []
        forbidden = {"chain", "grass", "sign", "wall_sign"}

        for (x, y, z), block in self.grid.items():
            bid = base_block_id(block)
            props = parse_props(block)

            if bid in forbidden:
                errors.append(f"Forbidden/deprecated block '{bid}' at ({x},{y},{z})")

            # Door validation
            if bid.endswith("_door"):
                half = props.get("half")
                if half == "lower":
                    upper = self.get(x, y + 1, z)
                    if base_block_id(upper) != bid or parse_props(upper).get("half") != "upper":
                        errors.append(f"Lower door missing matching upper half at ({x},{y},{z})")
                    below = self.get(x, y - 1, z) if y > 0 else "minecraft:stone"
                    if not is_solid_support(below):
                        errors.append(f"Door missing floor support below ({x},{y},{z}): found {below}")
                elif half == "upper":
                    lower = self.get(x, y - 1, z) if y > 0 else "minecraft:air"
                    if base_block_id(lower) != bid or parse_props(lower).get("half") != "lower":
                        errors.append(f"Upper door missing matching lower half at ({x},{y},{z})")
                else:
                    errors.append(f"Door missing half property at ({x},{y},{z}): {block}")

            # Bed validation
            if bid.endswith("_bed"):
                part = props.get("part")
                facing = props.get("facing")
                if part == "foot" and facing in DIR_DELTA:
                    dx, _, dz = DIR_DELTA[facing]
                    head = self.get(x + dx, y, z + dz)
                    hp = parse_props(head)
                    if base_block_id(head) != bid or hp.get("part") != "head" or hp.get("facing") != facing:
                        errors.append(f"Bed foot missing matching head at ({x},{y},{z}) facing {facing}")
                elif part == "head" and facing in OPPOSITE_DIR:
                    dx, _, dz = OPPOSITE_DIR[facing]
                    foot = self.get(x + dx, y, z + dz)
                    fp = parse_props(foot)
                    if base_block_id(foot) != bid or fp.get("part") != "foot" or fp.get("facing") != facing:
                        errors.append(f"Bed head missing matching foot at ({x},{y},{z}) facing {facing}")
                else:
                    errors.append(f"Invalid bed blockstate at ({x},{y},{z}): {block}")
                below = self.get(x, y - 1, z) if y > 0 else "minecraft:stone"
                if not is_solid_support(below):
                    errors.append(f"Bed missing floor support at ({x},{y},{z})")

            # Lantern validation
            if bid in ("lantern", "soul_lantern"):
                hanging = props.get("hanging", "false")
                if hanging == "true":
                    above = self.get(x, y + 1, z) if y + 1 < self.height else "minecraft:air"
                    if not is_solid_support(above):
                        errors.append(f"Hanging lantern floating at ({x},{y},{z}), above={above}")
                else:
                    below = self.get(x, y - 1, z) if y > 0 else "minecraft:air"
                    if not is_solid_support(below):
                        errors.append(f"Standing lantern floating at ({x},{y},{z}), below={below}")

            # Wall-attached validation
            if bid in ("wall_torch", "soul_wall_torch", "ladder", "tripwire_hook") or bid.endswith("_wall_banner") or bid.endswith("_wall_sign"):
                facing = props.get("facing")
                if facing not in OPPOSITE_DIR:
                    errors.append(f"Wall-attached {bid} missing facing at ({x},{y},{z})")
                else:
                    dx, _, dz = OPPOSITE_DIR[facing]
                    anchor = self.get(x + dx, y, z + dz)
                    if not is_solid_support(anchor):
                        errors.append(f"Wall-attached {bid} at ({x},{y},{z}) facing={facing} has no support at ({x+dx},{y},{z+dz}): {anchor}")

            # Floor-supported decor validation
            if bid in ("torch", "soul_torch", "flower_pot", "cake", "brewing_stand",
                       "enchanting_table", "anvil", "lectern", "campfire",
                       "red_tulip", "blue_orchid", "allium", "poppy", "dandelion",
                       "cornflower", "oxeye_daisy", "white_tulip", "short_grass", "fern") or bid.endswith("_carpet") or bid.endswith("_candle") or bid.startswith("potted_"):
                below = self.get(x, y - 1, z) if y > 0 else "minecraft:air"
                if not is_solid_support(below):
                    errors.append(f"Floor-supported {bid} floating at ({x},{y},{z}), below={below}")

            # Lily pad validation
            if bid == "lily_pad":
                below = self.get(x, y - 1, z) if y > 0 else "minecraft:air"
                if base_block_id(below) != "water":
                    errors.append(f"Lily pad not on water at ({x},{y},{z})")

            # Water containment check
            if bid == "water":
                for dx, dz in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    nx, nz = x + dx, z + dz
                    if not self.in_bounds(nx, y, nz):
                        errors.append(f"Water touches world edge at ({x},{y},{z})")
                    else:
                        nb = self.get(nx, y, nz)
                        if is_air(nb):
                            errors.append(f"Uncontained water next to air at ({x},{y},{z}) -> ({nx},{y},{nz})")
                if y == 0 or is_air(self.get(x, y - 1, z)):
                    errors.append(f"Water has air underneath at ({x},{y},{z})")

        # Global 6-neighbor connectivity-to-ground check (guarantees ZERO floating blocks!)
        grounded = set()
        q = deque()
        for (x, y, z) in self.grid.keys():
            if y == 0:
                grounded.add((x, y, z))
                q.append((x, y, z))
        while q:
            cx, cy, cz = q.popleft()
            for dx, dy, dz in ((1,0,0),(-1,0,0),(0,1,0),(0,-1,0),(0,0,1),(0,0,-1)):
                nb = (cx + dx, cy + dy, cz + dz)
                if nb in self.grid and nb not in grounded:
                    grounded.add(nb)
                    q.append(nb)
        floating = [pos for pos in self.grid.keys() if pos not in grounded]
        if floating:
            for pos in floating[:20]:
                errors.append(f"Floating disconnected block {self.grid[pos]} at {pos}")
            if len(floating) > 20:
                errors.append(f"... plus {len(floating) - 20} more floating blocks")

        return errors, warnings

    def can_stand_at(self, x: int, y: int, z: int) -> bool:
        """True if a 2-block-tall player can stand with feet at (x, y, z) and head at (x, y+1, z)."""
        if not self.in_bounds(x, y, z) or not self.in_bounds(x, y + 1, z) or y <= 0:
            return False
        feet = self.get(x, y, z)
        head = self.get(x, y + 1, z)
        below = self.get(x, y - 1, z)
        feet_bid = base_block_id(feet)
        # Player can stand ON a bottom stair or bottom slab at (x,y,z) as long as (x,y+1,z) and (x,y+2,z) are clear
        if feet_bid.endswith("_stairs") and parse_props(feet).get("half", "bottom") == "bottom":
            return (self.in_bounds(x, y + 2, z)
                    and is_walkable_space(self.get(x, y + 1, z))
                    and is_walkable_space(self.get(x, y + 2, z)))
        if feet_bid.endswith("_slab") and parse_props(feet).get("type", "bottom") == "bottom":
            return (self.in_bounds(x, y + 2, z)
                    and is_walkable_space(self.get(x, y + 1, z))
                    and is_walkable_space(self.get(x, y + 2, z)))
        if not is_walkable_space(feet) or not is_walkable_space(head):
            return False
        if not is_solid_support(below):
            return False
        # Do not stand on walls or fences (too tall to step up onto)
        below_bid = base_block_id(below)
        if below_bid.endswith("_wall") or below_bid.endswith("_fence"):
            return False
        return True

    def bfs_reachable(self, start):
        """BFS of all player-standable positions reachable from start=(x,y,z) using walking, stairs, and ladders."""
        visited = set()
        if not self.can_stand_at(*start):
            return visited
        q = deque([start])
        visited.add(start)
        while q:
            x, y, z = q.popleft()
            # Climb ladders vertically
            if base_block_id(self.get(x, y, z)) == "ladder":
                for dy in (-1, 1):
                    ny = y + dy
                    if self.in_bounds(x, ny, z) and (x, ny, z) not in visited:
                        if base_block_id(self.get(x, ny, z)) == "ladder" or self.can_stand_at(x, ny, z):
                            visited.add((x, ny, z))
                            q.append((x, ny, z))
            for dx, dz in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                nx, nz = x + dx, z + dz
                # Step level, up 1, or down 1
                for dy in (0, 1, -1):
                    ny = y + dy
                    nxt = (nx, ny, nz)
                    if nxt in visited:
                        continue
                    if not self.can_stand_at(nx, ny, nz):
                        continue
                    # When stepping up 1, need headroom at (x, y+2, z)
                    if dy == 1:
                        if not (self.in_bounds(x, y + 2, z) and is_walkable_space(self.get(x, y + 2, z))):
                            # Allow if currently standing on a stair/slab
                            cbid = base_block_id(self.get(x, y, z))
                            if not (cbid.endswith("_stairs") or cbid.endswith("_slab")):
                                continue
                    # When stepping down 1, need headroom at (nx, y+1, nz)
                    if dy == -1:
                        if not is_walkable_space(self.get(nx, y + 1, nz)):
                            continue
                    visited.add(nxt)
                    q.append(nxt)
        return visited

    def _pass_index(self, block_str: str) -> int:
        bid = base_block_id(block_str)
        if bid in WATER_BLOCKS:
            return 1
        for p in PASS_ATTACHED_PREFIXES:
            if bid == p or bid.startswith(p):
                return 3
        for s in PASS_ATTACHED_SUFFIXES:
            if bid.endswith(s):
                return 3
        for s in PASS_DECOR_STRUCTURAL:
            if bid == s or bid.endswith(s):
                return 2
        return 0

    def _compress_blocks(self, positions_by_block: dict) -> list:
        """Greedy 3D cuboid compression into fill/setblock commands (each <= MAX_FILL_VOLUME)."""
        commands = []
        for block, coords in positions_by_block.items():
            remaining = set(coords)
            # Process in deterministic sorted order
            for start in sorted(coords):
                if start not in remaining:
                    continue
                x0, y0, z0 = start
                # Expand along X
                x1 = x0
                while (x1 + 1, y0, z0) in remaining:
                    x1 += 1
                # Expand along Z
                z1 = z0
                while True:
                    if all((x, y0, z1 + 1) in remaining for x in range(x0, x1 + 1)):
                        if (x1 - x0 + 1) * (z1 - z0 + 2) <= MAX_FILL_VOLUME:
                            z1 += 1
                            continue
                    break
                # Expand along Y
                y1 = y0
                while True:
                    next_vol = (x1 - x0 + 1) * (y1 - y0 + 2) * (z1 - z0 + 1)
                    if next_vol > MAX_FILL_VOLUME:
                        break
                    ok = True
                    for x in range(x0, x1 + 1):
                        for z in range(z0, z1 + 1):
                            if (x, y1 + 1, z) not in remaining:
                                ok = False
                                break
                        if not ok:
                            break
                    if ok:
                        y1 += 1
                    else:
                        break
                # Remove consumed voxels
                for x in range(x0, x1 + 1):
                    for y in range(y0, y1 + 1):
                        for z in range(z0, z1 + 1):
                            remaining.remove((x, y, z))
                if x0 == x1 and y0 == y1 and z0 == z1:
                    commands.append(f"setblock ~{x0} ~{y0} ~{z0} {block}")
                else:
                    commands.append(f"fill ~{x0} ~{y0} ~{z0} ~{x1} ~{y1} ~{z1} {block}")
        return commands

    def export_mcfunction(self, path: str) -> dict:
        lines = []
        lines.append("# Citadel of Valenhold - Large Medieval Castle (Minecraft Java 26.4)")
        lines.append(f"# Bounds: 0..{self.width - 1} x 0..{self.height - 1} x 0..{self.depth - 1}")

        # Pass 0: Clear bounding box in slices <= MAX_FILL_VOLUME
        slice_h = max(1, MAX_FILL_VOLUME // (self.width * self.depth))
        y = 0
        while y < self.height:
            y_end = min(self.height - 1, y + slice_h - 1)
            lines.append(f"fill ~0 ~{y} ~0 ~{self.width - 1} ~{y_end} ~{self.depth - 1} minecraft:air")
            y = y_end + 1

        # Group non-air blocks into passes
        passes = [{}, {}, {}, {}]
        for pos, block in self.grid.items():
            if is_air(block):
                continue
            p = self._pass_index(block)
            passes[p].setdefault(block, []).append(pos)

        # Pass 0 (solid), Pass 1 (water), Pass 2 (stairs/slabs/walls/fences/bars)
        for p_idx in (0, 1, 2):
            lines.extend(self._compress_blocks(passes[p_idx]))

        # Pass 3 (attached/multi-block)
        # 3a: Doors (lower immediately followed by matching upper so no neighbor update pops them)
        door_lowers = []
        bed_foots = []
        other_pass3 = []
        consumed_pass3 = set()

        for block, coords in passes[3].items():
            bid = base_block_id(block)
            props = parse_props(block)
            if bid.endswith("_door"):
                if props.get("half") == "lower":
                    for pos in coords:
                        door_lowers.append((pos, block))
            elif bid.endswith("_bed"):
                if props.get("part") == "foot":
                    for pos in coords:
                        bed_foots.append((pos, block))

        for (x, y, z), block in sorted(door_lowers):
            lines.append(f"setblock ~{x} ~{y} ~{z} {block}")
            consumed_pass3.add((x, y, z))
            upper = self.get(x, y + 1, z)
            if base_block_id(upper).endswith("_door"):
                lines.append(f"setblock ~{x} ~{y + 1} ~{z} {upper}")
                consumed_pass3.add((x, y + 1, z))

        for (x, y, z), block in sorted(bed_foots):
            lines.append(f"setblock ~{x} ~{y} ~{z} {block}")
            consumed_pass3.add((x, y, z))
            facing = parse_props(block).get("facing")
            if facing in DIR_DELTA:
                dx, _, dz = DIR_DELTA[facing]
                hx, hy, hz = x + dx, y, z + dz
                head = self.get(hx, hy, hz)
                if base_block_id(head).endswith("_bed"):
                    lines.append(f"setblock ~{hx} ~{hy} ~{hz} {head}")
                    consumed_pass3.add((hx, hy, hz))

        for block, coords in passes[3].items():
            for (x, y, z) in coords:
                if (x, y, z) not in consumed_pass3:
                    other_pass3.append((y, x, z, block))
        other_pass3.sort()
        for y, x, z, block in other_pass3:
            lines.append(f"setblock ~{x} ~{y} ~{z} {block}")

        # Pass 4: Entities (armor stands)
        for cmd in self.entities:
            lines.append(cmd)

        with open(path, "w", encoding="utf-8") as f:
            f.write("\n".join(lines) + "\n")

        cmd_count = sum(1 for ln in lines if ln and not ln.startswith("#"))
        return {
            "total_voxels": len(self.grid),
            "total_commands": cmd_count,
            "entities": len(self.entities),
        }
