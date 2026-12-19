package dev.mcai;

import java.io.IOException;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.network.chat.Component;

final class SettingsScreen extends McaiScreen {
    private static final String BYPASS_DESC =
        "When on, AI tools can change placements and place blocks without asking. Applies to all chats and worlds in Survival and Creative.";

    private final ChatPanel parent;
    private final Chats book;
    private Ui.Btn bypassToggle;
    private int x, y, w, h;
    private String error = "";

    SettingsScreen(ChatPanel parent) {
        super(Component.literal("Settings"), false);
        this.parent = parent;
        book = parent.session.book;
    }

    private void syncToggle() {
        boolean on = book.settings.bypass;
        bypassToggle.label(on ? "On" : "Off");
        bypassToggle.kind = on ? Ui.Kind.PRIMARY : Ui.Kind.OUTLINE;
    }

    @Override protected void init() {
        w = Math.min(320, Math.max(180, width - 16));
        int descLines = font.split(Ui.text(BYPASS_DESC), w - 24).size();
        h = 98 + descLines * 12;
        x = (width - w) / 2;
        y = (height - h) / 2;
        bypassToggle = btn(x + w - 52, y + 36, 40, 18, "", Ui.Kind.OUTLINE, () -> {
            book.settings.bypass = !book.settings.bypass;
            try {
                book.saveSettings();
                error = "";
                syncToggle();
            } catch (IOException e) {
                book.settings.bypass = !book.settings.bypass;
                error = "Unable to save settings";
            }
        });
        syncToggle();
        btn(x + w - 72, y + h - 27, 60, 19, "Done", Ui.Kind.PRIMARY, this::onClose);
    }

    @Override public boolean isPauseScreen() { return false; }
    @Override public void onClose() { minecraft.gui.setScreen(parent); }

    @Override void draw(GuiGraphicsExtractor g, int mx, int my) {
        g.fill(0, 0, width, height, Ui.BACKDROP);
        Ui.panel(g, x, y, w, h, Ui.POPOVER, Ui.BORDER_STRONG);
        g.fill(x + 1, y + 26, x + w - 1, y + 27, Ui.DIVIDER);
        g.fill(x + 1, y + h - 34, x + w - 1, y + h - 33, Ui.DIVIDER);
        Ui.drawBold(g, font, "Settings", x + 12, y + 9, Ui.INK);
        Ui.drawBold(g, font, "Bypass permissions", x + 12, y + 41, Ui.INK);
        int top = y + 60;
        for (var line : font.split(Ui.text(BYPASS_DESC), w - 24)) {
            Ui.draw(g, font, line, x + 12, top, Ui.MUTED);
            top += 12;
        }
        if (!error.isBlank()) Ui.draw(g, font, Ui.fit(font, error, w - 88), x + 12, y + h - 22, Ui.STATUS_FAILED);
        drawWidgets(g, mx, my);
    }
}
