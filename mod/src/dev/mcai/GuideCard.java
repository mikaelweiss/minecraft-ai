package dev.mcai;

import java.util.List;
import java.util.Locale;
import java.util.function.Supplier;
import net.fabricmc.fabric.api.client.rendering.v1.hud.HudElementRegistry;
import net.fabricmc.fabric.api.client.rendering.v1.hud.VanillaHudElements;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.Font;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.resources.Identifier;
import net.minecraft.util.FormattedCharSequence;
import net.minecraft.util.Mth;

/** Points the player at the active chat's guide mark: an arrow relative to where they face, plus distance and height. */
final class GuideCard {
    private static final Identifier ID = Identifier.fromNamespaceAndPath("mcai", "guide_card");
    private static final int MAX_WIDTH = 220;
    /** Leaves room for the hotbar, status bars, held item name, and vanilla action bar text. */
    private static final int BOTTOM_CLEARANCE = 72;
    private static final int ROW = 11;
    private static final int TEXT_LEFT = 38;
    private static final int PAD_RIGHT = 9;
    private static final int NOTE_LINES = 2;
    private static final double HERE_ACROSS = 2.5;
    private static final int HERE_HEIGHT = 2;

    private GuideCard() {}

    static void register(Supplier<Chats> book) {
        //? if >=26.4 {
        HudElementRegistry.attachElementAfter(VanillaHudElements.CHAT, ID, g -> render(g, book.get()));
        //?} else {
        /*HudElementRegistry.attachElementAfter(VanillaHudElements.CHAT, ID, (g, delta) -> render(g, book.get()));
        *///?}
    }

    /** "floor1_dispensers" reads as "Floor 1 dispensers". */
    static String label(String name) {
        String s = name.replaceAll("[_-]+", " ").replaceAll("(?<=\\p{L}{2})(?=\\d)", " ").replaceAll("\\s+", " ").strip();
        return s.isEmpty() ? name : s.substring(0, 1).toUpperCase(Locale.ROOT) + s.substring(1);
    }

    /** "minecraft:the_nether" reads as "In the Nether". */
    static String place(String dimension) {
        return switch (dimension) {
            case "minecraft:overworld" -> "In the Overworld";
            case "minecraft:the_nether" -> "In the Nether";
            case "minecraft:the_end" -> "In the End";
            default -> "In " + label(dimension.substring(dimension.indexOf(':') + 1));
        };
    }

    /** Degrees clockwise from where the player faces to the target. Yaw 0 faces +Z and grows clockwise. */
    static float bearing(double dx, double dz, float yaw) {
        return Mth.wrapDegrees((float) Math.toDegrees(Math.atan2(-dx, dz)) - yaw);
    }

    /** Degrees the arrow tips. It stays flat until the spot is right above or below, since a tipped arrow hides its heading. */
    static float tilt(double across, int height) {
        if (across > HERE_ACROSS || Math.abs(height) <= HERE_HEIGHT) return 0;
        return height > 0 ? 90 : -90;
    }

    /** How far the arrow sits above or below the player's level. Any real climb shows clearly, and bigger ones more so. */
    static float climb(double across, int height) {
        if (Math.abs(height) <= HERE_HEIGHT) return 0;
        float most = across <= HERE_ACROSS ? 0.65f : 1; // an upright arrow needs the room itself
        return Math.signum(height) * Math.min(most, 0.6f + Math.abs(height) / 40f);
    }

    static boolean here(double across, int height) {
        return across <= HERE_ACROSS && Math.abs(height) <= HERE_HEIGHT;
    }

    static String distance(double across, int height) {
        if (here(across, height)) return "You're here";
        String vertical = height == 0 ? "" : Math.abs(height) + (height > 0 ? " up" : " down");
        if (across <= HERE_ACROSS) return "Straight " + (height > 0 ? "up" : "down") + " · " + blocks(Math.abs(height));
        return blocks(Math.round(across)) + (vertical.isEmpty() ? "" : " · " + vertical);
    }

    private static String blocks(long n) {
        return n == 1 ? "1 block" : n + " blocks";
    }

    private static void render(GuiGraphicsExtractor g, Chats book) {
        var mc = Minecraft.getInstance();
        if (book == null || book.active == null || mc.level == null || mc.player == null) return;
        if (mc.gui.hud.isHidden() || mc.gui.screen() != null) return;
        var point = book.active.guidePoint();
        if (point == null) return;

        double dx = point.pos()[0] + 0.5 - mc.player.getX();
        double dz = point.pos()[2] + 0.5 - mc.player.getZ();
        double across = Math.sqrt(dx * dx + dz * dz);
        int height = point.pos()[1] - mc.player.blockPosition().getY();
        boolean elsewhere = !point.dimension().equals(Area.dimension(mc));
        boolean here = !elsewhere && here(across, height);

        Font font = mc.font;
        String title = label(book.active.activeMark());
        String detail = elsewhere ? place(point.dimension()) : distance(across, height);
        int maxText = Math.min(MAX_WIDTH, g.guiWidth() - 16) - TEXT_LEFT - PAD_RIGHT;
        if (maxText < 40) return;
        List<FormattedCharSequence> note = point.note() == null || point.note().isBlank() ? List.of()
            : font.split(Ui.text(point.note()), maxText);
        if (note.size() > NOTE_LINES) note = note.subList(0, NOTE_LINES);

        int textW = Math.max(Ui.boldWidth(font, title), Ui.width(font, detail));
        for (var line : note) textW = Math.max(textW, font.width(line));
        textW = Math.min(textW, maxText);
        int w = TEXT_LEFT + textW + PAD_RIGHT;
        int h = 10 + ROW * (2 + note.size());
        int x = (g.guiWidth() - w) / 2;
        int y = g.guiHeight() - BOTTOM_CLEARANCE - h;

        Ui.panel(g, x, y, w, h, Ui.POPOVER, Ui.BORDER_STRONG);
        int cx = x + 19, cy = y + h / 2;
        if (elsewhere) portal(g, cx, cy, point.dimension());
        else if (here) check(g, cx, cy, Ui.STATUS_DONE);
        else GuideArrow.draw(g, cx, cy, bearing(dx, dz, mc.player.getYRot()), tilt(across, height), climb(across, height),
            (int) Math.round(mc.getWindow().getGuiScale()));

        int textX = x + TEXT_LEFT, textY = y + 6;
        Ui.drawBold(g, font, Ui.fitBold(font, title, maxText), textX, textY, Ui.INK);
        textY += ROW;
        Ui.draw(g, font, detail, textX, textY, here ? Ui.STATUS_DONE : Ui.PROSE);
        for (var line : note) {
            textY += ROW;
            Ui.draw(g, font, line, textX, textY, Ui.MUTED);
        }
    }

    /** A doorway in the color of the dimension the mark is in. */
    private static void portal(GuiGraphicsExtractor g, int cx, int cy, String dimension) {
        int color = switch (dimension) {
            case "minecraft:the_nether" -> 0xffa855f7;
            case "minecraft:the_end" -> 0xffe6e39a;
            default -> 0xff7cc46b;
        };
        Ui.pill(g, cx - 7, cy - 10, 14, 20, color, 0xff52525c);
        g.fill(cx - 6, cy - 9, cx + 6, cy + 9, 0xff52525c);
        g.fill(cx - 5, cy - 8, cx + 5, cy + 8, color);
    }

    private static void check(GuiGraphicsExtractor g, int cx, int cy, int color) {
        var pose = g.pose();
        pose.pushMatrix();
        pose.translate(cx - 5, cy - 4);
        pose.scale(2, 2);
        Ui.drawCheck(g, 0, 0, color);
        pose.popMatrix();
    }
}
