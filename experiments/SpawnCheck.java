import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

import net.minecraft.core.BlockPos;
import net.minecraft.core.Vec3i;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.util.RandomSource;
import net.minecraft.world.Difficulty;
import net.minecraft.world.entity.EntitySpawnReason;
import net.minecraft.world.entity.EntityType;
import net.minecraft.world.entity.EntityTypes;
import net.minecraft.world.entity.Mob;
import net.minecraft.world.entity.SpawnPlacements;
import net.minecraft.world.entity.monster.Monster;
import net.minecraft.world.level.Level;
import net.minecraft.world.level.LightLayer;
import net.minecraft.world.level.levelgen.PositionalRandomFactory;
import net.minecraft.world.phys.AABB;

public class SpawnCheck {
    private static final int LIGHT_MARGIN = 16;

    private record Probe(String name, EntityType<? extends Mob> type, Mob mob) {}
    private record Spot(int x, int y, int z, int blockLight, int skyLight, int light, String surface, List<String> mobs) {}

    // Rolls the upper bound so Monster.isDarkEnoughToSpawn matches any position with non-zero spawn probability.
    private static final RandomSource MAX_ROLL = new RandomSource() {
        @Override public RandomSource fork() { return this; }
        @Override public PositionalRandomFactory forkPositional() { throw new UnsupportedOperationException(); }
        @Override public void setSeed(long seed) {}
        @Override public int nextInt() { return Integer.MAX_VALUE; }
        @Override public int nextInt(int bound) {
            if (bound <= 0) throw new IllegalArgumentException("bound must be positive");
            return bound - 1;
        }
        @Override public long nextLong() { return Long.MAX_VALUE; }
        @Override public boolean nextBoolean() { return true; }
        @Override public float nextFloat() { return Math.nextDown(1.0F); }
        @Override public double nextDouble() { return Math.nextDown(1.0); }
        @Override public double nextGaussian() { return 0.0; }
    };

    public static void main(String[] args) throws Throwable {
        long ticks = args.length > 0 ? parseTime(args[0]) : 18000L;
        Path out = args.length > 1 ? Path.of(args[1]) : null;

        TestWorld.launch(world -> {
            ServerLevel level = world.level;
            if (level.getDifficulty() == Difficulty.PEACEFUL) {
                level.getServer().setDifficulty(Difficulty.NORMAL, true);
            }
            Vec3i size = world.place(Path.of("input.nbt"), LIGHT_MARGIN);
            world.setTime(ticks);
            world.flushLight(LIGHT_MARGIN);

            List<Probe> probes = createProbes(level);
            boolean allRequireDarkness = !level.dimension().equals(Level.NETHER);
            int ox = TestWorld.ORIGIN.getX();
            int oy = TestWorld.ORIGIN.getY();
            int oz = TestWorld.ORIGIN.getZ();
            int maxLy = Math.min(size.getY(), level.getMaxY() - oy);

            List<Spot> spots = new ArrayList<>();
            BlockPos.MutableBlockPos pos = new BlockPos.MutableBlockPos();
            BlockPos.MutableBlockPos below = new BlockPos.MutableBlockPos();

            for (int ly = 0; ly <= maxLy; ly++) {
                int wy = oy + ly;
                if (wy <= level.getMinY()) continue;
                for (int lz = 0; lz < size.getZ(); lz++) {
                    int wz = oz + lz;
                    for (int lx = 0; lx < size.getX(); lx++) {
                        int wx = ox + lx;
                        below.set(wx, wy - 1, wz);
                        var belowState = level.getBlockState(below);
                        if (belowState.isAir()) continue;

                        pos.set(wx, wy, wz);
                        if (level.getBlockState(pos).isCollisionShapeFullBlock(level, pos)) continue;
                        if (allRequireDarkness && !Monster.isDarkEnoughToSpawn(level, pos, MAX_ROLL)) continue;

                        List<String> mobs = null;
                        for (Probe probe : probes) {
                            if (canSpawn(level, probe, pos)) {
                                if (mobs == null) mobs = new ArrayList<>(probes.size());
                                mobs.add(probe.name());
                            }
                        }
                        if (mobs == null) continue;

                        int blockLight = level.getBrightness(LightLayer.BLOCK, pos);
                        int skyLight = level.getBrightness(LightLayer.SKY, pos);
                        int light = level.isThundering()
                            ? level.getMaxLocalRawBrightness(pos, 10)
                            : level.getMaxLocalRawBrightness(pos);
                        String surface = BuiltInRegistries.BLOCK.getKey(belowState.getBlock()).getPath();
                        spots.add(new Spot(lx, ly, lz, blockLight, skyLight, light, surface, mobs));
                    }
                }
            }

            String json = toJson(level.dimension().identifier().toString(), ticks, level.getSkyDarken(), size, spots);
            if (out != null) {
                Files.writeString(out, json);
            } else {
                System.out.println(json);
            }
        });
    }

    private static boolean canSpawn(ServerLevel level, Probe probe, BlockPos pos) {
        var type = probe.type();
        if (!type.canSummon()) return false;
        if (!SpawnPlacements.isSpawnPositionOk(type, level, pos)) return false;
        if (!SpawnPlacements.checkSpawnRules(type, level, EntitySpawnReason.NATURAL, pos, MAX_ROLL)) return false;
        double x = pos.getX() + 0.5;
        double y = pos.getY();
        double z = pos.getZ() + 0.5;
        AABB box = type.getSpawnAABB(x, y, z);
        if (!level.noCollision(box) || level.containsAnyLiquid(box)) return false;
        probe.mob().snapTo(x, y, z, 0.0F, 0.0F);
        return probe.mob().checkSpawnRules(level, EntitySpawnReason.NATURAL)
            && probe.mob().checkSpawnObstruction(level);
    }

    private static List<Probe> createProbes(ServerLevel level) {
        List<EntityType<? extends Mob>> types;
        if (level.dimension().equals(Level.END)) {
            types = List.<EntityType<? extends Mob>>of(EntityTypes.ENDERMAN);
        } else if (level.dimension().equals(Level.NETHER)) {
            types = List.<EntityType<? extends Mob>>of(
                EntityTypes.ZOMBIFIED_PIGLIN,
                EntityTypes.PIGLIN,
                EntityTypes.SKELETON,
                EntityTypes.ENDERMAN,
                EntityTypes.MAGMA_CUBE
            );
        } else {
            types = List.<EntityType<? extends Mob>>of(
                EntityTypes.ZOMBIE,
                EntityTypes.SKELETON,
                EntityTypes.CREEPER,
                EntityTypes.SPIDER,
                EntityTypes.ENDERMAN
            );
        }

        List<Probe> probes = new ArrayList<>(types.size());
        for (EntityType<? extends Mob> type : types) {
            String name = BuiltInRegistries.ENTITY_TYPE.getKey(type).getPath();
            Mob mob = type.create(level, EntitySpawnReason.NATURAL);
            TestWorld.check(mob != null, "Failed to create probe mob " + name);
            probes.add(new Probe(name, type, mob));
        }
        return probes;
    }

    private static long parseTime(String raw) {
        return switch (raw.toLowerCase(Locale.ROOT)) {
            case "night", "midnight" -> 18000L;
            case "day" -> 1000L;
            case "noon" -> 6000L;
            case "dusk", "sunset" -> 13000L;
            case "dawn", "sunrise" -> 23000L;
            default -> {
                long ticks = Long.parseLong(raw);
                if (ticks < 0) throw new IllegalArgumentException("Expected nonnegative time ticks, got: " + raw);
                yield ticks;
            }
        };
    }

    private static String toJson(String dimension, long ticks, int skyDarken, Vec3i size, List<Spot> spots) {
        StringBuilder sb = new StringBuilder();
        sb.append("{\"dimension\":").append(jsonString(dimension));
        sb.append(",\"ticks\":").append(ticks);
        sb.append(",\"skyDarken\":").append(skyDarken);
        sb.append(",\"size\":[").append(size.getX()).append(',').append(size.getY()).append(',').append(size.getZ()).append(']');
        sb.append(",\"positions\":[");
        for (int i = 0; i < spots.size(); i++) {
            if (i > 0) sb.append(',');
            Spot s = spots.get(i);
            sb.append("{\"x\":").append(s.x());
            sb.append(",\"y\":").append(s.y());
            sb.append(",\"z\":").append(s.z());
            sb.append(",\"blockLight\":").append(s.blockLight());
            sb.append(",\"skyLight\":").append(s.skyLight());
            sb.append(",\"light\":").append(s.light());
            sb.append(",\"surface\":").append(jsonString(s.surface()));
            sb.append(",\"mobs\":[");
            for (int j = 0; j < s.mobs().size(); j++) {
                if (j > 0) sb.append(',');
                sb.append(jsonString(s.mobs().get(j)));
            }
            sb.append("]}");
        }
        sb.append("]}\n");
        return sb.toString();
    }

    private static String jsonString(String s) {
        StringBuilder sb = new StringBuilder(s.length() + 2);
        sb.append('"');
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            switch (c) {
                case '"' -> sb.append("\\\"");
                case '\\' -> sb.append("\\\\");
                case '\b' -> sb.append("\\b");
                case '\f' -> sb.append("\\f");
                case '\n' -> sb.append("\\n");
                case '\r' -> sb.append("\\r");
                case '\t' -> sb.append("\\t");
                default -> {
                    if (c < 0x20) sb.append(String.format(Locale.ROOT, "\\u%04x", (int) c));
                    else sb.append(c);
                }
            }
        }
        sb.append('"');
        return sb.toString();
    }
}
