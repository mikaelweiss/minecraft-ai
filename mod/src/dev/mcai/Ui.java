package dev.mcai;

import com.mojang.blaze3d.platform.cursor.CursorTypes;
import java.lang.reflect.Field;
import net.minecraft.client.gui.Font;
import net.minecraft.client.gui.GlyphSource;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.components.AbstractButton;
import net.minecraft.client.gui.font.glyphs.EffectGlyph;
import net.minecraft.client.gui.narration.NarrationElementOutput;
import net.minecraft.client.input.InputWithModifiers;
import net.minecraft.network.chat.Component;
import net.minecraft.network.chat.FontDescription;
import net.minecraft.network.chat.MutableComponent;
import net.minecraft.network.chat.Style;
import net.minecraft.resources.Identifier;
import net.minecraft.util.FormattedCharSequence;

final class Ui {
    static final FontDescription.Resource SANS = fontId("sans");
    static final FontDescription.Resource BOLD = fontId("sans_bold");
    static final FontDescription.Resource ITALIC = fontId("sans_italic");
    static final FontDescription.Resource BOLD_ITALIC = fontId("sans_bold_italic");
    static final FontDescription.Resource HEADING = fontId("heading");
    static final FontDescription.Resource MONO = fontId("mono");

    static final Style SANS_STYLE = Style.EMPTY.withFont(SANS).withoutShadow();
    static final Style BOLD_STYLE = Style.EMPTY.withFont(BOLD).withoutShadow();
    static final Style ITALIC_STYLE = Style.EMPTY.withFont(ITALIC).withoutShadow();
    static final Style BOLD_ITALIC_STYLE = Style.EMPTY.withFont(BOLD_ITALIC).withoutShadow();
    static final Style HEADING_STYLE = Style.EMPTY.withFont(HEADING).withoutShadow();
    static final Style MONO_STYLE = Style.EMPTY.withFont(MONO).withoutShadow();

    static final int BACKDROP = 0x78000000;
    static final int FRAME = 0xf41f1f22;
    static final int CANVAS = 0xf7101010;
    static final int CARD = 0xff18181b;
    static final int POPOVER = 0xf81c1c1e;
    static final int INPUT_BG = 0xff151518;
    static final int BUBBLE = 0xff1e1e22;
    static final int CODE_BG = 0xff161619;
    static final int INLINE_CODE_BG = 0xff242429;
    static final int BORDER = 0xff27272b;
    static final int BORDER_STRONG = 0xff34343b;
    static final int DIVIDER = 0xff232327;
    static final int FOCUS_RING = 0xff5a5a66;
    static final int HOVER = 0xff29292f;
    static final int ACTIVE_ROW = 0xff313137;
    static final int ACTIVE_ROW_EDGE = 0xff414149;

    static final int INK = 0xfff4f4f5;
    static final int PROSE = 0xffd4d4d8;
    static final int MUTED = 0xff94949c;
    static final int DIM = 0xff66666e;

    static final int PRIMARY_BG = 0xfff4f4f5;
    static final int PRIMARY_HOVER = 0xffe2e2e6;
    static final int PRIMARY_FG = 0xff101010;
    static final int DISABLED_BG = 0xff242428;

    static final int DANGER_BG = 0xffdc4c4c;
    static final int DANGER_HOVER = 0xffef5b5b;
    static final int DANGER_FG = 0xffffffff;

    static final int STATUS_ATTENTION = 0xffe5b567;
    static final int STATUS_ATTENTION_BG = 0xff221c12;
    static final int STATUS_ATTENTION_BORDER = 0xff5a4522;
    static final int STATUS_WORKING = 0xff60a5fa;
    static final int STATUS_DONE = 0xff34d399;
    static final int STATUS_FAILED = 0xfff87171;
    static final int STATUS_FAILED_BG = 0xff231416;
    static final int STATUS_FAILED_BORDER = 0xff59252a;

    static final int SCROLL_THUMB = 0x40ffffff;
    static final int SCROLL_THUMB_ACTIVE = 0x78ffffff;

    static final int FOLDER_TAB = 0xffa68246;
    static final int FOLDER = 0xffd4a559;
    static final int DROP_BG = 0xff142921;
    static final int DROP_BORDER = 0xff2b6e55;
    static final int DROP_OVERLAY = 0x3834d399;

    private static Font cachedBase, cachedUi;

    private static FontDescription.Resource fontId(String name) {
        return new FontDescription.Resource(Identifier.fromNamespaceAndPath("mcai", name));
    }

    /** Wraps Minecraft's Font so vanilla edit boxes render and measure plain strings with our bundled Inter font. */
    static Font font(Font base) {
        if (base == null) return null;
        if (base == cachedBase && cachedUi != null) return cachedUi;
        try {
            Field f = Font.class.getDeclaredField("provider");
            f.setAccessible(true);
            Font.Provider raw = (Font.Provider) f.get(base);
            Font wrapped = new Font(new Font.Provider() {
                @Override public GlyphSource glyphs(FontDescription desc) {
                    return raw.glyphs(FontDescription.DEFAULT.equals(desc) ? SANS : desc);
                }
                @Override public EffectGlyph effect() {
                    return raw.effect();
                }
            });
            cachedBase = base;
            cachedUi = wrapped;
            return wrapped;
        } catch (ReflectiveOperationException e) {
            return base;
        }
    }

    static MutableComponent text(String s) {
        return Component.literal(s).withStyle(SANS_STYLE);
    }

    static MutableComponent bold(String s) {
        return Component.literal(s).withStyle(BOLD_STYLE);
    }

    static MutableComponent italic(String s) {
        return Component.literal(s).withStyle(ITALIC_STYLE);
    }

    static MutableComponent mono(String s) {
        return Component.literal(s).withStyle(MONO_STYLE);
    }

    static MutableComponent heading(String s) {
        return Component.literal(s).withStyle(HEADING_STYLE);
    }

    static int width(Font font, String s) {
        return s == null || s.isEmpty() ? 0 : font.width(text(s));
    }

    static int boldWidth(Font font, String s) {
        return s == null || s.isEmpty() ? 0 : font.width(bold(s));
    }

    static int monoWidth(Font font, String s) {
        return s == null || s.isEmpty() ? 0 : font.width(mono(s));
    }

    static String fit(Font font, String s, int maxWidth) {
        return fit(font, s, maxWidth, SANS_STYLE);
    }

    static String fitBold(Font font, String s, int maxWidth) {
        return fit(font, s, maxWidth, BOLD_STYLE);
    }

    static String fit(Font font, String s, int maxWidth, Style style) {
        if (s == null || s.isEmpty() || maxWidth <= 0) return "";
        if (font.width(Component.literal(s).withStyle(style)) <= maxWidth) return s;
        int ellipsis = font.width(Component.literal("…").withStyle(style));
        if (maxWidth <= ellipsis) return "";
        return font.getSplitter().plainHeadByWidth(s, maxWidth - ellipsis, style) + "…";
    }

    static void draw(GuiGraphicsExtractor g, Font font, String s, int x, int y, int color) {
        if (s != null && !s.isEmpty()) g.text(font, text(s), x, y, color, false);
    }

    static void drawBold(GuiGraphicsExtractor g, Font font, String s, int x, int y, int color) {
        if (s != null && !s.isEmpty()) g.text(font, bold(s), x, y, color, false);
    }

    static void drawMono(GuiGraphicsExtractor g, Font font, String s, int x, int y, int color) {
        if (s != null && !s.isEmpty()) g.text(font, mono(s), x, y, color, false);
    }

    static void draw(GuiGraphicsExtractor g, Font font, Component c, int x, int y, int color) {
        g.text(font, c, x, y, color, false);
    }

    static void draw(GuiGraphicsExtractor g, Font font, FormattedCharSequence seq, int x, int y, int color) {
        g.text(font, seq, x, y, color, false);
    }

    static void drawCentered(GuiGraphicsExtractor g, Font font, Component c, int cx, int y, int color) {
        g.text(font, c, cx - font.width(c) / 2, y, color, false);
    }

    /** 1px rounded solid fill with non-overlapping strips (safe for translucent colors). */
    static void fillRounded(GuiGraphicsExtractor g, int x, int y, int w, int h, int color) {
        if (w <= 0 || h <= 0 || (color >>> 24) == 0) return;
        if (w < 4 || h < 4) {
            g.fill(x, y, x + w, y + h, color);
            return;
        }
        g.fill(x + 1, y, x + w - 1, y + 1, color);
        g.fill(x, y + 1, x + w, y + h - 1, color);
        g.fill(x + 1, y + h - 1, x + w - 1, y + h, color);
    }

    /** 1px rounded panel for buttons, chips, pills, and sidebar rows. */
    static void pill(GuiGraphicsExtractor g, int x, int y, int w, int h, int fill, int border) {
        if (w <= 0 || h <= 0) return;
        if (w < 4 || h < 4) {
            if ((fill >>> 24) != 0) g.fill(x, y, x + w, y + h, fill);
            return;
        }
        boolean hasFill = (fill >>> 24) != 0;
        boolean hasBorder = (border >>> 24) != 0;
        if (hasFill) {
            if (hasBorder) g.fill(x + 1, y + 1, x + w - 1, y + h - 1, fill);
            else fillRounded(g, x, y, w, h, fill);
        }
        if (hasBorder) {
            g.fill(x + 1, y, x + w - 1, y + 1, border);
            g.fill(x + 1, y + h - 1, x + w - 1, y + h, border);
            g.fill(x, y + 1, x + 1, y + h - 1, border);
            g.fill(x + w - 1, y + 1, x + w, y + h - 1, border);
        }
    }

    /** 2px rounded panel for windows, cards, bubbles, composer, and modals (non-overlapping fills). */
    static void panel(GuiGraphicsExtractor g, int x, int y, int w, int h, int fill, int border) {
        if (w < 6 || h < 6) {
            pill(g, x, y, w, h, fill, border);
            return;
        }
        boolean hasFill = (fill >>> 24) != 0;
        boolean hasBorder = (border >>> 24) != 0;
        if (hasFill) {
            if (hasBorder) {
                g.fill(x + 2, y + 1, x + w - 2, y + 2, fill);
                g.fill(x + 1, y + 2, x + w - 1, y + h - 2, fill);
                g.fill(x + 2, y + h - 2, x + w - 2, y + h - 1, fill);
            } else {
                g.fill(x + 2, y, x + w - 2, y + 1, fill);
                g.fill(x + 1, y + 1, x + w - 1, y + 2, fill);
                g.fill(x, y + 2, x + w, y + h - 2, fill);
                g.fill(x + 1, y + h - 2, x + w - 1, y + h - 1, fill);
                g.fill(x + 2, y + h - 1, x + w - 2, y + h, fill);
            }
        }
        if (hasBorder) {
            g.fill(x + 2, y, x + w - 2, y + 1, border);
            g.fill(x + 2, y + h - 1, x + w - 2, y + h, border);
            g.fill(x, y + 2, x + 1, y + h - 2, border);
            g.fill(x + w - 1, y + 2, x + w, y + h - 2, border);
            g.fill(x + 1, y + 1, x + 2, y + 2, border);
            g.fill(x + w - 2, y + 1, x + w - 1, y + 2, border);
            g.fill(x + 1, y + h - 2, x + 2, y + h - 1, border);
            g.fill(x + w - 2, y + h - 2, x + w - 1, y + h - 1, border);
        }
    }

    static int withAlpha(int color, int alpha) {
        return (Math.clamp(alpha, 0, 255) << 24) | (color & 0x00ffffff);
    }

    static void dot(GuiGraphicsExtractor g, int x, int y, int color) {
        g.fill(x + 1, y, x + 3, y + 1, color);
        g.fill(x, y + 1, x + 4, y + 3, color);
        g.fill(x + 1, y + 3, x + 3, y + 4, color);
    }

    static void drawPlus(GuiGraphicsExtractor g, int cx, int cy, int color) {
        g.fill(cx - 3, cy, cx + 4, cy + 1, color);
        g.fill(cx, cy - 3, cx + 1, cy + 4, color);
    }

    static void drawArrowUp(GuiGraphicsExtractor g, int cx, int cy, int color) {
        g.fill(cx, cy - 3, cx + 1, cy + 4, color);
        g.fill(cx - 1, cy - 2, cx + 2, cy - 1, color);
        g.fill(cx - 2, cy - 1, cx - 1, cy, color);
        g.fill(cx + 2, cy - 1, cx + 3, cy, color);
        g.fill(cx - 3, cy, cx - 2, cy + 1, color);
        g.fill(cx + 3, cy, cx + 4, cy + 1, color);
    }

    static void drawStopSquare(GuiGraphicsExtractor g, int cx, int cy, int color) {
        fillRounded(g, cx - 3, cy - 3, 7, 7, color);
    }

    static void drawChevronDown(GuiGraphicsExtractor g, int cx, int cy, int color) {
        g.fill(cx - 2, cy - 1, cx - 1, cy, color);
        g.fill(cx + 2, cy - 1, cx + 3, cy, color);
        g.fill(cx - 1, cy, cx, cy + 1, color);
        g.fill(cx + 1, cy, cx + 2, cy + 1, color);
        g.fill(cx, cy + 1, cx + 1, cy + 2, color);
    }

    static void drawChevronRight(GuiGraphicsExtractor g, int cx, int cy, int color) {
        g.fill(cx - 1, cy - 2, cx, cy - 1, color);
        g.fill(cx, cy - 1, cx + 1, cy, color);
        g.fill(cx + 1, cy, cx + 2, cy + 1, color);
        g.fill(cx, cy + 1, cx + 1, cy + 2, color);
        g.fill(cx - 1, cy + 2, cx, cy + 3, color);
    }

    static void drawCheck(GuiGraphicsExtractor g, int x, int y, int color) {
        g.fill(x, y + 2, x + 1, y + 3, color);
        g.fill(x + 1, y + 3, x + 2, y + 4, color);
        g.fill(x + 2, y + 2, x + 3, y + 3, color);
        g.fill(x + 3, y + 1, x + 4, y + 2, color);
        g.fill(x + 4, y, x + 5, y + 1, color);
    }

    static void drawCross(GuiGraphicsExtractor g, int x, int y, int color) {
        for (int i = 0; i < 5; i++) {
            g.fill(x + i, y + i, x + i + 1, y + i + 1, color);
            g.fill(x + 4 - i, y + i, x + 5 - i, y + i + 1, color);
        }
    }

    static void drawSpinner(GuiGraphicsExtractor g, int cx, int cy, int color) {
        int[] ox = {0, 2, 2, 2, 0, -2, -2, -2};
        int[] oy = {-2, -2, 0, 2, 2, 2, 0, -2};
        int step = (int) ((System.currentTimeMillis() / 110L) & 7L);
        for (int i = 0; i < 8; i++) {
            int age = (step - i) & 7;
            int alpha = age == 0 ? 255 : age == 1 ? 190 : age == 2 ? 125 : age == 3 ? 75 : 40;
            g.fill(cx + ox[i], cy + oy[i], cx + ox[i] + 1, cy + oy[i] + 1, withAlpha(color, alpha));
        }
    }

    static void drawGear(GuiGraphicsExtractor g, int left, int top, int color) {
        int[] mask = {0x030, 0x132, 0x1fe, 0x0cc, 0x387, 0x387, 0x0cc, 0x1fe, 0x132, 0x030};
        for (int r = 0; r < 10; r++)
            for (int c = 0; c < 10; c++)
                if ((mask[r] & (1 << c)) != 0) g.fill(left + c, top + r, left + c + 1, top + r + 1, color);
    }

    static void drawArchive(GuiGraphicsExtractor g, int x, int y, int color) {
        g.fill(x, y, x + 9, y + 2, color);
        g.fill(x + 1, y + 3, x + 8, y + 4, color);
        g.fill(x + 1, y + 4, x + 2, y + 8, color);
        g.fill(x + 7, y + 4, x + 8, y + 8, color);
        g.fill(x + 1, y + 7, x + 8, y + 8, color);
        g.fill(x + 3, y + 5, x + 6, y + 6, color);
    }

    static void drawSchematics(GuiGraphicsExtractor g, int x, int y, int color) {
        g.fill(x, y, x + 4, y + 4, color);
        g.fill(x + 5, y, x + 9, y + 4, color);
        g.fill(x, y + 5, x + 4, y + 9, color);
        g.fill(x + 5, y + 5, x + 9, y + 9, color);
    }

    static void drawColumns(GuiGraphicsExtractor g, int x, int y, int color) {
        g.fill(x, y, x + 2, y + 9, color);
        g.fill(x + 4, y, x + 6, y + 9, color);
        g.fill(x + 8, y, x + 10, y + 9, color);
    }

    static void drawFolderSmall(GuiGraphicsExtractor g, int x, int y, int color) {
        g.fill(x + 1, y, x + 4, y + 1, color);
        g.fill(x, y + 1, x + 8, y + 2, color);
        g.fill(x, y + 2, x + 9, y + 6, color);
        g.fill(x + 1, y + 6, x + 8, y + 7, color);
    }

    static void drawFolder(GuiGraphicsExtractor g, int cx, int cy) {
        int x = cx - 15, y = cy - 11;
        g.fill(x + 1, y, x + 11, y + 1, FOLDER_TAB);
        g.fill(x, y + 1, x + 13, y + 4, FOLDER_TAB);
        g.fill(x, y + 4, x + 29, y + 5, FOLDER_TAB);
        fillRounded(g, x, y + 5, 30, 17, FOLDER);
        g.fill(x + 1, y + 5, x + 29, y + 6, STATUS_ATTENTION);
    }

    static void drawSidebarIcon(GuiGraphicsExtractor g, int cx, int cy, int color) {
        int x = cx - 5, y = cy - 4;
        g.fill(x, y, x + 10, y + 1, color);
        g.fill(x, y + 7, x + 10, y + 8, color);
        g.fill(x, y + 1, x + 1, y + 7, color);
        g.fill(x + 9, y + 1, x + 10, y + 7, color);
        g.fill(x + 3, y + 1, x + 4, y + 7, color);
    }

    static void drawMoreIcon(GuiGraphicsExtractor g, int cx, int cy, int color) {
        g.fill(cx - 5, cy - 1, cx - 3, cy + 1, color);
        g.fill(cx - 1, cy - 1, cx + 1, cy + 1, color);
        g.fill(cx + 3, cy - 1, cx + 5, cy + 1, color);
    }

    enum Kind { PRIMARY, SECONDARY, OUTLINE, GHOST, DANGER, SIDEBAR, CHIP }
    enum Icon { NONE, PLUS, GEAR, SEND, STOP, ARCHIVE, SCHEMATICS, COLUMNS, SIDEBAR, MORE }

    static final class Btn extends AbstractButton {
        private final Font font;
        private final Runnable action;
        Kind kind;
        Icon icon = Icon.NONE;
        boolean selected, boldLabel, leftAlign, chevron;
        int dotColor;
        private String label;

        Btn(Font font, int x, int y, int w, int h, String label, Kind kind, Runnable action) {
            super(x, y, w, h, text(label));
            this.font = font;
            this.action = action;
            this.kind = kind;
            this.label = label;
        }

        void label(String next) {
            if (!label.equals(next)) {
                label = next;
                setMessage(text(next));
            }
        }

        String label() {
            return label;
        }

        @Override public void onPress(InputWithModifiers input) {
            action.run();
        }

        @Override protected void updateWidgetNarration(NarrationElementOutput output) {
            defaultButtonNarrationText(output);
        }

        //? if >=26.4 {
        @Override protected void extractContents(GuiGraphicsExtractor g) {
            paint(g);
        }
        //?} else {
        /*@Override protected void extractContents(GuiGraphicsExtractor g, int mx, int my, float delta) {
            paint(g);
        }
        *///?}

        private void paint(GuiGraphicsExtractor g) {
            int bx = getX(), by = getY(), bw = getWidth(), bh = getHeight();
            boolean hover = isHovered() && active;
            if (hover) g.requestCursor(CursorTypes.POINTING_HAND);
            int bg = 0, border = 0, fg = INK;
            boolean bold = boldLabel;
            switch (kind) {
                case PRIMARY -> {
                    bg = !active ? DISABLED_BG : hover ? PRIMARY_HOVER : PRIMARY_BG;
                    fg = !active ? DIM : PRIMARY_FG;
                    bold = true;
                }
                case DANGER -> {
                    bg = !active ? DISABLED_BG : hover ? DANGER_HOVER : DANGER_BG;
                    fg = !active ? DIM : DANGER_FG;
                    bold = true;
                }
                case SECONDARY -> {
                    bg = !active ? 0xff1a1a1e : hover ? 0xff2e2e35 : 0xff222227;
                    border = !active ? BORDER : BORDER_STRONG;
                    fg = !active ? DIM : INK;
                }
                case OUTLINE -> {
                    bg = selected ? ACTIVE_ROW : hover ? HOVER : 0;
                    border = selected ? ACTIVE_ROW_EDGE : !active ? BORDER : BORDER_STRONG;
                    fg = !active && !selected ? DIM : selected || hover ? INK : PROSE;
                }
                case GHOST -> {
                    bg = selected ? ACTIVE_ROW : hover ? HOVER : 0;
                    fg = !active && !selected ? DIM : selected || hover ? INK : MUTED;
                }
                case SIDEBAR -> {
                    bg = selected ? ACTIVE_ROW : hover ? HOVER : 0;
                    border = selected ? ACTIVE_ROW_EDGE : 0;
                    fg = selected ? INK : !active ? DIM : (hover || boldLabel) ? INK : PROSE;
                }
                case CHIP -> {
                    bg = !active ? 0 : hover ? HOVER : 0xff1f1f24;
                    border = !active ? 0xff232328 : hover ? BORDER_STRONG : BORDER;
                    fg = !active ? DIM : hover ? INK : PROSE;
                }
            }
            if (isFocused() && active && border == 0) border = FOCUS_RING;
            pill(g, bx, by, bw, bh, bg, border);

            int cy = by + bh / 2;
            if (label.isEmpty() && icon != Icon.NONE) {
                drawIcon(g, icon, bx + bw / 2, cy, fg);
                return;
            }
            int leftPad = leftAlign ? 8 : 6;
            int rightPad = chevron ? 14 : (leftAlign ? 7 : 6);
            int contentX = bx + leftPad;
            if (dotColor != 0) {
                dot(g, contentX, cy - 2, dotColor);
                contentX += 8;
            }
            if (icon != Icon.NONE) {
                drawIcon(g, icon, contentX + 4, cy, fg);
                contentX += 13;
            }
            int avail = Math.max(0, bx + bw - rightPad - contentX);
            Style st = bold ? BOLD_STYLE : SANS_STYLE;
            String shown = fit(font, label, avail, st);
            int textW = font.width(Component.literal(shown).withStyle(st));
            int tx = leftAlign ? contentX : bx + (bw - textW - (chevron ? 6 : 0)) / 2;
            int ty = by + (bh - 8) / 2;
            if (!shown.isEmpty()) g.text(font, Component.literal(shown).withStyle(st), tx, ty, fg, false);
            if (chevron) drawChevronDown(g, bx + bw - 8, cy, !active ? DIM : MUTED);
        }

        private static void drawIcon(GuiGraphicsExtractor g, Icon icon, int cx, int cy, int color) {
            switch (icon) {
                case PLUS -> drawPlus(g, cx, cy, color);
                case GEAR -> drawGear(g, cx - 5, cy - 5, color);
                case SEND -> drawArrowUp(g, cx, cy, color);
                case STOP -> drawStopSquare(g, cx, cy, color);
                case ARCHIVE -> drawArchive(g, cx - 4, cy - 4, color);
                case SCHEMATICS -> drawSchematics(g, cx - 4, cy - 4, color);
                case COLUMNS -> drawColumns(g, cx - 5, cy - 4, color);
                case SIDEBAR -> drawSidebarIcon(g, cx, cy, color);
                case MORE -> drawMoreIcon(g, cx, cy, color);
                case NONE -> {}
            }
        }
    }
}
