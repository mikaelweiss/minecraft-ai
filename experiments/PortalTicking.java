import net.minecraft.core.Direction;
import net.minecraft.world.entity.EntitySpawnReason;
import net.minecraft.world.entity.EntityTypes;
import net.minecraft.world.level.Level;
import net.minecraft.world.level.block.Blocks;
import net.minecraft.world.level.portal.PortalShape;

public class PortalTicking {
    public static void main(String[] args) throws Throwable {
        TestWorld.launch(world -> {
            var entrance = TestWorld.ORIGIN.offset(7, 1, 7);
            for (int x = -1; x <= 2; x++) {
                for (int y = -1; y <= 3; y++) {
                    if (x == -1 || x == 2 || y == -1 || y == 3)
                        world.level.setBlockAndUpdate(entrance.offset(x, y, 0), Blocks.OBSIDIAN.defaultBlockState());
                }
            }
            PortalShape.findEmptyPortalShape(world.level, entrance, Direction.Axis.X).orElseThrow().createPortalBlocks(world.level);
            var pig = EntityTypes.PIG.spawn(world.level, entrance, EntitySpawnReason.COMMAND);
            TestWorld.check(pig != null, "Pig failed to spawn");
            var nether = world.level.getServer().getLevel(Level.NETHER);
            for (int i = 0; i < 250; i++) {
                world.step();
                var arrival = nether.getEntity(pig.getUUID());
                if (arrival == null || !nether.isPositionEntityTicking(arrival.blockPosition())) continue;
                int ticks = arrival.tickCount;
                world.step();
                TestWorld.check(arrival.tickCount > ticks, "Pig did not tick in the Nether");
                System.out.println("Pig ticked in the Nether after " + (i + 2) + " steps");
                return;
            }
            throw new IllegalStateException("Pig never reached an entity-ticking Nether chunk");
        });
    }
}
