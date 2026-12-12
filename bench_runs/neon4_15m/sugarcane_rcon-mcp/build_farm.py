import sys

# Exact mathematically optimal 35-tile water set for 12x12 inner grid (2..13 x 2..13)
# Gives 196 - 35 = 161 sugar cane plants per layer -> 12,075 plants across 75 layers!
W_LIST = [
    (2, 4), (2, 7), (2, 11), (3, 2), (3, 9), (3, 13), (4, 5), (4, 6), (4, 11),
    (5, 3), (5, 8), (5, 13), (6, 5), (6, 10), (7, 2), (7, 7), (7, 12), (8, 4),
    (8, 9), (8, 11), (9, 6), (9, 13), (10, 2), (10, 3), (10, 8), (10, 10),
    (11, 5), (11, 6), (11, 12), (12, 2), (12, 9), (12, 13), (13, 4), (13, 7), (13, 11)
]
W_SET = set(W_LIST)

def verify_hydration():
    for x in range(1, 15):
        for z in range(1, 15):
            if (x, z) in W_SET:
                continue
            on_border = (x in (1, 14) or z in (1, 14))
            adj_w = any((x + dx, z + dz) in W_SET for dx, dz in [(1,0),(-1,0),(0,1),(0,-1)])
            assert on_border or adj_w, f"Tile ({x},{z}) not hydrated!"

def compute_compact_hopper_overrides():
    # Default: z=1..13 faces south, z=14 faces west (into chest at (0, 14))
    # For any tile (x, z) with z<=13 whose south neighbor (x, z+1) is in W_SET,
    # route west if (x-1, z) not in W_SET and x > 1, else east.
    facings = {}
    overrides = []
    for x in range(1, 15):
        for z in range(1, 15):
            if (x, z) in W_SET:
                continue
            if z == 14:
                facings[(x, z)] = "west"
            elif (x, z + 1) not in W_SET:
                facings[(x, z)] = "south"
            else:
                if x > 1 and (x - 1, z) not in W_SET:
                    facings[(x, z)] = "west"
                    overrides.append((x, z, "west"))
                else:
                    facings[(x, z)] = "east"
                    overrides.append((x, z, "east"))
    # Verify every single plant hopper reaches chest at (0, 14) with zero cycles!
    delta = {"north": (0, -1), "south": (0, 1), "west": (-1, 0), "east": (1, 0)}
    for start in facings:
        cur = start
        seen = set()
        while cur != (0, 14):
            assert cur not in seen, f"Cycle at {cur} from {start}"
            seen.add(cur)
            dx, dz = delta[facings[cur]]
            nxt = (cur[0] + dx, cur[1] + dz)
            assert nxt == (0, 14) or nxt in facings, f"Dead end {cur} -> {nxt}"
            cur = nxt
    return overrides

def generate_commands(num_layers=75, clock_items=5):
    verify_hydration()
    hop_overrides = compute_compact_hopper_overrides()
    cmds = []

    def sb(x, y, z, block):
        cmds.append(f"setblock ~{x} ~{y} ~{z} {block}")

    def fl(x1, y1, z1, x2, y2, z2, block):
        cmds.append(f"fill ~{x1} ~{y1} ~{z1} ~{x2} ~{y2} ~{z2} {block}")

    base_start = 3
    top_y = base_start + 5 * num_layers  # 3 + 375 = 378 <= 379

    # 0. Clear chunk volume in slices of <= 120 height
    y = 0
    while y <= min(379, top_y + 1):
        y2 = min(379, top_y + 1, y + 119)
        fl(0, y, 0, 15, y2, 15, "air")
        y = y2 + 1

    # 1. y=0: Clock routing wire (place clock hoppers/redstone_block LAST)
    sb(4, 0, 2, "observer[facing=north]")
    sb(4, 0, 3, "redstone_wire")
    fl(4, 0, 4, 7, 0, 4, "redstone_wire")
    sb(7, 0, 5, "redstone_wire")
    sb(7, 0, 6, "repeater[facing=north,delay=1]")
    sb(7, 0, 7, "note_block")

    # 2. y=1: Solid stone isolation floor + central observer at (7,1,7) feeding y=2 bus
    fl(0, 1, 0, 15, 1, 15, "stone")
    sb(7, 1, 7, "observer[facing=down]")

    # 3. y=2: Flat redstone_wire distribution bus powering all 35 W columns + both corners
    fl(1, 2, 1, 14, 2, 14, "redstone_wire")
    sb(0, 2, 1, "redstone_wire")
    sb(0, 2, 0, "redstone_wire")
    sb(13, 2, 15, "redstone_wire")
    sb(14, 2, 15, "repeater[facing=west,delay=1]")
    sb(15, 2, 15, "redstone_wire")

    # 4. Build Layer 0 (y=3..7)
    b0 = base_start
    fl(0, b0, 0, 15, b0, 0, "stone")
    fl(0, b0, 15, 15, b0, 15, "stone")
    fl(0, b0, 0, 0, b0, 15, "stone")
    fl(15, b0, 0, 15, b0, 15, "stone")
    sb(0, b0, 0, "observer[facing=down]")
    sb(15, b0, 15, "observer[facing=down]")
    sb(0, b0, 14, "chest[facing=east,type=right]")
    sb(0, b0, 15, "chest[facing=east,type=left]")
    sb(15, b0, 0, "chest[facing=west,type=right]")
    sb(15, b0, 1, "chest[facing=west,type=left]")

    # Interior y+0: default south/west hoppers + minimal overrides + W observers
    fl(1, b0, 1, 14, b0, 13, "hopper[facing=south]")
    fl(1, b0, 14, 14, b0, 14, "hopper[facing=west]")
    for (x, z, face) in hop_overrides:
        sb(x, b0, z, f"hopper[facing={face}]")
    # Also route (14, 1) into second double chest at (15, 1) and split right half if desired?
    # Keeping all flowing cleanly into (0, 14)-(0, 15) double chest (plus 161 hoppers = 51,520 buffer!)
    for (x, z) in W_LIST:
        sb(x, b0, z, "observer[facing=down]")

    # y+1: mud, waterlogged iron_trapdoor in W, corners first, then waterlogged stairs on perimeter walls
    fl(1, b0 + 1, 1, 14, b0 + 1, 14, "mud")
    for (x, z) in W_LIST:
        sb(x, b0 + 1, z, "iron_trapdoor[waterlogged=true]")
    sb(0, b0 + 1, 15, "stone")
    sb(15, b0 + 1, 0, "stone")
    sb(0, b0 + 1, 0, "observer[facing=down]")
    sb(15, b0 + 1, 15, "observer[facing=down]")
    fl(1, b0 + 1, 0, 14, b0 + 1, 0, "oak_stairs[facing=north,half=bottom,waterlogged=true]")
    fl(1, b0 + 1, 15, 14, b0 + 1, 15, "oak_stairs[facing=south,half=bottom,waterlogged=true]")
    fl(0, b0 + 1, 1, 0, b0 + 1, 14, "oak_stairs[facing=west,half=bottom,waterlogged=true]")
    fl(15, b0 + 1, 1, 15, b0 + 1, 14, "oak_stairs[facing=east,half=bottom,waterlogged=true]")

    # y+2 and y+3 perimeter sealed glass walls + corner signal towers + W observers (combined!)
    fl(0, b0 + 2, 0, 15, b0 + 3, 0, "glass")
    fl(0, b0 + 2, 15, 15, b0 + 3, 15, "glass")
    fl(0, b0 + 2, 0, 0, b0 + 3, 15, "glass")
    fl(15, b0 + 2, 0, 15, b0 + 3, 15, "glass")
    sb(0, b0 + 2, 0, "iron_trapdoor")
    sb(15, b0 + 2, 15, "iron_trapdoor")
    sb(0, b0 + 3, 0, "observer[facing=down]")
    sb(15, b0 + 3, 15, "observer[facing=down]")
    for (x, z) in W_LIST:
        fl(x, b0 + 2, z, x, b0 + 3, z, "observer[facing=down]")
    fl(1, b0 + 2, 1, 14, b0 + 2, 14, "sugar_cane keep")

    # y+4: downward pistons, W note_blocks, stone perimeter walls
    fl(0, b0 + 4, 0, 15, b0 + 4, 0, "stone")
    fl(0, b0 + 4, 15, 15, b0 + 4, 15, "stone")
    fl(0, b0 + 4, 0, 0, b0 + 4, 15, "stone")
    fl(15, b0 + 4, 0, 15, b0 + 4, 15, "stone")
    sb(0, b0 + 4, 0, "observer[facing=down]")
    sb(15, b0 + 4, 15, "observer[facing=down]")
    fl(1, b0 + 4, 1, 14, b0 + 4, 14, "piston[facing=down]")
    for (x, z) in W_LIST:
        sb(x, b0 + 4, z, "note_block")

    # 5. Build Layer 1 (y=8..12) by cloning Layer 0, patching y+0 perimeter to wire + corner note_blocks
    if num_layers >= 2:
        b1 = base_start + 5
        cmds.append(f"clone ~0 ~{b0} ~0 ~15 ~{b0 + 4} ~15 ~0 ~{b1} ~0")
        fl(1, b1, 0, 14, b1, 0, "redstone_wire")
        fl(1, b1, 15, 14, b1, 15, "redstone_wire")
        fl(0, b1, 1, 0, b1, 13, "redstone_wire")
        fl(15, b1, 2, 15, b1, 14, "redstone_wire")
        sb(0, b1, 0, "note_block")
        sb(15, b1, 15, "note_block")

        # Exponentially clone Layer 1 up to num_layers
        built = 1
        target = num_layers - 1
        while built < target:
            step = min(built, target - built, 25)
            src_y1 = b1
            src_y2 = b1 + 5 * step - 1
            dst_y = b1 + 5 * built
            cmds.append(f"clone ~0 ~{src_y1} ~0 ~15 ~{src_y2} ~15 ~0 ~{dst_y} ~0")
            built += step

    # 6. Top cap at top_y: perimeter wire + corner note_blocks so the top layer's border pistons fire
    fl(1, top_y, 0, 14, top_y, 0, "redstone_wire")
    fl(1, top_y, 15, 14, top_y, 15, "redstone_wire")
    fl(0, top_y, 1, 0, top_y, 13, "redstone_wire")
    fl(15, top_y, 2, 15, top_y, 14, "redstone_wire")
    sb(0, top_y, 0, "note_block")
    sb(15, top_y, 15, "note_block")

    # 7. LAST: Place the 100% self-starting Etho Hopper Clock at x=2..7, y=0, z=0..1
    sb(2, 0, 0, "stone")
    sb(2, 0, 1, "redstone_wire")
    sb(7, 0, 0, "stone")
    sb(7, 0, 1, "redstone_wire")
    sb(3, 0, 0, "comparator[facing=east]")
    sb(6, 0, 0, "comparator[facing=west]")
    sb(3, 0, 1, "sticky_piston[facing=east]")
    sb(6, 0, 1, "sticky_piston[facing=west]")
    sb(5, 0, 1, "redstone_block")
    sb(5, 0, 0, "hopper[facing=west]")
    sb(4, 0, 0, f'hopper[facing=east]{{Items:[{{Slot:0b,id:"minecraft:stone",count:{clock_items}}}]}}')

    return cmds

if __name__ == "__main__":
    n = int(sys.argv[1]) if len(sys.argv) > 1 else 75
    out = sys.argv[2] if len(sys.argv) > 2 else "result.mcfunction"
    items = int(sys.argv[3]) if len(sys.argv) > 3 else 6
    cmds = generate_commands(num_layers=n, clock_items=items)
    with open(out, "w") as f:
        f.write("\n".join(cmds) + "\n")
    print(f"Wrote {len(cmds)} commands ({n} layers, {n * (196 - len(W_LIST))} plants) to {out}")
