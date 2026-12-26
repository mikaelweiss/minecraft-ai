import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.function.BooleanSupplier;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import net.minecraft.core.BlockPos;
import net.minecraft.world.level.levelgen.structure.BoundingBox;

/** Runs the steps recorded by `mcai test`, each test on a fresh copy of its build. */
public class BuildTest {
    private record Step(String kind, int[] pos, String text, int count, Map<String, Integer> items, int within) {}
    private record Test(String name, String build, int[] origin, List<Step> steps) {}
    private record Script(List<Test> tests, int[] why, int whyTick) {}
    private record Result(String name, boolean ok, int ticks, List<String> details) {}

    private final TestWorld world;
    private final Causes causes;
    private int ticks;

    private BuildTest(TestWorld world) throws Throwable {
        this.world = world;
        causes = new Causes(world.level);
    }

    public static void main(String[] args) throws Throwable {
        Gson gson = new GsonBuilder().disableHtmlEscaping().create();
        var script = gson.fromJson(Files.readString(Path.of("script.json")), Script.class);
        TestWorld.launch(world -> {
            var runner = new BuildTest(world);
            var results = new ArrayList<Result>();
            for (var test : script.tests) results.add(runner.run(test, script));
            Files.writeString(Path.of("result.json"), gson.toJson(results));
        });
    }

    private Result run(Test test, Script script) throws Throwable {
        causes.stop();
        world.reset();
        ticks = 0;
        // The same test has to give the same answer every time.
        world.level.getRandom().setSeed(0);
        var size = world.place(Path.of(test.build), 16);
        var zero = TestWorld.ORIGIN.offset(-test.origin[0], -test.origin[1], -test.origin[2]);
        var actions = new Actions(world.level, zero);
        causes.start(BoundingBox.fromCorners(TestWorld.ORIGIN, TestWorld.ORIGIN.offset(size.getX() - 1, size.getY() - 1, size.getZ() - 1)).inflatedBy(2), zero);
        // Blocks placed by hand update each other. Pasted ones do not, which leaves redstone in whatever state it was saved.
        causes.because("the build was placed", null, () -> {
            var placed = new ArrayList<BlockPos>();
            for (var p : BlockPos.betweenClosed(TestWorld.ORIGIN, TestWorld.ORIGIN.offset(size)))
                if (!world.level.getBlockState(p).isAir()) placed.add(p.immutable());
            for (var p : placed) world.level.updateNeighborsAt(p, world.level.getBlockState(p).getBlock());
        });
        var details = new ArrayList<String>();
        boolean ok = true;
        try {
            for (var step : test.steps) {
                details.addAll(run(step, actions));
                if (details.isEmpty()) continue;
                ok = false;
                break;
            }
        } catch (Actions.Mistake e) {
            ok = false;
            details.add(e.getMessage());
        }
        if (script.why != null) details.addAll(causes.why(actions.at(script.why), script.whyTick));
        return new Result(test.name, ok, ticks, details);
    }

    /** Returns what went wrong, or nothing. */
    private List<String> run(Step step, Actions actions) throws Throwable {
        var where = step.pos == null ? "" : step.pos[0] + "," + step.pos[1] + "," + step.pos[2];
        switch (step.kind) {
            case "use" -> causes.because("the test used " + where, actions.at(step.pos), () -> actions.use(step.pos));
            case "put" -> causes.because("the test put " + step.count + " " + step.text + " in " + where, null, () -> actions.put(step.pos, step.text, step.count));
            case "set" -> causes.because("the test set " + where + " to " + step.text, actions.at(step.pos), () -> actions.set(step.pos, step.text));
            case "run" -> causes.because("the test ran " + step.text, null, () -> actions.run(step.text));
            case "wait" -> { for (int i = 0; i < step.count; i++) tick(); }
            case "expectBlock" -> {
                if (until(() -> actions.matches(step.pos, step.text), step.within)) return List.of();
                var out = new ArrayList<>(List.of("t=" + ticks + ": expected " + where + " to be " + step.text));
                out.addAll(causes.why(actions.at(step.pos), -1));
                return out;
            }
            case "expectItems" -> {
                var want = new TreeMap<String, Integer>();
                step.items.forEach((id, count) -> { if (count != 0) want.put(id.replaceFirst("^minecraft:", ""), count); });
                if (until(() -> actions.items(step.pos).equals(want), step.within)) return List.of();
                var out = new ArrayList<>(List.of("t=" + ticks + ": expected " + where + " to hold " + want + ", but it holds " + actions.items(step.pos)));
                out.addAll(actions.everyItem(world));
                return out;
            }
            default -> throw new IllegalArgumentException("Unknown step " + step.kind);
        }
        return List.of();
    }

    private void tick() throws Throwable {
        world.step();
        causes.ticked(++ticks);
    }

    private boolean until(BooleanSupplier done, int ticks) throws Throwable {
        for (int i = 0; i < ticks && !done.getAsBoolean(); i++) tick();
        return done.getAsBoolean();
    }
}
