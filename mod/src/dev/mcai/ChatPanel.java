package dev.mcai;

import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.components.Button;
import net.minecraft.client.gui.components.EditBox;
import net.minecraft.client.gui.components.Tooltip;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.input.KeyEvent;
import net.minecraft.network.chat.Component;
import net.minecraft.util.FormattedCharSequence;

final class ChatPanel extends Screen {
    final Session session;
    private EditBox input;
    private Button newChat, history, folder, provider, model, effort, radius, send, copy, preview, hide;
    private Path workspace;
    private Agent.Provider shownTool;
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

    private void pick(String title, List<Picker.Option> options) {
        confirm = false;
        minecraft.gui.setScreen(new Picker(this, title, options));
    }

    private List<Models.Model> models() {
        return session.models.getOrDefault(session.tool, List.of());
    }

    private void selectModel() {
        var options = new ArrayList<Picker.Option>();
        options.add(new Picker.Option("CLI Default", () -> session.configure(Models.Choice.DEFAULT)));
        for (var m : models()) options.add(new Picker.Option(m.label(), () -> {
            var previous = session.book.settings.choice(session.tool);
            String level = m.efforts().contains(previous.effort()) ? previous.effort() : "";
            session.configure(new Models.Choice(m.id(), level));
        }));
        if (models().isEmpty()) {
            session.loadModels();
            return;
        }
        pick("Model", options);
    }

    private void selectEffort() {
        var choice = session.book.settings.choice(session.tool);
        var options = new ArrayList<Picker.Option>();
        options.add(new Picker.Option("CLI Default", () -> session.configure(new Models.Choice(choice.model(), ""))));
        for (var m : models()) if (m.id().equals(choice.model()))
            for (String level : m.efforts()) options.add(new Picker.Option(level,
                () -> session.configure(new Models.Choice(m.id(), level))));
        pick("Effort", options);
    }

    @Override protected void init() {
        w = Math.min(440, width - 16);
        h = Math.min(334, height - 14);
        x = (width - w) / 2;
        y = (height - h) / 2;
        count = -1;
        newChat = button(x + w - 200, y + 6, 68, "New Chat", session::newChat);
        history = button(x + w - 130, y + 6, 66, "History", () -> pick("Chat History",
            session.book.chats.stream().map(chat -> new Picker.Option(chat.label(), () -> session.open(chat))).toList()));
        folder = button(x + w - 62, y + 6, 54, "Folder", () -> com.mojang.blaze3d.Blaze3D.openPath(session.dir));
        int side = (w - 20) / 4;
        provider = button(x + 8, y + 39, side, "", () -> pick("Tool", session.providers.stream()
            .map(p -> new Picker.Option(p.label, () -> session.choose(p))).toList()));
        model = button(x + 10 + side, y + 39, w - 20 - side * 2, "", this::selectModel);
        effort = button(x + w - 8 - side, y + 39, side, "", this::selectEffort);
        int row = y + h - 54;
        int cell = (w - 22) / 4;
        radius = button(x + 8, row, cell, "", () -> pick("Radius", List.of(4, 8, 12, 16, 20, 24, 28, 31).stream()
            .map(r -> new Picker.Option(r + " blocks", () -> {
                session.book.settings.radius = r;
                session.saveSettings();
            })).toList()));
        copy = button(x + 10 + cell, row, cell, "Copy", () -> {
            if (confirm) session.capture(true, null, null);
            confirm = !confirm;
        });
        preview = button(x + 12 + cell * 2, row, cell, "Preview", () -> session.preview(false, null));
        hide = button(x + 14 + cell * 3, row, cell, "Hide", () -> session.preview(true, null));
        input = addRenderableWidget(new EditBox(font, x + 8, row + 24, w - 80, 20, Component.literal("Message")));
        input.setMaxLength(2000);
        input.setHint(Component.literal("Ask about your world…"));
        input.setValue(session.draft);
        input.setResponder(value -> session.draft = value);
        send = button(x + w - 68, row + 25, 60, "Send", this::submit);
        setInitialFocus(input);
        copy.setTooltip(Tooltip.create(Component.literal("Save a full single-player world copy for testing.")));
        provider.setTooltip(Tooltip.create(Component.literal("Start a new chat to switch tools after sending a message.")));
        radius.setTooltip(Tooltip.create(Component.literal("Blocks in each direction from your position when you send.")));
        effort.setTooltip(Tooltip.create(Component.literal("Select a model with adjustable effort.")));
        preview.setTooltip(Tooltip.create(Component.literal("Load out/build.litematic as a hologram.")));
        tick();
    }

    @Override public void tick() {
        boolean idle = session.ready && !session.busy;
        if (workspace != session.dir) {
            workspace = session.dir;
            input.setValue(session.draft);
            count = -1;
            confirm = false;
        }
        if (idle && input.getValue().isEmpty() && !session.draft.isEmpty()) input.setValue(session.draft);
        if (shownTool != session.tool) {
            shownTool = session.tool;
            session.loadModels();
        }
        input.active = session.ready && (!session.busy || session.talking());
        newChat.active = history.active = idle;
        folder.active = session.ready;
        provider.active = idle && session.history.isEmpty() && session.providers.size() > 1;
        provider.setMessage(Component.literal(session.tool == null ? "No CLI" : session.tool.label));
        var choice = session.book.settings.choice(session.tool);
        var selected = models().stream().filter(m -> m.id().equals(choice.model())).findFirst();
        boolean loading = session.models.containsKey(session.tool) && models().isEmpty();
        model.active = idle && !loading && session.tool != null && session.providers.contains(session.tool);
        model.setMessage(Component.literal(loading ? "Loading…" : selected.map(Models.Model::label)
            .orElse(choice.model().isEmpty() ? "CLI Default" : choice.model())));
        effort.active = model.active && selected.filter(m -> !m.efforts().isEmpty()).isPresent();
        effort.setMessage(Component.literal(choice.effort().isEmpty() ? "Default" : choice.effort()));
        radius.active = idle;
        radius.setMessage(Component.literal("Radius: " + session.book.settings.radius));
        copy.active = session.ready && !session.busy && minecraft.getSingleplayerServer() != null;
        copy.setMessage(Component.literal(confirm ? "Confirm" : "Copy"));
        preview.active = session.ready && !session.busy;
        hide.active = session.preview.visible();
        send.setMessage(Component.literal(session.talking() ? "Stop" : "Send"));
        send.active = session.talking() || session.ready && !session.busy && session.providers.contains(session.tool) && !input.getValue().isBlank();
    }

    private void submit() {
        if (session.talking()) { session.cancel(); return; }
        if (session.busy || !session.ready || !session.providers.contains(session.tool) || input.getValue().isBlank()) return;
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
        g.text(font, "Tool", provider.getX() + 2, y + 29, 0xffa6bbd2);
        g.text(font, "Model", model.getX() + 2, y + 29, 0xffa6bbd2);
        g.text(font, "Effort", effort.getX() + 2, y + 29, 0xffa6bbd2);
        g.fill(x + 7, y + 61, x + w - 7, y + h - 73, 0xc5081018);
        if (count != session.history.size()) {
            count = session.history.size();
            lines.clear();
            if (count == 0) {
                line("What would you like to build?", 0xff91ffda);
                line("Each message shares the blocks around you with your AI. Use Radius to change how far it can see.", 0xffe1e7f0);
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
        int visible = Math.max(1, (h - 144) / 11);
        scroll = Math.min(scroll, Math.max(0, lines.size() - visible));
        int first = Math.max(0, lines.size() - visible - scroll);
        for (int i = first; i < Math.min(first + visible, lines.size()); i++) {
            var line = lines.get(i);
            g.text(font, line.text(), x + 14, y + 67 + (i - first) * 11, line.color());
        }
        String status = confirm ? "Copy this entire save? This can pause the game." : session.status;
        g.text(font, font.plainSubstrByWidth(status, w - 20), x + 10, y + h - 68, 0xfff5d390);
        super.extractRenderState(g, mx, my, delta);
    }
}
