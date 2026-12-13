import java.nio.file.Path;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;

import net.minecraft.core.BlockPos;
import net.minecraft.world.Container;
import net.minecraft.world.entity.item.ItemEntity;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.item.Items;
import net.minecraft.world.level.block.ChestBlock;
import net.minecraft.world.level.block.state.properties.ChestType;

public final class DistributorTest {
    private final TestWorld world;
    private final Set<BlockPos> ports = new HashSet<>();
    private final Container input;
    private final Container[] outputs;
    private final int reserve;
    private int inserted;

    private DistributorTest(TestWorld world, String[] args) {
        this.world = world;
        input = chest(args[1]);
        outputs = new Container[] {chest(args[2]), chest(args[3]), chest(args[4])};
        TestWorld.check(input.isEmpty() && delivered() == 0, "Expected empty input and output chests");
        reserve = internal();
    }

    private Container chest(String coordinates) {
        int[] xyz = Arrays.stream(coordinates.split(",")).mapToInt(Integer::parseInt).toArray();
        var pos = TestWorld.ORIGIN.offset(xyz[0], xyz[1], xyz[2]);
        var state = world.level.getBlockState(pos);
        TestWorld.check(state.getBlock() instanceof ChestBlock, "No chest at " + coordinates);
        TestWorld.check(ports.add(pos), "Repeated chest at " + coordinates);
        if (state.getValue(ChestBlock.TYPE) != ChestType.SINGLE)
            TestWorld.check(ports.add(pos.relative(ChestBlock.getConnectedDirection(state))), "Shared double chest");
        var chest = ChestBlock.getContainer((ChestBlock) state.getBlock(), state, world.level, pos, false);
        TestWorld.check(chest != null, "Blocked chest at " + coordinates);
        return chest;
    }

    private int internal() {
        int n = 0;
        for (var block : world.blockEntities()) {
            if (!ports.contains(block.getBlockPos()) && block instanceof Container c) n += c.countItem(Items.STONE);
        }
        for (var entity : world.level.getAllEntities())
            if (entity instanceof Container c) n += c.countItem(Items.STONE);
        return n;
    }

    private int delivered() {
        int n = 0;
        for (var c : outputs) n += c.countItem(Items.STONE);
        return n;
    }

    private void insert(int amount) {
        for (int i = 0; i < input.getContainerSize() && amount > 0; i++) {
            var stack = input.getItem(i);
            if (!stack.isEmpty() && stack.getItem() != Items.STONE) continue;
            int n = Math.min(amount, 64 - stack.getCount());
            if (n == 0) continue;
            input.setItem(i, new ItemStack(Items.STONE, stack.getCount() + n));
            inserted += n;
            amount -= n;
        }
        TestWorld.check(amount == 0, "Input chest full");
        input.setChanged();
    }

    private void checkpoint(int limit) throws Throwable {
        int ticks = 0;
        while (ticks < limit && delivered() != inserted) {
            world.step();
            ticks++;
        }
        world.step(limit - ticks);
        var counts = Arrays.stream(outputs).mapToInt(c -> c.countItem(Items.STONE)).summaryStatistics();
        int loose = 0, foreign = 0;
        for (var entity : world.level.getAllEntities()) {
            if (entity instanceof ItemEntity item && item.getItem().getItem() == Items.STONE)
                loose += item.getItem().getCount();
        }
        for (var chest : outputs)
            for (var stack : chest)
                if (!stack.isEmpty() && stack.getItem() != Items.STONE) foreign += stack.getCount();
        int remaining = input.countItem(Items.STONE);
        int held = internal() - reserve;
        int missing = inserted - delivered() - remaining - held - loose;
        boolean pass = delivered() == inserted && counts.getMax() - counts.getMin() <= 1
            && foreign == 0 && remaining == 0 && held == 0 && loose == 0;
        System.out.printf("CHECK in=%d out=%d,%d,%d input=%d held=%d loose=%d missing=%d foreign=%d ticks=%d pass=%s%n",
            inserted, outputs[0].countItem(Items.STONE), outputs[1].countItem(Items.STONE),
            outputs[2].countItem(Items.STONE), remaining, held, loose, missing, foreign, ticks, pass);
        TestWorld.check(pass, "Distribution failed after " + inserted + " items");
    }

    private void run(String scenario) throws Throwable {
        switch (scenario) {
            case "stack" -> insert(64);
            case "burst" -> insert(192);
            case "full" -> {
                insert(1728);
                checkpoint(120000);
                return;
            }
            case "singles" -> {
                for (int i = 0; i < 12; i++) {
                    if (i > 0) world.step(40);
                    insert(1);
                }
            }
            case "uneven" -> {
                for (int n : new int[] {2, 7, 1, 53, 9}) {
                    insert(n);
                    checkpoint(12000);
                }
                return;
            }
            default -> throw new IllegalArgumentException(scenario);
        }
        checkpoint(12000);
    }

    public static void main(String[] args) throws Throwable {
        TestWorld.check(args.length == 5, "Expected scenario and four x,y,z chest coordinates, input first");
        TestWorld.launch(world -> {
            world.place(Path.of("input.nbt"));
            world.step(200);
            new DistributorTest(world, args).run(args[0]);
        });
    }
}
