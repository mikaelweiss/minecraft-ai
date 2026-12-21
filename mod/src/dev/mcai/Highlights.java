package dev.mcai;

import com.google.gson.reflect.TypeToken;
import java.io.IOException;
import java.lang.reflect.Type;
import java.nio.file.*;
import java.util.*;
import net.minecraft.client.Minecraft;
import net.minecraft.gizmos.Gizmo;
import net.minecraft.gizmos.GizmoPrimitives;
import net.minecraft.gizmos.GizmoStyle;
import net.minecraft.gizmos.Gizmos;
import net.minecraft.gizmos.TextGizmo;
import net.minecraft.world.phys.AABB;
import net.minecraft.world.phys.Vec3;
import org.joml.Quaternionf;
import org.joml.Vector3f;

final class Highlights {
    record Box(String dimension, int[] min, int[] max, String color, String label) {}

    private record Draw(String dimension, AABB bounds, GizmoStyle solid, GizmoStyle xray,
                        String label, Vec3 labelPos, TextGizmo.Style textStyle) {}

    /** Text on a dark panel. Shader packs dim bare gizmo text until it blends into the terrain. */
    private record Label(String text, Vec3 pos, TextGizmo.Style style, Quaternionf camera, int width) implements Gizmo {
        @Override public void emit(GizmoPrimitives out, float alpha) {
            float left = -width / 2f - 3, right = width / 2f + 2;
            out.addQuad(corner(left, 3), corner(left, -10), corner(right, -10), corner(right, 3), LABEL_PANEL);
            out.addText(pos, text, style);
        }

        /** Font pixels right of and above the text origin, just behind the text as seen from the camera. */
        private Vec3 corner(float x, float y) {
            float px = style.scale() / 16;
            return pos.add(new Vec3(new Vector3f(x * px, y * px, -0.01f).rotate(camera)));
        }
    }

    private static final Type MAP_TYPE = new TypeToken<LinkedHashMap<String, Box>>() {}.getType();
    private static final int DEFAULT_COLOR = 0xff33ddff;
    private static final double PADDING = 0.003;
    private static final float LABEL_SCALE = 0.7f;
    private static final int LABEL_PANEL = 0xb0000000;
    private static final Map<String, Integer> COLORS = Map.ofEntries(
        Map.entry("red", 0xffff4444),
        Map.entry("dark_red", 0xffaa0000),
        Map.entry("orange", 0xffff9922),
        Map.entry("gold", 0xffffaa00),
        Map.entry("yellow", 0xffffff55),
        Map.entry("lime", 0xff55ff55),
        Map.entry("green", 0xff33cc55),
        Map.entry("dark_green", 0xff00aa00),
        Map.entry("cyan", 0xff33ddff),
        Map.entry("aqua", 0xff55ffff),
        Map.entry("dark_aqua", 0xff00aaaa),
        Map.entry("blue", 0xff4488ff),
        Map.entry("dark_blue", 0xff0000aa),
        Map.entry("purple", 0xffaa55ff),
        Map.entry("violet", 0xffaa55ff),
        Map.entry("dark_purple", 0xffaa00aa),
        Map.entry("light_purple", 0xffff55ff),
        Map.entry("magenta", 0xffff44ff),
        Map.entry("pink", 0xffff88cc),
        Map.entry("white", 0xffffffff),
        Map.entry("gray", 0xffaaaaaa),
        Map.entry("grey", 0xffaaaaaa),
        Map.entry("dark_gray", 0xff555555),
        Map.entry("dark_grey", 0xff555555),
        Map.entry("black", 0xff222222)
    );

    private final Path file;
    private final Map<String, Box> boxes = new LinkedHashMap<>();
    private volatile List<Draw> draws = List.of();

    Highlights(Path dir) {
        this.file = dir.resolve("highlights.json");
    }

    static Map<String, Box> load(Path dir) throws IOException {
        Path path = dir.resolve("highlights.json");
        if (!Files.exists(path)) return Map.of();
        Map<String, Box> raw = Workspace.JSON.fromJson(Files.readString(path), MAP_TYPE);
        if (raw == null) return Map.of();
        var valid = new LinkedHashMap<String, Box>();
        for (var entry : raw.entrySet()) {
            var name = entry.getKey();
            var box = entry.getValue();
            if (name != null && !name.isBlank() && box != null && box.dimension != null
                    && box.min != null && box.min.length == 3 && box.max != null && box.max.length == 3) {
                valid.put(name, box);
            }
        }
        return valid;
    }

    void restore(Map<String, Box> saved) {
        boxes.clear();
        boxes.putAll(saved);
        rebuild();
    }

    Map<String, Box> all() {
        return new LinkedHashMap<>(boxes);
    }

    Map<String, Box> command(List<String> args, String dimension) throws IOException {
        if (args.isEmpty() || (args.size() == 1 && args.getFirst().equals("list"))) return all();
        String first = args.getFirst();
        if (first.equals("clear")) {
            if (args.size() == 1) {
                boxes.clear();
            } else if (args.size() == 2) {
                if (boxes.remove(args.get(1)) == null) throw new IllegalArgumentException("Unknown highlight: " + args.get(1));
            } else {
                throw new IllegalArgumentException("Usage: highlight clear [NAME]");
            }
            save();
            rebuild();
            return all();
        }
        if (first.isBlank()) throw new IllegalArgumentException("Give this highlight a name");
        if (args.size() < 4)
            throw new IllegalArgumentException("Usage: highlight NAME X Y Z [X2 Y2 Z2] [COLOR] [LABEL] or highlight clear [NAME]");
        int x1 = requireInt(args.get(1)), y1 = requireInt(args.get(2)), z1 = requireInt(args.get(3));
        checkCoord(x1, y1, z1);
        int x2 = x1, y2 = y1, z2 = z1, next = 4;
        if (args.size() >= 7) {
            Integer px = tryInt(args.get(4)), py = tryInt(args.get(5)), pz = tryInt(args.get(6));
            if (px != null && py != null && pz != null) {
                x2 = px;
                y2 = py;
                z2 = pz;
                next = 7;
                checkCoord(x2, y2, z2);
            }
        }
        int argb = DEFAULT_COLOR;
        if (next < args.size()) {
            Integer parsed = parseColor(args.get(next));
            if (parsed != null) {
                argb = parsed;
                next++;
            }
        }
        String label = null;
        if (next < args.size()) {
            String joined = String.join(" ", args.subList(next, args.size())).replaceAll("[\\r\\n]+", " ").strip();
            if (!joined.isEmpty()) label = joined;
        }
        int[] min = {Math.min(x1, x2), Math.min(y1, y2), Math.min(z1, z2)};
        int[] max = {Math.max(x1, x2), Math.max(y1, y2), Math.max(z1, z2)};
        boxes.put(first, new Box(dimension, min, max, formatColor(argb), label));
        save();
        rebuild();
        return all();
    }

    void render(String dimension) {
        var mc = Minecraft.getInstance();
        for (var item : draws) {
            if (!item.dimension.equals(dimension)) continue;
            Gizmos.cuboid(item.bounds, item.solid);
            Gizmos.cuboid(item.bounds, item.xray).setAlwaysOnTop();
            if (item.label != null)
                Gizmos.addGizmo(new Label(item.label, item.labelPos, item.textStyle,
                    new Quaternionf(mc.gameRenderer.mainCamera().rotation()), mc.font.width(item.label))).setAlwaysOnTop();
        }
    }

    private void save() throws IOException {
        Workspace.write(file, Workspace.JSON.toJson(boxes));
    }

    private void rebuild() {
        if (boxes.isEmpty()) {
            draws = List.of();
            return;
        }
        var next = new ArrayList<Draw>(boxes.size());
        for (var box : boxes.values()) {
            int argb = parseColorSafe(box.color);
            int rgb = argb & 0xffffff;
            int alpha = argb >>> 24;
            if (alpha == 0) alpha = 0xff;
            int stroke = (alpha << 24) | rgb;
            int fill = (Math.max(1, (alpha * 0x28) / 255) << 24) | rgb;
            int xray = (Math.max(1, (alpha * 0x78) / 255) << 24) | rgb;
            var bounds = new AABB(box.min[0], box.min[1], box.min[2],
                box.max[0] + 1, box.max[1] + 1, box.max[2] + 1).inflate(PADDING);
            String label = box.label == null || box.label.isBlank() ? null : box.label;
            Vec3 labelPos = label == null ? null : new Vec3(
                (box.min[0] + box.max[0] + 1) * 0.5, box.max[1] + 1.7, (box.min[2] + box.max[2] + 1) * 0.5);
            TextGizmo.Style textStyle = label == null ? null : TextGizmo.Style.forColorAndCentered(0xff000000 | rgb).withScale(LABEL_SCALE);
            next.add(new Draw(box.dimension, bounds, GizmoStyle.strokeAndFill(stroke, 2.5f, fill),
                GizmoStyle.stroke(xray, 1.5f), label, labelPos, textStyle));
        }
        draws = List.copyOf(next);
    }

    static Integer parseColor(String raw) {
        if (raw == null || raw.isBlank()) return null;
        String s = raw.strip().toLowerCase(Locale.ROOT);
        var named = COLORS.get(s);
        if (named != null) return named;
        if (s.indexOf(' ') >= 0) return null;
        String hex = s.startsWith("#") ? s.substring(1) : s.startsWith("0x") ? s.substring(2) : null;
        if (hex == null) return null;
        if (hex.length() == 3) {
            hex = "" + hex.charAt(0) + hex.charAt(0) + hex.charAt(1) + hex.charAt(1) + hex.charAt(2) + hex.charAt(2);
        }
        if (hex.length() == 6) {
            try { return 0xff000000 | Integer.parseInt(hex, 16); }
            catch (NumberFormatException ignored) {}
        } else if (hex.length() == 8) {
            try {
                int argb = Integer.parseUnsignedInt(hex, 16);
                return (argb & 0xff000000) == 0 ? 0xff000000 | argb : argb;
            } catch (NumberFormatException ignored) {}
        }
        throw new IllegalArgumentException("Invalid color: " + raw);
    }

    private static int parseColorSafe(String raw) {
        try {
            var parsed = parseColor(raw);
            return parsed != null ? parsed : DEFAULT_COLOR;
        } catch (IllegalArgumentException ignored) {
            return DEFAULT_COLOR;
        }
    }

    private static String formatColor(int argb) {
        int alpha = argb >>> 24;
        return alpha == 0xff ? String.format("#%06x", argb & 0xffffff) : String.format("#%08x", argb);
    }

    private static Integer tryInt(String s) {
        try { return Integer.valueOf(s); }
        catch (NumberFormatException e) { return null; }
    }

    private static int requireInt(String s) {
        try { return Integer.parseInt(s); }
        catch (NumberFormatException e) { throw new IllegalArgumentException("Expected integer coordinate, got: " + s); }
    }

    private static void checkCoord(int x, int y, int z) {
        if (Math.abs(x) > 30_000_000 || Math.abs(z) > 30_000_000 || y < -2048 || y > 2048)
            throw new IllegalArgumentException("Coordinates out of range: " + x + " " + y + " " + z);
    }
}
