package dev.mcai;

import com.mojang.blaze3d.platform.InputConstants;
import com.mojang.blaze3d.platform.cursor.CursorTypes;
import java.io.IOException;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.components.EditBox;
import net.minecraft.client.gui.components.MultiLineEditBox;
import net.minecraft.client.input.CharacterEvent;
import net.minecraft.client.input.KeyEvent;
import net.minecraft.client.input.MouseButtonEvent;
import net.minecraft.network.chat.Component;
import net.minecraft.util.FormattedCharSequence;

final class ChatPanel extends McaiScreen {
    private static final int HEADER_H = 26;
    private static final int ROW_H = 19;
    private static final int ROW_STEP = 21;
    private static final int ACTION_ROW_GAP = 4;
    private static final int ACTION_ROW_H = 22;
    private static final int TOOL_ROW_H = 15;
    private static final int TOOL_GROUP_GAP = 1;
    private static final int TOOL_EXPANDED_GAP = 4;
    private static final int SEGMENT_GAP = 6;
    private static final int DETAIL_LINE_H = 11;
    private static final int DETAIL_MAX_LINES = 140;
    private static final long CHORD_WINDOW_MS = 1000L;
    private static final long CHAR_GUARD_MS = 200L;
    private static final String BYPASS_DESC =
        "When on, AI tools can place blocks, copy worlds, and run commands without asking. Applies to all chats and worlds in Survival and Creative.";

    Session session;
    private MultiLineEditBox input;
    private EditBox renameField;
    private Ui.Btn sidebarToggle, rename, archive, more, provider, model, effort, send, stop, retry, undo, gear, schematics;
    private Permission card;
    private Session.ToolApproval toolCard;
    private Asked.Question question;
    private List<FormattedCharSequence> questionLines = List.of();
    private final Set<String> chosen = new LinkedHashSet<>();
    private Agent.Provider shownTool;
    private boolean sidebarOpen = true, userToggledSidebar;
    private boolean focusInput;
    private boolean archived, todosCollapsed, hasStreamingTurn, renaming;
    private boolean chordArmed, swallowOpenChar, swallowNextChar;
    private long chordDeadline, swallowOpenCharUntil, swallowNextCharUntil;
    private String renameDraft = "", settingsError = "", lastSchematicsTip = "", lastSendTip = "";
    private int left, total, sidebar, x, y, h, cx, cy, cw, ch, laneX, laneW, composerY, composerH, cardY, viewTop, baseViewBottom;
    private int titleHitLeft, titleHitRight, renameBoxLeft, renameBoxWidth;
    private int firstChat, revision, expandVersion, builtCount = -1, builtStreamVersion = -1, builtActionVersion = -1, builtExpandVersion = -1, builtWidth = -1, historyContentHeight, contentHeight;
    private Session builtSession;
    double scroll;
    private double sidebarDelta, dragOffset = -1;
    private final List<Ui.Btn> chatButtons = new ArrayList<>();
    private final List<Chats.Chat> chatRows = new ArrayList<>();

    private record DetailLine(FormattedCharSequence text, int x, int y, int color) {}
    private record DetailLayout(List<DetailLine> lines, int height, int dividerY) {}
    private sealed interface Segment permits TextSeg, ToolSeg {
        int y();
        int height();
    }
    private record TextSeg(int y, int height, Markdown.Layout layout) implements Segment {}
    private record ToolSeg(int y, int height, String key, Agent.Item item,
                           String prefix, int prefixW, String monoText, String plainText,
                           boolean expanded, DetailLayout detail) implements Segment {}
    private record BuiltSegments(List<Segment> segments, int endY) {}

    private record Turn(int y, int height, boolean user, boolean error, boolean streaming,
                        String author, boolean showAuthor,
                        Markdown.Layout layout, List<Segment> segments, int errorBoxY,
                        String actionSummary, boolean hasUndoable, boolean allUndone,
                        Ui.Btn undoBtn) {}
    private final List<Turn> turns = new ArrayList<>();

    ChatPanel(Session session) {
        this(session, false);
    }

    ChatPanel(Session session, boolean openedByKey) {
        super(Component.literal("Minecraft AI"), false);
        this.session = session;
        session.unread = false;
        if (openedByKey) {
            long now = System.currentTimeMillis();
            chordArmed = true;
            chordDeadline = now + CHORD_WINDOW_MS;
            swallowOpenChar = true;
            swallowOpenCharUntil = now + CHAR_GUARD_MS;
        }
    }

    private List<Models.Model> models() {
        return session.models.getOrDefault(session.tool, List.of());
    }

    private void selectProvider() {
        var items = session.providers.stream()
            .map(p -> Popover.item(p.label, p == session.tool, () -> session.choose(p)))
            .toList();
        openPopover(Popover.menu(Popover.Rect.of(provider), items));
    }

    private void selectModel() {
        if (models().isEmpty()) {
            session.loadModels();
            return;
        }
        var choice = session.book.settings.choice(session.tool);
        var items = new ArrayList<Popover.Entry>();
        items.add(Popover.item("CLI Default", choice.model().isEmpty(), () -> session.configure(Models.Choice.DEFAULT)));
        for (var m : models()) items.add(Popover.item(m.label(), m.id().equals(choice.model()), () -> {
            var previous = session.book.settings.choice(session.tool);
            String level = m.efforts().contains(previous.effort()) ? previous.effort() : "";
            session.configure(new Models.Choice(m.id(), level));
        }));
        openPopover(Popover.menu(Popover.Rect.of(model), items));
    }

    private void selectEffort() {
        var choice = session.book.settings.choice(session.tool);
        var items = new ArrayList<Popover.Entry>();
        items.add(Popover.item("CLI Default", choice.effort().isEmpty(), () -> session.configure(new Models.Choice(choice.model(), ""))));
        for (var m : models()) if (m.id().equals(choice.model()))
            for (String level : m.efforts()) items.add(Popover.item(level, level.equals(choice.effort()),
                () -> session.configure(new Models.Choice(m.id(), level))));
        openPopover(Popover.menu(Popover.Rect.of(effort), items));
    }

    private void openSettings() {
        chordArmed = false;
        settingsError = "";
        var book = session.book;
        var entries = new ArrayList<Popover.Entry>();
        entries.add(Popover.toggle("Bypass permissions", BYPASS_DESC, () -> book.settings.bypass, () -> {
            book.settings.bypass = !book.settings.bypass;
            try {
                book.saveSettings();
                settingsError = "";
            } catch (IOException e) {
                book.settings.bypass = !book.settings.bypass;
                settingsError = "Unable to save settings";
            }
        }));
        entries.add(Popover.section("Keyboard shortcuts"));
        entries.add(Popover.keybind("Open chat", Shortcuts::openChatButtonLabel, Shortcuts::isOpenChatModified,
            event -> {
                if (!Shortcuts.setOpenChat(minecraft, event)) return false;
                settingsError = "";
                return true;
            },
            () -> {
                Shortcuts.resetOpenChat(minecraft);
                settingsError = "";
            }));
        entries.add(Popover.keybind("Show as built", Shortcuts::finishedPreviewButtonLabel, Shortcuts::isFinishedPreviewModified,
            event -> {
                if (!Shortcuts.setFinishedPreview(minecraft, event)) return false;
                settingsError = "";
                return true;
            },
            () -> {
                Shortcuts.resetFinishedPreview(minecraft);
                settingsError = "";
            }));
        for (var action : Shortcuts.Action.values()) {
            entries.add(Popover.keybind(action.label,
                () -> Shortcuts.get(book.settings, action).buttonLabel(),
                () -> Shortcuts.isModified(book.settings, action),
                event -> {
                    var binding = Shortcuts.fromEvent(event);
                    if (binding == null) return false;
                    var previous = Shortcuts.get(book.settings, action);
                    Shortcuts.set(book.settings, action, binding);
                    try {
                        book.saveSettings();
                        settingsError = "";
                    } catch (IOException e) {
                        Shortcuts.set(book.settings, action, previous);
                        settingsError = "Unable to save settings";
                    }
                    return true;
                },
                () -> {
                    var previous = Shortcuts.get(book.settings, action);
                    Shortcuts.reset(book.settings, action);
                    try {
                        book.saveSettings();
                        settingsError = "";
                    } catch (IOException e) {
                        Shortcuts.set(book.settings, action, previous);
                        settingsError = "Unable to save settings";
                    }
                }));
        }
        openPopover(Popover.menu(Popover.Rect.of(gear), "Settings", entries).error(() -> settingsError));
    }

    private boolean canArchive() {
        return card == null && toolCard == null && session.ready && !session.busy && !session.capturing && !session.creative.editing;
    }

    private boolean canArchive(Chats.Chat chat) {
        var s = session.book.sessions.get(chat.id());
        if (s == null) return true;
        if (s == session) return canArchive();
        return s.pending == null && s.pendingTool == null && s.ready && !s.busy && !s.capturing && !s.creative.editing;
    }

    private void startRename() {
        closePopover();
        renaming = true;
        renameDraft = session.chat.title();
        layoutHeader();
        renameField.setValue(renameDraft);
        renameField.moveCursorToEnd(false);
        renameField.setHighlightPos(0);
        show(renameField, true);
        renameField.active = true;
        setFocused(renameField);
    }

    private void finishRename(boolean commit) {
        if (!renaming) return;
        renaming = false;
        show(renameField, false);
        renameField.active = false;
        if (getFocused() == renameField) setFocused(session.chat.archived() ? null : input);
        if (commit) {
            String next = renameField.getValue().strip();
            if (!next.isEmpty() && !next.equals(session.chat.title())) {
                try {
                    session.book.rename(session, next, true);
                } catch (IOException ex) {
                    session.status = "Cannot rename chat: " + ex.getMessage();
                }
            }
        }
    }

    private boolean inRenameBox(double mx, double my) {
        return mx >= renameBoxLeft && mx < renameBoxLeft + renameBoxWidth && my >= cy + 4 && my < cy + 22;
    }

    private void toggleArchive() {
        session.book.archive(session.chat);
        select(session.book.active);
    }

    private boolean wideHeader() {
        return cw >= 210;
    }

    private boolean hasExtraActions() {
        return !session.chat.archived() && !session.marks().isEmpty();
    }

    private void openActions() {
        var items = new ArrayList<Popover.Entry>();
        if (!wideHeader()) {
            items.add(Popover.item("Rename chat", this::startRename));
            if (canArchive()) items.add(Popover.item(session.chat.archived() ? "Unarchive chat" : "Archive chat", this::toggleArchive));
        }
        if (hasExtraActions()) {
            items.add(Popover.item("Waypoints…", this::openWaypoints));
        }
        if (!items.isEmpty()) openPopover(Popover.menu(Popover.Rect.of(more), items).alignRight());
    }

    private void openWaypoints() {
        var items = new ArrayList<Popover.Entry>();
        String active = session.activeMark();
        for (var name : session.marks())
            items.add(Popover.item(GuideCard.label(name), name.equals(active),
                () -> session.command(new Session.Request("guide", null, 0, List.of(name)))));
        items.add(Popover.item("Stop navigating", () -> session.command(new Session.Request("guide"))));
        openPopover(Popover.menu(Popover.Rect.of(more), "Waypoints", items).alignRight());
    }

    private void openChatMenu(Chats.Chat chat, int mx, int my) {
        var book = session.book;
        var latest = book.chats.stream().filter(c -> c.id().equals(chat.id())).findFirst().orElse(chat);
        var items = List.of(
            Popover.item("Rename", () -> {
                if (!session.chat.id().equals(latest.id())) {
                    if (archived) select(book.session(latest));
                    else { book.select(latest); select(book.active); }
                }
                startRename();
            }),
            Popover.item(latest.archived() ? "Unarchive" : "Archive", false, canArchive(latest), () -> {
                if (session.chat.id().equals(latest.id())) {
                    toggleArchive();
                } else {
                    boolean wasArchived = latest.archived();
                    book.archive(latest);
                    if (wasArchived) select(book.active);
                    else rebuildWidgets();
                }
            })
        );
        openPopover(Popover.menu(Popover.Rect.point(mx, my), items));
    }

    private void select(Session next) {
        renaming = false;
        closePopover();
        session = next;
        next.unread = false;
        archived = next.chat.archived();
        scroll = firstChat = 0;
        todosCollapsed = false;
        builtCount = -1;
        builtStreamVersion = -1;
        builtActionVersion = -1;
        builtExpandVersion = -1;
        rebuildWidgets();
        focusInput = !next.chat.archived();
    }

    private List<Chats.Chat> filtered() {
        return session.book.chats.stream().filter(c -> c.archived() == archived).toList();
    }

    private void buildSidebar() {
        var book = session.book;
        revision = book.revision;
        chatRows.clear();
        chatButtons.clear();
        schematics = null;
        lastSchematicsTip = "";
        if (!sidebarOpen) return;

        var create = btn(left + 5, y + 6, sidebar - 30, 20, sidebar < 96 ? "New" : "New Chat", Ui.Kind.GHOST, () -> {
            book.create();
            select(book.active);
        });
        create.icon = Ui.Icon.PLUS;
        create.leftAlign = true;
        create.setTooltip(tip("Start a new chat"));

        gear = btn(x - 23, y + 6, 18, 20, "", Ui.Kind.GHOST, this::openSettings);
        gear.icon = Ui.Icon.GEAR;
        gear.setTooltip(tip("Settings"));

        var archToggle = btn(left + 5, y + h - 45, sidebar - 10, 19, archived ? "Back to Chats" : "Archived", Ui.Kind.GHOST, () -> {
            if (archived && session.chat.archived()) { select(book.active); return; }
            archived = !archived;
            firstChat = 0;
            rebuildWidgets();
        });
        archToggle.icon = Ui.Icon.ARCHIVE;
        archToggle.leftAlign = true;

        schematics = btn(left + 5, y + h - 24, sidebar - 10, 19, "Schematics", Ui.Kind.GHOST, () ->
            minecraft.gui.setScreen(new LibraryScreen(this)));
        schematics.icon = Ui.Icon.SCHEMATICS;
        schematics.leftAlign = true;
        lastSchematicsTip = Shortcuts.schematicsTooltip(book.settings);
        schematics.setTooltip(tip(lastSchematicsTip));

        var chats = filtered();
        int listTop = y + 43;
        int rows = Math.max(1, (y + h - 52 - listTop) / ROW_STEP);
        firstChat = Math.clamp(firstChat, 0, Math.max(0, chats.size() - rows));
        for (int i = firstChat; i < Math.min(chats.size(), firstChat + rows); i++) {
            var chat = chats.get(i);
            chatRows.add(chat);
            int top = listTop + (i - firstChat) * ROW_STEP;
            var b = btn(left + 5, top, sidebar - 10, ROW_H, chat.title(), Ui.Kind.SIDEBAR, () -> {
                if (archived) select(book.session(chat));
                else { book.select(chat); select(book.active); }
            });
            b.leftAlign = true;
            b.setTooltip(tip(chat.title()));
            chatButtons.add(b);
        }
    }

    private void refreshRows() {
        boolean pulse = (System.currentTimeMillis() / 550L) % 2L == 0L;
        for (int i = 0; i < chatButtons.size(); i++) {
            var row = chatRows.get(i);
            var s = session.book.sessions.get(row.id());
            var b = chatButtons.get(i);
            boolean current = s == session;
            b.selected = current;
            b.active = !current;
            b.boldLabel = s != null && !archived && s.unread && !current;
            b.dotColor = s == null || archived ? 0
                : (s.pending != null || s.pendingTool != null || s.question() != null) ? Ui.STATUS_ATTENTION
                : s.busy ? (pulse ? Ui.STATUS_WORKING : 0x8060a5fa)
                : s.unread ? Ui.INK : 0;
            b.label(row.title());
        }
    }

    @Override protected void init() {
        closePopover();
        int marginX = width >= 460 ? 10 : 4;
        int marginY = height >= 260 ? 8 : 4;
        total = Math.min(680, Math.max(Math.min(220, width - 4), width - marginX * 2));
        h = Math.min(410, Math.max(Math.min(150, height - 4), height - marginY * 2));
        if (!userToggledSidebar) sidebarOpen = total >= 350;
        sidebar = !sidebarOpen ? 0
            : total < 360 ? Math.clamp(total / 4, 78, 108)
            : Math.clamp(total / 4, 108, 156);
        left = (width - total) / 2;
        y = (height - h) / 2;
        x = left + sidebar;
        int inset = 4;
        cx = sidebarOpen ? x : left + inset;
        cy = y + inset;
        cw = (left + total - inset) - cx;
        ch = h - inset * 2;
        int sidePad = cw >= 380 ? 16 : 8;
        laneW = Math.min(Math.max(120, cw - sidePad * 2), 460);
        laneX = cx + (cw - laneW) / 2;
        builtCount = -1;
        builtStreamVersion = -1;
        builtActionVersion = -1;
        builtExpandVersion = -1;
        builtWidth = -1;

        buildSidebar();

        sidebarToggle = btn(cx + 6, cy + 4, 18, 18, "", Ui.Kind.GHOST, () -> {
            sidebarOpen = !sidebarOpen;
            userToggledSidebar = true;
            rebuildWidgets();
        });
        sidebarToggle.icon = Ui.Icon.SIDEBAR;
        sidebarToggle.setTooltip(tip(sidebarOpen ? "Hide sidebar" : "Show sidebar"));

        more = btn(cx + cw - 24, cy + 4, 18, 18, "", Ui.Kind.GHOST, this::openActions);
        more.icon = Ui.Icon.MORE;
        more.setTooltip(tip("More actions"));

        String archLabel = session.chat.archived() ? "Unarchive" : "Archive";
        int archW = Math.max(46, Ui.width(font, archLabel) + 12);
        int renW = Math.max(42, Ui.width(font, "Rename") + 12);
        archive = btn(cx + cw - 6 - archW, cy + 4, archW, 18, archLabel, Ui.Kind.GHOST, this::toggleArchive);
        rename = btn(archive.getX() - renW - 2, cy + 4, renW, 18, "Rename", Ui.Kind.GHOST, this::startRename);

        renameField = addRenderableWidget(new EditBox(uiFont(), cx + 29, cy + 9, 100, 14, Component.literal("Rename chat")));
        renameField.setBordered(false);
        renameField.setTextShadow(false);
        renameField.setTextColor(Ui.INK);
        renameField.setTextColorUneditable(Ui.MUTED);
        renameField.setMaxLength(96);
        renameField.setResponder(v -> renameDraft = v);
        show(renameField, renaming);
        renameField.active = renaming;
        if (renaming) renameField.setValue(renameDraft);
        layoutHeader();

        card = session.pending;
        toolCard = card == null ? session.pendingTool : null;
        if (question != session.question()) chosen.clear();
        question = session.question();
        int bottomEdge = cy + ch - 7;
        int inputH = ch >= 300 ? 34 : ch >= 230 ? 24 : 18;
        composerH = 6 + inputH + 4 + 22 + 4;
        composerY = bottomEdge - composerH;

        input = addRenderableWidget(MultiLineEditBox.builder()
            .setX(laneX + 6).setY(composerY + 5)
            .setPlaceholder(Ui.text(question == null ? "Ask about your world…" : "Or type your own answer…").withColor(Ui.DIM))
            .setTextColor(Ui.INK).setTextShadow(false).setCursorColor(Ui.INK)
            .setShowBackground(false).setShowDecorations(false)
            .build(uiFont(), Math.max(40, laneW - 12), inputH, Component.literal("Message")));
        input.setValue(session.draft);
        input.setValueListener(value -> session.draft = value);

        int footerY = composerY + 6 + inputH + 3;
        send = btn(laneX + laneW - 25, footerY, 20, 20, "", Ui.Kind.PRIMARY, this::submit);
        send.icon = Ui.Icon.SEND;
        lastSendTip = "";

        stop = btn(laneX + laneW - 49, footerY, 20, 20, "", Ui.Kind.DANGER, session::cancel);
        stop.icon = Ui.Icon.STOP;
        stop.setTooltip(tip("Stop current turn"));

        provider = btn(laneX + 6, footerY + 1, 60, 18, "", Ui.Kind.CHIP, this::selectProvider);
        provider.chevron = true;
        provider.leftAlign = true;
        provider.setTooltip(tip("Start a new chat to switch tools after sending a message."));

        model = btn(laneX + 70, footerY + 1, 90, 18, "", Ui.Kind.CHIP, this::selectModel);
        model.chevron = true;
        model.leftAlign = true;

        effort = btn(laneX + 164, footerY + 1, 56, 18, "", Ui.Kind.CHIP, this::selectEffort);
        effort.chevron = true;
        effort.leftAlign = true;
        effort.setTooltip(tip("Reasoning effort"));

        viewTop = cy + HEADER_H + 5;
        if (session.chat.archived()) {
            baseViewBottom = bottomEdge - 22;
        } else if (card != null) {
            int cardH = 60;
            cardY = Math.max(cy + HEADER_H + 4, composerY - cardH - 6);
            baseViewBottom = Math.max(viewTop + 16, cardY - 6);
            var permission = card;
            var owner = session;
            btn(laneX + laneW - 118, cardY + cardH - 23, 52, 18, "Cancel", Ui.Kind.GHOST, () -> owner.decide(permission, false));
            btn(laneX + laneW - 62, cardY + cardH - 23, 56, 18, "Confirm", Ui.Kind.PRIMARY, () -> owner.decide(permission, true));
        } else if (toolCard != null) {
            int cardH = 60;
            cardY = Math.max(cy + HEADER_H + 4, composerY - cardH - 6);
            baseViewBottom = Math.max(viewTop + 16, cardY - 6);
            var approval = toolCard;
            var owner = session;
            btn(laneX + laneW - 118, cardY + cardH - 23, 52, 18, "Cancel", Ui.Kind.GHOST, () -> owner.decideTool(approval, false));
            btn(laneX + laneW - 62, cardY + cardH - 23, 56, 18, "Confirm", Ui.Kind.PRIMARY, () -> owner.decideTool(approval, true));
        } else if (question != null) {
            layoutQuestion();
        } else {
            baseViewBottom = composerY - 22;
        }

        int actionY = composerY - 19;
        int undoW = Math.max(66, Ui.width(font, "Undo blocks") + 12);
        undo = btn(laneX + laneW - undoW, actionY, undoW, 16, "Undo blocks", Ui.Kind.OUTLINE, session::undoBlocks);
        retry = btn(laneX + laneW - 44, actionY, 44, 16, "Retry", Ui.Kind.OUTLINE, () -> {
            session.retry();
            builtCount = -1;
            builtStreamVersion = -1;
            scroll = 0;
            setFocused(input);
        });

        if (renaming) setInitialFocus(renameField);
        else if (!session.chat.archived()) setInitialFocus(input);
        tick();
    }

    private void layoutQuestion() {
        var current = question;
        var owner = session;
        int top = cy + HEADER_H + 4;
        int answerH = current.multiSelect() ? 22 : 0;
        questionLines = font.split(Ui.text(current.question()), laneW - 27);
        int room = composerY - 6 - top - 14 - answerH;
        int rows = Math.clamp((room - questionLines.size() * 10) / 20, 0, current.options().size());
        int cardH = 14 + questionLines.size() * 10 + rows * 20 + answerH;
        cardY = Math.max(top, composerY - cardH - 6);
        baseViewBottom = Math.max(viewTop + 16, cardY - 6);

        int rowY = cardY + 10 + questionLines.size() * 10;
        for (var option : current.options().subList(0, rows)) {
            String label = option.label();
            String full = option.description().isBlank() ? label : label + " · " + option.description();
            var row = btn(laneX + 6, rowY, laneW - 12, full, Ui.Kind.OUTLINE, () -> {});
            row.action = () -> {
                if (!current.multiSelect()) {
                    answer(owner, current, label);
                    return;
                }
                if (!chosen.remove(label)) chosen.add(label);
                row.selected = chosen.contains(label);
            };
            row.leftAlign = true;
            row.selected = chosen.contains(label);
            row.setTooltip(tip(full));
            rowY += 20;
        }
        if (current.multiSelect())
            btn(laneX + laneW - 62, rowY + 1, 56, 18, "Answer", Ui.Kind.PRIMARY, () -> {
                if (!chosen.isEmpty()) answer(owner, current, String.join(", ", chosen));
            });
    }

    private void answer(Session owner, Asked.Question current, String text) {
        if (owner.question() == current) owner.answer(text);
        scroll = 0;
        setFocused(input);
    }

    private void layoutHeader() {
        boolean wide = wideHeader();
        boolean showMore = hasExtraActions() || !wide;
        int rightEdge = cx + cw - 6;
        if (showMore) {
            more.setX(rightEdge - 18);
            rightEdge = more.getX() - 2;
        }
        show(more, showMore);

        String archLabel = session.chat.archived() ? "Unarchive" : "Archive";
        archive.label(archLabel);
        int archW = Math.max(46, Ui.width(font, archLabel) + 12);
        int renW = Math.max(42, Ui.width(font, "Rename") + 12);
        if (wide) {
            archive.setWidth(archW);
            archive.setX(rightEdge - archW);
            rightEdge = archive.getX() - 2;
            rename.setWidth(renW);
            rename.setX(rightEdge - renW);
            rightEdge = rename.getX() - 2;
        }
        show(archive, wide);
        show(rename, wide);

        int titleRight = rightEdge - 4;
        renameBoxLeft = cx + 25;
        renameBoxWidth = Math.max(48, Math.min(220, titleRight - renameBoxLeft));
        renameField.setX(renameBoxLeft + 4);
        renameField.setY(cy + 9);
        renameField.setWidth(Math.max(24, renameBoxWidth - 8));
    }

    @Override public void tick() {
        if (focusInput && input != null && !renaming) { focusInput = false; setFocused(input); }
        var shownToolCard = session.pending == null ? session.pendingTool : null;
        if (revision != session.book.revision || card != session.pending || toolCard != shownToolCard || question != session.question()) { rebuildWidgets(); return; }
        refreshRows();
        layoutHeader();
        if (minecraft.player == null || minecraft.level == null) return;
        boolean idle = canArchive();
        if (session.canSend() && input.getValue().isEmpty() && !session.draft.isEmpty()) input.setValue(session.draft);
        if (shownTool != session.tool) {
            shownTool = session.tool;
            session.loadModels();
        }
        archive.active = idle;
        boolean writable = !session.chat.archived();
        show(input, writable);
        show(send, writable);
        show(provider, writable);
        show(model, writable);
        input.active = writable && card == null && toolCard == null;
        idle &= writable;

        provider.active = idle && session.history.isEmpty() && session.providers.size() > 1;
        String toolLabel = session.tool == null ? "No CLI" : session.tool.label;
        provider.label(toolLabel);

        var choice = session.book.settings.choice(session.tool);
        var selected = models().stream().filter(m -> m.id().equals(choice.model())).findFirst();
        boolean loading = session.models.containsKey(session.tool) && models().isEmpty();
        model.active = idle && !loading && session.tool != null && session.providers.contains(session.tool);
        String modelLabel = loading ? "Loading…" : selected.map(Models.Model::label)
            .orElse(choice.model().isEmpty() ? "Default" : choice.model());
        model.label(modelLabel);
        model.setTooltip(tip("Model: " + modelLabel));

        boolean hasEfforts = selected.filter(m -> !m.efforts().isEmpty()).isPresent();
        effort.active = model.active && hasEfforts;
        String effortLabel = choice.effort().isEmpty() ? "Default" : choice.effort();
        effort.label(effortLabel);
        show(effort, writable && (hasEfforts || !choice.effort().isEmpty()));

        undo.active = card == null && toolCard == null && idle && session.canBuild() && session.creative.canUndo(Area.dimension(minecraft));
        show(undo, undo.active);
        retry.active = card == null && toolCard == null && session.canRetry();
        show(retry, retry.active);
        undo.setX(laneX + laneW - undo.getWidth());
        retry.setX(shown(undo) ? undo.getX() - 48 : laneX + laneW - 44);

        if (schematics != null) {
            String nextTip = Shortcuts.schematicsTooltip(session.book.settings);
            if (!nextTip.equals(lastSchematicsTip)) {
                lastSchematicsTip = nextTip;
                schematics.setTooltip(tip(nextTip));
            }
        }

        boolean talking = session.talking();
        show(stop, writable && talking);
        stop.active = writable && talking;
        if (talking) stop.setTooltip(tip(session.stopping ? "Force stop session" : "Stop current turn"));
        send.kind = Ui.Kind.PRIMARY;
        send.icon = Ui.Icon.SEND;
        send.active = session.canSend() && !input.getValue().isBlank();
        String sendTip = Shortcuts.sendTooltip(session.book.settings, talking);
        if (!sendTip.equals(lastSendTip)) {
            lastSendTip = sendTip;
            send.setTooltip(tip(sendTip));
        }

        if (writable) layoutComposerFooter(toolLabel, modelLabel, effortLabel);
    }

    private void layoutComposerFooter(String toolLabel, String modelLabel, String effortLabel) {
        int right = (shown(stop) ? stop.getX() : send.getX()) - 6;
        int xPos = laneX + 6;
        int gap = 4;
        int avail = Math.max(0, right - xPos);
        int pw = Math.min(avail, Math.clamp(Ui.width(font, toolLabel) + 24, 42, 92));
        provider.setX(xPos);
        provider.setWidth(pw);
        xPos += pw + gap;

        boolean showEff = shown(effort);
        int ew = showEff ? Math.clamp(Ui.width(font, effortLabel) + 24, 40, 74) : 0;
        int modelRoom = Math.max(0, right - xPos - (showEff ? ew + gap : 0));
        if (modelRoom < 40 && showEff) {
            show(effort, false);
            showEff = false;
            modelRoom = Math.max(0, right - xPos);
        }
        int mw = Math.min(modelRoom, Math.max(44, Ui.width(font, modelLabel) + 24));
        show(model, mw >= 28);
        model.setX(xPos);
        model.setWidth(mw);
        xPos += mw + gap;

        if (showEff) {
            effort.setX(xPos);
            effort.setWidth(Math.min(ew, Math.max(0, right - xPos)));
        }
    }

    private void submit() {
        if (!session.canSend() || input.getValue().isBlank()) return;
        if (session.send(input.getValue().strip())) input.setValue("");
        scroll = 0;
        setFocused(input);
    }

    private List<Todo> visibleTodos() {
        if (session.chat.archived() || card != null || toolCard != null || question != null || session.todos.isEmpty()) return List.of();
        if (!session.busy) return List.of();
        return session.todos;
    }

    private int todoRows(List<Todo> items) {
        if (items.isEmpty() || todosCollapsed) return 0;
        int avail = baseViewBottom - viewTop - 60;
        if (avail < 32) return 0;
        int maxRows = Math.min(ch >= 300 ? 4 : 2, (avail - 20) / 12);
        return Math.min(items.size(), Math.max(0, maxRows));
    }

    private int todoHeight() {
        var items = visibleTodos();
        if (items.isEmpty() || baseViewBottom - viewTop < 56) return 0;
        int rows = todoRows(items);
        return rows == 0 ? 18 : 20 + rows * 12;
    }

    private int viewBottom() {
        int th = todoHeight();
        return th > 0 ? Math.max(viewTop + 24, baseViewBottom - th - 4) : baseViewBottom;
    }

    private int viewHeight() {
        return Math.max(24, viewBottom() - viewTop);
    }

    private int maxScroll() {
        return Math.max(0, contentHeight - viewHeight());
    }

    private int thumbHeight() {
        return Math.max(16, viewHeight() * viewHeight() / Math.max(1, contentHeight));
    }

    private int thumbTop() {
        return viewTop + (int) Math.round((1.0 - scroll / Math.max(1, maxScroll())) * (viewHeight() - thumbHeight()));
    }

    private void scrollBy(double pixels) {
        scroll = Math.clamp(scroll + pixels, 0, maxScroll());
    }

    @Override boolean onKeyPressed(KeyEvent event) {
        long now = System.currentTimeMillis();
        swallowOpenChar = false;
        swallowNextChar = false;
        if (renaming) {
            chordArmed = false;
            if (event.isConfirmation() || event.key() == InputConstants.KEY_TAB) {
                finishRename(true);
                return true;
            }
            if (event.isEscape()) {
                finishRename(false);
                return true;
            }
            return super.onKeyPressed(event);
        }
        var settings = session.book.settings;
        if (chordArmed) {
            if (now > chordDeadline) {
                chordArmed = false;
            } else if (!Shortcuts.isModifierKey(event.key())) {
                chordArmed = false;
                if (!isRepeat(event) && Shortcuts.get(settings, Shortcuts.Action.SCHEMATICS).matches(event)) {
                    swallowNextChar = true;
                    swallowNextCharUntil = now + CHAR_GUARD_MS;
                    minecraft.gui.setScreen(new LibraryScreen(this, true));
                    return true;
                }
            }
        }
        if ((card != null || toolCard != null) && event.isConfirmation()) return true;
        if (input.isFocused()) {
            if (Shortcuts.get(settings, Shortcuts.Action.SEND).matches(event)) {
                if (session.canSend()) submit();
                swallowNextChar = true;
                swallowNextCharUntil = now + CHAR_GUARD_MS;
                return true;
            }
            if (Shortcuts.get(settings, Shortcuts.Action.NEWLINE).matches(event)) {
                input.keyPressed(keyEvent(InputConstants.KEY_RETURN, InputConstants.KEYCODE_RETURN, 0));
                swallowNextChar = true;
                swallowNextCharUntil = now + CHAR_GUARD_MS;
                return true;
            }
            if (event.isConfirmation()) return true;
        }
        if (Shortcuts.get(settings, Shortcuts.Action.SCROLL_UP).matches(event)) {
            scrollBy(Math.max(24, viewHeight() - 16));
            swallowNextChar = true;
            swallowNextCharUntil = now + CHAR_GUARD_MS;
            return true;
        }
        if (Shortcuts.get(settings, Shortcuts.Action.SCROLL_DOWN).matches(event)) {
            scrollBy(-Math.max(24, viewHeight() - 16));
            swallowNextChar = true;
            swallowNextCharUntil = now + CHAR_GUARD_MS;
            return true;
        }
        return super.onKeyPressed(event);
    }

    @Override boolean onCharTyped(CharacterEvent event) {
        long now = System.currentTimeMillis();
        if (swallowNextChar && now <= swallowNextCharUntil) {
            swallowNextChar = false;
            return true;
        }
        swallowNextChar = false;
        if (swallowOpenChar && now <= swallowOpenCharUntil) {
            swallowOpenChar = false;
            return true;
        }
        swallowOpenChar = false;
        chordArmed = false;
        return super.onCharTyped(event);
    }

    @Override boolean onMouseScrolled(double mx, double my, double dx, double dy) {
        double pixels = Math.clamp(dy * 12.0, -36.0, 36.0);
        if (shown(input) && input.isMouseOver(mx, my)) {
            input.setScrollAmount(input.scrollAmount() - pixels);
            return true;
        }
        if (sidebarOpen && mx >= left && mx < x && my >= y && my < y + h) {
            sidebarDelta -= pixels;
            int rows = (int) (sidebarDelta / ROW_STEP);
            if (rows != 0) {
                sidebarDelta -= rows * ROW_STEP;
                firstChat += rows;
                rebuildWidgets();
            }
            return true;
        }
        if (mx >= cx && mx < cx + cw && my >= cy && my < cy + ch) {
            scrollBy(pixels);
            return true;
        }
        return false;
    }

    @Override boolean onMouseClicked(MouseButtonEvent event, boolean doubleClick) {
        chordArmed = false;
        if (renaming) {
            if (inRenameBox(event.x(), event.y())) {
                super.onMouseClicked(event, doubleClick);
                setFocused(renameField);
                return true;
            }
            boolean hitRenameBtn = shown(rename) && rename.isMouseOver(event.x(), event.y());
            finishRename(true);
            if (hitRenameBtn) return true;
        }
        if (sidebarOpen && event.button() == InputConstants.MOUSE_BUTTON_RIGHT) {
            for (int i = 0; i < chatButtons.size(); i++) {
                var b = chatButtons.get(i);
                if (event.x() >= b.getX() && event.x() < b.getX() + b.getWidth()
                        && event.y() >= b.getY() && event.y() < b.getY() + b.getHeight()) {
                    openChatMenu(chatRows.get(i), (int) event.x(), (int) event.y());
                    return true;
                }
            }
        }
        if (!renaming && event.button() == InputConstants.MOUSE_BUTTON_LEFT
                && event.x() >= titleHitLeft && event.x() < titleHitRight
                && event.y() >= cy + 4 && event.y() < cy + 22) {
            startRename();
            return true;
        }
        if (event.button() == InputConstants.MOUSE_BUTTON_LEFT && maxScroll() > 0
                && event.x() >= cx + cw - 11 && event.x() < cx + cw - 1
                && event.y() >= viewTop && event.y() < viewTop + viewHeight()) {
            dragOffset = event.y() - thumbTop();
            if (dragOffset < 0 || dragOffset > thumbHeight()) dragOffset = thumbHeight() / 2.0;
            dragThumb(event.y());
            return true;
        }
        if (event.button() == InputConstants.MOUSE_BUTTON_LEFT) {
            int th = todoHeight();
            if (th > 0) {
                int todoY = baseViewBottom - th;
                if (event.x() >= laneX && event.x() < laneX + laneW && event.y() >= todoY && event.y() < todoY + 18) {
                    todosCollapsed = !todosCollapsed;
                    scrollBy(0);
                    return true;
                }
            }
            int vh = viewHeight();
            if (event.x() >= cx + 2 && event.x() < cx + cw - 2 && event.y() >= viewTop && event.y() < viewTop + vh) {
                int offset = maxScroll() - (int) Math.round(scroll);
                boolean enabled = canUndoAction();
                for (var t : turns) {
                    int ty = viewTop + t.y - offset;
                    if (ty + t.height < viewTop || ty > viewTop + vh) continue;
                    if (t.undoBtn != null && t.hasUndoable) {
                        int rowY = ty + t.height - ACTION_ROW_H;
                        if (rowY + ACTION_ROW_H > viewTop && rowY < viewTop + vh) {
                            t.undoBtn.setX(laneX + laneW - t.undoBtn.getWidth() - 3);
                            t.undoBtn.setY(rowY + (ACTION_ROW_H - t.undoBtn.getHeight()) / 2);
                            t.undoBtn.active = enabled;
                            if (t.undoBtn.mouseClicked(event, doubleClick)) return true;
                        }
                    }
                    if (!t.segments.isEmpty() && event.x() >= laneX && event.x() < laneX + laneW) {
                        for (var seg : t.segments) {
                            if (seg instanceof ToolSeg tool) {
                                int rowY = ty + tool.y();
                                if (event.y() >= rowY && event.y() < rowY + TOOL_ROW_H) {
                                    if (!session.expandedTools.add(tool.key())) session.expandedTools.remove(tool.key());
                                    if (t.streaming()) updateStreamingTurn();
                                    else expandVersion++;
                                    return true;
                                }
                            }
                        }
                    }
                }
            }
        }
        if (super.onMouseClicked(event, doubleClick)) return true;
        if (!session.chat.archived() && card == null && toolCard == null && event.button() == InputConstants.MOUSE_BUTTON_LEFT
                && event.x() >= laneX && event.x() < laneX + laneW
                && event.y() >= composerY && event.y() < composerY + composerH - 24) {
            setFocused(input);
            return true;
        }
        return false;
    }

    private void dragThumb(double my) {
        double fraction = (my - dragOffset - viewTop) / Math.max(1, viewHeight() - thumbHeight());
        scroll = (1.0 - Math.clamp(fraction, 0.0, 1.0)) * maxScroll();
    }

    @Override boolean onMouseDragged(MouseButtonEvent event, double dx, double dy) {
        if (dragOffset < 0) return super.onMouseDragged(event, dx, dy);
        dragThumb(event.y());
        return true;
    }

    @Override boolean onMouseReleased(MouseButtonEvent event) {
        if (dragOffset < 0) return super.onMouseReleased(event);
        dragOffset = -1;
        return true;
    }

    @Override public boolean isPauseScreen() { return false; }

    private boolean canUndoAction() {
        return !session.chat.archived() && card == null && toolCard == null
            && session.ready && !session.busy && !session.capturing && !session.creative.editing;
    }

    private static String summarizeActions(List<ActionHistory.Entry> actions, boolean hasUndoable) {
        var labels = new ArrayList<String>(actions.size());
        if (hasUndoable) {
            for (var e : actions) if (!e.undone && e.label != null && !e.label.isBlank()) labels.add(e.label);
        }
        if (labels.isEmpty()) {
            for (var e : actions) if (e.label != null && !e.label.isBlank()) labels.add(e.label);
        }
        String joined = String.join(" · ", labels);
        return hasUndoable ? joined : "Undone · " + joined;
    }

    private void rebuildTimeline() {
        int oldMax = maxScroll();
        boolean preserve = builtCount >= 0 && builtSession == session && scroll > 0;
        builtCount = session.history.size();
        builtActionVersion = session.actionHistory.version();
        builtExpandVersion = expandVersion;
        builtWidth = laneW;
        builtSession = session;
        turns.clear();
        hasStreamingTurn = false;
        int curY = 8;
        int maxBubbleInner = Math.max(60, (int) (laneW * 0.80) - 18);
        int undoBtnW = Math.max(38, Ui.width(font, "Undo") + 12);
        String prevAuthor = null;
        for (int i = 0; i < session.history.size(); i++) {
            var msg = session.history.get(i);
            boolean user = msg.author().equals("You");
            boolean error = msg.author().equals("Error");
            if (user) {
                var layout = Markdown.layout(font, msg.text(), maxBubbleInner, Ui.INK);
                int bh = Math.max(18, layout.height() + 12);
                turns.add(new Turn(curY, bh, true, false, false, msg.author(), false, layout, List.of(), 0,
                    null, false, false, null));
                curY += bh + 12;
            } else {
                var actions = session.actionHistory.forMessage(i);
                String actionSummary = null;
                boolean hasUndoable = false;
                boolean allUndone = false;
                Ui.Btn undoBtn = null;
                if (!actions.isEmpty()) {
                    hasUndoable = actions.stream().anyMatch(e -> !e.undone);
                    allUndone = !hasUndoable;
                    actionSummary = summarizeActions(actions, hasUndoable);
                    if (hasUndoable) {
                        int msgIndex = i;
                        undoBtn = new Ui.Btn(font, 0, 0, undoBtnW, 16, "Undo", Ui.Kind.OUTLINE, () -> session.undoTurn(msgIndex));
                        undoBtn.setTooltip(tip("Undo changes from this reply"));
                    }
                }
                if (error) {
                    var segs = List.<Segment>of();
                    int errBoxY = 0;
                    if (msg.items() != null && !msg.items().isEmpty()) {
                        var built = layoutSegments(i, msg.items(), 0);
                        segs = built.segments();
                        if (!segs.isEmpty()) errBoxY = built.endY() + SEGMENT_GAP;
                    }
                    var layout = Markdown.layout(font, msg.text(), Math.max(60, laneW - 18), Ui.PROSE);
                    int boxH = 12 + layout.height() + 12;
                    int bh = errBoxY + boxH + (actionSummary != null ? ACTION_ROW_GAP + ACTION_ROW_H : 0);
                    turns.add(new Turn(curY, bh, false, true, false, msg.author(), true, layout, segs, errBoxY,
                        actionSummary, hasUndoable, allUndone, undoBtn));
                    curY += bh + 12;
                } else {
                    boolean showAuthor = !msg.author().equals(prevAuthor);
                    int startY = showAuthor ? 13 : 0;
                    if (msg.items() != null && !msg.items().isEmpty()) {
                        var built = layoutSegments(i, msg.items(), startY);
                        int contentH = built.endY() - startY;
                        int extra = actionSummary != null ? (contentH > 0 ? ACTION_ROW_GAP : 0) + ACTION_ROW_H : 0;
                        int bh = built.endY() + extra;
                        turns.add(new Turn(curY, bh, false, false, false, msg.author(), showAuthor, null, built.segments(), 0,
                            actionSummary, hasUndoable, allUndone, undoBtn));
                    } else {
                        var layout = Markdown.layout(font, msg.text(), Math.max(60, laneW - 4), Ui.PROSE);
                        int extra = actionSummary != null ? (layout.height() > 0 ? ACTION_ROW_GAP : 0) + ACTION_ROW_H : 0;
                        int bh = startY + layout.height() + extra;
                        turns.add(new Turn(curY, bh, false, false, false, msg.author(), showAuthor, layout, List.of(), 0,
                            actionSummary, hasUndoable, allUndone, undoBtn));
                    }
                    curY += turns.getLast().height() + 14;
                }
            }
            prevAuthor = msg.author();
        }
        historyContentHeight = curY;
        applyStreamingTurn();
        if (preserve) scroll += maxScroll() - oldMax;
    }

    private void updateStreamingTurn() {
        int oldMax = maxScroll();
        boolean preserve = scroll > 0;
        if (hasStreamingTurn && !turns.isEmpty()) {
            turns.removeLast();
            hasStreamingTurn = false;
        }
        applyStreamingTurn();
        if (preserve) scroll += maxScroll() - oldMax;
    }

    private void applyStreamingTurn() {
        builtStreamVersion = session.streamVersion;
        int curY = historyContentHeight;
        if (session.hasLiveContent()) {
            String author = session.tool == null ? "Assistant" : session.tool.label;
            String prevAuthor = session.history.isEmpty() ? null : session.history.getLast().author();
            boolean showAuthor = !author.equals(prevAuthor);
            int startY = showAuthor ? 13 : 0;
            if (!session.turnItems.isEmpty()) {
                var liveItems = new ArrayList<Agent.Item>(session.turnItems.size());
                for (var li : session.turnItems) liveItems.add(li.snapshot(null));
                var built = layoutSegments(session.history.size(), liveItems, startY);
                int bh = built.endY();
                turns.add(new Turn(curY, bh, false, false, true, author, showAuthor, null, built.segments(), 0,
                    null, false, false, null));
                curY += bh + 14;
            } else {
                var layout = Markdown.layout(font, session.streaming.toString(), Math.max(60, laneW - 4), Ui.PROSE);
                int bh = startY + layout.height();
                turns.add(new Turn(curY, bh, false, false, true, author, showAuthor, layout, List.of(), 0,
                    null, false, false, null));
                curY += bh + 14;
            }
            hasStreamingTurn = true;
        }
        contentHeight = turns.isEmpty() ? 0 : curY + 4;
    }

    private BuiltSegments layoutSegments(int msgIndex, List<Agent.Item> items, int startY) {
        int curY = startY;
        int textWidth = Math.max(60, laneW - 4);
        int labelMax = Math.max(24, laneW - 17 - 14);
        boolean prevWasTool = false, prevExpanded = false;
        var segs = new ArrayList<Segment>(items.size());
        for (int j = 0; j < items.size(); j++) {
            var item = items.get(j);
            if (item == null) continue;
            if (!item.isTool()) {
                String txt = item.text();
                if (txt == null || txt.isBlank()) continue;
                if (!segs.isEmpty()) curY += prevWasTool ? SEGMENT_GAP : 5;
                var ml = Markdown.layout(font, txt, textWidth, Ui.PROSE);
                segs.add(new TextSeg(curY, ml.height(), ml));
                curY += ml.height();
                prevWasTool = false;
                prevExpanded = false;
                continue;
            }
            if (!segs.isEmpty()) curY += prevWasTool ? (prevExpanded ? TOOL_EXPANDED_GAP : TOOL_GROUP_GAP) : SEGMENT_GAP;
            String itemKey = item.id() != null && !item.id().isBlank() ? item.id() : String.valueOf(j);
            String key = "h:" + msgIndex + ":" + itemKey;
            boolean expanded = session.expandedTools.contains(key);
            String kind = item.kind() == null ? "other" : item.kind();
            String rawLabel = item.label() == null ? "" : item.label();
            boolean running = item.isRunning();
            String prefix = "", monoText = "", plainText = "";
            int prefixW = 0;
            if ("command".equals(kind)) {
                if (!rawLabel.isEmpty()) {
                    prefix = running ? "Running " : "Ran ";
                    prefixW = Ui.width(font, prefix);
                    monoText = Ui.fit(font, rawLabel, Math.max(0, labelMax - prefixW), Ui.MONO_STYLE);
                } else {
                    plainText = Ui.fit(font, running ? "Running command" : "Ran command", labelMax);
                }
            } else {
                plainText = Ui.fit(font, toolRowText(kind, running, rawLabel), labelMax);
            }
            DetailLayout detail = expanded ? layoutToolDetail(item, laneW) : null;
            int segH = TOOL_ROW_H + (detail != null ? 2 + detail.height() : 0);
            segs.add(new ToolSeg(curY, segH, key, item, prefix, prefixW, monoText, plainText, expanded, detail));
            curY += segH;
            prevWasTool = true;
            prevExpanded = expanded;
        }
        return new BuiltSegments(segs, curY);
    }

    private static String toolRowText(String kind, boolean running, String label) {
        return switch (kind) {
            case "read" -> label.isEmpty() ? (running ? "Reading file" : "Read file") : (running ? "Reading " : "Read ") + label;
            case "edit" -> label.isEmpty() ? (running ? "Editing file" : "Edited file") : (running ? "Editing " : "Edited ") + label;
            case "search" -> label.isEmpty() ? (running ? "Searching" : "Searched") : (running ? "Searching " : "Searched ") + label;
            case "web" -> label.isEmpty() ? (running ? "Searching the web" : "Searched the web") : (running ? "Looking up " : "Looked up ") + label;
            default -> {
                if (label.isEmpty()) yield running ? "Using tool" : "Used tool";
                if (running && !label.startsWith("Using ") && !label.startsWith("Subagent")) yield "Using " + label;
                yield label;
            }
        };
    }

    private DetailLayout layoutToolDetail(Agent.Item item, int panelW) {
        int padX = 7, padY = 5;
        int innerW = Math.max(40, panelW - padX * 2);
        var lines = new ArrayList<DetailLine>();
        int curY = padY;
        boolean isCmd = "command".equals(item.kind());
        String rawDetail = item.detail() != null && !item.detail().isBlank() ? item.detail().strip()
            : (item.label() != null ? item.label().strip() : "");
        boolean hasHeader = !rawDetail.isEmpty();
        if (hasHeader) {
            String[] detailLines = rawDetail.replace("\r\n", "\n").replace('\r', '\n').split("\n", -1);
            for (int li = 0; li < detailLines.length && lines.size() < DETAIL_MAX_LINES; li++) {
                String dl = detailLines[li];
                Component comp;
                int color;
                if (isCmd) {
                    comp = li == 0
                        ? Component.empty()
                            .append(Component.literal("$ ").withStyle(Ui.MONO_STYLE.withColor(Ui.MUTED)))
                            .append(Component.literal(dl).withStyle(Ui.MONO_STYLE.withColor(Ui.INK)))
                        : Component.literal("  " + dl).withStyle(Ui.MONO_STYLE.withColor(Ui.INK));
                    color = Ui.INK;
                } else {
                    comp = Ui.mono(dl);
                    color = Ui.PROSE;
                }
                for (var part : font.split(comp, innerW)) {
                    if (lines.size() >= DETAIL_MAX_LINES) break;
                    lines.add(new DetailLine(part, padX, curY, color));
                    curY += DETAIL_LINE_H;
                }
            }
        }
        int dividerY = -1;
        if (hasHeader) {
            curY += 2;
            dividerY = curY;
            curY += 4;
        }
        String output = item.output();
        boolean truncated = false;
        if (output != null && !output.isEmpty()) {
            String[] outLines = output.replace("\r\n", "\n").replace('\r', '\n').split("\n", -1);
            outer:
            for (String ol : outLines) {
                if (ol.isEmpty()) {
                    if (lines.size() >= DETAIL_MAX_LINES) { truncated = true; break; }
                    curY += DETAIL_LINE_H;
                    continue;
                }
                for (var part : font.split(Ui.mono(ol), innerW)) {
                    if (lines.size() >= DETAIL_MAX_LINES) { truncated = true; break outer; }
                    lines.add(new DetailLine(part, padX, curY, Ui.MUTED));
                    curY += DETAIL_LINE_H;
                }
            }
            if (truncated) {
                lines.add(new DetailLine(Ui.text("… (output truncated)").getVisualOrderText(), padX, curY, Ui.DIM));
                curY += DETAIL_LINE_H;
            }
        } else {
            String emptyNote = item.isRunning() ? "Still running…" : "No output.";
            lines.add(new DetailLine(Ui.text(emptyNote).getVisualOrderText(), padX, curY, Ui.DIM));
            curY += DETAIL_LINE_H;
        }
        if (item.exitCode() != null && item.exitCode() != 0) {
            curY += 2;
            lines.add(new DetailLine(Ui.text("Exited with code " + item.exitCode()).getVisualOrderText(), padX, curY, Ui.STATUS_FAILED));
            curY += DETAIL_LINE_H;
        }
        int totalH = Math.max(18, curY + padY - 2);
        return new DetailLayout(lines, totalH, dividerY);
    }

    private void drawSegments(GuiGraphicsExtractor g, List<Segment> segments, int turnY, int mx, int my, int clipTop, int clipBottom) {
        for (var seg : segments) {
            int sy = turnY + seg.y();
            if (sy + seg.height() < clipTop || sy > clipBottom) continue;
            if (seg instanceof TextSeg text) {
                text.layout().draw(g, font, laneX + 2, sy, clipTop, clipBottom);
            } else if (seg instanceof ToolSeg tool) {
                drawToolSeg(g, tool, sy, mx, my, clipTop, clipBottom);
            }
        }
    }

    private void drawToolSeg(GuiGraphicsExtractor g, ToolSeg seg, int rowY, int mx, int my, int clipTop, int clipBottom) {
        boolean inClip = my >= clipTop && my < clipBottom && mx >= cx + 2 && mx < cx + cw - 2;
        boolean hover = inClip && mx >= laneX && mx < laneX + laneW && my >= rowY && my < rowY + TOOL_ROW_H;
        if (rowY + TOOL_ROW_H >= clipTop && rowY <= clipBottom) {
            if (hover) {
                Ui.pill(g, laneX, rowY, laneW, TOOL_ROW_H, Ui.HOVER, 0);
                g.requestCursor(CursorTypes.POINTING_HAND);
            }
            int midY = rowY + TOOL_ROW_H / 2;
            var item = seg.item();
            if (item.isRunning()) {
                Ui.drawSpinner(g, laneX + 8, midY, Ui.STATUS_WORKING);
            } else if (item.isFailed()) {
                Ui.drawCross(g, laneX + 6, midY - 2, Ui.STATUS_FAILED);
            } else {
                Ui.drawCheck(g, laneX + 6, midY - 2, Ui.STATUS_DONE);
            }
            int textX = laneX + 17;
            int textY = rowY + (TOOL_ROW_H - 8) / 2;
            int baseColor = item.isFailed() ? Ui.STATUS_FAILED : (hover || seg.expanded() ? Ui.PROSE : Ui.MUTED);
            if (!seg.prefix().isEmpty()) {
                Ui.draw(g, font, seg.prefix(), textX, textY, baseColor);
                int monoColor = item.isFailed() ? Ui.STATUS_FAILED : (hover || seg.expanded() ? Ui.INK : Ui.PROSE);
                Ui.drawMono(g, font, seg.monoText(), textX + seg.prefixW(), textY, monoColor);
            } else {
                Ui.draw(g, font, seg.plainText(), textX, textY, baseColor);
            }
            int chevX = laneX + laneW - 8;
            int chevColor = hover || seg.expanded() ? Ui.MUTED : Ui.DIM;
            if (seg.expanded()) Ui.drawChevronDown(g, chevX, midY, chevColor);
            else Ui.drawChevronRight(g, chevX, midY, chevColor);
        }
        if (seg.expanded() && seg.detail() != null) {
            int panelY = rowY + TOOL_ROW_H + 2;
            var d = seg.detail();
            if (panelY + d.height() >= clipTop && panelY <= clipBottom) {
                int border = seg.item().isFailed() ? Ui.STATUS_FAILED_BORDER : Ui.BORDER;
                Ui.panel(g, laneX, panelY, laneW, d.height(), Ui.CODE_BG, border);
                if (d.dividerY() >= 0) {
                    int dy = panelY + d.dividerY();
                    if (dy >= clipTop && dy <= clipBottom) {
                        g.fill(laneX + 1, dy, laneX + laneW - 1, dy + 1, Ui.DIVIDER);
                    }
                }
                for (var l : d.lines()) {
                    int ly = panelY + l.y();
                    if (ly + DETAIL_LINE_H < clipTop || ly - 2 > clipBottom) continue;
                    Ui.draw(g, font, l.text(), laneX + l.x(), ly, l.color());
                }
            }
        }
    }

    private static boolean isGlobalActivity(String act) {
        return act.startsWith("Retrying") || act.startsWith("Compacting")
            || act.startsWith("Rate limited") || act.startsWith("Waiting");
    }

    private boolean duplicatesLastTool(String act) {
        if (session.turnItems.isEmpty() || !session.turnItems.getLast().tool) return false;
        return act.startsWith("Run") || act.startsWith("Read") || act.startsWith("Edit")
            || act.startsWith("Write") || act.startsWith("Create") || act.startsWith("Delete")
            || act.startsWith("Find") || act.startsWith("Search") || act.startsWith("Fetch")
            || act.startsWith("Tool ") || act.startsWith("Using ") || act.startsWith("Failed")
            || act.startsWith("Declined") || act.startsWith("View ") || act.startsWith("Subagent")
            || act.startsWith("Loading skill");
    }

    @Override void draw(GuiGraphicsExtractor g, int mx, int my) {
        Ui.panel(g, left, y, total, h, Ui.FRAME, Ui.BORDER_STRONG);

        if (sidebarOpen) {
            var chats = filtered();
            String section = archived ? "Archived" : "Chats";
            Ui.drawBold(g, font, section, left + 10, y + 31, Ui.MUTED);
            if (!chats.isEmpty()) {
                int sw = Ui.boldWidth(font, section);
                Ui.draw(g, font, String.valueOf(chats.size()), left + 14 + sw, y + 31, Ui.DIM);
            }
            int listTop = y + 43;
            int listH = Math.max(20, y + h - 52 - listTop);
            int visibleRows = Math.max(1, listH / ROW_STEP);
            if (chats.size() > visibleRows) {
                int sh = Math.max(12, listH * visibleRows / chats.size());
                int st = listTop + (listH - sh) * firstChat / Math.max(1, chats.size() - visibleRows);
                g.fill(x - 3, st, x - 1, st + sh, 0x2cffffff);
            }
            g.fill(left + 6, y + h - 49, x - 6, y + h - 48, Ui.DIVIDER);
        }

        Ui.panel(g, cx, cy, cw, ch, Ui.CANVAS, Ui.BORDER_STRONG);
        g.fill(cx + 1, cy + HEADER_H, cx + cw - 1, cy + HEADER_H + 1, Ui.DIVIDER);

        int titleRight = shown(rename) ? rename.getX() - 6 : shown(more) ? more.getX() - 6 : cx + cw - 10;
        int titleMax = Math.max(24, titleRight - (cx + 28));
        if (renaming) {
            titleHitLeft = titleHitRight = 0;
            Ui.panel(g, renameBoxLeft, cy + 4, renameBoxWidth, 18, Ui.INPUT_BG,
                renameField.isFocused() ? Ui.FOCUS_RING : Ui.BORDER_STRONG);
        } else {
            String shownTitle = Ui.fitBold(font, session.chat.title(), titleMax);
            int tw = Math.min(titleMax, Math.max(24, Ui.boldWidth(font, shownTitle)));
            titleHitLeft = cx + 25;
            titleHitRight = Math.min(titleRight, cx + 28 + tw + 4);
            if (mx >= titleHitLeft && mx < titleHitRight && my >= cy + 4 && my < cy + 22) {
                Ui.pill(g, titleHitLeft, cy + 4, titleHitRight - titleHitLeft, 18, Ui.HOVER, 0);
                g.requestCursor(CursorTypes.POINTING_HAND);
            }
            Ui.drawBold(g, font, shownTitle, cx + 28, cy + 9, Ui.INK);
        }

        if (builtCount != session.history.size() || builtActionVersion != session.actionHistory.version()
                || builtExpandVersion != expandVersion || builtWidth != laneW || builtSession != session) rebuildTimeline();
        else if (builtStreamVersion != session.streamVersion) updateStreamingTurn();
        scrollBy(0);

        int vh = viewHeight();
        int offset = maxScroll() - (int) Math.round(scroll);
        g.enableScissor(cx + 2, viewTop, cx + cw - 2, viewTop + vh);
        if (turns.isEmpty()) {
            int midX = laneX + laneW / 2;
            int ey = viewTop + Math.max(10, Math.min(36, (vh - 44) / 2));
            Ui.drawCentered(g, font, Ui.heading(Ui.fit(font, "What would you like to build?", laneW, Ui.HEADING_STYLE)), midX, ey, Ui.INK);
            int subY = ey + 17;
            for (var part : font.split(Ui.text("Ask about nearby blocks, request a schematic, or inspect your world."), Math.min(laneW - 4, 300))) {
                int sw = font.width(part);
                Ui.draw(g, font, part, midX - sw / 2, subY, Ui.MUTED);
                subY += 12;
            }
            Ui.drawCentered(g, font, Ui.text(Ui.fit(font, "Press Esc to return to play while the AI works.", laneW)), midX, subY + 4, Ui.DIM);
        } else {
            for (var t : turns) {
                int ty = viewTop + t.y - offset;
                if (ty + t.height < viewTop || ty > viewTop + vh) continue;
                if (t.user) {
                    int padX = 9, padY = 6;
                    int bw = Math.min((int) (laneW * 0.80), Math.max(32, t.layout.width() + padX * 2));
                    int bx = laneX + laneW - bw;
                    Ui.panel(g, bx, ty, bw, t.height, Ui.BUBBLE, Ui.BORDER);
                    t.layout.draw(g, font, bx + padX, ty + padY, viewTop, viewTop + vh);
                } else if (t.error) {
                    if (!t.segments.isEmpty()) {
                        drawSegments(g, t.segments, ty, mx, my, viewTop, viewTop + vh);
                    }
                    int padX = 9, padY = 6;
                    int boxY = ty + t.errorBoxY;
                    int boxH = t.height - t.errorBoxY - (t.actionSummary != null ? ACTION_ROW_GAP + ACTION_ROW_H : 0);
                    if (boxY + boxH >= viewTop && boxY <= viewTop + vh) {
                        Ui.panel(g, laneX, boxY, laneW, boxH, Ui.STATUS_FAILED_BG, Ui.STATUS_FAILED_BORDER);
                        Ui.drawBold(g, font, "Error", laneX + padX, boxY + padY, Ui.STATUS_FAILED);
                        t.layout.draw(g, font, laneX + padX, boxY + padY + 12, viewTop, viewTop + vh);
                    }
                } else {
                    int contentY = ty;
                    if (t.showAuthor) {
                        if (contentY + 13 >= viewTop && contentY <= viewTop + vh) {
                            Ui.drawBold(g, font, t.author, laneX + 2, contentY, Ui.MUTED);
                        }
                        contentY += 13;
                    }
                    if (!t.segments.isEmpty()) {
                        drawSegments(g, t.segments, ty, mx, my, viewTop, viewTop + vh);
                    } else if (t.layout != null) {
                        t.layout.draw(g, font, laneX + 2, contentY, viewTop, viewTop + vh);
                    }
                }
                if (t.actionSummary != null) {
                    int rowY = ty + t.height - ACTION_ROW_H;
                    if (rowY + ACTION_ROW_H >= viewTop && rowY <= viewTop + vh) {
                        Ui.panel(g, laneX, rowY, laneW, ACTION_ROW_H, Ui.CARD, Ui.BORDER);
                        Ui.dot(g, laneX + 8, rowY + (ACTION_ROW_H - 4) / 2, t.allUndone ? Ui.DIM : Ui.STATUS_DONE);
                        int textX = laneX + 16;
                        int rightEdge = laneX + laneW - 6;
                        if (t.undoBtn != null && t.hasUndoable) {
                            int bx = laneX + laneW - t.undoBtn.getWidth() - 3;
                            int by = rowY + (ACTION_ROW_H - t.undoBtn.getHeight()) / 2;
                            t.undoBtn.setX(bx);
                            t.undoBtn.setY(by);
                            t.undoBtn.active = canUndoAction();
                            boolean inView = my >= viewTop && my < viewTop + vh && mx >= cx + 2 && mx < cx + cw - 2;
                            drawWidget(t.undoBtn, g, inView ? mx : -1, inView ? my : -1);
                            rightEdge = bx - 6;
                        }
                        int textColor = t.allUndone ? Ui.DIM : Ui.MUTED;
                        String label = Ui.fit(font, t.actionSummary, Math.max(0, rightEdge - textX));
                        Ui.draw(g, font, label, textX, rowY + (ACTION_ROW_H - 8) / 2, textColor);
                    }
                }
            }
        }
        g.disableScissor();

        if (maxScroll() > 0) {
            boolean thumbHover = dragOffset >= 0 || (mx >= cx + cw - 11 && mx < cx + cw - 1 && my >= viewTop && my < viewTop + vh);
            Ui.fillRounded(g, cx + cw - 5, thumbTop(), 3, thumbHeight(), thumbHover ? Ui.SCROLL_THUMB_ACTIVE : Ui.SCROLL_THUMB);
        }

        if (session.chat.archived()) {
            int barY = cy + ch - 25;
            g.fill(cx + 1, barY, cx + cw - 1, barY + 1, Ui.DIVIDER);
            Ui.draw(g, font, Ui.fit(font, "This chat is archived. Unarchive above to continue.", laneW), laneX + 2, barY + 8, Ui.MUTED);
        } else {
            if (card != null) {
                int cardH = 60;
                Ui.panel(g, laneX, cardY, laneW, cardH, Ui.STATUS_ATTENTION_BG, Ui.STATUS_ATTENTION_BORDER);
                Ui.dot(g, laneX + 9, cardY + 9, Ui.STATUS_ATTENTION);
                Ui.drawBold(g, font, Ui.fitBold(font, card.question(), laneW - 24), laneX + 18, cardY + 7, Ui.STATUS_ATTENTION);
                Ui.draw(g, font, Ui.fit(font, card.name(), laneW - 18), laneX + 9, cardY + 19, Ui.INK);
                Ui.drawMono(g, font, Ui.fit(font, card.location(), Math.max(40, laneW - 132), Ui.MONO_STYLE), laneX + 9, cardY + 31, Ui.MUTED);
                if (card.placement() != null)
                    Ui.drawMono(g, font, card.placement().getHashId().toString().substring(0, 8), laneX + 9, cardY + 44, Ui.DIM);
            } else if (toolCard != null) {
                int cardH = 60;
                Ui.panel(g, laneX, cardY, laneW, cardH, Ui.STATUS_ATTENTION_BG, Ui.STATUS_ATTENTION_BORDER);
                Ui.dot(g, laneX + 9, cardY + 9, Ui.STATUS_ATTENTION);
                Ui.drawBold(g, font, Ui.fitBold(font, "Allow " + toolCard.tool() + "?", laneW - 24), laneX + 18, cardY + 7, Ui.STATUS_ATTENTION);
                Ui.drawMono(g, font, Ui.fit(font, toolCard.detail(), laneW - 18, Ui.MONO_STYLE), laneX + 9, cardY + 21, Ui.INK);
                String requester = session.tool != null ? session.tool.label + " tool request" : "Tool request";
                Ui.draw(g, font, Ui.fit(font, requester, Math.max(40, laneW - 132)), laneX + 9, cardY + 35, Ui.MUTED);
            } else if (question != null) {
                Ui.panel(g, laneX, cardY, laneW, composerY - 6 - cardY, Ui.STATUS_ATTENTION_BG, Ui.STATUS_ATTENTION_BORDER);
                Ui.dot(g, laneX + 9, cardY + 9, Ui.STATUS_ATTENTION);
                for (int i = 0; i < questionLines.size(); i++)
                    Ui.draw(g, font, questionLines.get(i), laneX + 18, cardY + 7 + i * 10, Ui.INK);
            } else {
                int th = todoHeight();
                if (th > 0) drawTodos(g, baseViewBottom - th, th);
                String st;
                if (session.stopping) {
                    st = session.status == null || session.status.isBlank() ? "Stopping…" : session.status;
                } else if (session.busy && session.hasRunningTool()) {
                    String act = session.activity == null ? "" : session.activity;
                    st = isGlobalActivity(act) ? act : "";
                } else if (session.busy && !session.activity.isBlank()) {
                    st = duplicatesLastTool(session.activity)
                        ? (session.tool != null ? session.tool.label + " is working…" : "Working…")
                        : session.activity;
                } else {
                    st = session.status == null ? "" : session.status;
                }
                boolean showStatus = !st.isBlank() && !st.equals("Ready") && !st.equals("Reply ready");
                if (showStatus) {
                    int actionsW = (shown(undo) ? undo.getWidth() + 4 : 0) + (shown(retry) ? 48 : 0);
                    int statusX = laneX + 4;
                    int statusY = composerY - 15;
                    int statusColor = Ui.MUTED;
                    if (session.busy || session.creative.editing) {
                        boolean pulse = (System.currentTimeMillis() / 550L) % 2L == 0L;
                        Ui.dot(g, statusX, statusY + 2, pulse ? Ui.STATUS_WORKING : 0x8060a5fa);
                        statusX += 8;
                        statusColor = Ui.PROSE;
                    } else if (session.capturing) {
                        Ui.dot(g, statusX, statusY + 2, Ui.STATUS_ATTENTION);
                        statusX += 8;
                        statusColor = Ui.PROSE;
                    } else if (st.contains("failed") || st.startsWith("Cannot") || st.startsWith("Could not")) {
                        Ui.dot(g, statusX, statusY + 2, Ui.STATUS_FAILED);
                        statusX += 8;
                        statusColor = Ui.STATUS_FAILED;
                    }
                    int room = Math.max(20, laneX + laneW - actionsW - statusX - 4);
                    Ui.draw(g, font, Ui.fit(font, st, room), statusX, statusY, statusColor);
                }
            }
            int compBorder = input.isFocused() ? 0xff45454f : Ui.BORDER_STRONG;
            Ui.panel(g, laneX, composerY, laneW, composerH, Ui.CARD, compBorder);
        }

        drawWidgets(g, mx, my);
    }

    private void drawTodos(GuiGraphicsExtractor g, int boxY, int boxH) {
        var items = visibleTodos();
        if (items.isEmpty()) return;
        Ui.panel(g, laneX, boxY, laneW, boxH, Ui.CARD, Ui.BORDER);
        int done = 0;
        int focus = -1;
        Todo active = null;
        for (int i = 0; i < items.size(); i++) {
            var item = items.get(i);
            if ("completed".equals(item.status())) {
                done++;
            } else if ("in_progress".equals(item.status())) {
                if (active == null) {
                    active = item;
                    focus = i;
                }
            } else if (focus < 0) {
                focus = i;
            }
        }
        if (active == null && focus >= 0) active = items.get(focus);
        boolean pulse = (System.currentTimeMillis() / 550L) % 2L == 0L;
        int hx = laneX + 8;
        int hy = boxY + 5;
        Ui.drawBold(g, font, "Plan", hx, hy, Ui.INK);
        hx += Ui.boldWidth(font, "Plan") + 6;
        String count = done + "/" + items.size();
        Ui.draw(g, font, count, hx, hy, Ui.MUTED);
        hx += Ui.width(font, count) + 6;

        int rows = todoRows(items);
        if (rows == 0 && active != null) {
            int previewW = Math.max(0, laneX + laneW - 22 - hx);
            if (previewW > 20) {
                Ui.draw(g, font, Ui.fit(font, "· " + active.text(), previewW), hx, hy, Ui.MUTED);
            }
        }
        int chevX = laneX + laneW - 11;
        int chevY = boxY + 9;
        if (rows > 0) {
            Ui.drawChevronDown(g, chevX, chevY, Ui.MUTED);
        } else {
            g.fill(chevX - 1, chevY - 2, chevX, chevY + 3, Ui.MUTED);
            g.fill(chevX, chevY - 1, chevX + 1, chevY + 2, Ui.MUTED);
            g.fill(chevX + 1, chevY, chevX + 2, chevY + 1, Ui.MUTED);
        }
        if (rows == 0) return;

        g.fill(laneX + 1, boxY + 17, laneX + laneW - 1, boxY + 18, Ui.DIVIDER);
        int start = focus < 0 ? Math.max(0, items.size() - rows)
            : Math.clamp(focus - 1, 0, Math.max(0, items.size() - rows));
        int textX = laneX + 20;
        int textW = Math.max(24, laneX + laneW - 8 - textX);
        for (int i = 0; i < rows; i++) {
            var todo = items.get(start + i);
            int ry = boxY + 20 + i * 12;
            String st = todo.status() == null ? "" : todo.status();
            switch (st) {
                case "completed" -> {
                    Ui.drawCheck(g, laneX + 9, ry + 2, Ui.STATUS_DONE);
                    Ui.draw(g, font, Ui.fit(font, todo.text(), textW), textX, ry, Ui.MUTED);
                }
                case "in_progress" -> {
                    Ui.dot(g, laneX + 9, ry + 2, pulse ? Ui.STATUS_WORKING : 0x8060a5fa);
                    Ui.drawBold(g, font, Ui.fitBold(font, todo.text(), textW), textX, ry, Ui.INK);
                }
                default -> {
                    int ix = laneX + 9, iy = ry + 2;
                    g.fill(ix + 1, iy, ix + 3, iy + 1, Ui.DIM);
                    g.fill(ix + 1, iy + 3, ix + 3, iy + 4, Ui.DIM);
                    g.fill(ix, iy + 1, ix + 1, iy + 3, Ui.DIM);
                    g.fill(ix + 3, iy + 1, ix + 4, iy + 3, Ui.DIM);
                    Ui.draw(g, font, Ui.fit(font, todo.text(), textW), textX, ry, Ui.PROSE);
                }
            }
        }
    }
}
