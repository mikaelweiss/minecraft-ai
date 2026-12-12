import mcschematic

OUTPUT_DIR = "/Volumes/The Vault/mcai-bench/runs/neon4_ablation_5m/piston-door_mcschematic-full"

def build():
    schem = mcschematic.MCSchematic()

    def set_b(x, y, z, block):
        schem.setBlock((x, y, z), block)

    def fill(x1, y1, z1, x2, y2, z2, block):
        for x in range(min(x1, x2), max(x1, x2) + 1):
            for y in range(min(y1, y2), max(y1, y2) + 1):
                for z in range(min(z1, z2), max(z1, z2) + 1):
                    set_b(x, y, z, block)

    # Base sub-floor and floor
    fill(0, 0, 0, 9, 0, 5, "minecraft:stone")
    fill(0, 1, 0, 9, 1, 5, "minecraft:stone")

    # Front stone wall at z=1 (flush face at z=1, facing north -z)
    fill(0, 2, 1, 9, 5, 1, "minecraft:stone")
    # 2x2 doorway opening in front wall
    fill(4, 2, 1, 5, 3, 1, "minecraft:air")

    # Lever on the front wall next to the doorway (attached to (3, 2, 1))
    set_b(3, 2, 0, "minecraft:lever[face=wall,facing=north,powered=false]")

    # Back tunnel framing around the 2x2 exit
    fill(3, 2, 4, 3, 4, 4, "minecraft:stone")
    fill(6, 2, 4, 6, 4, 4, "minecraft:stone")
    fill(4, 4, 2, 5, 4, 5, "minecraft:stone")

    # Left sideways sticky pistons (facing east +x)
    for y in (2, 3):
        set_b(2, y, 2, "minecraft:sticky_piston[facing=east,extended=false]")
        set_b(2, y, 3, "minecraft:sticky_piston[facing=east,extended=false]")
        # Retracted left stone door blocks & north-facing sticky pistons
        set_b(3, y, 2, "minecraft:stone")
        set_b(3, y, 3, "minecraft:sticky_piston[facing=north,extended=false]")

    # Right sideways sticky pistons (facing west -x)
    for y in (2, 3):
        set_b(7, y, 2, "minecraft:sticky_piston[facing=west,extended=false]")
        set_b(7, y, 3, "minecraft:sticky_piston[facing=west,extended=false]")
        # Retracted right stone door blocks & north-facing sticky pistons
        set_b(6, y, 2, "minecraft:stone")
        set_b(6, y, 3, "minecraft:sticky_piston[facing=north,extended=false]")

    # Roof blocks above pistons (y=4)
    for x in (2, 3, 4, 5, 6, 7):
        set_b(x, 4, 3, "minecraft:stone")
    set_b(2, 4, 2, "minecraft:stone")
    set_b(7, 4, 2, "minecraft:stone")

    # Jeb door roof circuit (y=5)
    set_b(4, 5, 3, "minecraft:redstone_wire")
    set_b(5, 5, 3, "minecraft:redstone_wire")
    # Repeaters pointing outward: facing=east outputs WEST, facing=west outputs EAST
    set_b(3, 5, 3, "minecraft:repeater[facing=east,delay=2]")
    set_b(6, 5, 3, "minecraft:repeater[facing=west,delay=2]")
    set_b(2, 5, 3, "minecraft:redstone_wire")
    set_b(2, 5, 2, "minecraft:redstone_wire")
    set_b(7, 5, 3, "minecraft:redstone_wire")
    set_b(7, 5, 2, "minecraft:redstone_wire")

    # Underground wire channel from lever block (3, 2, 1) to x=0
    for x in (3, 2, 1, 0):
        set_b(x, 1, 1, "minecraft:redstone_wire")
    set_b(0, 1, 2, "minecraft:redstone_wire")

    # Staircase up along x=0 (z=2..5) then across z=5 to center roof (4, 5, 3)
    set_b(0, 1, 3, "minecraft:stone")
    set_b(0, 2, 3, "minecraft:redstone_wire")

    set_b(0, 2, 4, "minecraft:stone")
    set_b(0, 3, 4, "minecraft:redstone_wire")

    set_b(0, 2, 5, "minecraft:stone")
    set_b(0, 3, 5, "minecraft:stone")
    set_b(0, 4, 5, "minecraft:redstone_wire")

    fill(1, 2, 5, 3, 3, 5, "minecraft:stone")
    for x in (1, 2, 3, 4):
        set_b(x, 4, 5, "minecraft:stone")
        set_b(x, 5, 5, "minecraft:redstone_wire")

    set_b(4, 5, 4, "minecraft:redstone_wire")

    schem.save(OUTPUT_DIR, "result", mcschematic.Version.JE_1_21_5)
    print("Saved result.schem")

if __name__ == "__main__":
    build()
