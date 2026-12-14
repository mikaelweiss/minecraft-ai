package dev.mcai;

import java.util.List;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.components.Button;
import net.minecraft.client.gui.components.Tooltip;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.network.chat.Component;

final class Picker extends Screen {
    record Option(String label, Runnable select) {}
    private final Screen parent;
    private final List<Option> options;
    private int x, y, w, h, page, rows;

    Picker(Screen parent, String title, List<Option> options) {
        super(Component.literal(title));
        this.parent = parent;
        this.options = options;
    }

    private void button(int left, int top, int width, String text, Runnable action) {
        String label = font.width(text) > width - 12 ? font.plainSubstrByWidth(text, width - 20) + "…" : text;
        var button = addRenderableWidget(Button.builder(Component.literal(label), b -> action.run())
            .bounds(left, top, width, 18).build());
        if (!label.equals(text)) button.setTooltip(Tooltip.create(Component.literal(text)));
    }

    @Override protected void init() {
        rows = Math.clamp((height - 68) / 20, 1, Math.max(1, Math.min(12, options.size())));
        int pages = Math.max(1, (options.size() + rows - 1) / rows);
        page = Math.min(page, pages - 1);
        w = Math.min(360, width - 16);
        h = 54 + rows * 20;
        x = (width - w) / 2;
        y = (height - h) / 2;
        for (int i = 0; i < rows && page * rows + i < options.size(); i++) {
            var option = options.get(page * rows + i);
            button(x + 8, y + 22 + i * 20, w - 16, option.label(), () -> {
                option.select().run();
                if (minecraft.gui.screen() == this) onClose();
            });
        }
        int bottom = y + h - 25;
        if (page > 0) button(x + 8, bottom, 72, "Previous", () -> { page--; rebuildWidgets(); });
        if (page + 1 < pages) button(x + w - 80, bottom, 72, "Next", () -> { page++; rebuildWidgets(); });
        button(x + (w - 80) / 2, bottom, 80, "Cancel", this::onClose);
    }

    @Override public void onClose() { minecraft.gui.setScreen(parent); }
    @Override public boolean isPauseScreen() { return false; }
    @Override public void extractBackground(GuiGraphicsExtractor g, int mx, int my, float delta) {}

    @Override public void extractRenderState(GuiGraphicsExtractor g, int mx, int my, float delta) {
        g.fill(x, y, x + w, y + h, 0xf2131922);
        g.fill(x, y, x + w, y + 2, 0xff72e5bc);
        g.text(font, title.getString(), x + 10, y + 8, 0xff91ffda);
        if (options.size() > rows) g.text(font, (page + 1) + " / " + ((options.size() + rows - 1) / rows),
            x + w - 46, y + 8, 0xffa6bbd2);
        super.extractRenderState(g, mx, my, delta);
    }
}
