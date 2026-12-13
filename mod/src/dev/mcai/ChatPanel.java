package dev.mcai;

import java.util.ArrayList;
import java.util.List;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.components.Button;
import net.minecraft.client.gui.components.EditBox;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.input.KeyEvent;
import net.minecraft.network.chat.Component;
import net.minecraft.util.FormattedCharSequence;

final class ChatPanel extends Screen {
    final Session session;
    private EditBox input;
    private Button provider, send, copy, preview, hide;
    private int x, y, w, h, scroll;
    private boolean confirm;
    private record Line(FormattedCharSequence text, int color) {}
    private final List<Line> lines = new ArrayList<>();
    private int count = -1;

    ChatPanel(Session session) {
        super(Component.literal("Minecraft AI"));
        this.session = session;
    }

    private Button button(int left, int top, int width, String label, Runnable action) {
        return addRenderableWidget(Button.builder(Component.literal(label), b -> action.run())
            .bounds(left, top, width, 18).build());
    }

    @Override protected void init() {
        w = Math.min(440, width - 16);
        h = Math.min(334, height - 14);
        x = (width - w) / 2;
        y = (height - h) / 2;
        count = -1;
        button(x + w - 174, y + 6, 59, "Folder", () -> com.mojang.blaze3d.Blaze3D.openPath(session.dir));
        provider = button(x + w - 112, y + 6, 104, "", session::choose);
        int row = y + h - 54;
        int cell = (w - 26) / 6;
        button(x + 8, row, cell, "Set A", () -> session.a = Area.focus(minecraft));
        button(x + 10 + cell, row, cell, "Set B", () -> session.b = Area.focus(minecraft));
        button(x + 12 + cell * 2, row, cell, "Reset", () -> {
            session.clearSelection();
            confirm = false;
        });
        copy = button(x + 14 + cell * 3, row, cell, "Copy", () -> {
            if (confirm) session.capture(true, null, null);
            confirm = !confirm;
        });
        preview = button(x + 16 + cell * 4, row, cell, "Preview", () -> session.preview(false, null));
        hide = button(x + 18 + cell * 5, row, cell, "Hide", () -> session.preview(true, null));
        input = addRenderableWidget(new EditBox(font, x + 8, row + 24, w - 80, 20, Component.literal("Message")));
        input.setMaxLength(2000);
        input.setHint(Component.literal("Ask about your world…"));
        input.setValue(session.draft);
        input.setResponder(value -> session.draft = value);
        send = button(x + w - 68, row + 25, 60, "Send", this::submit);
        setInitialFocus(input);
        copy.setTooltip(net.minecraft.client.gui.components.Tooltip.create(Component.literal("Save a full single-player world copy for testing.")));
        provider.setTooltip(net.minecraft.client.gui.components.Tooltip.create(Component.literal("Switch between installed AI tools.")));
        preview.setTooltip(net.minecraft.client.gui.components.Tooltip.create(Component.literal("Load out/build.litematic as a hologram.")));
        tick();
    }

    @Override public void tick() {
        provider.active = session.ready && !session.busy && session.providers.size() > 1;
        provider.setMessage(Component.literal(session.providers.isEmpty() ? "No CLI" : session.providers.get(session.provider).label));
        copy.active = session.ready && !session.busy && minecraft.getSingleplayerServer() != null;
        copy.setMessage(Component.literal(confirm ? "Confirm" : "Copy"));
        preview.active = session.ready && !session.busy;
        hide.active = session.preview.visible();
        send.setMessage(Component.literal(session.talking() ? "Stop" : "Send"));
        send.active = session.talking() || session.ready && !session.busy && !session.providers.isEmpty() && !input.getValue().isBlank();
    }

    private void submit() {
        if (session.talking()) { session.cancel(); return; }
        if (session.busy || !session.ready || session.providers.isEmpty() || input.getValue().isBlank()) return;
        session.send(input.getValue().strip());
        if (session.busy) input.setValue("");
        confirm = false;
        scroll = 0;
        setFocused(input);
    }

    @Override public boolean keyPressed(KeyEvent event) {
        if (event.isConfirmation() && input.isFocused()) {
            if (!session.busy) submit();
            return true;
        }
        return super.keyPressed(event);
    }

    @Override public boolean mouseScrolled(double x, double y, double dx, double dy) {
        scroll = Math.max(0, scroll + (int)Math.signum(dy) * 3);
        return true;
    }

    @Override public boolean isPauseScreen() { return false; }
    @Override public void extractBackground(GuiGraphicsExtractor g, int mx, int my, float delta) {}

    private void line(String text, int color) {
        for (var part : font.split(Component.literal(text), w - 34)) lines.add(new Line(part, color));
    }

    @Override public void extractRenderState(GuiGraphicsExtractor g, int mx, int my, float delta) {
        g.fill(x, y, x + w, y + h, 0xf2131922);
        g.fill(x, y, x + w, y + 2, 0xff72e5bc);
        g.text(font, "Minecraft AI", x + 11, y + 11, 0xff91ffda);
        String bounds = session.a == null && session.b == null ? "Looking at " + Area.focus(minecraft).toShortString()
            : "A  " + (session.a == null ? "unset" : session.a.toShortString()) + "     B  " + (session.b == null ? "unset" : session.b.toShortString());
        g.text(font, bounds, x + 10, y + 30, 0xffa6bbd2);
        g.fill(x + 7, y + 43, x + w - 7, y + h - 73, 0xc5081018);
        if (count != session.history.size()) {
            count = session.history.size();
            lines.clear();
            if (count == 0) {
                line("What would you like to build?", 0xff91ffda);
                line("Look at a block, or set A and B at opposite corners. Send shares this area with your selected AI.", 0xffe1e7f0);
                line("Copy saves a world snapshot for testing. Preview shows a hologram without changing blocks.", 0xffb1c6de);
                line("Esc returns to play while the AI works.", 0xffb1c6de);
            }
            for (var msg : session.history) {
                line(msg.author(), msg.author().equals("You") ? 0xff95bcff : msg.author().equals("Error") ? 0xffff9898 : 0xff91ffda);
                line(msg.text(), 0xfff2f5fb);
                lines.add(new Line(FormattedCharSequence.EMPTY, 0));
            }
            scroll = 0;
        }
        int visible = Math.max(1, (h - 126) / 11);
        scroll = Math.min(scroll, Math.max(0, lines.size() - visible));
        int first = Math.max(0, lines.size() - visible - scroll);
        for (int i = first; i < Math.min(first + visible, lines.size()); i++) {
            var line = lines.get(i);
            g.text(font, line.text(), x + 14, y + 49 + (i - first) * 11, line.color());
        }
        String status = confirm ? "Copy this entire save? This can pause the game." : session.status;
        g.text(font, font.plainSubstrByWidth(status, w - 20), x + 10, y + h - 68, 0xfff5d390);
        super.extractRenderState(g, mx, my, delta);
    }
}
