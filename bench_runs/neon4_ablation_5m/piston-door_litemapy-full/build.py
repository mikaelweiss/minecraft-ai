from pathlib import Path
from litemapy import BlockState, Region

OUT_PATH = Path("/Volumes/The Vault/mcai-bench/runs/neon4_ablation_5m/piston-door_litemapy-full/result.litematic")

W, H, L = 10, 6, 6  # x: 0..9, y: 0..5, z: 0..5

AIR = BlockState("minecraft:air")
STONE = BlockState("minecraft:stone")


def build() -> None:
    reg = Region(0, 0, 0, W, H, L)

    def setb(x: int, y: int, z: int, block: BlockState) -> None:
        reg[x, y, z] = block

    # Floor (y=0)
    for x in range(W):
        for z in range(L):
            setb(x, 0, z, STONE)

    # Front stone wall at z=4 (y=1..4, x=0..9), facing south (+z)
    for x in range(W):
        for y in range(1, 5):
            setb(x, y, 4, STONE)

    # Side walls enclosing the piston mechanism from the sides (x=0 and x=9, z=1..3, y=1..4)
    for z in (1, 2, 3):
        for y in (1, 2, 3, 4):
            setb(0, y, z, STONE)
            setb(9, y, z, STONE)

    # Ceiling / top support blocks at y=3 above pistons & corridor (z=2..3, x=2..7)
    for x in range(2, 8):
        for z in (2, 3):
            setb(x, 3, z, STONE)

    # Support blocks for lever routing repeaters at x=1, y=1, z=2..3
    setb(1, 1, 3, STONE)
    setb(1, 1, 2, STONE)
    # Inverter base block and top block at x=1, z=1
    setb(1, 1, 1, STONE)
    setb(1, 2, 1, STONE)
    setb(1, 4, 1, STONE)

    # Support blocks for top redstone bus at y=3, z=0 (x=1..4) and (4,3,1)
    for x in range(1, 5):
        setb(x, 3, 0, STONE)
    setb(4, 3, 1, STONE)

    # Lever on front face of stone wall (z=5, attached to (1,2,4))
    setb(1, 2, 5, BlockState("minecraft:lever", face="wall", facing="south", powered="false"))

    # Repeaters routing lever signal north (-z) past left side pistons without powering them
    # In MC Java, repeater facing is the direction signal comes FROM (opposite to output arrow)
    setb(1, 2, 3, BlockState("minecraft:repeater", facing="south", delay="1", powered="false", locked="false"))
    setb(1, 2, 2, BlockState("minecraft:repeater", facing="south", delay="1", powered="false", locked="false"))

    # Redstone torch inverter on top of (1,2,1) -> strongly powers (1,4,1) when lever is OFF
    setb(1, 3, 1, BlockState("minecraft:redstone_torch", lit="true"))

    # Top redstone wiring (y=4) in steady-state CLOSED (lever OFF -> torch LIT -> door flush closed)
    setb(1, 4, 0, BlockState("minecraft:redstone_wire", east="side", north="none", south="side", west="none", power="15"))
    setb(2, 4, 0, BlockState("minecraft:redstone_wire", east="side", north="none", south="none", west="side", power="14"))
    setb(3, 4, 0, BlockState("minecraft:redstone_wire", east="side", north="none", south="none", west="side", power="13"))
    setb(4, 4, 0, BlockState("minecraft:redstone_wire", east="none", north="none", south="side", west="side", power="12"))
    setb(4, 4, 1, BlockState("minecraft:redstone_wire", east="none", north="side", south="side", west="none", power="11"))
    setb(4, 4, 2, BlockState("minecraft:redstone_wire", east="side", north="side", south="none", west="side", power="10"))
    setb(5, 4, 2, BlockState("minecraft:redstone_wire", east="side", north="none", south="none", west="side", power="9"))

    # Delay repeaters feeding side pistons (output outward: left -> west, right -> east)
    setb(3, 4, 2, BlockState("minecraft:repeater", facing="east", delay="3", powered="true", locked="false"))
    setb(6, 4, 2, BlockState("minecraft:repeater", facing="west", delay="3", powered="true", locked="false"))

    # Side piston dust lines (y=4, z=2..3)
    setb(2, 4, 2, BlockState("minecraft:redstone_wire", east="side", north="none", south="side", west="none", power="15"))
    setb(2, 4, 3, BlockState("minecraft:redstone_wire", east="none", north="side", south="none", west="none", power="14"))
    setb(7, 4, 2, BlockState("minecraft:redstone_wire", east="none", north="none", south="side", west="side", power="15"))
    setb(7, 4, 3, BlockState("minecraft:redstone_wire", east="none", north="side", south="none", west="none", power="14"))

    # 12 sticky pistons + piston heads + 4 flush stone door blocks in CLOSED state
    for y in (1, 2):
        # Left side pistons (extended east)
        setb(2, y, 3, BlockState("minecraft:sticky_piston", facing="east", extended="true"))
        setb(3, y, 3, BlockState("minecraft:piston_head", facing="east", type="sticky", short="false"))
        setb(2, y, 2, BlockState("minecraft:sticky_piston", facing="east", extended="true"))
        setb(3, y, 2, BlockState("minecraft:piston_head", facing="east", type="sticky", short="false"))

        # Right side pistons (extended west)
        setb(7, y, 3, BlockState("minecraft:sticky_piston", facing="west", extended="true"))
        setb(6, y, 3, BlockState("minecraft:piston_head", facing="west", type="sticky", short="false"))
        setb(7, y, 2, BlockState("minecraft:sticky_piston", facing="west", extended="true"))
        setb(6, y, 2, BlockState("minecraft:piston_head", facing="west", type="sticky", short="false"))

        # Front-pushing pistons (pushed to x=4,5 and extended south to z=4)
        for x in (4, 5):
            setb(x, y, 2, BlockState("minecraft:sticky_piston", facing="south", extended="true"))
            setb(x, y, 3, BlockState("minecraft:piston_head", facing="south", type="sticky", short="false"))
            setb(x, y, 4, STONE)

    schem = reg.as_schematic(
        name="Flush 2x2 Piston Door",
        author="agent",
        description="Working flush 2x2 Jeb piston door in a stone wall with lever control",
        mc_version=3955,
    )
    schem.save(str(OUT_PATH))
    print(f"Saved {OUT_PATH} ({W}x{H}x{L})")


if __name__ == "__main__":
    build()
