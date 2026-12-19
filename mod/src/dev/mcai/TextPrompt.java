package dev.mcai;

import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.components.EditBox;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.input.KeyEvent;
import net.minecraft.network.chat.Component;

final class TextPrompt extends McaiScreen {
    interface Save { void accept(String value) throws Exception; }
    private final Screen parent;
    private final String initial;
    private final Save save;
    private EditBox field;
    private int x, y, w, h;
    private String error = "";

    TextPrompt(Screen parent, String title, String initial, Save save) {
        super(Component.literal(title), false);
        this.parent = parent;
        this.initial = initial;
        this.save = save;
    }

    @Override protected void init() {
        w = Math.min(300, Math.max(180, width - 16));
        h = 104;
        x = (width - w) / 2;
        y = (height - h) / 2;
        field = addRenderableWidget(new EditBox(uiFont(), x + 15, y + 40, w - 30, 14, title));
        field.setBordered(false);
        field.setTextShadow(false);
        field.setTextColor(Ui.INK);
        field.setTextColorUneditable(Ui.MUTED);
        field.setMaxLength(96);
        field.setValue(initial);
        setInitialFocus(field);
        btn(x + w - 134, y + h - 27, 60, 19, "Cancel", Ui.Kind.GHOST, this::onClose);
        btn(x + w - 70, y + h - 27, 60, 19, "Save", Ui.Kind.PRIMARY, this::submit);
    }

    private void submit() {
        try {
            if (field.getValue().isBlank()) throw new IllegalArgumentException("Enter a value");
            save.accept(field.getValue().strip());
            onClose();
        } catch (Exception ex) { error = java.util.Objects.toString(ex.getMessage(), "Unable to save"); }
    }

    @Override public boolean keyPressed(KeyEvent key) {
        if (key.isConfirmation() && field.isFocused()) { submit(); return true; }
        return super.keyPressed(key);
    }

    @Override public void onClose() { minecraft.gui.setScreen(parent); }
    @Override public boolean isPauseScreen() { return false; }

    @Override void draw(GuiGraphicsExtractor g, int mx, int my) {
        g.fill(0, 0, width, height, Ui.BACKDROP);
        Ui.panel(g, x, y, w, h, Ui.POPOVER, Ui.BORDER_STRONG);
        g.fill(x + 1, y + 26, x + w - 1, y + 27, Ui.DIVIDER);
        g.fill(x + 1, y + h - 34, x + w - 1, y + h - 33, Ui.DIVIDER);
        Ui.drawBold(g, font, Ui.fitBold(font, title.getString(), w - 20), x + 10, y + 9, Ui.INK);
        int fieldBorder = field.isFocused() ? Ui.FOCUS_RING : Ui.BORDER_STRONG;
        Ui.panel(g, x + 10, y + 34, w - 20, 22, Ui.INPUT_BG, fieldBorder);
        if (!error.isBlank()) Ui.draw(g, font, Ui.fit(font, error, w - 20), x + 10, y + 60, Ui.STATUS_FAILED);
        drawWidgets(g, mx, my);
    }
}
