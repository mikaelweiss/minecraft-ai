package dev.mcai;

import com.mojang.blaze3d.platform.InputConstants;
import net.minecraft.client.input.MouseButtonEvent;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.components.Button;
import net.minecraft.client.gui.components.MultiLineEditBox;
import net.minecraft.client.gui.components.Tooltip;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.input.KeyEvent;
import net.minecraft.network.chat.Component;
import net.minecraft.util.FormattedCharSequence;

final class ChatPanel extends Screen {
    Session session;
    private MultiLineEditBox input;
    private Button archive, folder, provider, model, effort, build, send, copy, preview, guide;
    private Path workspace;
    private Agent.Provider shownTool;
    private int x, y, w, h, extra;
    double scroll;
    private double sidebarDelta, dragOffset = -1;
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

    private int left, sidebar, firstChat, revision;
    private boolean archived;
    private final List<Button> chatButtons = new ArrayList<>();
    private final List<Chats.Chat> chatRows = new ArrayList<>();

    private void select(Session next) {
        session = next;
        confirm = archived = false;
        scroll = firstChat = 0;
        rebuildWidgets();
    }

    private List<Chats.Chat> filtered() {
        return session.book.chats.stream().filter(c -> c.archived() == archived).toList();
    }

    private void sidebar() {
        var book = session.book;
        revision = book.revision;
        button(left + 6, y + 6, sidebar - 12, "New Chat", () -> {
            book.create();
            select(book.active);
        });
        button(left + 6, y + h - 25, sidebar - 12, archived ? "Back to Chats" : "Archived", () -> {
            archived = !archived;
            firstChat = 0;
            rebuildWidgets();
        });
        var chats = filtered();
        int rows = (h - 61) / 22;
        firstChat = Math.clamp(firstChat, 0, Math.max(0, chats.size() - rows));
        chatRows.clear();
        chatButtons.clear();
        for (int i = firstChat; i < Math.min(chats.size(), firstChat + rows); i++) {
            var chat = chats.get(i);
            chatRows.add(chat);
            int top = y + 34 + (i-firstChat)*22;
            var b = button(left + 6, top, sidebar - 12, "", () -> {
                if (archived) book.archive(chat);
                else book.select(chat);
                select(book.active);
            });
            b.setTooltip(Tooltip.create(Component.literal((archived ? "Restore " : "") + chat.title())));
            chatButtons.add(b);
        }
    }

    private void refreshRows() {
        for (int i = 0; i < chatButtons.size(); i++) {
            var row = chatRows.get(i);
            var s = session.book.sessions.get(row.id());
            String prefix = s == null ? "" : s.busy ? "… " : s.unread ? "• " : "";
            var b = chatButtons.get(i);
            var label = prefix + row.title();
            b.setMessage(Component.literal(font.width(label) <= b.getWidth()-8 ? label :
                font.plainSubstrByWidth(label, b.getWidth()-14) + "…"));
            b.active = archived || s != session;
        }
    }

    @Override protected void init() {
        int total = Math.min(608, width - 8);
        sidebar = Math.clamp(total / 4, 86, 154);
        w = total - sidebar;
        h = Math.min(358, height - 12);
        left = (width - total) / 2;
        x = left + sidebar;
        y = (height - h) / 2;
        count = -1;
        sidebar();
        archive = button(x + w - 125, y + 6, 61, "Archive", () -> {
            session.book.archive(session.chat);
            select(session.book.active);
        });
        folder = button(x + w - 62, y + 6, 54, "Folder", () -> com.mojang.blaze3d.Blaze3D.openPath(session.dir));
        int side = Math.max(59,(w - 20) / 4);
        provider = button(x + 8, y + 39, side, "", () -> pick("Tool", session.providers.stream()
            .map(p -> new Picker.Option(p.label, () -> session.choose(p))).toList()));
        model = button(x + 10 + side, y + 39, w - 20 - side * 2, "", this::selectModel);
        effort = button(x + w - 8 - side, y + 39, side, "", this::selectEffort);
        extra = h >= 290 ? 26 : 10;
        int row = y + h - 54 - extra;
        int cell = (w - 22) / 4;
        copy = button(x + 8, row, cell, "Copy", () -> {
            if (confirm) session.command(new Session.Request("snapshot"));
            confirm = !confirm;
        });
        preview = button(x + 10 + cell, row, cell, cell < 66 ? "Files" : "Schematics", () -> {
            var options = new ArrayList<Picker.Option>();
            for (var plan : session.placements.plans.values()) {
                boolean visible = session.placements.shown.containsKey(plan.id());
                String label = (visible ? "Hide " : "Show ") + plan.name() + " · " + plan.dimension() + " · " + plan.id().toString().substring(0,6);
                options.add(new Picker.Option(label, () -> session.command(new Session.Request(visible ? "hide" : "show", null, 0, List.of(plan.id().toString())))));
            }
            options.add(new Picker.Option("Load from folder", () -> session.command(new Session.Request("preview"))));
            pick("Schematics", options);
        });
        guide = button(x + 12 + cell * 2, row, cell, "Guide", () -> {
            var options = new ArrayList<Picker.Option>();
            for (var name : session.marks()) options.add(new Picker.Option(name, () -> session.command(new Session.Request("guide",null,0,List.of(name)))));
            options.add(new Picker.Option("Stop guiding", () -> session.command(new Session.Request("guide"))));
            pick("Guide", options);
        });
        build = button(x + 14 + cell * 3, row, cell, "Preview", () -> {
            var options = new ArrayList<Picker.Option>();
            options.add(new Picker.Option("Preview only", () -> session.allowBuild = false));
            options.add(new Picker.Option("Allow real blocks for the next request", () -> session.allowBuild = true));
            if (session.creative.canUndo(Area.dimension(minecraft)))
                options.add(new Picker.Option("Undo", () -> session.command(new Session.Request("undo"))));
            pick("Creative", options);
        });
        input = addRenderableWidget(MultiLineEditBox.builder().setX(x+8).setY(row+24)
            .setPlaceholder(Component.literal("Ask about your world…")).setShowDecorations(false)
            .build(font, w-80, 20+extra, Component.literal("Message")));
        input.setValue(session.draft);
        input.setValueListener(value -> session.draft = value);
        send = button(x + w - 68, row + 25 + extra/2, 60, "Send", this::submit);
        send.setTooltip(Tooltip.create(Component.literal("Enter sends. Shift+Enter starts a new line.")));
        setInitialFocus(input);
        copy.setTooltip(Tooltip.create(Component.literal("Save a full single-player world copy for testing.")));
        provider.setTooltip(Tooltip.create(Component.literal("Start a new chat to switch tools after sending a message.")));
        build.setTooltip(Tooltip.create(Component.literal("Switch to Build for one request in private Creative. Build places real blocks in empty space.")));
        effort.setTooltip(Tooltip.create(Component.literal("Select a model with adjustable effort.")));
        preview.setTooltip(Tooltip.create(Component.literal("Show or hide schematics for this chat.")));
        tick();
    }

    @Override public void tick() {
        if (revision != session.book.revision) { rebuildWidgets(); return; }
        refreshRows();
        if (minecraft.player == null || minecraft.level == null) return;
        boolean idle = session.ready && !session.busy && !session.capturing && !session.creative.editing;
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
        input.active = true;
        archive.active = idle;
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
        guide.active = !session.marks().isEmpty();
        build.active = idle && minecraft.player.isCreative() && minecraft.getSingleplayerServer() != null;
        build.setMessage(Component.literal(session.allowBuild ? "Build" : build.active ? "Creative" : "Preview"));
        copy.active = idle && minecraft.getSingleplayerServer() != null;
        copy.setMessage(Component.literal(confirm ? "Confirm" : "Copy"));
        preview.active = session.ready;
        send.setMessage(Component.literal(session.talking() ? "Stop" : "Send"));
        send.active = session.talking() || idle && session.providers.contains(session.tool) && !input.getValue().isBlank();
    }

    private void submit() {
        if (session.talking()) { session.cancel(); return; }
        if (session.busy || session.creative.editing || !session.ready || !session.providers.contains(session.tool) || input.getValue().isBlank()) return;
        session.send(input.getValue().strip());
        if (session.busy) input.setValue("");
        confirm = false;
        scroll = 0;
        setFocused(input);
    }

    private int viewHeight() { return h - 145 - extra; }
    private int maxScroll() { return Math.max(0, lines.size() * 11 - viewHeight()); }
    private int thumbHeight() {
        return Math.max(14, viewHeight() * viewHeight() / Math.max(1, lines.size()*11));
    }
    private int thumbTop() {
        return y + 67 + (int)Math.round((1 - scroll / maxScroll()) * (viewHeight() - thumbHeight()));
    }

    private void scrollBy(double pixels) {
        scroll = Math.clamp(scroll + pixels, 0, maxScroll());
    }

    @Override public boolean keyPressed(KeyEvent event) {
        if (event.isConfirmation() && input.isFocused() && !event.hasShiftDown()) {
            if (!session.busy) submit();
            return true;
        }
        if (event.key() == InputConstants.KEY_PAGEUP || event.key() == InputConstants.KEY_PAGEDOWN) {
            scrollBy((event.key() == InputConstants.KEY_PAGEUP ? 1 : -1) * (viewHeight() - 11));
            return true;
        }
        return super.keyPressed(event);
    }

    @Override public boolean mouseScrolled(double mx, double my, double dx, double dy) {
        double pixels = Math.clamp(dy * 5.0, -22.0, 22.0);
        if (input.isMouseOver(mx, my)) {
            input.setScrollAmount(input.scrollAmount() - pixels);
            return true;
        }
        if (mx >= left && mx < x) {
            sidebarDelta -= pixels;
            int rows = (int)(sidebarDelta/22);
            if (rows != 0) {
                sidebarDelta -= rows*22;
                firstChat += rows;
                rebuildWidgets();
            }
            return true;
        }
        if (mx >= x && mx < x + w && my >= y && my < y + h) {
            scrollBy(pixels);
            return true;
        }
        return false;
    }

    @Override public boolean mouseClicked(MouseButtonEvent event, boolean doubleClick) {
        if (event.button() == 0 && maxScroll() > 0 && event.x() >= x+w-18 && event.x() < x+w-6
                && event.y() >= y+67 && event.y() < y+67+viewHeight()) {
            dragOffset = event.y() - thumbTop();
            if (dragOffset < 0 || dragOffset > thumbHeight()) dragOffset = thumbHeight()/2.0;
            dragThumb(event.y());
            return true;
        }
        return super.mouseClicked(event, doubleClick);
    }

    private void dragThumb(double my) {
        double fraction = (my - dragOffset - y - 67) / Math.max(1, viewHeight() - thumbHeight());
        scroll = (1 - Math.clamp(fraction,0,1)) * maxScroll();
    }

    @Override public boolean mouseDragged(MouseButtonEvent event, double dx, double dy) {
        if (dragOffset < 0) return super.mouseDragged(event, dx, dy);
        dragThumb(event.y());
        return true;
    }

    @Override public boolean mouseReleased(MouseButtonEvent event) {
        if (dragOffset < 0) return super.mouseReleased(event);
        dragOffset = -1;
        return true;
    }

    @Override public boolean isPauseScreen() { return false; }
    @Override public void extractBackground(GuiGraphicsExtractor g, int mx, int my, float delta) {}

    private void line(String text, int color) {
        for (var part : font.split(Component.literal(text), w - 34)) lines.add(new Line(part, color));
    }

    @Override public void extractRenderState(GuiGraphicsExtractor g, int mx, int my, float delta) {
        g.fill(left, y, x, y + h, 0xf509101a);
        g.fill(left, y, x, y + 2, 0xff72e5bc);
        g.text(font, archived ? "Restore" : "Chats", left + 8, y + 25, 0xff91ffda);
        for (int i = 0; i < chatButtons.size(); i++) if (!chatButtons.get(i).active)
            g.fill(left+2, y+34+i*22, left+5, y+52+i*22, 0xff72e5bc);
        g.fill(x, y, x + w, y + h, 0xf2131922);
        g.fill(x, y, x + w, y + 2, 0xff72e5bc);
        g.text(font, "Minecraft AI", x + 11, y + 11, 0xff91ffda);
        g.text(font, "Tool", provider.getX() + 2, y + 29, 0xffa6bbd2);
        g.text(font, "Model", model.getX() + 2, y + 29, 0xffa6bbd2);
        g.text(font, "Effort", effort.getX() + 2, y + 29, 0xffa6bbd2);
        g.fill(x + 7, y + 61, x + w - 7, y + h - 73 - extra, 0xc5081018);
        if (count != session.history.size()) {
            int oldMax = maxScroll();
            boolean preserve = count >= 0 && scroll > 0;
            count = session.history.size();
            lines.clear();
            if (count == 0) {
                line("What would you like to build?", 0xff91ffda);
                line("Ask about nearby blocks, request a schematic or save coordinates for a guided build.", 0xffe1e7f0);
                line("Builds appear as holograms. Use Copy for a full single-player snapshot.", 0xffb1c6de);
                line("Esc returns to play while the AI works.", 0xffb1c6de);
            }
            for (var msg : session.history) {
                line(msg.author(), msg.author().equals("You") ? 0xff95bcff : msg.author().equals("Error") ? 0xffff9898 : 0xff91ffda);
                line(msg.text(), 0xfff2f5fb);
                lines.add(new Line(FormattedCharSequence.EMPTY, 0));
            }
            if (preserve) scroll += maxScroll() - oldMax;
        }
        scrollBy(0);
        int offset = maxScroll() - (int)Math.round(scroll);
        int first = offset / 11;
        int top = y + 67;
        g.enableScissor(x+8, top, x+w-16, top+viewHeight());
        for (int i = first; i < lines.size() && i*11-offset < viewHeight(); i++) {
            var line = lines.get(i);
            g.text(font, line.text(), x + 14, top + i*11 - offset, line.color());
        }
        g.disableScissor();
        if (maxScroll() > 0) {
            g.fill(x+w-14, top, x+w-10, top+viewHeight(), 0xff203044);
            g.fill(x+w-14, thumbTop(), x+w-10, thumbTop()+thumbHeight(), 0xff90a9bf);
        }
        String status = confirm ? "Copy this entire save? This can pause the game." : session.status;
        g.text(font, font.plainSubstrByWidth(status, w - 20), x + 10, y + h - 68 - extra, 0xfff5d390);
        super.extractRenderState(g, mx, my, delta);
    }
}
