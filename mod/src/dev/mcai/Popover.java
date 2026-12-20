package dev.mcai;

import com.mojang.blaze3d.platform.InputConstants;
import com.mojang.blaze3d.platform.cursor.CursorTypes;
import java.util.ArrayList;
import java.util.List;
import java.util.Objects;
import java.util.function.BooleanSupplier;
import java.util.function.Predicate;
import java.util.function.Supplier;
import net.minecraft.client.gui.Font;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.components.AbstractWidget;
import net.minecraft.client.gui.components.EditBox;
import net.minecraft.client.input.CharacterEvent;
import net.minecraft.client.input.KeyEvent;
import net.minecraft.client.input.MouseButtonEvent;
import net.minecraft.network.chat.Component;
import net.minecraft.util.FormattedCharSequence;

/** Reusable in-screen popover for dropdown menus, settings toggles, and anchored text prompts. */
final class Popover {
    record Rect(int x, int y, int w, int h) {
        static Rect of(AbstractWidget widget) {
            return new Rect(widget.getX(), widget.getY(), widget.getWidth(), widget.getHeight());
        }

        static Rect point(int x, int y) {
            return new Rect(x, y, 0, 0);
        }

        boolean contains(double mx, double my) {
            return mx >= x && mx < x + w && my >= y && my < y + h;
        }
    }

    sealed interface Entry permits Item, Toggle, Section, Keybind {}
    record Item(String label, boolean checked, boolean enabled, Runnable action) implements Entry {}
    record Toggle(String label, String description, BooleanSupplier state, Runnable action) implements Entry {}
    record Section(String label) implements Entry {}
    record Keybind(String label, Supplier<String> keyLabel, BooleanSupplier modified, Predicate<KeyEvent> rebind, Runnable reset) implements Entry {}
    interface Save { void accept(String value) throws Exception; }

    static Item item(String label, Runnable action) {
        return new Item(label, false, true, action);
    }

    static Item item(String label, boolean checked, Runnable action) {
        return new Item(label, checked, true, action);
    }

    static Item item(String label, boolean checked, boolean enabled, Runnable action) {
        return new Item(label, checked, enabled, action);
    }

    static Toggle toggle(String label, String description, BooleanSupplier state, Runnable action) {
        return new Toggle(label, description, state, action);
    }

    static Section section(String label) {
        return new Section(label);
    }

    static Keybind keybind(String label, Supplier<String> keyLabel, BooleanSupplier modified, Predicate<KeyEvent> rebind, Runnable reset) {
        return new Keybind(label, keyLabel, modified, rebind, reset);
    }

    private static final int PAD = 4;
    private static final int HEADER_H = 22;
    private static final int ITEM_H = 19;
    private static final int SECTION_H = 20;
    private static final int KEYBIND_H = 22;
    private static final int MARGIN = 4;
    private static final String LISTENING_LABEL = "Press a key...";

    private final Rect anchor;
    private final String title;
    private final List<Entry> entries;
    private final EditBox field;
    private final Save save;

    private boolean alignRight;
    private int minW;
    private Supplier<String> errorSupplier;
    private String inputError = "";

    private Font lastFont;
    private int lastScreenW, lastScreenH;
    private int x, y, w, h;
    private int listTop, listBottom, contentH, maxScroll;
    private int[] rowTops = new int[0];
    private int[] rowHeights = new int[0];
    private final List<List<FormattedCharSequence>> toggleLines = new ArrayList<>();
    private boolean hasChecks;
    private int keyBtnW, resetBtnW;

    private Rect fieldBox, cancelBox, saveBox;
    private double scroll, dragOffset = -1;
    private int keyFocus = -1, listeningIdx = -1;
    private int lastHoverMx = Integer.MIN_VALUE, lastHoverMy = Integer.MIN_VALUE;

    private Popover(Rect anchor, String title, List<? extends Entry> entries, EditBox field, Save save) {
        this.anchor = anchor;
        this.title = title;
        this.entries = entries == null ? List.of() : List.copyOf(entries);
        this.field = field;
        this.save = save;
    }

    static Popover menu(Rect anchor, List<? extends Entry> entries) {
        return new Popover(anchor, null, entries, null, null);
    }

    static Popover menu(Rect anchor, String title, List<? extends Entry> entries) {
        return new Popover(anchor, title, entries, null, null);
    }

    static Popover input(McaiScreen owner, Rect anchor, String title, String initial, Save save) {
        var box = new EditBox(owner.uiFont(), 0, 0, 120, 14, Component.literal(title == null ? "Input" : title));
        box.setBordered(false);
        box.setTextShadow(false);
        box.setTextColor(Ui.INK);
        box.setTextColorUneditable(Ui.MUTED);
        box.setMaxLength(96);
        box.setValue(initial == null ? "" : initial);
        box.moveCursorToEnd(false);
        box.setHighlightPos(0);
        box.setFocused(true);
        return new Popover(anchor, title, null, box, save);
    }

    Popover alignRight() {
        this.alignRight = true;
        return this;
    }

    Popover minWidth(int width) {
        this.minW = width;
        return this;
    }

    Popover error(Supplier<String> supplier) {
        this.errorSupplier = supplier;
        return this;
    }

    boolean capturesInput() {
        return field != null;
    }

    private boolean hasTitle() {
        return title != null && !title.isEmpty();
    }

    private String currentError() {
        if (field != null) return inputError;
        if (errorSupplier == null) return "";
        String err = errorSupplier.get();
        return err == null ? "" : err;
    }

    void layout(Font font, int screenW, int screenH) {
        lastFont = font;
        lastScreenW = screenW;
        lastScreenH = screenH;
        int maxAllowedW = Math.max(80, screenW - MARGIN * 2);
        if (field != null) {
            layoutInput(font, screenW, screenH, maxAllowedW);
        } else {
            layoutList(font, screenW, screenH, maxAllowedW);
        }
    }

    private void layoutInput(Font font, int screenW, int screenH, int maxAllowedW) {
        int naturalW = Math.max(Math.max(anchor.w(), minW), 220);
        if (hasTitle()) naturalW = Math.max(naturalW, Ui.boldWidth(font, title) + 20);
        w = Math.min(Math.min(260, maxAllowedW), naturalW);
        int headerH = hasTitle() ? HEADER_H : 0;
        int errH = inputError.isBlank() ? 0 : 14;
        int naturalH = headerH + 8 + 20 + errH + 8 + 18 + 8;
        place(screenW, screenH, naturalH);
        int fieldBoxY = y + headerH + 8;
        fieldBox = new Rect(x + 8, fieldBoxY, w - 16, 20);
        field.setX(fieldBox.x() + 5);
        field.setY(fieldBox.y() + 6);
        field.setWidth(Math.max(24, fieldBox.w() - 10));
        int btnY = y + h - 25;
        saveBox = new Rect(x + w - 58, btnY, 50, 18);
        cancelBox = new Rect(saveBox.x() - 56, btnY, 52, 18);
    }

    private void layoutList(Font font, int screenW, int screenH, int maxAllowedW) {
        hasChecks = false;
        boolean hasToggle = false;
        boolean hasKeybind = false;
        int maxKeyW = Ui.boldWidth(font, LISTENING_LABEL);
        int maxKbLabelW = 0;
        for (var e : entries) {
            if (e instanceof Item it && it.checked()) hasChecks = true;
            if (e instanceof Toggle) hasToggle = true;
            if (e instanceof Keybind kb) {
                hasKeybind = true;
                maxKbLabelW = Math.max(maxKbLabelW, Ui.width(font, kb.label()));
                maxKeyW = Math.max(maxKeyW, Ui.width(font, kb.keyLabel().get()));
            }
        }
        resetBtnW = Math.max(34, Ui.width(font, "Reset") + 10);
        keyBtnW = Math.clamp(maxKeyW + 14, 76, 118);

        int naturalW = Math.max(Math.max(anchor.w(), minW), hasKeybind ? 280 : hasToggle ? 236 : 108);
        if (hasTitle()) naturalW = Math.max(naturalW, Ui.boldWidth(font, title) + 18);
        int checkSpace = hasChecks ? 14 : 0;
        for (var e : entries) {
            if (e instanceof Item it) {
                naturalW = Math.max(naturalW, Ui.width(font, it.label()) + 16 + checkSpace + PAD * 2);
            } else if (e instanceof Toggle t) {
                naturalW = Math.max(naturalW, Ui.boldWidth(font, t.label()) + 54 + PAD * 2);
            } else if (e instanceof Section s) {
                naturalW = Math.max(naturalW, Ui.boldWidth(font, s.label()) + 16 + PAD * 2);
            }
        }
        if (hasKeybind) {
            naturalW = Math.max(naturalW, maxKbLabelW + 16 + keyBtnW + 4 + resetBtnW + 8 + PAD * 2);
        }
        int capW = hasKeybind ? 320 : hasToggle ? 260 : 280;
        w = Math.min(Math.min(capW, maxAllowedW), naturalW);

        measureRows(font, false);
        int headerH = hasTitle() ? HEADER_H : 0;
        int footerH = currentError().isBlank() ? 0 : 16;
        int naturalH = headerH + PAD * 2 + contentH + footerH;
        place(screenW, screenH, naturalH);

        listTop = y + headerH + PAD;
        listBottom = y + h - PAD - footerH;
        int viewH = Math.max(16, listBottom - listTop);
        if (contentH > viewH && hasToggle) {
            measureRows(font, true);
            naturalH = headerH + PAD * 2 + contentH + footerH;
            place(screenW, screenH, naturalH);
            listTop = y + headerH + PAD;
            listBottom = y + h - PAD - footerH;
            viewH = Math.max(16, listBottom - listTop);
        }
        maxScroll = Math.max(0, contentH - viewH);
        scroll = Math.clamp(scroll, 0, maxScroll);
    }

    private void measureRows(Font font, boolean withScrollbar) {
        rowTops = new int[entries.size()];
        rowHeights = new int[entries.size()];
        toggleLines.clear();
        int rowW = w - PAD * 2 - (withScrollbar ? 6 : 0);
        int curY = 0;
        for (int i = 0; i < entries.size(); i++) {
            rowTops[i] = curY;
            var e = entries.get(i);
            if (e instanceof Item) {
                rowHeights[i] = ITEM_H;
                toggleLines.add(List.of());
            } else if (e instanceof Toggle t) {
                var lines = t.description() == null || t.description().isEmpty()
                    ? List.<FormattedCharSequence>of()
                    : font.split(Ui.text(t.description()), Math.max(40, rowW - 12));
                toggleLines.add(lines);
                rowHeights[i] = 22 + (lines.isEmpty() ? 0 : lines.size() * 11 + 4);
            } else if (e instanceof Section) {
                rowHeights[i] = SECTION_H;
                toggleLines.add(List.of());
            } else if (e instanceof Keybind) {
                rowHeights[i] = KEYBIND_H;
                toggleLines.add(List.of());
            }
            curY += rowHeights[i];
            if (i + 1 < entries.size()) curY += 1;
        }
        contentH = curY;
    }

    private Rect resetRect(int rowX, int rowW, int ry, int rh) {
        int bh = Math.min(18, rh - 4);
        int by = ry + (rh - bh) / 2;
        return new Rect(rowX + rowW - resetBtnW - 2, by, resetBtnW, bh);
    }

    private Rect keyRect(int rowX, int rowW, int ry, int rh) {
        int bh = Math.min(18, rh - 4);
        int by = ry + (rh - bh) / 2;
        int rx = rowX + rowW - resetBtnW - 2;
        int kw = Math.max(52, Math.min(keyBtnW, rowW - resetBtnW - 56));
        return new Rect(rx - 4 - kw, by, kw, bh);
    }

    private void place(int screenW, int screenH, int naturalH) {
        int gap = anchor.h() > 0 ? 2 : 0;
        int spaceBelow = screenH - MARGIN - (anchor.y() + anchor.h() + gap);
        int spaceAbove = anchor.y() - gap - MARGIN;
        boolean below = naturalH <= spaceBelow || spaceBelow >= spaceAbove;
        int availH = Math.max(36, Math.min(screenH - MARGIN * 2, below ? spaceBelow : spaceAbove));
        h = Math.min(naturalH, availH);
        y = below ? anchor.y() + anchor.h() + gap : anchor.y() - gap - h;
        y = Math.clamp(y, MARGIN, Math.max(MARGIN, screenH - h - MARGIN));

        int px = alignRight && anchor.w() > 0 ? anchor.x() + anchor.w() - w : anchor.x();
        if (px + w > screenW - MARGIN) {
            px = anchor.w() > 0 ? anchor.x() + anchor.w() - w : anchor.x() - w;
        }
        x = Math.clamp(px, MARGIN, Math.max(MARGIN, screenW - w - MARGIN));
    }

    private boolean contains(double mx, double my) {
        return mx >= x && mx < x + w && my >= y && my < y + h;
    }

    private int thumbHeight() {
        int vh = Math.max(1, listBottom - listTop);
        return Math.max(14, vh * vh / Math.max(1, contentH));
    }

    private int thumbTop() {
        int vh = Math.max(1, listBottom - listTop);
        return listTop + (int) Math.round((scroll / Math.max(1, maxScroll)) * (vh - thumbHeight()));
    }

    private void dragThumb(double my) {
        int vh = Math.max(1, listBottom - listTop);
        double frac = (my - dragOffset - listTop) / Math.max(1, vh - thumbHeight());
        scroll = Math.clamp(frac, 0.0, 1.0) * maxScroll;
    }

    private int rowAt(double mx, double my) {
        if (entries.isEmpty()) return -1;
        int right = maxScroll > 0 ? x + w - PAD - 6 : x + w - PAD;
        if (mx < x + PAD || mx >= right || my < listTop || my >= listBottom) return -1;
        double relY = my - listTop + scroll;
        for (int i = 0; i < entries.size(); i++) {
            if (relY >= rowTops[i] && relY < rowTops[i] + rowHeights[i]) return i;
        }
        return -1;
    }

    private boolean isInteractive(int index) {
        if (index < 0 || index >= entries.size()) return false;
        var e = entries.get(index);
        if (e instanceof Section) return false;
        return !(e instanceof Item it) || it.enabled();
    }

    private void activate(McaiScreen owner, int index) {
        if (!isInteractive(index)) return;
        var e = entries.get(index);
        if (e instanceof Item it) {
            owner.closePopover(this);
            it.action().run();
        } else if (e instanceof Toggle t) {
            t.action().run();
            if (lastFont != null) layout(lastFont, lastScreenW, lastScreenH);
        }
    }

    private void submit(McaiScreen owner) {
        if (field == null || save == null) return;
        try {
            String value = field.getValue().strip();
            if (value.isEmpty()) throw new IllegalArgumentException("Enter a value");
            inputError = "";
            save.accept(value);
            owner.closePopover(this);
        } catch (Exception ex) {
            inputError = Objects.toString(ex.getMessage(), "Unable to save");
            if (lastFont != null) layout(lastFont, lastScreenW, lastScreenH);
        }
    }

    void mouseClicked(McaiScreen owner, MouseButtonEvent event, boolean doubleClick) {
        if (!contains(event.x(), event.y())) {
            listeningIdx = -1;
            owner.closePopover(this);
            return;
        }
        if (field != null) {
            if (event.button() != InputConstants.MOUSE_BUTTON_LEFT) return;
            if (cancelBox.contains(event.x(), event.y())) {
                owner.closePopover(this);
                return;
            }
            if (saveBox.contains(event.x(), event.y())) {
                submit(owner);
                return;
            }
            if (fieldBox.contains(event.x(), event.y())) {
                field.setFocused(true);
                field.mouseClicked(event, doubleClick);
            }
            return;
        }
        if (event.button() != InputConstants.MOUSE_BUTTON_LEFT) return;
        if (maxScroll > 0 && event.x() >= x + w - 10 && event.x() < x + w - 1
                && event.y() >= listTop && event.y() < listBottom) {
            listeningIdx = -1;
            dragOffset = event.y() - thumbTop();
            if (dragOffset < 0 || dragOffset > thumbHeight()) dragOffset = thumbHeight() / 2.0;
            dragThumb(event.y());
            return;
        }
        int hit = rowAt(event.x(), event.y());
        if (hit >= 0 && entries.get(hit) instanceof Keybind kb) {
            int rowX = x + PAD;
            int rowW = w - PAD * 2 - (maxScroll > 0 ? 6 : 0);
            int ry = listTop + rowTops[hit] - (int) Math.round(scroll);
            int rh = rowHeights[hit];
            if (resetRect(rowX, rowW, ry, rh).contains(event.x(), event.y())) {
                listeningIdx = -1;
                if (kb.modified().getAsBoolean()) {
                    kb.reset().run();
                    if (lastFont != null) layout(lastFont, lastScreenW, lastScreenH);
                }
                return;
            }
            if (keyRect(rowX, rowW, ry, rh).contains(event.x(), event.y())) {
                listeningIdx = listeningIdx == hit ? -1 : hit;
                keyFocus = -1;
                return;
            }
            listeningIdx = -1;
            return;
        }
        listeningIdx = -1;
        if (hit >= 0) activate(owner, hit);
    }

    void mouseDragged(MouseButtonEvent event, double dx, double dy) {
        if (field != null) {
            field.mouseDragged(event, dx, dy);
            return;
        }
        if (dragOffset >= 0) dragThumb(event.y());
    }

    void mouseReleased(MouseButtonEvent event) {
        if (field != null) {
            field.mouseReleased(event);
            return;
        }
        dragOffset = -1;
    }

    void mouseScrolled(double mx, double my, double dy) {
        if (field != null || maxScroll <= 0) return;
        scroll = Math.clamp(scroll - dy * 12.0, 0, maxScroll);
    }

    boolean keyPressed(McaiScreen owner, KeyEvent event) {
        if (field != null) {
            if (event.isEscape()) return false;
            if (event.isConfirmation()) {
                submit(owner);
                return true;
            }
            field.keyPressed(event);
            return true;
        }
        if (listeningIdx >= 0 && listeningIdx < entries.size() && entries.get(listeningIdx) instanceof Keybind kb) {
            if (event.isEscape()) {
                listeningIdx = -1;
                return true;
            }
            if (McaiScreen.isRepeat(event)) return true;
            if (kb.rebind().test(event)) {
                listeningIdx = -1;
                if (lastFont != null) layout(lastFont, lastScreenW, lastScreenH);
            }
            return true;
        }
        if (event.isEscape()) return false;
        if (entries.isEmpty()) return true;
        if (event.isDown() || event.isUp()) {
            int step = event.isDown() ? 1 : -1;
            int n = entries.size();
            int start = keyFocus < 0 ? (step > 0 ? -1 : n) : keyFocus;
            for (int tries = 0; tries < n; tries++) {
                int cand = Math.floorMod(start + step * (tries + 1), n);
                if (isInteractive(cand)) {
                    keyFocus = cand;
                    ensureVisible(cand);
                    break;
                }
            }
        } else if (event.isConfirmation() && keyFocus >= 0) {
            if (entries.get(keyFocus) instanceof Keybind) {
                listeningIdx = keyFocus;
                ensureVisible(keyFocus);
            } else {
                activate(owner, keyFocus);
            }
        }
        return true;
    }

    private void ensureVisible(int index) {
        if (maxScroll <= 0) return;
        int top = rowTops[index];
        int bot = top + rowHeights[index];
        int vh = listBottom - listTop;
        if (top < scroll) scroll = top;
        else if (bot > scroll + vh) scroll = Math.min(maxScroll, bot - vh);
    }

    void charTyped(CharacterEvent event) {
        if (field != null) field.charTyped(event);
    }

    void draw(GuiGraphicsExtractor g, McaiScreen owner, int mx, int my) {
        Font font = owner.rawFont();
        if (contains(mx, my)) g.requestCursor(CursorTypes.ARROW);

        Ui.panel(g, x, y, w, h, Ui.POPOVER, Ui.BORDER_STRONG);
        if (hasTitle()) {
            Ui.drawBold(g, font, Ui.fitBold(font, title, w - 16), x + 8, y + 7, Ui.INK);
            g.fill(x + 1, y + HEADER_H - 1, x + w - 1, y + HEADER_H, Ui.DIVIDER);
        }

        if (field != null) {
            drawInput(g, owner, font, mx, my);
        } else {
            drawList(g, font, mx, my);
        }
    }

    private void drawInput(GuiGraphicsExtractor g, McaiScreen owner, Font font, int mx, int my) {
        int border = field.isFocused() ? Ui.FOCUS_RING : Ui.BORDER_STRONG;
        Ui.panel(g, fieldBox.x(), fieldBox.y(), fieldBox.w(), fieldBox.h(), Ui.INPUT_BG, border);
        if (fieldBox.contains(mx, my)) g.requestCursor(CursorTypes.IBEAM);
        owner.drawWidget(field, g, mx, my);

        if (!inputError.isBlank()) {
            Ui.draw(g, font, Ui.fit(font, inputError, w - 16), x + 8, fieldBox.y() + fieldBox.h() + 4, Ui.STATUS_FAILED);
        }

        boolean cancelHover = cancelBox.contains(mx, my);
        if (cancelHover) g.requestCursor(CursorTypes.POINTING_HAND);
        Ui.pill(g, cancelBox.x(), cancelBox.y(), cancelBox.w(), cancelBox.h(), cancelHover ? Ui.HOVER : 0, 0);
        Ui.drawCentered(g, font, Ui.text("Cancel"), cancelBox.x() + cancelBox.w() / 2, cancelBox.y() + 5,
            cancelHover ? Ui.INK : Ui.MUTED);

        boolean saveHover = saveBox.contains(mx, my);
        if (saveHover) g.requestCursor(CursorTypes.POINTING_HAND);
        Ui.pill(g, saveBox.x(), saveBox.y(), saveBox.w(), saveBox.h(), saveHover ? Ui.PRIMARY_HOVER : Ui.PRIMARY_BG, 0);
        Ui.drawCentered(g, font, Ui.bold("Save"), saveBox.x() + saveBox.w() / 2, saveBox.y() + 5, Ui.PRIMARY_FG);
    }

    private void drawList(GuiGraphicsExtractor g, Font font, int mx, int my) {
        if (mx != lastHoverMx || my != lastHoverMy) {
            lastHoverMx = mx;
            lastHoverMy = my;
            if (rowAt(mx, my) >= 0) keyFocus = -1;
        }
        int hoverIdx = rowAt(mx, my);
        int activeIdx = hoverIdx >= 0 ? hoverIdx : keyFocus;
        int rowX = x + PAD;
        int rowW = w - PAD * 2 - (maxScroll > 0 ? 6 : 0);
        int scrollPx = (int) Math.round(scroll);
        String tooltip = null;

        g.enableScissor(x + 1, listTop, x + w - 1, listBottom);
        for (int i = 0; i < entries.size(); i++) {
            int ry = listTop + rowTops[i] - scrollPx;
            int rh = rowHeights[i];
            if (ry + rh <= listTop || ry >= listBottom) continue;
            var e = entries.get(i);
            boolean hot = i == activeIdx && isInteractive(i);
            if (e instanceof Item it) {
                if (hot) {
                    Ui.pill(g, rowX, ry, rowW, rh, Ui.HOVER, 0);
                    if (i == hoverIdx) g.requestCursor(CursorTypes.POINTING_HAND);
                }
                int fg = !it.enabled() ? Ui.DIM : (hot || it.checked()) ? Ui.INK : Ui.PROSE;
                int rightReserve = hasChecks ? 18 : 8;
                int avail = Math.max(8, rowW - 8 - rightReserve);
                String fitted = Ui.fit(font, it.label(), avail);
                Ui.draw(g, font, fitted, rowX + 6, ry + (rh - 8) / 2, fg);
                if (it.checked()) {
                    Ui.drawCheck(g, rowX + rowW - 11, ry + (rh - 4) / 2, Ui.INK);
                }
                if (i == hoverIdx && !fitted.equals(it.label())) tooltip = it.label();
            } else if (e instanceof Toggle t) {
                if (hot) {
                    Ui.pill(g, rowX, ry, rowW, rh, Ui.HOVER, 0);
                    if (i == hoverIdx) g.requestCursor(CursorTypes.POINTING_HAND);
                }
                boolean on = t.state().getAsBoolean();
                int pillW = 28;
                int pillX = rowX + rowW - pillW - 5;
                int pillY = ry + 3;
                Ui.drawBold(g, font, Ui.fitBold(font, t.label(), Math.max(20, pillX - (rowX + 10))),
                    rowX + 6, ry + 6, Ui.INK);
                if (on) {
                    Ui.pill(g, pillX, pillY, pillW, 14, Ui.PRIMARY_BG, 0);
                    Ui.drawCentered(g, font, Ui.bold("On"), pillX + pillW / 2, pillY + 3, Ui.PRIMARY_FG);
                } else {
                    Ui.pill(g, pillX, pillY, pillW, 14, Ui.INPUT_BG, Ui.BORDER_STRONG);
                    Ui.drawCentered(g, font, Ui.text("Off"), pillX + pillW / 2, pillY + 3, Ui.MUTED);
                }
                int dy = ry + 21;
                for (var line : toggleLines.get(i)) {
                    Ui.draw(g, font, line, rowX + 6, dy, Ui.MUTED);
                    dy += 11;
                }
            } else if (e instanceof Section s) {
                if (i > 0) g.fill(x + 6, ry + 3, x + w - 6, ry + 4, Ui.DIVIDER);
                Ui.drawBold(g, font, Ui.fitBold(font, s.label(), Math.max(20, rowW - 12)),
                    rowX + 6, ry + (i > 0 ? 8 : 5), Ui.MUTED);
            } else if (e instanceof Keybind kb) {
                boolean listening = i == listeningIdx;
                boolean modified = kb.modified().getAsBoolean();
                Rect kBox = keyRect(rowX, rowW, ry, rh);
                Rect rBox = resetRect(rowX, rowW, ry, rh);
                boolean inClip = my >= listTop && my < listBottom;
                boolean keyHover = inClip && kBox.contains(mx, my);
                boolean resetHover = inClip && modified && rBox.contains(mx, my);
                if (i == keyFocus && !listening) {
                    Ui.pill(g, rowX, ry, rowW, rh, Ui.HOVER, 0);
                }
                int labelAvail = Math.max(16, kBox.x() - (rowX + 6) - 6);
                String fittedLabel = Ui.fit(font, kb.label(), labelAvail);
                int labelColor = (listening || i == hoverIdx || i == keyFocus) ? Ui.INK : Ui.PROSE;
                Ui.draw(g, font, fittedLabel, rowX + 6, ry + (rh - 8) / 2, labelColor);
                if (i == hoverIdx && !keyHover && !resetHover && !fittedLabel.equals(kb.label())) {
                    tooltip = kb.label();
                }

                String rawKey = listening ? LISTENING_LABEL : kb.keyLabel().get();
                int keyTextMax = Math.max(12, kBox.w() - 8);
                String shownKey = listening ? Ui.fitBold(font, rawKey, keyTextMax) : Ui.fit(font, rawKey, keyTextMax);
                int kBg = listening ? Ui.STATUS_ATTENTION_BG : keyHover ? Ui.HOVER : Ui.INPUT_BG;
                int kBorder = listening ? Ui.STATUS_ATTENTION
                    : modified ? (keyHover ? Ui.STATUS_ATTENTION : Ui.STATUS_ATTENTION_BORDER)
                    : keyHover ? Ui.FOCUS_RING : Ui.BORDER_STRONG;
                int kFg = (listening || modified) ? Ui.STATUS_ATTENTION : keyHover ? Ui.INK : Ui.PROSE;
                Ui.pill(g, kBox.x(), kBox.y(), kBox.w(), kBox.h(), kBg, kBorder);
                Ui.drawCentered(g, font, listening ? Ui.bold(shownKey) : Ui.text(shownKey),
                    kBox.x() + kBox.w() / 2, kBox.y() + (kBox.h() - 8) / 2, kFg);
                if (keyHover) {
                    g.requestCursor(CursorTypes.POINTING_HAND);
                    if (!shownKey.equals(rawKey)) tooltip = rawKey;
                }

                int rBg = resetHover ? Ui.HOVER : 0;
                int rBorder = modified ? Ui.BORDER_STRONG : Ui.BORDER;
                int rFg = !modified ? Ui.DIM : resetHover ? Ui.INK : Ui.MUTED;
                Ui.pill(g, rBox.x(), rBox.y(), rBox.w(), rBox.h(), rBg, rBorder);
                Ui.drawCentered(g, font, Ui.text("Reset"),
                    rBox.x() + rBox.w() / 2, rBox.y() + (rBox.h() - 8) / 2, rFg);
                if (resetHover) g.requestCursor(CursorTypes.POINTING_HAND);
            }
        }
        g.disableScissor();

        if (maxScroll > 0) {
            boolean thumbHot = dragOffset >= 0 || (mx >= x + w - 9 && mx < x + w - 1 && my >= listTop && my < listBottom);
            Ui.fillRounded(g, x + w - 5, thumbTop(), 3, thumbHeight(),
                thumbHot ? Ui.SCROLL_THUMB_ACTIVE : Ui.SCROLL_THUMB);
        }

        String err = currentError();
        if (!err.isBlank()) {
            Ui.draw(g, font, Ui.fit(font, err, w - 16), x + 8, y + h - 14, Ui.STATUS_FAILED);
        }
        if (tooltip != null) {
            g.setTooltipForNextFrame(font, Ui.text(tooltip), mx, my);
        }
    }
}
