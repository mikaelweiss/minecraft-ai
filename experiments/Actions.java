import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.UUID;

import com.mojang.authlib.GameProfile;
import com.mojang.brigadier.exceptions.CommandSyntaxException;
import net.minecraft.commands.CommandSource;
import net.minecraft.core.BlockPos;
import net.minecraft.core.Direction;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.core.registries.Registries;
import net.minecraft.network.chat.Component;
import net.minecraft.resources.Identifier;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.world.Container;
import net.minecraft.world.InteractionHand;
import net.minecraft.world.InteractionResult;
import net.minecraft.world.entity.item.ItemEntity;
import net.minecraft.world.entity.player.Player;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.level.GameType;
import net.minecraft.world.level.block.Block;
import net.minecraft.world.level.block.ChestBlock;
import net.minecraft.world.phys.BlockHitResult;
import net.minecraft.world.phys.Vec3;

import net.minecraft.commands.arguments.blocks.BlockStateParser;

/** What a player can do to a build. zero is where the build's 0,0,0 is in the world. */
record Actions(ServerLevel level, BlockPos zero) {
    /** Something about the script itself is wrong, as opposed to the build. */
    static final class Mistake extends RuntimeException {
        Mistake(String message) { super(message); }
    }

    BlockPos at(int[] p) {
        return zero.offset(p[0], p[1], p[2]);
    }

    private String describe(BlockPos pos) {
        var p = pos.subtract(zero);
        return p.getX() + "," + p.getY() + "," + p.getZ() + " (" + Causes.name(level.getBlockState(pos)) + ")";
    }

    /** Right-clicks a block with an empty hand. */
    void use(int[] p) {
        var pos = at(p);
        var state = level.getBlockState(pos);
        var player = new Player(level, new GameProfile(UUID.randomUUID(), "tester")) {
            @Override public GameType gameMode() { return GameType.CREATIVE; }
            @Override public boolean isClientAuthoritative() { return false; }
        };
        player.snapTo(Vec3.atCenterOf(pos));
        player.getAbilities().mayBuild = true;
        var hit = new BlockHitResult(Vec3.atCenterOf(pos), Direction.NORTH, pos, true);
        var result = state.useItemOn(ItemStack.EMPTY, level, player, InteractionHand.MAIN_HAND, hit);
        if (result instanceof InteractionResult.TryEmptyHandInteraction) result = state.useWithoutItem(level, player, hit);
        if (!result.consumesAction()) throw new Mistake("Nothing happens when you use " + describe(pos));
    }

    /** Fills empty slots, like dropping stacks into an open chest. */
    void put(int[] p, String id, int count) {
        var pos = at(p);
        var container = container(pos);
        var item = BuiltInRegistries.ITEM.getOptional(Identifier.parse(id)).orElseThrow(() -> new Mistake("Unknown item " + id));
        int most = new ItemStack(item).getMaxStackSize();
        int left = count;
        for (int i = 0; i < container.getContainerSize() && left > 0; i++) {
            if (!container.getItem(i).isEmpty()) continue;
            container.setItem(i, new ItemStack(item, Math.min(most, left)));
            left -= most;
        }
        container.setChanged();
        if (left > 0) throw new Mistake("No room for " + left + " more " + id + " in " + describe(pos));
    }

    void set(int[] p, String block) {
        level.setBlock(at(p), parse(block).blockState(), Block.UPDATE_ALL);
    }

    /** Runs a command as the server, standing at the build's 0,0,0. */
    void run(String command) {
        var server = level.getServer();
        var errors = new ArrayList<String>();
        var listener = new CommandSource() {
            @Override public void sendSystemMessage(Component message) { errors.add(message.getString()); }
            @Override public boolean acceptsSuccess() { return false; }
            @Override public boolean acceptsFailure() { return true; }
            @Override public boolean shouldInformAdmins() { return false; }
        };
        server.getCommands().performPrefixedCommand(
            server.createCommandSourceStack().withSource(listener).withLevel(level).withPosition(Vec3.atLowerCornerOf(zero)), command);
        if (!errors.isEmpty()) throw new Mistake(command + ": " + String.join(" ", errors));
    }

    private BlockStateParser.BlockResult parse(String block) {
        try {
            return BlockStateParser.parseForBlock(level.registryAccess().lookupOrThrow(Registries.BLOCK), block, false);
        } catch (CommandSyntaxException e) {
            throw new Mistake(e.getMessage());
        }
    }

    /** Only the states written out in block have to match. */
    boolean matches(int[] p, String block) {
        var want = parse(block);
        var have = level.getBlockState(at(p));
        return have.is(want.blockState().getBlock())
            && want.properties().keySet().stream().allMatch(property -> have.getValue(property).equals(want.blockState().getValue(property)));
    }

    /** Both halves of a double chest are one container. */
    private Container container(BlockPos pos) {
        var state = level.getBlockState(pos);
        if (state.getBlock() instanceof ChestBlock chest) {
            var whole = ChestBlock.getContainer(chest, state, level, pos, true);
            if (whole != null) return whole;
        }
        if (level.getBlockEntity(pos) instanceof Container container) return container;
        throw new Mistake("No container at " + describe(pos));
    }

    private static void count(Container container, Map<String, Integer> into) {
        for (int i = 0; i < container.getContainerSize(); i++) add(container.getItem(i), into);
    }

    private static void add(ItemStack stack, Map<String, Integer> into) {
        if (!stack.isEmpty()) into.merge(BuiltInRegistries.ITEM.getKey(stack.getItem()).getPath(), stack.getCount(), Integer::sum);
    }

    Map<String, Integer> items(int[] p) {
        var found = new TreeMap<String, Integer>();
        count(container(at(p)), found);
        return found;
    }

    /** Every place that holds items, so a wrong count shows where the items went instead. */
    List<String> everyItem(TestWorld world) {
        var out = new ArrayList<String>();
        for (var be : world.blockEntities()) {
            if (!(be instanceof Container container)) continue;
            var found = new TreeMap<String, Integer>();
            count(container, found);
            if (!found.isEmpty()) out.add("  " + Causes.name(be.getBlockState().getBlock()) + " " + describe(be.getBlockPos()).split(" ")[0] + ": " + found);
        }
        var loose = new TreeMap<String, Integer>();
        for (var entity : level.getAllEntities()) {
            if (entity instanceof ItemEntity item) add(item.getItem(), loose);
            else if (entity instanceof Container container) {
                var found = new TreeMap<String, Integer>();
                count(container, found);
                if (!found.isEmpty()) out.add("  " + entity.typeHolder().getRegisteredName().replace("minecraft:", "") + ": " + found);
            }
        }
        if (!loose.isEmpty()) out.add("  lying on the ground: " + loose);
        out.addFirst(out.isEmpty() ? "No items anywhere." : "Items now:");
        return out;
    }
}
