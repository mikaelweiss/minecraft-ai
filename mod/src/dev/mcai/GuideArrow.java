package dev.mcai;

import java.util.Arrays;
import java.util.Comparator;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.util.Mth;

/**
 * A solid dart and a disc that stands for the player's own level, seen from behind and above. The dart turns toward the
 * target. It floats over the disc on a pole when the target is higher, and hangs darker below the disc when it is lower.
 * The HUD only draws flat rectangles, so faces are projected here and filled one pixel row at a time.
 */
final class GuideArrow {
    private static final float RADIUS = 11.5f;
    private static final double CAMERA = Math.toRadians(43);
    private static final double PERSPECTIVE = 0.16;
    private static final double DART = 0.8;
    private static final double LIFT = 1.0;
    private static final int RING = 0xff71717a;
    private static final int DISC = 0x78303038;
    private static final int POLE = 0xffd4d4d8;
    private static final int TOP = 0x8ec5ff;
    private static final int BELLY = 0x2b62c4;

    /** x right, y up, z ahead: tip, left wing, right wing, top ridge, bottom ridge. */
    private static final double[][] MODEL = {{0, 0, 1.15}, {-0.5, 0, -0.7}, {0.5, 0, -0.7}, {0, 0.22, -0.36}, {0, -0.22, -0.36}};
    /** Corners run clockwise seen from outside. The last value is 1 for the top, 0 for the belly, 0.5 for the back. */
    private static final double[][] FACES = {{0, 3, 1, 1}, {0, 2, 3, 0.86}, {0, 1, 4, 0.12}, {0, 4, 2, 0}, {1, 3, 4, 0.45}, {2, 4, 3, 0.4}};

    private GuideArrow() {}

    /**
     * @param bearing degrees clockwise from straight ahead
     * @param tilt degrees the dart tips up or down
     * @param climb from -1 (far below the player's level) through 0 (level) to 1 (far above)
     */
    static void draw(GuiGraphicsExtractor g, float cx, float cy, float bearing, float tilt, float climb, int guiScale) {
        int res = Math.max(3, guiScale);
        double unit = RADIUS * res, lift = climb * LIFT;
        double yaw = Math.toRadians(bearing), pitch = Math.toRadians(tilt);
        var p = new double[MODEL.length][];
        for (int i = 0; i < p.length; i++) {
            double[] v = turn(MODEL[i], yaw, pitch);
            p[i] = project(new double[]{v[0] * DART, v[1] * DART + lift, v[2] * DART}, unit);
        }
        var pose = g.pose();
        pose.pushMatrix();
        pose.translate(cx, cy - (float) (project(new double[]{0, lift / 2, 0}, 1)[1] * RADIUS));
        pose.scale(1f / res, 1f / res);
        int dot = Math.max(1, res / 3);
        disc(g, unit, dot, true);
        if (climb != 0) pole(g, lift, unit, dot);
        dart(g, p, climb < 0 ? 0.72 : 1);
        if (climb < 0) disc(g, unit, dot, false);
        pose.popMatrix();
    }

    private static double[] turn(double[] v, double yaw, double pitch) {
        double y = v[1] * Math.cos(pitch) + v[2] * Math.sin(pitch);
        double z = v[2] * Math.cos(pitch) - v[1] * Math.sin(pitch);
        return new double[]{v[0] * Math.cos(yaw) + z * Math.sin(yaw), y, z * Math.cos(yaw) - v[0] * Math.sin(yaw)};
    }

    /** Returns screen x, screen y (down), and distance from the camera. */
    private static double[] project(double[] v, double unit) {
        double up = v[1] * Math.cos(CAMERA) + v[2] * Math.sin(CAMERA);
        double away = v[2] * Math.cos(CAMERA) - v[1] * Math.sin(CAMERA);
        double size = unit / (1 + PERSPECTIVE * away);
        return new double[]{v[0] * size, -up * size, away};
    }

    private static void disc(GuiGraphicsExtractor g, double unit, int dot, boolean filled) {
        int steps = 48;
        var rim = new double[steps][];
        for (int i = 0; i < steps; i++) {
            double a = Math.PI * 2 * i / steps;
            rim[i] = project(new double[]{Math.sin(a), 0, Math.cos(a)}, unit);
        }
        int from = (int) Math.floor(rim[0][1]), to = (int) Math.ceil(rim[steps / 2][1]);
        int[] left = new int[to - from], right = new int[to - from];
        for (int y = from; y < to; y++) {
            double[] span = {Double.MAX_VALUE, -Double.MAX_VALUE};
            for (int i = 0; i < steps; i++) cross(rim[i], rim[(i + 1) % steps], y + 0.5, span);
            left[y - from] = span[1] < span[0] ? 0 : (int) Math.round(span[0]);
            right[y - from] = span[1] < span[0] ? 0 : (int) Math.round(span[1]);
        }
        for (int i = 0; i < left.length; i++) {
            if (right[i] <= left[i]) continue;
            int y = from + i;
            if (filled) g.fill(left[i], y, right[i], y + 1, DISC);
            int next = i < left.length / 2 ? i - 1 : i + 1;
            boolean edge = next < 0 || next >= left.length || right[next] <= left[next];
            int inLeft = edge ? right[i] : Math.max(left[i] + dot, left[next] + dot);
            int inRight = edge ? right[i] : Math.min(right[i] - dot, right[next] - dot);
            if (inLeft >= inRight) g.fill(left[i], y, right[i], y + 1, RING);
            else {
                g.fill(left[i], y, inLeft, y + 1, RING);
                g.fill(inRight, y, right[i], y + 1, RING);
            }
        }
    }

    /** Joins the dart to the middle of the disc. */
    private static void pole(GuiGraphicsExtractor g, double lift, double unit, int dot) {
        int end = (int) Math.round(project(new double[]{0, lift, 0}, unit)[1]);
        g.fill(-dot, Math.min(0, end), dot, Math.max(0, end), POLE);
        g.fill(-dot * 2, -dot, dot * 2, dot, POLE);
    }

    private static void dart(GuiGraphicsExtractor g, double[][] p, double brightness) {
        var faces = FACES.clone();
        Arrays.sort(faces, Comparator.comparingDouble(f -> -(p[(int) f[0]][2] + p[(int) f[1]][2] + p[(int) f[2]][2])));
        for (var f : faces) {
            double[] a = p[(int) f[0]], b = p[(int) f[1]], c = p[(int) f[2]];
            triangle(g, a, b, c, shade(f[3], brightness));
        }
    }

    private static int shade(double light, double brightness) {
        int color = 0xff;
        for (int shift = 16; shift >= 0; shift -= 8)
            color = color << 8 | (int) (brightness * Mth.lerp(light, BELLY >> shift & 0xff, TOP >> shift & 0xff));
        return color;
    }

    private static void triangle(GuiGraphicsExtractor g, double[] a, double[] b, double[] c, int color) {
        int from = (int) Math.floor(Math.min(a[1], Math.min(b[1], c[1])));
        int to = (int) Math.ceil(Math.max(a[1], Math.max(b[1], c[1])));
        for (int y = from; y < to; y++) {
            double[] span = {Double.MAX_VALUE, -Double.MAX_VALUE};
            cross(a, b, y + 0.5, span);
            cross(b, c, y + 0.5, span);
            cross(c, a, y + 0.5, span);
            int left = (int) Math.round(span[0]), right = (int) Math.round(span[1]);
            if (span[1] >= span[0] && right > left) g.fill(left, y, right, y + 1, color);
        }
    }

    private static void cross(double[] a, double[] b, double y, double[] span) {
        if ((a[1] <= y) == (b[1] <= y)) return;
        double x = a[0] + (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]);
        span[0] = Math.min(span[0], x);
        span[1] = Math.max(span[1], x);
    }
}
