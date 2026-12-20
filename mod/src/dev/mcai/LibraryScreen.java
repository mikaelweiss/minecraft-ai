package dev.mcai;

import com.mojang.blaze3d.platform.InputConstants;
import com.mojang.blaze3d.platform.cursor.CursorTypes;
import dev.mcai.LibraryContents.Entry;
import fi.dy.masa.litematica.data.SchematicHolder;
import java.io.IOException;
import java.nio.file.Path;
import java.util.*;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.components.EditBox;
import net.minecraft.client.input.CharacterEvent;
import net.minecraft.client.input.KeyEvent;
import net.minecraft.client.input.MouseButtonEvent;
import net.minecraft.network.chat.Component;

final class LibraryScreen extends McaiScreen {
    private record Box(int x, int y, int w, int h) {
        boolean contains(double mx, double my) { return mx >= x && mx < x + w && my >= y && my < y + h; }
    }
    private record Item(Entry entry, Box box, Box actionBox, String action, String detail) {}
    private record Link(Path path, String label, Box box) {}
    private record Column(Path folder, Box box, int count, int visible) {}

    private final ChatPanel parent;
    private final List<Item> items = new ArrayList<>();
    private final List<Link> links = new ArrayList<>();
    private final List<Column> columns = new ArrayList<>();
    private final List<Ui.Btn> controls = new ArrayList<>();
    private final Map<Path, Double> offsets = new HashMap<>();
    private final LibraryPreviews previews = new LibraryPreviews();
    private LibraryContents contents;
    private Path dir, moving, dragScrollCol;
    private boolean loaded, columnView;
    private int page, pages, first, last, x, y, w, h, cx, cy, cw, ch, headerRight, ticks;
    private String query = "", status = "", footer = "";
    private double wheel, horizontal, dragScrollOffset;
    private EditBox search;
    private Box searchBox;
    private Item pressed;
    private double downX, downY;
    private boolean swallowInitialChar;
    private long swallowInitialCharUntil;

    LibraryScreen(ChatPanel parent) {
        this(parent, false);
    }

    LibraryScreen(ChatPanel parent, boolean swallowInitialChar) {
        super(Component.literal("Schematics"), false);
        this.parent = parent;
        columnView = parent.session.book.settings.libraryColumns;
        if (swallowInitialChar) {
            this.swallowInitialChar = true;
            this.swallowInitialCharUntil = System.currentTimeMillis() + 200L;
        }
    }

    @Override protected void init() {
        closePopover();
        search = null;
        searchBox = null;
        dragScrollCol = null;
        w = Math.min(700, width - 12);
        h = Math.min(440, height - 12);
        x = (width - w) / 2;
        y = (height - h) / 2;
        cx = x + 6;
        cy = y + 52;
        cw = w - 12;
        ch = h - 78;

        String doneLabel = moving == null ? "Done" : "Cancel";
        int doneW = Math.max(48, Ui.width(font, doneLabel) + 16);
        var doneBtn = btn(x + w - 8 - doneW, y + 5, doneW, 18, doneLabel,
            moving == null ? Ui.Kind.OUTLINE : Ui.Kind.GHOST, this::onClose);
        headerRight = doneBtn.getX() - 8;

        if (contents == null) {
            try {
                contents = new LibraryContents();
                dir = contents.library.root;
            } catch (IOException e) { status = e.getMessage(); return; }
            var sources = Placements.loaded().stream().map(p -> p.getSchematic().getFile())
                .filter(p -> p != null && p.toAbsolutePath().normalize().startsWith(Workspace.ROOT)).toList();
            Thread.startVirtualThread(() -> {
                try {
                    var paths = contents.library.copies(sources);
                    minecraft.execute(() -> {
                        contents.imported(paths);
                        if (minecraft.gui.screen() == this) refresh();
                    });
                } catch (IOException ex) { minecraft.execute(() -> status = "Cannot match placements: " + ex.getMessage()); }
            });
        }

        var toggle = btn(doneBtn.getX() - 24, y + 5, 20, 18, "", Ui.Kind.GHOST, this::switchView);
        toggle.icon = columnView ? Ui.Icon.SCHEMATICS : Ui.Icon.COLUMNS;
        toggle.setTooltip(tip(columnView ? "Grid view" : "Column view"));
        headerRight = toggle.getX() - 8;

        int toolbarY = y + 30;
        int searchLeft;
        if (moving == null) {
            int allW = Math.max(34, Ui.width(font, "All") + 16);
            int loadedW = Math.max(50, Ui.width(font, "Loaded") + 16);
            var allBtn = btn(x + 8, toolbarY, allW, 18, "All", Ui.Kind.OUTLINE, () -> browse(root(), false));
            allBtn.selected = !loaded;
            allBtn.active = loaded || !dir.equals(root());
            var loadedBtn = btn(x + 8 + allW + 4, toolbarY, loadedW, 18, "Loaded", Ui.Kind.OUTLINE, () -> browse(dir, true));
            loadedBtn.selected = loaded;
            loadedBtn.active = !loaded;
            searchLeft = loadedBtn.getX() + loadedBtn.getWidth() + 6;
        } else {
            int moveW = Math.max(76, Ui.width(font, "Move Here") + 18);
            var moveBtn = btn(x + 8, toolbarY, moveW, 18, "Move Here", Ui.Kind.PRIMARY, () -> move(moving, dir));
            searchLeft = moveBtn.getX() + moveBtn.getWidth() + 6;
        }

        int searchRight = x + w - 8;
        if (!loaded) {
            int folderW = Math.max(78, 8 + 13 + Ui.width(font, "New Folder") + 8);
            int folderX = searchRight - folderW;
            var newFolder = btn(folderX, toolbarY, folderW, 18, "New Folder", Ui.Kind.OUTLINE, () ->
                prompt(new Popover.Rect(folderX, toolbarY, folderW, 18), "New Folder", "", name -> {
                    contents.library.folder(dir, name);
                    query = "";
                    rebuildWidgets();
                }));
            newFolder.icon = Ui.Icon.PLUS;
            newFolder.leftAlign = true;
            searchRight = folderX - 6;
        }

        searchBox = new Box(searchLeft, toolbarY, Math.max(40, searchRight - searchLeft), 18);
        search = addRenderableWidget(new EditBox(uiFont(), searchBox.x + 6, searchBox.y + 5,
            Math.max(20, searchBox.w - 12), 14, Component.literal("Search")));
        search.setBordered(false);
        search.setTextShadow(false);
        search.setTextColor(Ui.INK);
        search.setTextColorUneditable(Ui.MUTED);
        search.setHint(Ui.text("Search…").withColor(Ui.DIM));
        search.setValue(query);
        search.setResponder(q -> {
            query = q.strip();
            page = 0;
            offsets.remove(dir);
            refresh();
        });
        refresh();
    }

    private Path root() { return contents.library.root; }

    private void switchView() {
        var book = parent.session.book;
        book.settings.libraryColumns = !columnView;
        try {
            book.saveSettings();
            columnView = !columnView;
            if (columnView) previews.close(minecraft);
            first = Integer.MAX_VALUE;
            page = 0;
            rebuildWidgets();
        } catch (IOException ex) {
            book.settings.libraryColumns = columnView;
            status = "Unable to save view";
        }
    }

    private void browse(Path folder, boolean showLoaded) {
        dir = folder;
        loaded = showLoaded;
        status = query = "";
        page = 0;
        first = Integer.MAX_VALUE;
        wheel = horizontal = 0;
        rebuildWidgets();
    }

    private void move(Path source, Path folder) {
        try {
            contents.move(source, folder, source.getFileName().toString());
            if (moving != null || dir.startsWith(source)) {
                moving = null;
                browse(folder, false);
            } else {
                status = "Moved to " + label(folder);
                refresh();
            }
        } catch (IOException e) { status = e.getMessage(); }
    }

    private List<Path> ancestors() {
        var paths = new ArrayList<Path>();
        for (Path p = dir; p != null && p.startsWith(root()); p = p.getParent()) paths.addFirst(p);
        return paths;
    }

    private String label(Path folder) {
        return folder.equals(root()) ? "Schematics" : folder.getFileName().toString();
    }

    private void breadcrumbs(List<Path> paths) {
        int right = headerRight;
        for (Path p : paths.reversed()) {
            int space = right - x - 8;
            if (space < 28) break;
            boolean current = p.equals(dir);
            int maxLabel = Math.min(space - 10, Math.max(75, w / 3));
            String text = current ? Ui.fitBold(font, label(p), maxLabel) : Ui.fit(font, label(p), maxLabel);
            int segW = (current ? Ui.boldWidth(font, text) : Ui.width(font, text)) + 10;
            links.add(new Link(p, text, new Box(right - segW, y + 5, segW, 18)));
            right -= segW + 10;
        }
        if (links.isEmpty()) return;
        int start = links.getLast().box.x;
        for (int i = 0; i < links.size(); i++) {
            var l = links.get(i);
            links.set(i, new Link(l.path, l.label, new Box(l.box.x - start + x + 8, l.box.y, l.box.w, l.box.h)));
        }
    }

    private void refresh() {
        controls.forEach(this::removeWidget);
        controls.clear();
        links.clear();
        items.clear();
        columns.clear();
        contents.updateLoaded();
        var paths = ancestors();
        if (!loaded) breadcrumbs(paths);
        try {
            if (columnView) layoutColumns(loaded ? List.of(dir) : paths);
            else layoutGrid();
        } catch (Exception ex) { status = ex.getMessage(); }
    }

    void updated() {
        previews.close(minecraft);
        refresh();
    }

    @Override public void tick() {
        if (contents != null && ++ticks % 10 == 0 && contents.updateLoaded()) refresh();
    }

    private void layoutGrid() throws IOException {
        var files = contents.files(dir, loaded, query, moving);
        int innerX = cx + 4, innerY = cy + 4, innerW = cw - 8, innerH = ch - 8;
        int gap = 4;
        int across = Math.max(2, (innerW + gap) / 96);
        int rows = Math.max(1, (innerH + gap) / 76);
        int cellW = (innerW - gap * (across - 1)) / across;
        int cellH = Math.min(110, (innerH - gap * (rows - 1)) / rows);
        int size = across * rows;
        pages = Math.max(1, Math.ceilDiv(files.size(), size));
        page = Math.clamp(page, 0, pages - 1);
        for (int n = 0; n < size && page * size + n < files.size(); n++) {
            var entry = files.get(page * size + n);
            var box = new Box(innerX + (n % across) * (cellW + gap), innerY + (n / across) * (cellH + gap), cellW, cellH);
            addItem(entry, box);
            if (!entry.folder() && entry.path() != null) previews.request(minecraft, entry.path());
        }
        footer = files.isEmpty() ? "No results" : (page + 1) + " / " + pages + " · " + files.size() + " items";
        arrows(page, pages - 1);
    }

    private void layoutColumns(List<Path> paths) throws IOException {
        int innerX = cx + 4, innerY = cy + 4, innerW = cw - 8, innerH = ch - 8;
        int gap = 4;
        int count = loaded ? 1 : Math.max(2, (innerW + gap) / 124);
        int colW = (innerW - gap * (count - 1)) / count;
        last = Math.max(0, paths.size() - count);
        first = Math.clamp(first, 0, last);
        for (int i = first; i < Math.min(paths.size(), first + count); i++) {
            var folder = paths.get(i);
            var box = new Box(innerX + (i - first) * (colW + gap), innerY, colW, innerH);
            boolean current = folder.equals(dir);
            var files = contents.files(folder, loaded, current ? query : "", moving);
            int row = current && !query.isBlank() || loaded ? 32 : 21;
            int listH = Math.max(1, box.h - 25);
            int visible = Math.max(1, listH / row);
            int maxOff = Math.max(0, files.size() - visible);
            int start = Math.clamp((int) Math.round(offsets.getOrDefault(folder, 0d)), 0, maxOff);
            boolean scrollable = files.size() > visible;
            int rowW = Math.max(24, box.w - 6 - (scrollable ? 6 : 0));
            columns.add(new Column(folder, box, files.size(), visible));
            for (int n = 0; n < visible && start + n < files.size(); n++) {
                var entry = files.get(start + n);
                addItem(entry, new Box(box.x + 3, box.y + 22 + n * row, rowW, row - 2));
            }
        }
        footer = moving == null ? "Drag to a folder or column" : "Choose a destination";
        arrows(first, last);
    }

    private void arrows(int offset, int limit) {
        if (limit == 0) return;
        var prev = btn(x + w - 106, y + h - 23, 47, 18, "Prev", Ui.Kind.OUTLINE, () -> turn(-1));
        var next = btn(x + w - 55, y + h - 23, 47, 18, "Next", Ui.Kind.OUTLINE, () -> turn(1));
        prev.active = offset > 0;
        next.active = offset < limit;
        controls.add(prev);
        controls.add(next);
    }

    private void turn(int delta) {
        if (columnView) first = Math.clamp(first + delta, 0, last);
        else page = Math.clamp(page + delta, 0, pages - 1);
        refresh();
    }

    private void addItem(Entry entry, Box box) {
        String action = entry.folder() ? "Open" : contents.placements(entry).isEmpty() ? "Load" : "Unload";
        String detail = loaded ? entry.detail() : entry.folder() ? "Folder" : action.equals("Unload") ? "Loaded" : "Litematic";
        if (!loaded && !query.isBlank() && entry.path().startsWith(dir))
            detail = "In " + (entry.path().getParent().equals(root()) ? label(root()) : root().relativize(entry.path().getParent()));
        if (columnView && entry.folder()) {
            items.add(new Item(entry, box, null, action, detail));
            return;
        }
        int btnW = Math.max(32, Ui.width(font, action) + 12);
        int inset = columnView ? 2 : 4;
        var actionBox = new Box(box.x + box.w - btnW - inset, box.y + inset, btnW, 15);
        var item = new Item(entry, box, actionBox, action, detail);
        items.add(item);
        controls.add(btn(actionBox.x, actionBox.y, actionBox.w, actionBox.h, action, Ui.Kind.CHIP, () -> activate(item)));
    }

    private void activate(Item item) {
        var entry = item.entry;
        if (entry.folder()) { browse(entry.path(), false); return; }
        contents.updateLoaded();
        var targets = contents.placements(entry);
        if (item.action.equals("Load")) {
            if (targets.isEmpty() && entry.schematic() == null) load(entry);
        } else if (targets.size() == 1) unload(targets.getFirst());
        else if (!targets.isEmpty()) {
            var options = new ArrayList<Popover.Entry>();
            for (var target : targets) {
                var p = target.placement();
                String title = p == null ? target.name() : target.detail() + " · " + p.getHashId().toString().substring(0, 8) + " · " + target.name();
                options.add(Popover.item(title, () -> { unload(target); refresh(); }));
            }
            var ab = item.actionBox;
            var anchor = new Popover.Rect(ab.x, ab.y, ab.w, ab.h);
            openPopover(Popover.menu(anchor, "Unload placement", options).alignRight());
            return;
        }
        refresh();
    }

    private void load(Entry entry) {
        var pos = Area.focus(minecraft).above();
        action("load", root().relativize(entry.path()).toString(), "" + pos.getX(), "" + pos.getY(), "" + pos.getZ());
    }

    private void unload(Entry target) {
        if (target.placement() != null) {
            if (Placements.loaded().stream().anyMatch(p -> p == target.placement()))
                action("unload", target.placement().getHashId().toString());
        } else if (Placements.loaded().stream().noneMatch(p -> p.getSchematic() == target.schematic())) {
            if (!SchematicHolder.getInstance().removeSchematic(target.schematic())) status = "Unable to unload schematic";
        }
    }

    private void prompt(Popover.Rect anchor, String title, String value, Popover.Save save) {
        openPopover(Popover.input(this, anchor, title, value, save));
    }

    private void manage(String action, String... args) throws IOException {
        try {
            Placements.manage(parent.session, action, List.of(args));
            status = "";
        } catch (RuntimeException e) { throw new IOException(e.getMessage()); }
    }

    private void action(String action, String... args) {
        try { manage(action, args); }
        catch (IOException e) { status = e.getMessage(); }
    }

    private void options(Entry entry, Popover.Rect anchor) {
        var options = new ArrayList<Popover.Entry>();
        var p = entry.placement();
        if (p != null) {
            String id = p.getHashId().toString();
            options.add(Popover.item(p.isEnabled() ? "Disable Placement" : "Enable Placement",
                () -> { action(p.isEnabled() ? "hide" : "show", id); refresh(); }));
            options.add(Popover.item("Move to Player", () -> {
                var d = minecraft.player.blockPosition().subtract(p.getOrigin());
                action("move", id, "" + d.getX(), "" + d.getY(), "" + d.getZ());
                refresh();
            }));
            options.add(Popover.item("Move to Coordinates", () -> prompt(anchor, "Placement origin (X Y Z)",
                p.getOrigin().toShortString().replace(",", ""), value -> {
                    var pos = value.split("[, ]+");
                    if (pos.length != 3) throw new IOException("Enter X Y Z");
                    manage("move", id, "" + (Integer.parseInt(pos[0]) - p.getOrigin().getX()),
                        "" + (Integer.parseInt(pos[1]) - p.getOrigin().getY()), "" + (Integer.parseInt(pos[2]) - p.getOrigin().getZ()));
                    refresh();
                })));
            options.add(Popover.item("Rotate 90°", () -> { action("rotate", id, "90"); refresh(); }));
            options.add(Popover.item("Unload", () -> { unload(entry); refresh(); }));
        } else if (loaded) {
            options.add(Popover.item("Unload", () -> { unload(entry); refresh(); }));
        } else {
            if (entry.folder()) options.add(Popover.item("Open", () -> browse(entry.path(), false)));
            else options.add(Popover.item("Load Schematic", () -> { load(entry); refresh(); }));
            options.add(Popover.item("Rename", () -> prompt(anchor, entry.folder() ? "Rename folder" : "Rename schematic",
                entry.name(), name -> {
                    Path path = entry.path();
                    contents.move(path, path.getParent(), name);
                    if (dir.startsWith(path)) dir = path.resolveSibling(name).resolve(path.relativize(dir));
                    query = "";
                    rebuildWidgets();
                })));
            options.add(Popover.item("Move", () -> { moving = entry.path(); browse(root(), false); }));
        }
        openPopover(Popover.menu(anchor, entry.name(), options));
    }

    private int columnThumbHeight(Column col) {
        int listH = Math.max(1, col.box.h - 25);
        return Math.max(14, listH * col.visible / Math.max(1, col.count));
    }

    private int columnThumbTop(Column col) {
        int listTop = col.box.y + 22;
        int listH = Math.max(1, col.box.h - 25);
        int maxOff = Math.max(1, col.count - col.visible);
        int thumbH = columnThumbHeight(col);
        double frac = Math.clamp(offsets.getOrDefault(col.folder, 0d) / maxOff, 0.0, 1.0);
        return listTop + (int) Math.round(frac * (listH - thumbH));
    }

    private void dragColumnThumb(Column col, double my) {
        int listTop = col.box.y + 22;
        int listH = Math.max(1, col.box.h - 25);
        int maxOff = Math.max(0, col.count - col.visible);
        int thumbH = columnThumbHeight(col);
        double frac = Math.clamp((my - dragScrollOffset - listTop) / Math.max(1, listH - thumbH), 0.0, 1.0);
        offsets.put(col.folder, frac * maxOff);
        refresh();
    }

    @Override boolean onMouseScrolled(double mx, double my, double dx, double dy) {
        if (contents == null) return false;
        if (!columnView) {
            wheel -= dy;
            if (Math.abs(wheel) >= 3) { turn(wheel > 0 ? 1 : -1); wheel = 0; }
        } else if (Math.abs(dx) > Math.abs(dy)) {
            horizontal -= dx;
            if (Math.abs(horizontal) >= 3) { turn(horizontal > 0 ? 1 : -1); horizontal = 0; }
        } else {
            for (var col : columns) if (col.box.contains(mx, my)) {
                double start = offsets.getOrDefault(col.folder, 0d);
                offsets.put(col.folder, Math.clamp(start - dy * .6, 0, Math.max(0, col.count - col.visible)));
                refresh();
                break;
            }
        }
        return true;
    }

    private Item itemAt(double mx, double my) {
        for (var item : items) if (item.box.contains(mx, my)) return item;
        return null;
    }

    private Path dropTarget(double mx, double my) {
        for (var link : links) if (link.box.contains(mx, my)) return link.path;
        var item = itemAt(mx, my);
        if (item != null && item.entry.folder()) return item.entry.path();
        for (var col : columns) if (col.box.contains(mx, my)) return col.folder;
        return null;
    }

    @Override boolean onKeyPressed(KeyEvent event) {
        swallowInitialChar = false;
        return super.onKeyPressed(event);
    }

    @Override boolean onCharTyped(CharacterEvent event) {
        if (swallowInitialChar && System.currentTimeMillis() <= swallowInitialCharUntil) {
            swallowInitialChar = false;
            return true;
        }
        swallowInitialChar = false;
        return super.onCharTyped(event);
    }

    @Override boolean onMouseClicked(MouseButtonEvent e, boolean twice) {
        if (e.button() == InputConstants.MOUSE_BUTTON_LEFT) {
            for (var col : columns) {
                if (col.count <= col.visible) continue;
                int listTop = col.box.y + 22;
                int listH = Math.max(1, col.box.h - 25);
                if (e.x() >= col.box.x + col.box.w - 9 && e.x() < col.box.x + col.box.w - 1
                        && e.y() >= listTop && e.y() < listTop + listH) {
                    dragScrollCol = col.folder;
                    int thumbH = columnThumbHeight(col);
                    dragScrollOffset = e.y() - columnThumbTop(col);
                    if (dragScrollOffset < 0 || dragScrollOffset > thumbH) dragScrollOffset = thumbH / 2.0;
                    dragColumnThumb(col, e.y());
                    return true;
                }
            }
        }
        if (super.onMouseClicked(e, twice)) return true;
        if (e.button() == InputConstants.MOUSE_BUTTON_LEFT && search != null && searchBox != null && searchBox.contains(e.x(), e.y())) {
            setFocused(search);
            return true;
        }
        if (e.button() == InputConstants.MOUSE_BUTTON_LEFT) {
            for (var link : links) if (link.box.contains(e.x(), e.y())) {
                browse(link.path, false);
                return true;
            }
        }
        var item = itemAt(e.x(), e.y());
        if (item == null) return false;
        if (e.button() == InputConstants.MOUSE_BUTTON_RIGHT && moving == null) {
            options(item.entry, Popover.Rect.point((int) e.x(), (int) e.y()));
            return true;
        }
        if (e.button() != InputConstants.MOUSE_BUTTON_LEFT) return false;
        pressed = item;
        downX = e.x();
        downY = e.y();
        setDragging(false);
        return true;
    }

    @Override boolean onMouseDragged(MouseButtonEvent e, double dx, double dy) {
        if (dragScrollCol != null) {
            for (var col : columns) if (col.folder.equals(dragScrollCol)) {
                dragColumnThumb(col, e.y());
                return true;
            }
            return true;
        }
        if (pressed == null) return super.onMouseDragged(e, dx, dy);
        if (!loaded && moving == null && Math.hypot(e.x() - downX, e.y() - downY) > 4) setDragging(true);
        return true;
    }

    @Override boolean onMouseReleased(MouseButtonEvent e) {
        if (dragScrollCol != null && e.button() == InputConstants.MOUSE_BUTTON_LEFT) {
            dragScrollCol = null;
            return true;
        }
        if (pressed == null || e.button() != InputConstants.MOUSE_BUTTON_LEFT) return super.onMouseReleased(e);
        var entry = pressed.entry;
        boolean dragged = isDragging();
        setDragging(false);
        pressed = null;
        if (dragged) {
            Path target = dropTarget(e.x(), e.y());
            if (target != null && !target.equals(entry.path().getParent())) move(entry.path(), target);
        } else {
            var item = itemAt(e.x(), e.y());
            if (item == null || !entry.equals(item.entry)) return true;
            if (entry.folder()) browse(entry.path(), false);
            else options(entry, Popover.Rect.point((int) e.x(), (int) e.y()));
        }
        return true;
    }

    @Override public void removed() {
        pressed = null;
        dragScrollCol = null;
        previews.close(minecraft);
    }

    @Override public void onClose() {
        if (moving != null) { moving = null; browse(root(), false); }
        else minecraft.gui.setScreen(parent);
    }

    @Override public boolean isPauseScreen() { return false; }

    private void drawItem(GuiGraphicsExtractor g, Item item, int mx, int my, Path target) {
        var b = item.box;
        var e = item.entry;
        boolean hover = b.contains(mx, my);
        boolean selected = e.folder() && dir.startsWith(e.path());
        boolean drop = e.folder() && e.path().equals(target);
        boolean isLoadedItem = !e.folder() && item.action.equals("Unload");
        int detailColor = item.detail.equals("Loaded") ? Ui.STATUS_DONE
            : item.detail.startsWith("Off · ") ? Ui.DIM : Ui.MUTED;
        if (hover) g.requestCursor(CursorTypes.POINTING_HAND);

        if (columnView) {
            int bg = drop ? Ui.DROP_BG : selected ? Ui.ACTIVE_ROW : hover ? Ui.HOVER : 0;
            int border = drop ? Ui.DROP_BORDER : selected ? Ui.ACTIVE_ROW_EDGE : 0;
            Ui.pill(g, b.x, b.y, b.w, b.h, bg, border);
            int textColor = (selected || hover) ? Ui.INK : Ui.PROSE;
            if (e.folder()) {
                Ui.drawFolderSmall(g, b.x + 6, b.y + 6, Ui.FOLDER);
                int room = Math.max(0, b.w - 31);
                Ui.draw(g, font, Ui.fit(font, e.name(), room), b.x + 19, b.y + 5, textColor);
                Ui.drawChevronRight(g, b.x + b.w - 8, b.y + 9, selected || hover ? Ui.INK : Ui.MUTED);
            } else {
                int textX = b.x + 6;
                if (isLoadedItem) {
                    Ui.dot(g, textX, b.y + 7, Ui.STATUS_DONE);
                    textX += 8;
                }
                int actionReserve = item.actionBox == null ? 6 : item.actionBox.w + 8;
                int room = Math.max(0, b.x + b.w - actionReserve - textX);
                Ui.draw(g, font, Ui.fit(font, e.name(), room), textX, b.y + 5, textColor);
            }
            if (b.h > 22) {
                Ui.draw(g, font, Ui.fit(font, item.detail, b.w - 12), b.x + 6, b.y + 18, detailColor);
            }
        } else {
            int bg = drop ? Ui.DROP_BG : selected ? Ui.ACTIVE_ROW : hover ? Ui.HOVER : Ui.CARD;
            int border = drop ? Ui.DROP_BORDER : selected ? Ui.ACTIVE_ROW_EDGE : hover ? Ui.BORDER_STRONG : Ui.BORDER;
            Ui.panel(g, b.x, b.y, b.w, b.h, bg, border);
            int mid = b.x + b.w / 2;
            int size = Math.max(16, b.h - 46);
            if (e.folder()) {
                Ui.drawFolder(g, mid, b.y + 21 + size / 2);
            } else {
                previews.draw(g, minecraft, e.path(), mid, b.y + 21, size);
            }
            Ui.draw(g, font, Ui.fit(font, e.name(), b.w - 10), b.x + 5, b.y + b.h - 22, Ui.INK);
            Ui.draw(g, font, Ui.fit(font, item.detail, b.w - 10), b.x + 5, b.y + b.h - 11, detailColor);
        }

        if (hover && pressed == null && (item.actionBox == null || !item.actionBox.contains(mx, my))) {
            g.setTooltipForNextFrame(font, Ui.text(e.name() + " · " + item.detail + (e.folder() ? " · Right-click for options" : "")), mx, my);
        }
    }

    @Override void draw(GuiGraphicsExtractor g, int mx, int my) {
        Ui.panel(g, x, y, w, h, Ui.FRAME, Ui.BORDER_STRONG);
        g.fill(x + 1, y + 26, x + w - 1, y + 27, Ui.DIVIDER);

        Path target = null;
        if (pressed != null && isDragging()) {
            var path = dropTarget(mx, my);
            if (contents.library.canDrop(pressed.entry.path(), path)) target = path;
        }

        if (loaded) {
            int titleX = x + 10;
            Ui.drawBold(g, font, "Loaded", titleX, y + 10, Ui.INK);
            int dimX = titleX + Ui.boldWidth(font, "Loaded");
            int dimRoom = Math.max(0, headerRight - dimX);
            String dim = " · " + Area.dimension(minecraft).replace("minecraft:", "");
            Ui.draw(g, font, Ui.fit(font, dim, dimRoom), dimX, y + 10, Ui.MUTED);
        } else {
            for (var link : links) {
                var b = link.box;
                boolean current = link.path.equals(dir);
                boolean hover = b.contains(mx, my);
                boolean drop = link.path.equals(target);
                if (drop) {
                    Ui.pill(g, b.x, b.y, b.w, b.h, Ui.DROP_BG, Ui.DROP_BORDER);
                } else if (hover && !current) {
                    Ui.pill(g, b.x, b.y, b.w, b.h, Ui.HOVER, 0);
                }
                if (hover && !current) g.requestCursor(CursorTypes.POINTING_HAND);
                if (current) {
                    Ui.drawBold(g, font, link.label, b.x + 5, b.y + 5, Ui.INK);
                } else {
                    Ui.draw(g, font, link.label, b.x + 5, b.y + 5, hover ? Ui.INK : Ui.MUTED);
                    Ui.drawChevronRight(g, b.x + b.w + 5, b.y + 9, Ui.DIM);
                }
            }
        }

        if (searchBox != null && search != null) {
            int border = search.isFocused() ? Ui.FOCUS_RING : Ui.BORDER_STRONG;
            Ui.panel(g, searchBox.x, searchBox.y, searchBox.w, searchBox.h, Ui.INPUT_BG, border);
            if (searchBox.contains(mx, my)) g.requestCursor(CursorTypes.IBEAM);
        }

        Ui.panel(g, cx, cy, cw, ch, Ui.CANVAS, Ui.BORDER_STRONG);

        for (var col : columns) {
            var b = col.box;
            Ui.panel(g, b.x, b.y, b.w, b.h, Ui.CARD, Ui.BORDER);
            g.fill(b.x + 2, b.y + 1, b.x + b.w - 2, b.y + 2, Ui.BUBBLE);
            g.fill(b.x + 1, b.y + 2, b.x + b.w - 1, b.y + 20, Ui.BUBBLE);
            g.fill(b.x + 1, b.y + 20, b.x + b.w - 1, b.y + 21, Ui.DIVIDER);
            boolean activeCol = loaded || col.folder.equals(dir);
            Ui.drawBold(g, font, Ui.fitBold(font, loaded ? "Loaded" : label(col.folder), b.w - 12),
                b.x + 6, b.y + 6, activeCol ? Ui.INK : Ui.MUTED);
            if (col.count == 0) Ui.draw(g, font, "Empty", b.x + 6, b.y + 27, Ui.DIM);
        }

        if (!columnView && items.isEmpty() && contents != null) {
            String empty = !query.isBlank() ? "No results" : loaded ? "No loaded schematics" : "This folder is empty";
            Ui.drawCentered(g, font, Ui.text(Ui.fit(font, empty, cw - 24)), cx + cw / 2, cy + ch / 2 - 4, Ui.MUTED);
        }

        for (var item : items) drawItem(g, item, mx, my, target);

        for (var col : columns) {
            var b = col.box;
            if (col.folder.equals(target)) Ui.panel(g, b.x, b.y, b.w, b.h, Ui.DROP_OVERLAY, Ui.DROP_BORDER);
            if (col.count > col.visible) {
                int listTop = b.y + 22;
                int listH = Math.max(1, b.h - 25);
                boolean thumbHot = col.folder.equals(dragScrollCol)
                    || (mx >= b.x + b.w - 9 && mx < b.x + b.w - 1 && my >= listTop && my < listTop + listH);
                Ui.fillRounded(g, b.x + b.w - 5, columnThumbTop(col), 3, columnThumbHeight(col),
                    thumbHot ? Ui.SCROLL_THUMB_ACTIVE : Ui.SCROLL_THUMB);
            }
        }

        String message = status.isBlank() ? footer : status;
        int footerColor = status.isBlank() ? Ui.MUTED
            : status.startsWith("Moved to ") ? Ui.STATUS_DONE : Ui.STATUS_ATTENTION;
        Ui.draw(g, font, Ui.fit(font, message, Math.max(40, w - 126)), x + 10, y + h - 18, footerColor);
        if (my >= y + h - 25 && !status.isBlank()) g.setTooltipForNextFrame(font, Ui.text(status), mx, my);

        drawWidgets(g, mx, my);

        if (pressed != null && isDragging()) {
            String name = Ui.fit(font, pressed.entry.name(), 120);
            int pillW = Ui.width(font, name) + 12;
            int left = Math.clamp(mx + 8, 4, Math.max(4, width - pillW - 4));
            int top = Math.clamp(my - 18, 4, Math.max(4, height - 20));
            Ui.panel(g, left, top, pillW, 16, Ui.POPOVER, Ui.BORDER_STRONG);
            Ui.draw(g, font, name, left + 6, top + 4, Ui.INK);
        }
    }
}
