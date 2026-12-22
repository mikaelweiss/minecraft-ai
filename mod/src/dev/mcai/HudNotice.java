package dev.mcai;

import java.util.ArrayList;
import java.util.List;
import java.util.function.Supplier;
import net.fabricmc.fabric.api.client.rendering.v1.hud.HudElementRegistry;
import net.fabricmc.fabric.api.client.rendering.v1.hud.VanillaHudElements;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.Font;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.resources.Identifier;

final class HudNotice {
    private static final Identifier ID = Identifier.fromNamespaceAndPath("mcai", "hud_notice");
    private static final int LEFT = 8;
    private static final int TOP = 8;
    private static final int MIN_WIDTH = 136;
    private static final int MAX_WIDTH = 220;
    private static final int CARD_H = 30;
    private static final int CARD_GAP = 4;
    private static final int MORE_H = 16;
    private static final int MAX_CARDS = 3;
    private static final int HOTBAR_CLEARANCE = 60;

    private enum Kind { NEEDS_YOU, REPLY_READY, ERROR, WORKING }
    private record Card(Session session, Kind kind, String title, String detail) {}

    private HudNotice() {}

    static void register(Supplier<Chats> book) {
        //? if >=26.4 {
        HudElementRegistry.attachElementAfter(VanillaHudElements.CHAT, ID, g -> render(g, book.get()));
        //?} else {
        /*HudElementRegistry.attachElementAfter(VanillaHudElements.CHAT, ID, (g, delta) -> render(g, book.get()));
        *///?}
    }

    static Session mostUrgent(Chats book) {
        if (book == null) return null;
        Session reply = null;
        Session error = null;
        for (var chat : book.chats) {
            if (chat.archived()) continue;
            var s = book.sessions.get(chat.id());
            if (s == null || s.closed) continue;
            if (s.pending != null || s.pendingTool != null) return s;
            if (s.unread) {
                if (isLastError(s)) {
                    if (error == null) error = s;
                } else if (reply == null) {
                    reply = s;
                }
            }
        }
        return reply != null ? reply : error;
    }

    private static final long SHOW_MS = 3000;
    /** How long each card has been on screen while the player was in the game. */
    private static final java.util.Map<String, Long> shownMs = new java.util.HashMap<>();
    private static long lastFrame;

    private static List<Card> collect(Chats book) {
        long now = System.currentTimeMillis();
        long elapsed = Minecraft.getInstance().isWindowActive() ? Math.min(now - lastFrame, 250) : 0;
        lastFrame = now;
        var live = new java.util.HashSet<String>();
        var cards = new ArrayList<Card>();
        if (FinishedPreview.isActive()) {
            String key = Shortcuts.finishedPreviewDisplay();
            String detail = FinishedPreview.activeName()
                + (key.isEmpty() ? " · Client preview" : " · [" + key + "] to restore");
            cards.add(new Card(null, Kind.WORKING, "Showing as built", detail));
        }
        if (book != null) {
            for (var chat : book.chats) {
                if (chat.archived()) continue;
                var s = book.sessions.get(chat.id());
                if (s == null || s.closed) continue;
                Card card = null;
                String key = null;
                if (s.pending != null) {
                    card = new Card(s, Kind.NEEDS_YOU, titleOf(s), permissionDetail(s.pending));
                    key = chat.id() + ":permission:" + System.identityHashCode(s.pending);
                } else if (s.pendingTool != null) {
                    card = new Card(s, Kind.NEEDS_YOU, titleOf(s), toolDetail(s.pendingTool));
                    key = chat.id() + ":tool:" + System.identityHashCode(s.pendingTool);
                } else if (s.unread && !s.busy) {
                    boolean error = isLastError(s);
                    card = new Card(s, error ? Kind.ERROR : Kind.REPLY_READY, titleOf(s), error ? errorDetail(s) : replyDetail(s));
                    key = chat.id() + ":reply:" + s.history.size();
                }
                if (card == null) continue;
                live.add(key);
                Long shown = shownMs.get(key);
                shown = shown == null ? 0 : shown + elapsed;
                shownMs.put(key, shown);
                if (shown < SHOW_MS) cards.add(card);
            }
        }
        shownMs.keySet().retainAll(live);
        cards.sort(java.util.Comparator.comparingInt(c -> c.session == null ? -1 : c.kind.ordinal()));
        return cards;
    }

    private static void render(GuiGraphicsExtractor g, Chats book) {
        var mc = Minecraft.getInstance();
        if (mc.level == null || mc.player == null) return;
        if (book == null && !FinishedPreview.isActive()) return;
        if (mc.gui.hud.isHidden() || mc.gui.screen() != null) return;

        var cards = collect(book);
        if (cards.isEmpty()) return;

        int maxW = Math.min(MAX_WIDTH, g.guiWidth() - LEFT * 2);
        int maxBottom = g.guiHeight() - HOTBAR_CLEARANCE;
        if (maxW < 80 || TOP + CARD_H > maxBottom) return;

        Font font = mc.font;
        String keyHint = "";
        int keyW = keyHint.isEmpty() ? 0 : Ui.width(font, keyHint);

        int limit = Math.min(MAX_CARDS, cards.size());
        int shown = 0;
        int cursorY = TOP;
        for (int i = 0; i < limit; i++) {
            boolean needsMoreRoom = (i + 1) < cards.size();
            int neededBottom = cursorY + CARD_H + (needsMoreRoom ? CARD_GAP + MORE_H : 0);
            if (shown > 0 && neededBottom > maxBottom) break;
            if (cursorY + CARD_H > maxBottom) break;
            shown++;
            cursorY += CARD_H + CARD_GAP;
        }
        if (shown == 0) return;

        int w = Math.min(MIN_WIDTH, maxW);
        int keyExtra = keyW > 0 ? keyW + 8 : 0;
        for (int i = 0; i < shown; i++) {
            var c = cards.get(i);
            int titleNeed = 9 + 8 + Ui.boldWidth(font, c.title) + 7;
            int detailNeed = 9 + Ui.width(font, c.detail) + keyExtra + 7;
            w = Math.max(w, Math.max(titleNeed, detailNeed));
        }
        w = Math.min(w, maxW);

        double phase = 0.5 + 0.5 * Math.sin(System.currentTimeMillis() / 320.0);
        int workingDot = Ui.withAlpha(Ui.STATUS_WORKING, (int) Math.round(115.0 + 140.0 * phase));

        int y = TOP;
        for (int i = 0; i < shown; i++) {
            drawCard(g, font, cards.get(i), LEFT, y, w, keyHint, keyW, workingDot);
            y += CARD_H + CARD_GAP;
        }

        int hidden = cards.size() - shown;
        if (hidden > 0 && y + MORE_H <= maxBottom) {
            String more = "+" + hidden + " more";
            int moreW = Math.min(w, Ui.width(font, more) + 14);
            Ui.pill(g, LEFT, y, moreW, MORE_H, Ui.POPOVER, Ui.BORDER_STRONG);
            Ui.draw(g, font, Ui.fit(font, more, Math.max(0, moreW - 14)), LEFT + 7, y + (MORE_H - 8) / 2, Ui.MUTED);
        }
    }

    private static void drawCard(GuiGraphicsExtractor g, Font font, Card card, int x, int y, int w,
                                 String keyHint, int keyW, int workingDot) {
        int accent = switch (card.kind) {
            case NEEDS_YOU -> Ui.STATUS_ATTENTION;
            case REPLY_READY -> Ui.STATUS_DONE;
            case ERROR -> Ui.STATUS_FAILED;
            case WORKING -> Ui.STATUS_WORKING;
        };
        int dotColor = card.kind == Kind.WORKING ? workingDot : accent;
        int detailColor = switch (card.kind) {
            case NEEDS_YOU -> Ui.STATUS_ATTENTION;
            case REPLY_READY -> Ui.PROSE;
            case ERROR -> Ui.STATUS_FAILED;
            case WORKING -> Ui.MUTED;
        };

        Ui.panel(g, x, y, w, CARD_H, Ui.POPOVER, Ui.BORDER_STRONG);
        g.fill(x + 1, y + 4, x + 3, y + CARD_H - 4, accent);

        int contentX = x + 9;
        int contentRight = x + w - 7;

        int row1Y = y + 5;
        Ui.dot(g, contentX, row1Y + 2, dotColor);
        int titleX = contentX + 8;
        String title = Ui.fitBold(font, card.title, Math.max(0, contentRight - titleX));
        Ui.drawBold(g, font, title, titleX, row1Y, Ui.INK);

        int row2Y = y + 17;
        int detailRight = keyW > 0 ? contentRight - keyW - 6 : contentRight;
        String detail = Ui.fit(font, card.detail, Math.max(0, detailRight - contentX));
        Ui.draw(g, font, detail, contentX, row2Y, detailColor);
        if (keyW > 0) {
            Ui.draw(g, font, keyHint, contentRight - keyW, row2Y, Ui.MUTED);
        }
    }

    private static boolean isLastError(Session s) {
        return !s.history.isEmpty() && "Error".equals(s.history.getLast().author());
    }

    private static String titleOf(Session s) {
        String title = s.chat.title();
        return title == null || title.isBlank() ? "New Chat" : title.strip();
    }

    private static String permissionDetail(Permission p) {
        String q = p.question() == null || p.question().isBlank() ? "Confirm action?" : p.question().strip();
        String name = firstLine(p.name());
        return name.isEmpty() ? q : q + " · " + name;
    }

    private static String toolDetail(Session.ToolApproval t) {
        String name = t.tool() == null || t.tool().isBlank() ? "tool" : t.tool().strip();
        String head = "Allow " + name + "?";
        String detail = firstLine(t.detail());
        return detail.isEmpty() ? head : head + " · " + detail;
    }

    private static String replyDetail(Session s) {
        for (int i = s.history.size() - 1; i >= 0; i--) {
            var msg = s.history.get(i);
            if (!"You".equals(msg.author()) && !"Error".equals(msg.author())) {
                String line = firstReplyLine(msg.text());
                if (!line.isEmpty()) return line;
                break;
            }
        }
        return "Reply ready";
    }

    private static String errorDetail(Session s) {
        if (!s.history.isEmpty() && "Error".equals(s.history.getLast().author())) {
            String line = firstLine(s.history.getLast().text());
            if (!line.isEmpty()) return line;
        }
        return "Turn failed";
    }

    private static String workingDetail(Session s) {
        String line = firstLine(s.activity);
        if (!line.isEmpty()) return line;
        line = firstLine(s.status);
        return line.isEmpty() ? "Working…" : line;
    }

    private static String firstLine(String text) {
        if (text == null || text.isBlank()) return "";
        for (String raw : text.split("\\R")) {
            String compact = raw.strip().replaceAll("\\s+", " ");
            if (!compact.isEmpty()) return compact;
        }
        return "";
    }

    private static String firstReplyLine(String text) {
        if (text == null || text.isBlank()) return "";
        for (String raw : text.split("\\R")) {
            String line = raw.strip();
            if (line.isEmpty() || line.startsWith("```") || line.startsWith("~~~")) continue;
            line = line.replaceFirst("^#+\\s+", "").replaceAll("\\s+", " ").strip();
            if (!line.isEmpty()) return line;
        }
        return firstLine(text);
    }
}
