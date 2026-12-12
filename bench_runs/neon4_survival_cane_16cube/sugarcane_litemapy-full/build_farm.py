from litemapy import Region, BlockState, Entity

OUT_PATH = "/Volumes/The Vault/mcai-bench/runs/neon4_survival_cane_16cube/sugarcane_litemapy-full/result.litematic"

TERRACOTTA = BlockState("minecraft:white_glazed_terracotta")
DIRT = BlockState("minecraft:dirt")
LEAVES_W = BlockState("minecraft:oak_leaves", waterlogged="true", persistent="true")
CANE = BlockState("minecraft:sugar_cane")
SLIME = BlockState("minecraft:slime_block")
REDSTONE_BLOCK = BlockState("minecraft:redstone_block")
WIRE = BlockState("minecraft:redstone_wire")
NOTE_BLOCK = BlockState("minecraft:note_block")


def compute_planting_layout():
    """Compute swept cells (excluding z=1 and z=14 wall-crush rows), optimal waterlogged leaves, and cane."""
    swept = set()
    for z in range(2, 14):
        swept.add((7, z))
        swept.add((8, z))
    for x in range(1, 7):
        for z in range(2, 13):
            swept.add((x, z))
    for x in range(9, 15):
        for z in range(3, 14):
            swept.add((x, z))

    # Reserved perimeter cells at planting layer y0+2 (auto-starter at (12..13,0))
    blocked_ext = {(12, 0), (13, 0)}

    free_hydrated = set()
    for x, z in swept:
        for dx, dz in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            nx, nz = x + dx, z + dz
            if 0 <= nx <= 15 and 0 <= nz <= 15 and (nx, nz) not in swept and (nx, nz) not in blocked_ext:
                free_hydrated.add((x, z))
                break

    need_internal = swept - free_hydrated

    def is_valid(water_set):
        for x, z in need_internal:
            if (x, z) in water_set:
                continue
            if not any((x + dx, z + dz) in water_set for dx, dz in ((1, 0), (-1, 0), (0, 1), (0, -1))):
                return False
        return True

    best_water = None
    for shift in range(5):
        for mult in (2, 3):
            water = {(x, z) for (x, z) in swept if (x + mult * z + shift) % 5 == 0}
            changed = True
            while changed:
                changed = False
                for w in sorted(water):
                    if is_valid(water - {w}):
                        water.remove(w)
                        changed = True
            for _ in range(3):
                improved = False
                wlist = sorted(water)
                for i in range(len(wlist)):
                    for j in range(i + 1, len(wlist)):
                        w1, w2 = wlist[i], wlist[j]
                        if w1 not in water or w2 not in water:
                            continue
                        base = water - {w1, w2}
                        uncov = [
                            c for c in need_internal
                            if c not in base and not any(
                                (c[0] + dx, c[1] + dz) in base for dx, dz in ((1, 0), (-1, 0), (0, 1), (0, -1))
                            )
                        ]
                        if not uncov:
                            water = base
                            improved = True
                            break
                        cands = set()
                        for u in uncov:
                            cands.add(u)
                            for dx, dz in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                                if (u[0] + dx, u[1] + dz) in swept:
                                    cands.add((u[0] + dx, u[1] + dz))
                        for c in sorted(cands):
                            if all(u == c or abs(u[0] - c[0]) + abs(u[1] - c[1]) == 1 for u in uncov):
                                water = base | {c}
                                improved = True
                                break
                        if improved:
                            break
                    if improved:
                        break
            if best_water is None or len(water) < len(best_water):
                best_water = set(water)

    cane = swept - best_water

    ext_needed = {
        (x, z) for (x, z) in cane
        if not any((x + dx, z + dz) in best_water for dx, dz in ((1, 0), (-1, 0), (0, 1), (0, -1)))
    }
    ext_cands = set()
    for x, z in ext_needed:
        for dx, dz in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            nx, nz = x + dx, z + dz
            if 0 <= nx <= 15 and 0 <= nz <= 15 and (nx, nz) not in swept and (nx, nz) not in blocked_ext:
                ext_cands.add((nx, nz))

    ext_water = set()
    rem = set(ext_needed)
    while rem:
        c = max(
            sorted(ext_cands - ext_water),
            key=lambda p: sum((p[0] + dx, p[1] + dz) in rem for dx, dz in ((1, 0), (-1, 0), (0, 1), (0, -1))),
        )
        ext_water.add(c)
        for dx, dz in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            rem.discard((c[0] + dx, c[1] + dz))

    all_water = best_water | ext_water
    for x, z in cane:
        assert any((x + dx, z + dz) in all_water for dx, dz in ((1, 0), (-1, 0), (0, 1), (0, -1))), f"Unwatered cane {(x, z)}"

    return swept, cane, best_water, ext_water


def place_serpentine_rails(reg, y_rail, layer_idx):
    """Place two non-colliding X-running 14x7 serpentine tracks: North (z=1..7) and South (z=8..14)."""
    for x in range(1, 15):
        for z in range(1, 15):
            reg[x, y_rail, z] = BlockState("minecraft:rail", shape="east_west")

    # --- North Track (z=1..7): starts at (14, 1) going west, ends at (1, 7) ---
    for z in (1, 3, 5):
        reg[1, y_rail, z] = BlockState("minecraft:rail", shape="south_east")
        reg[1, y_rail, z + 1] = BlockState("minecraft:rail", shape="north_east")
    for z in (2, 4, 6):
        reg[14, y_rail, z] = BlockState("minecraft:rail", shape="south_west")
        reg[14, y_rail, z + 1] = BlockState("minecraft:rail", shape="north_west")

    # --- South Track (z=8..14): starts at (14, 14) going west, ends at (1, 8) ---
    for z in (14, 12, 10):
        reg[1, y_rail, z] = BlockState("minecraft:rail", shape="north_east")
        reg[1, y_rail, z - 1] = BlockState("minecraft:rail", shape="south_east")
    for z in (13, 11, 9):
        reg[14, y_rail, z] = BlockState("minecraft:rail", shape="north_west")
        reg[14, y_rail, z - 1] = BlockState("minecraft:rail", shape="south_west")

    # Mid-track self-powered boosters: x=3..5 and x=10..12
    # Keeps detector_rails >=2 blocks from curved rails (x=1, x=14) AND off x=6..9 (flying machine pistons)
    for z in (2, 4, 6, 9, 11, 13):
        reg[3, y_rail, z] = BlockState("minecraft:detector_rail", shape="east_west")
        reg[4, y_rail, z] = BlockState("minecraft:powered_rail", shape="east_west")
        reg[5, y_rail, z] = BlockState("minecraft:detector_rail", shape="east_west")

        reg[10, y_rail, z] = BlockState("minecraft:detector_rail", shape="east_west")
        reg[11, y_rail, z] = BlockState("minecraft:powered_rail", shape="east_west")
        reg[12, y_rail, z] = BlockState("minecraft:detector_rail", shape="east_west")

    # West ends of both tracks: (1, 7) and (1, 8) bounce cleanly off TERRACOTTA bumpers via detector+powered rails!
    for z in (7, 8):
        reg[0, y_rail, z] = TERRACOTTA
        reg[1, y_rail, z] = BlockState("minecraft:powered_rail", shape="east_west")
        reg[2, y_rail, z] = BlockState("minecraft:powered_rail", shape="east_west")
        reg[3, y_rail, z] = BlockState("minecraft:detector_rail", shape="east_west")

    # East starts: TERRACOTTA bumpers at (15, 1) and (15, 14) so minecarts auto-launch on Tick 1
    reg[15, y_rail, 1] = TERRACOTTA
    if layer_idx == 0:
        # Layer 0 powers (14, 1, 1) from below; (13, 1, 1) triggers the 1-shot auto-starter on Tick 3
        reg[14, 0, 1] = REDSTONE_BLOCK
        reg[14, y_rail, 1] = BlockState("minecraft:powered_rail", shape="east_west", powered="true")
        reg[13, y_rail, 1] = BlockState("minecraft:detector_rail", shape="east_west")
    else:
        reg[14, y_rail, 0] = REDSTONE_BLOCK
        reg[14, y_rail, 1] = BlockState("minecraft:powered_rail", shape="east_west", powered="true")
        reg[13, y_rail, 1] = BlockState("minecraft:powered_rail", shape="east_west", powered="true")

    reg[15, y_rail, 14] = TERRACOTTA
    reg[14, y_rail, 15] = REDSTONE_BLOCK
    reg[14, y_rail, 14] = BlockState("minecraft:powered_rail", shape="east_west", powered="true")
    reg[13, y_rail, 14] = BlockState("minecraft:powered_rail", shape="east_west", powered="true")

    e_north = Entity("minecraft:hopper_minecart")
    e_north.position = (14.5, y_rail + 0.0625, 1.5)
    reg.entities.append(e_north)

    e_south = Entity("minecraft:hopper_minecart")
    e_south.position = (14.5, y_rail + 0.0625, 14.5)
    reg.entities.append(e_south)


def build_farm():
    reg = Region(0, 0, 0, 16, 16, 16)
    swept, cane, best_water, ext_water = compute_planting_layout()

    for layer_idx in range(3):
        y0 = layer_idx * 5
        y_floor = y0
        y_rail = y0 + 1
        y_plant = y0 + 2
        y_cane = y0 + 3
        y_fm = y0 + 4

        # 1. Floor under rails (x=1..14, z=1..14)
        # For Layers 1 & 2 (y=5, 10), also seal over the perimeter walls below so no item can squeeze out the top edge!
        for x in range(1, 15):
            for z in range(1, 15):
                reg[x, y_floor, z] = TERRACOTTA
        if layer_idx > 0:
            for i in range(1, 15):
                reg[0, y_floor, i] = TERRACOTTA
                reg[15, y_floor, i] = TERRACOTTA
                reg[i, y_floor, 0] = TERRACOTTA
                reg[i, y_floor, 15] = TERRACOTTA

        # Unloading hoppers on z=1 (North track) and z=14 (South track), x=1..10 -> chain west into outer corner pipes
        for x in range(1, 11):
            reg[x, y_floor, 1] = BlockState("minecraft:hopper", facing="west")
            reg[x, y_floor, 14] = BlockState("minecraft:hopper", facing="west")
        if layer_idx > 0:
            reg[0, y_floor, 1] = BlockState("minecraft:hopper", facing="north")
            reg[0, y_floor, 14] = BlockState("minecraft:hopper", facing="south")

        # 2. Rails & hopper minecarts
        place_serpentine_rails(reg, y_rail, layer_idx)

        # 3. Planting layer (dirt + waterlogged oak leaves)
        for x in range(1, 15):
            for z in range(1, 15):
                if (x, z) in best_water or (x, z) in ext_water:
                    reg[x, y_plant, z] = LEAVES_W
                else:
                    reg[x, y_plant, z] = DIRT
        for x, z in ext_water:
            if x in (0, 15) or z in (0, 15):
                reg[x, y_plant, z] = LEAVES_W

        # 4. Sugarcane stalks (height 1 base)
        for x, z in cane:
            reg[x, y_cane, z] = CANE

        # 5. Airtight perimeter walls at sugarcane & flying machine heights (skip 4 outer corners)
        for i in range(1, 15):
            for y in (y_cane, y_fm):
                reg[0, y, i] = TERRACOTTA
                reg[15, y, i] = TERRACOTTA
                reg[i, y, 0] = TERRACOTTA
                reg[i, y, 15] = TERRACOTTA

        # Seal outer curved-rail corners (1, 1) and (1, 14) at cane/fm height so items never rest outside curved rail pickup AABB
        for y in (y_cane, y_fm):
            reg[1, y, 1] = TERRACOTTA
            reg[1, y, 14] = TERRACOTTA

        # 6. 1-tall 2-way flying machine at y_fm, z=1..4 (10 blocks per half, 100% slime)
        reg[7, y_fm, 1] = SLIME
        reg[7, y_fm, 2] = SLIME
        reg[8, y_fm, 1] = BlockState("minecraft:observer", facing="north")
        reg[8, y_fm, 2] = BlockState("minecraft:sticky_piston", facing="south")
        for x in range(1, 7):
            reg[x, y_fm, 2] = SLIME

        reg[7, y_fm, 3] = BlockState("minecraft:sticky_piston", facing="north")
        reg[7, y_fm, 4] = BlockState("minecraft:observer", facing="south")
        reg[8, y_fm, 3] = SLIME
        reg[8, y_fm, 4] = SLIME
        for x in range(9, 15):
            reg[x, y_fm, 3] = SLIME

        # 7. Airtight South return station (z=14..15, x=5..8, y=y_fm)
        # Furnace bumper (full 1x1x1 solid immovable wall) + Note Block trigger (full 1x1x1 solid cube)
        # leaves ZERO gaps for sugarcane drops to enter z=15!
        reg[5, y_cane, 14] = TERRACOTTA
        reg[6, y_cane, 14] = TERRACOTTA
        reg[8, y_fm, 15] = BlockState("minecraft:furnace", facing="south")
        reg[6, y_fm, 14] = BlockState("minecraft:observer", facing="east")
        reg[5, y_fm, 14] = TERRACOTTA
        reg[5, y_fm, 15] = WIRE
        reg[6, y_fm, 15] = BlockState("minecraft:repeater", facing="west", delay="4")
        reg[7, y_fm, 15] = NOTE_BLOCK

        # 8. Airtight North return station (z=0..1, x=7..10, y=y_fm)
        reg[9, y_cane, 1] = TERRACOTTA
        reg[10, y_cane, 1] = TERRACOTTA
        reg[7, y_fm, 0] = BlockState("minecraft:furnace", facing="north")
        reg[9, y_fm, 1] = BlockState("minecraft:observer", facing="west")
        reg[10, y_fm, 1] = TERRACOTTA
        reg[10, y_fm, 0] = WIRE
        reg[9, y_fm, 0] = BlockState("minecraft:repeater", facing="east", delay="4")
        reg[8, y_fm, 0] = NOTE_BLOCK

    # 9. Airtight roof over Layer 2 at y=15 (covers interior AND wall tops so zero drops escape)
    for x in range(1, 15):
        for z in range(0, 16):
            reg[x, 15, z] = TERRACOTTA
    for z in range(1, 15):
        reg[0, 15, z] = TERRACOTTA
        reg[15, 15, z] = TERRACOTTA

    # 10. Vertical hopper collection pipes in outer corners (0, y, 0) and (0, y, 15) so inner walls stay 100% sealed
    for y in range(1, 11):
        reg[0, y, 0] = BlockState("minecraft:hopper", facing="down")
        reg[0, y, 15] = BlockState("minecraft:hopper", facing="down")

    # Two double chests on west side x=0, y=0 (6,912 sugarcane total storage capacity)
    # Layer 0 hoppers (1, 0, 1) and (1, 0, 14) feed directly into (0, 0, 1) and (0, 0, 14);
    # Vertical pipes (0, 1, 0) and (0, 1, 15) feed directly into (0, 0, 0) and (0, 0, 15).
    reg[0, 0, 0] = BlockState("minecraft:chest", facing="west", type="right")
    reg[0, 0, 1] = BlockState("minecraft:chest", facing="west", type="left")
    reg[0, 0, 14] = BlockState("minecraft:chest", facing="west", type="right")
    reg[0, 0, 15] = BlockState("minecraft:chest", facing="west", type="left")

    # 11. Compact 1-Shot Auto-Starter on z=0 (x=11..13)
    reg[13, 0, 0] = TERRACOTTA
    reg[12, 0, 0] = TERRACOTTA
    reg[13, 1, 0] = WIRE
    reg[12, 1, 0] = TERRACOTTA
    reg[12, 2, 0] = WIRE
    # Seal interior column (13, 3..4, 1) floor-to-ceiling so no item can ever land on a ledge or escape
    reg[13, 3, 1] = TERRACOTTA
    reg[13, 4, 1] = TERRACOTTA
    reg[13, 3, 0] = TERRACOTTA
    reg[13, 4, 0] = BlockState("minecraft:sticky_piston", facing="down")

    # Layer 0 (y_fm = 4):
    reg[12, 3, 0] = BlockState("minecraft:observer", facing="down")
    reg[12, 4, 0] = WIRE
    reg[11, 3, 0] = TERRACOTTA
    reg[11, 4, 0] = BlockState("minecraft:repeater", facing="east", delay="1")

    # Layer 1 (y_fm = 9):
    for y in range(5, 9):
        reg[12, y, 0] = BlockState("minecraft:observer", facing="down")
    reg[12, 9, 0] = WIRE
    reg[11, 8, 0] = TERRACOTTA
    reg[11, 9, 0] = BlockState("minecraft:repeater", facing="east", delay="1")

    # Layer 2 (y_fm = 14):
    for y in range(10, 14):
        reg[12, y, 0] = BlockState("minecraft:observer", facing="down")
    reg[12, 14, 0] = WIRE
    reg[11, 13, 0] = TERRACOTTA
    reg[11, 14, 0] = BlockState("minecraft:repeater", facing="east", delay="1")

    schem = reg.as_schematic(
        name="Survival 16x16x16 3-Layer Sugarcane Farm",
        author="Antigravity",
        description="384-plant 3-layer airtight flying-machine sugarcane farm with 100% zero-loss hopper minecart collection",
    )
    schem.save(OUT_PATH)

    counts = {}
    for x in range(16):
        for y in range(16):
            for z in range(16):
                b = reg[x, y, z]
                if b.id != "minecraft:air":
                    counts[b.id] = counts.get(b.id, 0) + 1
    total = sum(counts.values())
    print(f"Saved {OUT_PATH}")
    print(f"Sugarcane plants: {3 * len(cane)} ({len(cane)} per layer x 3 layers)")
    print(f"Total blocks: {total}, Unique block types: {len(counts)}, Entities: {len(reg.entities)}")
    for k, v in sorted(counts.items(), key=lambda kv: -kv[1]):
        print(f"  {k:36s}: {v}")


if __name__ == "__main__":
    build_farm()
