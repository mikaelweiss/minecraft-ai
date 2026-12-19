package dev.mcai;

import com.mojang.blaze3d.platform.InputConstants;
import java.util.List;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.input.MouseButtonEvent;
import net.minecraft.network.chat.Component;

final class Picker extends McaiScreen {
    record Option(String label, Runnable select) {}
    private final Screen parent;
    private final List<Option> options;
    private int x, y, w, h, page, pages, rows;

    Picker(Screen parent, String title, List<Option> options) {
        super(Component.literal(title), false);
        this.parent = parent;
        this.options = options;
    }

    private void addOption(int left, int top, int width, Option option) {
        var b = btn(left, top, width, 20, option.label(), Ui.Kind.SIDEBAR, () -> {
            option.select().run();
            if (minecraft.gui.screen() == this) onClose();
        });
        b.leftAlign = true;
        if (Ui.width(font, option.label()) > width - 16) b.setTooltip(tip(option.label()));
    }

    @Override protected void init() {
        rows = Math.clamp((height - 84) / 22, 1, Math.max(1, Math.min(12, options.size())));
        pages = Math.max(1, (options.size() + rows - 1) / rows);
        page = Math.min(page, pages - 1);
        w = Math.min(340, Math.max(120, width - 16));
        h = 66 + rows * 22;
        x = (width - w) / 2;
        y = (height - h) / 2;
        for (int i = 0; i < rows && page * rows + i < options.size(); i++) {
            addOption(x + 8, y + 32 + i * 22, w - 16, options.get(page * rows + i));
        }
        int bottom = y + h - 25;
        if (page > 0) btn(x + 8, bottom, 66, 18, "Previous", Ui.Kind.OUTLINE, () -> { page--; rebuildWidgets(); });
        if (page + 1 < pages) btn(x + w - 74, bottom, 66, 18, "Next", Ui.Kind.OUTLINE, () -> { page++; rebuildWidgets(); });
        btn(x + (w - 72) / 2, bottom, 72, 18, "Cancel", Ui.Kind.GHOST, this::onClose);
    }

    @Override public boolean mouseClicked(MouseButtonEvent event, boolean doubleClick) {
        if (super.mouseClicked(event, doubleClick)) return true;
        if (event.button() == InputConstants.MOUSE_BUTTON_LEFT
                && (event.x() < x || event.x() >= x + w || event.y() < y || event.y() >= y + h)) {
            onClose();
            return true;
        }
        return false;
    }

    @Override public boolean mouseScrolled(double mx, double my, double dx, double dy) {
        if (pages <= 1) return false;
        int next = Math.clamp(page + (dy < 0 ? 1 : -1), 0, pages - 1);
        if (next != page) { page = next; rebuildWidgets(); }
        return true;
    }

    @Override public void onClose() { minecraft.gui.setScreen(parent); }
    @Override public boolean isPauseScreen() { return false; }

    @Override void draw(GuiGraphicsExtractor g, int mx, int my) {
        g.fill(0, 0, width, height, Ui.BACKDROP);
        Ui.panel(g, x, y, w, h, Ui.POPOVER, Ui.BORDER_STRONG);
        g.fill(x + 1, y + 26, x + w - 1, y + 27, Ui.DIVIDER);
        g.fill(x + 1, y + h - 32, x + w - 1, y + h - 31, Ui.DIVIDER);
        String count = pages > 1 ? (page + 1) + " / " + pages : "";
        int countW = count.isEmpty() ? 0 : Ui.width(font, count) + 10;
        Ui.drawBold(g, font, Ui.fitBold(font, title.getString(), w - 20 - countW), x + 10, y + 9, Ui.INK);
        if (!count.isEmpty()) Ui.draw(g, font, count, x + w - countW, y + 9, Ui.MUTED);
        drawWidgets(g, mx, my);
    }
}
