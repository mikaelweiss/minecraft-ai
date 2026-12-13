import java.nio.file.Path;
import net.minecraft.world.level.block.Blocks;

public class Trial {
    public static void main(String[] args) throws Throwable {
        TestWorld.launch(world -> {
            if (args.length > 0) world.place(Path.of("input.nbt"));
            world.step(20);
            TestWorld.check(world.level.getBlockState(TestWorld.ORIGIN).is(Blocks.STONE_BRICKS), "Missing stone brick");
        });
    }
}
