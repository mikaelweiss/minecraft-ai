package dev.mcai;

import java.util.ArrayList;
import java.util.List;
import java.util.Objects;
import net.minecraft.client.gui.Font;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.network.chat.Component;
import net.minecraft.network.chat.MutableComponent;
import net.minecraft.network.chat.Style;
import net.minecraft.util.FormattedCharSequence;

final class Markdown {
    private static final int LINE_H = 12;
    private static final int HEADING_H = 14;
    private static final int CODE_H = 11;

    record Box(int x, int y, int w, int h, int fill, int border) {}
    record Line(FormattedCharSequence text, int x, int y, int color, String marker, int markerX, int[] codePills) {}
    record Layout(List<Box> boxes, List<Line> lines, int height, int width) {
        void draw(GuiGraphicsExtractor g, Font font, int originX, int originY, int clipTop, int clipBottom) {
            for (var b : boxes) {
                int by = originY + b.y;
                if (by + b.h < clipTop || by > clipBottom) continue;
                if (b.h <= 1 || b.w <= 2) g.fill(originX + b.x, by, originX + b.x + b.w, by + b.h, b.fill);
                else Ui.panel(g, originX + b.x, by, b.w, b.h, b.fill, b.border);
            }
            for (var l : lines) {
                int ly = originY + l.y;
                if (ly + HEADING_H < clipTop || ly - 2 > clipBottom) continue;
                if (l.marker != null) Ui.draw(g, font, l.marker, originX + l.markerX, ly, Ui.MUTED);
                if (l.codePills != null) {
                    for (int i = 0; i < l.codePills.length; i += 2) {
                        int sx = originX + l.x + l.codePills[i] - 1;
                        int pw = l.codePills[i + 1] - l.codePills[i] + 2;
                        Ui.fillRounded(g, sx, ly - 1, pw, 10, Ui.INLINE_CODE_BG);
                    }
                }
                Ui.draw(g, font, l.text, originX + l.x, ly, l.color);
            }
        }
    }

    static Layout layout(Font font, String raw, int maxWidth, int baseColor) {
        if (raw == null || raw.isEmpty()) return new Layout(List.of(), List.of(), 0, 0);
        int limit = Math.max(48, maxWidth);
        String[] rawLines = raw.replace("\r\n", "\n").replace('\r', '\n').split("\n", -1);
        var boxes = new ArrayList<Box>();
        var lines = new ArrayList<Line>();
        int y = 0;
        int widest = 0;
        boolean blankPending = false;
        int i = 0;
        while (i < rawLines.length) {
            String line = rawLines[i];
            String trimmed = line.strip();
            if (trimmed.isEmpty()) {
                if (y > 0) blankPending = true;
                i++;
                continue;
            }
            if (blankPending) {
                y += 5;
                blankPending = false;
            }
            if (isFence(trimmed)) {
                char fenceChar = trimmed.charAt(0);
                int fenceLen = countLeading(trimmed, fenceChar);
                String lang = trimmed.substring(fenceLen).strip();
                i++;
                var codeLines = new ArrayList<String>();
                while (i < rawLines.length) {
                    String cl = rawLines[i];
                    String ct = cl.strip();
                    if (ct.length() >= fenceLen && countLeading(ct, fenceChar) >= fenceLen && ct.substring(countLeading(ct, fenceChar)).isBlank()) {
                        i++;
                        break;
                    }
                    codeLines.add(cl);
                    i++;
                }
                if (y > 0) y += 2;
                int boxTop = y;
                int padX = 7, padY = 5;
                int innerW = Math.max(36, limit - padX * 2);
                int curY = boxTop + padY;
                int maxCodeW = 0;
                if (!lang.isEmpty()) {
                    var langComp = Ui.mono(lang);
                    int lw = font.width(langComp);
                    maxCodeW = Math.max(maxCodeW, lw);
                    lines.add(new Line(langComp.getVisualOrderText(), padX, curY, Ui.MUTED, null, 0, null));
                    curY += 11;
                }
                if (codeLines.isEmpty()) codeLines.add("");
                for (String cl : codeLines) {
                    if (cl.isEmpty()) {
                        curY += CODE_H;
                        continue;
                    }
                    for (var part : font.split(Ui.mono(cl), innerW)) {
                        maxCodeW = Math.max(maxCodeW, font.width(part));
                        lines.add(new Line(part, padX, curY, Ui.INK, null, 0, null));
                        curY += CODE_H;
                    }
                }
                int boxH = (curY - boxTop) + padY - 2;
                int boxW = Math.min(limit, Math.max(maxCodeW + padX * 2, Math.min(limit, 80)));
                boxes.add(new Box(0, boxTop, boxW, boxH, Ui.CODE_BG, Ui.BORDER));
                widest = Math.max(widest, boxW);
                y = boxTop + boxH + 3;
                continue;
            }
            if (isRule(trimmed)) {
                y += 3;
                boxes.add(new Box(0, y, limit, 1, Ui.DIVIDER, 0));
                widest = Math.max(widest, limit);
                y += 5;
                i++;
                continue;
            }
            int headingLevel = headingLevel(trimmed);
            if (headingLevel > 0) {
                if (y > 0) y += 5;
                String body = stripHeading(trimmed, headingLevel);
                boolean large = headingLevel <= 2;
                Style hStyle = large ? Ui.HEADING_STYLE : Ui.BOLD_STYLE;
                int hColor = headingLevel == 6 ? Ui.MUTED : Ui.INK;
                int step = large ? HEADING_H : LINE_H;
                var comp = inline(body, hStyle, hColor);
                for (var part : font.split(comp, limit)) {
                    widest = Math.max(widest, font.width(part));
                    lines.add(new Line(part, 0, y, hColor, null, 0, codePills(font, part)));
                    y += step;
                }
                y += 2;
                i++;
                continue;
            }
            if (trimmed.startsWith(">")) {
                int qTop = y;
                while (i < rawLines.length && rawLines[i].strip().startsWith(">")) {
                    String qText = rawLines[i].strip().substring(1);
                    if (qText.startsWith(" ")) qText = qText.substring(1);
                    int qx = 9;
                    var comp = inline(qText, Ui.SANS_STYLE, Ui.MUTED);
                    var wrapped = font.split(comp, Math.max(36, limit - qx));
                    if (wrapped.isEmpty()) y += LINE_H;
                    for (var part : wrapped) {
                        widest = Math.max(widest, qx + font.width(part));
                        lines.add(new Line(part, qx, y, Ui.MUTED, null, 0, codePills(font, part)));
                        y += LINE_H;
                    }
                    i++;
                }
                boxes.add(new Box(1, qTop, 2, Math.max(8, y - qTop - 3), 0xff45454e, 0));
                y += 2;
                continue;
            }
            var bullet = matchBullet(line);
            if (bullet != null) {
                int indent = Math.min(bullet.spaces / 2, 3) * 9;
                int markerX = indent + 2;
                int textX = indent + 10;
                String sym = bullet.spaces >= 2 ? "·" : "•";
                var comp = inline(bullet.content, Ui.SANS_STYLE, baseColor);
                var wrapped = font.split(comp, Math.max(36, limit - textX));
                boolean first = true;
                if (wrapped.isEmpty()) {
                    lines.add(new Line(FormattedCharSequence.EMPTY, textX, y, baseColor, sym, markerX, null));
                    y += LINE_H;
                }
                for (var part : wrapped) {
                    widest = Math.max(widest, textX + font.width(part));
                    lines.add(new Line(part, textX, y, baseColor, first ? sym : null, markerX, codePills(font, part)));
                    first = false;
                    y += LINE_H;
                }
                y += 1;
                i++;
                continue;
            }
            var ordered = matchOrdered(line);
            if (ordered != null) {
                int indent = Math.min(ordered.spaces / 2, 3) * 9;
                int markerW = Ui.width(font, ordered.marker);
                int textX = indent + markerW + 4;
                var comp = inline(ordered.content, Ui.SANS_STYLE, baseColor);
                var wrapped = font.split(comp, Math.max(36, limit - textX));
                boolean first = true;
                if (wrapped.isEmpty()) {
                    lines.add(new Line(FormattedCharSequence.EMPTY, textX, y, baseColor, ordered.marker, indent, null));
                    y += LINE_H;
                }
                for (var part : wrapped) {
                    widest = Math.max(widest, textX + font.width(part));
                    lines.add(new Line(part, textX, y, baseColor, first ? ordered.marker : null, indent, codePills(font, part)));
                    first = false;
                    y += LINE_H;
                }
                y += 1;
                i++;
                continue;
            }
            var comp = inline(line, Ui.SANS_STYLE, baseColor);
            var wrapped = font.split(comp, limit);
            for (var part : wrapped) {
                widest = Math.max(widest, font.width(part));
                lines.add(new Line(part, 0, y, baseColor, null, 0, codePills(font, part)));
                y += LINE_H;
            }
            i++;
        }
        int totalH = Math.max(0, y - 2);
        return new Layout(boxes, lines, totalH, Math.min(limit, widest));
    }

    private static int[] codePills(Font font, FormattedCharSequence seq) {
        var ranges = new ArrayList<Integer>();
        var run = new StringBuilder();
        Style[] active = {null};
        int[] x = {0};
        Runnable flush = () -> {
            if (run.isEmpty() || active[0] == null) return;
            String s = run.toString();
            int w = font.width(Component.literal(s).withStyle(active[0]));
            if (Ui.MONO.equals(active[0].getFont()) && !s.isBlank()) {
                if (!ranges.isEmpty() && ranges.get(ranges.size() - 1) == x[0]) ranges.set(ranges.size() - 1, x[0] + w);
                else {
                    ranges.add(x[0]);
                    ranges.add(x[0] + w);
                }
            }
            x[0] += w;
            run.setLength(0);
        };
        seq.accept((idx, style, cp) -> {
            if (!Objects.equals(active[0], style)) {
                flush.run();
                active[0] = style;
            }
            run.appendCodePoint(cp);
            return true;
        });
        flush.run();
        if (ranges.isEmpty()) return null;
        int[] out = new int[ranges.size()];
        for (int k = 0; k < ranges.size(); k++) out[k] = ranges.get(k);
        return out;
    }

    /** The first line with words in it, as the chat would show it but without styling or list markers. */
    static String firstLine(String raw) {
        if (raw == null) return "";
        for (String line : raw.split("\\R")) {
            String s = line.strip();
            if (s.isEmpty() || isFence(s) || isRule(s)) continue;
            while (s.startsWith(">")) s = s.substring(1).strip();
            int level = headingLevel(s);
            if (level > 0) s = stripHeading(s, level);
            var bullet = matchBullet(s);
            var ordered = bullet == null ? matchOrdered(s) : null;
            if (bullet != null) s = bullet.content;
            else if (ordered != null) s = ordered.content;
            s = inline(s, Ui.SANS_STYLE, Ui.PROSE).getString().replaceAll("\\s+", " ").strip();
            if (!s.isEmpty()) return s;
        }
        return "";
    }

    private static MutableComponent inline(String text, Style base, int baseColor) {
        var root = Component.empty();
        appendInline(root, text, base.withColor(baseColor), baseColor);
        return root;
    }

    private static void appendInline(MutableComponent out, String s, Style style, int baseColor) {
        int n = s.length();
        var plain = new StringBuilder();
        int i = 0;
        while (i < n) {
            char c = s.charAt(i);
            if (c == '\\' && i + 1 < n && isEscapable(s.charAt(i + 1))) {
                plain.append(s.charAt(i + 1));
                i += 2;
                continue;
            }
            if (c == '`') {
                int ticks = countAt(s, i, '`');
                int end = findBackticks(s, i + ticks, ticks);
                if (end > 0) {
                    flushPlain(out, plain, style);
                    String code = s.substring(i + ticks, end);
                    if (code.length() >= 2 && code.startsWith(" ") && code.endsWith(" ") && !code.isBlank())
                        code = code.substring(1, code.length() - 1);
                    out.append(Component.literal(code).withStyle(Ui.MONO_STYLE.withColor(Ui.INK)));
                    i = end + ticks;
                    continue;
                }
            }
            if (c == '[') {
                int closeBracket = findClosingBracket(s, i + 1);
                if (closeBracket > i + 1 && closeBracket + 1 < n && s.charAt(closeBracket + 1) == '(') {
                    int closeParen = s.indexOf(')', closeBracket + 2);
                    if (closeParen > closeBracket + 2) {
                        flushPlain(out, plain, style);
                        String label = s.substring(i + 1, closeBracket);
                        appendInline(out, label, style.withUnderlined(true).withColor(Ui.INK), Ui.INK);
                        i = closeParen + 1;
                        continue;
                    }
                }
            }
            if (c == '~' && i + 1 < n && s.charAt(i + 1) == '~') {
                int end = s.indexOf("~~", i + 2);
                if (end > i + 2) {
                    flushPlain(out, plain, style);
                    appendInline(out, s.substring(i + 2, end), style.withStrikethrough(true), baseColor);
                    i = end + 2;
                    continue;
                }
            }
            if (c == '*' || c == '_') {
                if (c == '_' && i > 0 && Character.isLetterOrDigit(s.charAt(i - 1))) {
                    plain.append(c);
                    i++;
                    continue;
                }
                int run = Math.min(3, countAt(s, i, c));
                if (run == 3) {
                    int end = findDelim(s, i + 3, c, 3);
                    if (end > i + 3) {
                        flushPlain(out, plain, style);
                        Style next = boldItalicStyle(style).withColor(Ui.INK);
                        appendInline(out, s.substring(i + 3, end), next, Ui.INK);
                        i = end + 3;
                        continue;
                    }
                }
                if (run >= 2) {
                    int end = findDelim(s, i + 2, c, 2);
                    if (end > i + 2) {
                        flushPlain(out, plain, style);
                        Style next = boldStyle(style).withColor(Ui.INK);
                        appendInline(out, s.substring(i + 2, end), next, Ui.INK);
                        i = end + 2;
                        continue;
                    }
                }
                int end = findDelim(s, i + 1, c, 1);
                if (end > i + 1) {
                    flushPlain(out, plain, style);
                    Style next = italicStyle(style);
                    appendInline(out, s.substring(i + 1, end), next, baseColor);
                    i = end + 1;
                    continue;
                }
            }
            plain.append(c);
            i++;
        }
        flushPlain(out, plain, style);
    }

    private static Style boldStyle(Style current) {
        if (Ui.HEADING.equals(current.getFont()) || Ui.BOLD_ITALIC.equals(current.getFont())) return current;
        if (Ui.ITALIC.equals(current.getFont())) return current.withFont(Ui.BOLD_ITALIC);
        return current.withFont(Ui.BOLD);
    }

    private static Style italicStyle(Style current) {
        if (Ui.HEADING.equals(current.getFont())) return current.withItalic(true);
        if (Ui.BOLD.equals(current.getFont()) || Ui.BOLD_ITALIC.equals(current.getFont())) return current.withFont(Ui.BOLD_ITALIC);
        return current.withFont(Ui.ITALIC);
    }

    private static Style boldItalicStyle(Style current) {
        if (Ui.HEADING.equals(current.getFont())) return current.withItalic(true);
        return current.withFont(Ui.BOLD_ITALIC);
    }

    private static void flushPlain(MutableComponent out, StringBuilder plain, Style style) {
        if (plain.isEmpty()) return;
        out.append(Component.literal(plain.toString()).withStyle(style));
        plain.setLength(0);
    }

    private static boolean isEscapable(char c) {
        return c == '\\' || c == '`' || c == '*' || c == '_' || c == '[' || c == ']' || c == '~' || c == '#';
    }

    private static int countAt(String s, int from, char ch) {
        int c = 0;
        while (from + c < s.length() && s.charAt(from + c) == ch) c++;
        return c;
    }

    private static int findBackticks(String s, int from, int count) {
        int i = from;
        while (i < s.length()) {
            if (s.charAt(i) == '`') {
                int run = countAt(s, i, '`');
                if (run == count) return i;
                i += run;
            } else i++;
        }
        return -1;
    }

    private static int findClosingBracket(String s, int from) {
        int depth = 1;
        for (int i = from; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c == '\\' && i + 1 < s.length()) { i++; continue; }
            if (c == '[') depth++;
            else if (c == ']') { if (--depth == 0) return i; }
        }
        return -1;
    }

    private static int findDelim(String s, int from, char ch, int count) {
        if (from >= s.length() || Character.isWhitespace(s.charAt(from))) return -1;
        int i = from;
        while (i <= s.length() - count) {
            char cur = s.charAt(i);
            if (cur == '\\' && i + 1 < s.length()) { i += 2; continue; }
            if (cur == '`') {
                int ticks = countAt(s, i, '`');
                int end = findBackticks(s, i + ticks, ticks);
                i = end > 0 ? end + ticks : i + ticks;
                continue;
            }
            if (cur == ch) {
                int run = countAt(s, i, ch);
                if (run >= count) {
                    int pos = i + run - count;
                    boolean prevOk = pos > from && !Character.isWhitespace(s.charAt(pos - 1));
                    boolean afterOk = ch != '_' || pos + count >= s.length() || !Character.isLetterOrDigit(s.charAt(pos + count));
                    if (prevOk && afterOk) return pos;
                }
                i += run;
                continue;
            }
            i++;
        }
        return -1;
    }

    private static int countLeading(String s, char ch) {
        int c = 0;
        while (c < s.length() && s.charAt(c) == ch) c++;
        return c;
    }

    private static boolean isFence(String trimmed) {
        return trimmed.startsWith("```") || trimmed.startsWith("~~~");
    }

    private static boolean isRule(String trimmed) {
        if (trimmed.length() < 3) return false;
        char ch = trimmed.charAt(0);
        if (ch != '-' && ch != '*' && ch != '_') return false;
        int count = 0;
        for (int i = 0; i < trimmed.length(); i++) {
            char c = trimmed.charAt(i);
            if (c == ch) count++;
            else if (c != ' ') return false;
        }
        return count >= 3;
    }

    private static int headingLevel(String trimmed) {
        int n = countLeading(trimmed, '#');
        if (n < 1 || n > 6) return 0;
        if (trimmed.length() == n || trimmed.charAt(n) == ' ') return n;
        return 0;
    }

    private static String stripHeading(String trimmed, int level) {
        String s = trimmed.substring(level).strip();
        int end = s.length();
        while (end > 0 && s.charAt(end - 1) == '#') end--;
        if (end < s.length() && (end == 0 || s.charAt(end - 1) == ' ')) s = s.substring(0, end).strip();
        return s;
    }

    private record Bullet(int spaces, String content) {}
    private record Ordered(int spaces, String marker, String content) {}

    private static int leadingIndent(String line, int[] outIdx) {
        int idx = 0, spaces = 0;
        while (idx < line.length()) {
            char c = line.charAt(idx);
            if (c == ' ') { spaces++; idx++; }
            else if (c == '\t') { spaces += 2; idx++; }
            else break;
        }
        outIdx[0] = idx;
        return spaces;
    }

    private static Bullet matchBullet(String line) {
        int[] idx = {0};
        int spaces = leadingIndent(line, idx);
        int sp = idx[0];
        if (sp + 1 >= line.length()) return null;
        char c = line.charAt(sp);
        if ((c == '-' || c == '*' || c == '+') && line.charAt(sp + 1) == ' ')
            return new Bullet(spaces, line.substring(sp + 2).stripLeading());
        return null;
    }

    private static Ordered matchOrdered(String line) {
        int[] idx = {0};
        int spaces = leadingIndent(line, idx);
        int sp = idx[0];
        int d = sp;
        while (d < line.length() && Character.isDigit(line.charAt(d))) d++;
        if (d == sp || d - sp > 4 || d + 1 >= line.length()) return null;
        char sep = line.charAt(d);
        if ((sep == '.' || sep == ')') && line.charAt(d + 1) == ' ')
            return new Ordered(spaces, line.substring(sp, d + 1), line.substring(d + 2).stripLeading());
        return null;
    }
}
