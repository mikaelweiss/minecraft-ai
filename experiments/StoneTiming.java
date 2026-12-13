import net.minecraft.core.BlockPos;
import net.minecraft.core.Direction;
import net.minecraft.world.level.block.Block;
import net.minecraft.world.level.block.Blocks;
import net.minecraft.world.level.block.piston.PistonBaseBlock;

public class StoneTiming {
    private final TestWorld world;

    private StoneTiming(TestWorld world) {
        this.world = world;
    }

    private void fill(int x0, int y, int z0, int x1, int z1, Block block) {
        for (var p : BlockPos.betweenClosed(x0, y, z0, x1, y, z1))
            world.level.setBlock(p, block.defaultBlockState(), Block.UPDATE_ALL);
    }

    private int stone(int first, int last) {
        int total = 0;
        for (var p : BlockPos.betweenClosed(first, 66, 3, last, 66, 9))
            if (world.level.getBlockState(p).is(Blocks.STONE)) total++;
        return total;
    }

    private void build() {
        fill(1, 65, 1, 8, 11, Blocks.SMOOTH_STONE);
        for (int x : new int[] {2, 4}) {
            fill(x, 67, 2, x, 10, Blocks.GLASS);
            for (int z : new int[] {2, 10}) fill(x, 66, z, x, z, Blocks.GLASS);
        }
        for (int z : new int[] {1, 11})
            for (int y = 66; y <= 67; y++) fill(3, y, z, 3, z, Blocks.GLASS);
        var piston = Blocks.PISTON.defaultBlockState().setValue(PistonBaseBlock.FACING, Direction.EAST);
        for (int z = 3; z <= 9; z++)
            world.level.setBlock(new BlockPos(2, 66, z), piston, Block.UPDATE_ALL);
        fill(3, 66, 3, 4, 9, Blocks.STONE);
        for (int z : new int[] {2, 10}) {
            fill(3, 67, z, 3, z, Blocks.GLASS);
            fill(3, 66, z, 3, z, Blocks.WATER);
        }
        fill(3, 67, 3, 3, 9, Blocks.LAVA);
    }

    private void measure(int interval, int finalWait) throws Throwable {
        world.reset();
        build();
        world.step(40);
        int source = 0, delivered = 0, complete = 0;
        for (int cycle = 0; cycle < 100; cycle++) {
            // Isolate stone delivery from the randomness of actual moss spread.
            fill(4, 66, 3, 6, 9, Blocks.MOSS_BLOCK);
            for (int push = 0; push < 3; push++) {
                fill(1, 66, 3, 1, 9, Blocks.REDSTONE_BLOCK);
                world.step(2);
                fill(1, 66, 3, 1, 9, Blocks.AIR);
                world.step((push == 2 ? finalWait : interval) - 2);
                source += stone(3, 3);
            }
            int received = stone(4, 6);
            delivered += received;
            if (received == 21) complete++;
        }
        System.out.printf("interval=%d finalWait=%d source=%d delivered=%d complete=%d%n",
            interval, finalWait, source, delivered, complete);
    }

    public static void main(String[] args) throws Throwable {
        TestWorld.launch(world -> {
            var trial = new StoneTiming(world);
            for (int i = 0; i < 3; i++) {
                trial.measure(30, 30);
                trial.measure(32, 62);
                trial.measure(20, 20);
            }
        });
    }
}
