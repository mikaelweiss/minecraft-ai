package dev.mcai;

import com.mojang.blaze3d.platform.InputConstants;
import dev.mcai.LibraryContents.Entry;
import fi.dy.masa.litematica.data.SchematicHolder;
import java.io.IOException;
import java.nio.file.Path;
import java.util.*;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.components.Button;
import net.minecraft.client.gui.components.EditBox;
import net.minecraft.client.gui.components.Tooltip;
import net.minecraft.client.input.CharacterEvent;
import net.minecraft.client.input.KeyEvent;
import net.minecraft.client.input.MouseButtonEvent;
import net.minecraft.network.chat.Component;

final class LibraryScreen extends McaiScreen {
    private record Box(int x, int y, int w, int h) {
        boolean contains(double mx,double my) { return mx>=x && mx<x+w && my>=y && my<y+h; }
        void fill(GuiGraphicsExtractor g,int color) { g.fill(x,y,x+w,y+h,color); }
    }
    private record Item(Entry entry, Box box, String action, String detail) {}
    private record Link(Path path, String label, Box box) {}
    private record Column(Path folder, Box box, int count, int visible) {}

    private final ChatPanel parent;
    private final List<Item> items = new ArrayList<>();
    private final List<Link> links = new ArrayList<>();
    private final List<Column> columns = new ArrayList<>();
    private final List<Button> controls = new ArrayList<>();
    private final Map<Path,Double> offsets = new HashMap<>();
    private final LibraryPreviews previews = new LibraryPreviews();
    private LibraryContents contents;
    private Path dir, moving;
    private boolean loaded, columnView;
    private int page, pages, first, last, x, y, w, h, ticks;
    private String query = "", status = "", footer = "";
    private double wheel, horizontal;
    private Button toggle;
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

    private Button button(int x,int y,int width,String label,Runnable action) {
        return addRenderableWidget(Button.builder(Component.literal(label), b -> action.run())
            .bounds(x,y,width,18).build());
    }

    @Override protected void init() {
        closePopover();
        w = Math.min(700,width-12);
        h = Math.min(440,height-12);
        x = (width-w)/2;
        y = (height-h)/2;
        button(x+w-61,y+3,53,moving == null ? "Done" : "Cancel",this::onClose);
        if (contents == null) {
            try {
                contents = new LibraryContents();
                dir = contents.library.root;
            } catch (IOException e) { status = e.getMessage(); return; }
            var sources = Placements.loaded().stream().map(p -> p.getSchematic().getFile())
                .filter(p -> p!=null && p.toAbsolutePath().normalize().startsWith(Workspace.ROOT)).toList();
            Thread.startVirtualThread(() -> {
                try {
                    var paths = contents.library.copies(sources);
                    minecraft.execute(() -> {
                        contents.imported(paths);
                        if (minecraft.gui.screen()==this) refresh();
                    });
                } catch (IOException ex) { minecraft.execute(() -> status = "Cannot match placements: " + ex.getMessage()); }
            });
        }
        toggle = button(x+w-84,y+3,20,"",this::switchView);
        toggle.setTooltip(Tooltip.create(Component.literal(columnView ? "Grid view" : "Column view")));
        if (moving == null) {
            button(x+8,y+25,36,"All",() -> browse(root(),false)).active = loaded || !dir.equals(root());
            button(x+46,y+25,54,"Loaded",() -> browse(dir,true)).active = !loaded;
        } else button(x+8,y+25,92,"Move Here",() -> move(moving,dir));
        int end = x+w-8;
        if (!loaded) {
            end -= 77;
            int folderX = end;
            button(folderX,y+25,77,"New Folder",() -> prompt(new Popover.Rect(folderX,y+25,77,18),"New Folder","",name -> {
                contents.library.folder(dir,name);
                query = "";
                rebuildWidgets();
            }));
        }
        var search = addRenderableWidget(new EditBox(font,x+106,y+25,end-x-112,18,Component.literal("Search")));
        search.setHint(Component.literal("Search"));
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

    private void browse(Path folder,boolean showLoaded) {
        dir = folder;
        loaded = showLoaded;
        status = query = "";
        page = 0;
        first = Integer.MAX_VALUE;
        wheel = horizontal = 0;
        rebuildWidgets();
    }

    private void move(Path source,Path folder) {
        try {
            contents.move(source,folder,source.getFileName().toString());
            if (moving != null || dir.startsWith(source)) {
                moving = null;
                browse(folder,false);
            } else {
                status = "Moved to " + label(folder);
                refresh();
            }
        } catch (IOException e) { status = e.getMessage(); }
    }

    private List<Path> ancestors() {
        var paths = new ArrayList<Path>();
        for (Path p=dir;p!=null && p.startsWith(root());p=p.getParent()) paths.addFirst(p);
        return paths;
    }

    private String label(Path folder) {
        return folder.equals(root()) ? "Schematics" : folder.getFileName().toString();
    }

    private String fit(String text,int width) {
        return font.width(text)<=width ? text : font.plainSubstrByWidth(text,Math.max(0,width-8))+"…";
    }

    private void breadcrumbs(List<Path> paths) {
        int right = x+w-90;
        for (Path p : paths.reversed()) {
            int space = right-x-8;
            if (space<28) break;
            String text = fit(label(p),Math.min(space-6,Math.max(75,w/3)));
            int width = font.width(text)+6;
            links.add(new Link(p,text,new Box(right-width,y+3,width,18)));
            right -= width+8;
        }
        int start = links.getLast().box.x;
        for (int i=0;i<links.size();i++) {
            var l = links.get(i);
            links.set(i,new Link(l.path,l.label,new Box(l.box.x-start+x+8,l.box.y,l.box.w,l.box.h)));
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
        if (contents != null && ++ticks%10==0 && contents.updateLoaded()) refresh();
    }

    private void layoutGrid() throws IOException {
        var files = contents.files(dir,loaded,query,moving);
        int across = Math.max(2,(w-16)/96);
        int rows = Math.max(1,(h-76)/74);
        int cell = (w-16)/across;
        int height = Math.min(110,(h-76)/rows);
        int size = across*rows;
        pages = Math.max(1,Math.ceilDiv(files.size(),size));
        page = Math.clamp(page,0,pages-1);
        for (int n=0;n<size && page*size+n<files.size();n++) {
            var entry = files.get(page*size+n);
            var box = new Box(x+8+n%across*cell,y+48+n/across*height,cell-3,height-3);
            addItem(entry,box);
            if (!entry.folder() && entry.path()!=null) previews.request(minecraft,entry.path());
        }
        footer = files.isEmpty() ? "No results" : (page+1)+" / "+pages+" · "+files.size()+" items";
        arrows(page,pages-1);
    }

    private void layoutColumns(List<Path> paths) throws IOException {
        int count = loaded ? 1 : Math.max(2,(w-16)/120);
        int width = (w-16)/count;
        last = Math.max(0,paths.size()-count);
        first = Math.clamp(first,0,last);
        for (int i=first;i<Math.min(paths.size(),first+count);i++) {
            var folder = paths.get(i);
            var box = new Box(x+8+(i-first)*width,y+48,width-2,h-78);
            boolean current = folder.equals(dir);
            var files = contents.files(folder,loaded,current ? query : "",moving);
            int row = current && !query.isBlank() || loaded ? 30 : 20;
            int visible = (box.h-19)/row;
            int start = Math.clamp(offsets.getOrDefault(folder,0d).intValue(),0,Math.max(0,files.size()-visible));
            columns.add(new Column(folder,box,files.size(),visible));
            for (int n=0;n<visible && start+n<files.size();n++) {
                var entry = files.get(start+n);
                addItem(entry,new Box(box.x,box.y+19+n*row,box.w,row-1));
            }
        }
        footer = moving == null ? "Drag to a folder or column" : "Choose a destination";
        arrows(first,last);
    }

    private void arrows(int offset,int limit) {
        if (limit==0) return;
        var prev = button(x+w-106,y+h-24,47,"Prev",() -> turn(-1));
        var next = button(x+w-55,y+h-24,47,"Next",() -> turn(1));
        prev.active = offset>0;
        next.active = offset<limit;
        controls.add(prev);
        controls.add(next);
    }

    private void turn(int delta) {
        if (columnView) first = Math.clamp(first+delta,0,last);
        else page = Math.clamp(page+delta,0,pages-1);
        refresh();
    }

    private void addItem(Entry entry,Box box) {
        String action = entry.folder() ? "Open" : contents.placements(entry).isEmpty() ? "Load" : "Unload";
        String detail = loaded ? entry.detail() : entry.folder() ? "Folder" : action.equals("Unload") ? "Loaded" : "Litematic";
        if (!loaded && !query.isBlank() && entry.path().startsWith(dir))
            detail = "In " + (entry.path().getParent().equals(root()) ? label(root()) : root().relativize(entry.path().getParent()));
        var item = new Item(entry,box,action,detail);
        items.add(item);
        if (columnView && entry.folder()) return;
        int width = font.width(action)+10;
        var b = Button.builder(Component.literal(action), unused -> activate(item))
            .bounds(box.x+box.w-width-2,box.y+2,width,15).build();
        controls.add(addRenderableWidget(b));
    }

    private void activate(Item item) {
        var entry = item.entry;
        if (entry.folder()) { browse(entry.path(),false); return; }
        contents.updateLoaded();
        var targets = contents.placements(entry);
        if (item.action.equals("Load")) {
            if (targets.isEmpty() && entry.schematic()==null) load(entry);
        } else if (targets.size()==1) unload(targets.getFirst());
        else if (!targets.isEmpty()) {
            var options = new ArrayList<Popover.Entry>();
            for (var target : targets) {
                var p = target.placement();
                String title = p==null ? target.name() : target.detail()+" · "+p.getHashId().toString().substring(0,8)+" · "+target.name();
                options.add(Popover.item(title,() -> { unload(target); refresh(); }));
            }
            int actionW = font.width(item.action)+10;
            var anchor = new Popover.Rect(item.box.x+item.box.w-actionW-2,item.box.y+2,actionW,15);
            openPopover(Popover.menu(anchor,"Unload placement",options).alignRight());
            return;
        }
        refresh();
    }

    private void load(Entry entry) {
        var pos = Area.focus(minecraft).above();
        action("load",root().relativize(entry.path()).toString(),""+pos.getX(),""+pos.getY(),""+pos.getZ());
    }

    private void unload(Entry target) {
        if (target.placement()!=null) {
            if (Placements.loaded().stream().anyMatch(p -> p==target.placement()))
                action("unload",target.placement().getHashId().toString());
        } else if (Placements.loaded().stream().noneMatch(p -> p.getSchematic()==target.schematic())) {
            if (!SchematicHolder.getInstance().removeSchematic(target.schematic())) status = "Unable to unload schematic";
        }
    }

    private void prompt(Popover.Rect anchor,String title,String value,Popover.Save save) {
        openPopover(Popover.input(this,anchor,title,value,save));
    }

    private void manage(String action,String... args) throws IOException {
        try {
            Placements.manage(parent.session,action,List.of(args));
            status = "";
        } catch (RuntimeException e) { throw new IOException(e.getMessage()); }
    }

    private void action(String action,String... args) {
        try { manage(action,args); }
        catch (IOException e) { status = e.getMessage(); }
    }

    private void options(Entry entry,Popover.Rect anchor) {
        var options = new ArrayList<Popover.Entry>();
        var p = entry.placement();
        if (p!=null) {
            String id = p.getHashId().toString();
            options.add(Popover.item(p.isEnabled() ? "Disable Placement" : "Enable Placement",
                () -> { action(p.isEnabled() ? "hide" : "show",id); refresh(); }));
            options.add(Popover.item("Move to Player",() -> {
                var d = minecraft.player.blockPosition().subtract(p.getOrigin());
                action("move",id,""+d.getX(),""+d.getY(),""+d.getZ());
                refresh();
            }));
            options.add(Popover.item("Move to Coordinates",() -> prompt(anchor,"Placement origin (X Y Z)",
                p.getOrigin().toShortString().replace(",",""),value -> {
                    var pos = value.split("[, ]+");
                    if (pos.length!=3) throw new IOException("Enter X Y Z");
                    manage("move",id,""+(Integer.parseInt(pos[0])-p.getOrigin().getX()),
                        ""+(Integer.parseInt(pos[1])-p.getOrigin().getY()),""+(Integer.parseInt(pos[2])-p.getOrigin().getZ()));
                    refresh();
                })));
            options.add(Popover.item("Rotate 90°",() -> { action("rotate",id,"90"); refresh(); }));
            options.add(Popover.item("Unload",() -> { unload(entry); refresh(); }));
        } else if (loaded) {
            options.add(Popover.item("Unload",() -> { unload(entry); refresh(); }));
        } else {
            if (entry.folder()) options.add(Popover.item("Open",() -> browse(entry.path(),false)));
            else options.add(Popover.item("Load Schematic",() -> { load(entry); refresh(); }));
            options.add(Popover.item("Rename",() -> prompt(anchor,entry.folder() ? "Rename folder" : "Rename schematic",
                entry.name(),name -> {
                    Path path = entry.path();
                    contents.move(path,path.getParent(),name);
                    if (dir.startsWith(path)) dir = path.resolveSibling(name).resolve(path.relativize(dir));
                    query = "";
                    rebuildWidgets();
                })));
            options.add(Popover.item("Move",() -> { moving = entry.path(); browse(root(),false); }));
        }
        openPopover(Popover.menu(anchor,entry.name(),options));
    }

    @Override boolean onMouseScrolled(double mx,double my,double dx,double dy) {
        if (!columnView) {
            wheel -= dy;
            if (Math.abs(wheel)>=3) { turn(wheel>0 ? 1 : -1); wheel = 0; }
        } else if (Math.abs(dx)>Math.abs(dy)) {
            horizontal -= dx;
            if (Math.abs(horizontal)>=3) { turn(horizontal>0 ? 1 : -1); horizontal = 0; }
        } else {
            for (var col : columns) if (col.box.contains(mx,my)) {
                double start = offsets.getOrDefault(col.folder,0d);
                offsets.put(col.folder,Math.clamp(start-dy*.6,0,Math.max(0,col.count-col.visible)));
                refresh();
                break;
            }
        }
        return true;
    }

    private Item itemAt(double mx,double my) {
        for (var item : items) if (item.box.contains(mx,my)) return item;
        return null;
    }

    private Path dropTarget(double mx,double my) {
        for (var link : links) if (link.box.contains(mx,my)) return link.path;
        var item = itemAt(mx,my);
        if (item!=null && item.entry.folder()) return item.entry.path();
        for (var col : columns) if (col.box.contains(mx,my)) return col.folder;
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

    @Override boolean onMouseClicked(MouseButtonEvent e,boolean twice) {
        if (super.onMouseClicked(e,twice)) return true;
        if (e.button()==InputConstants.MOUSE_BUTTON_LEFT) {
            for (var link : links) if (link.box.contains(e.x(),e.y())) {
                browse(link.path,false);
                return true;
            }
        }
        var item = itemAt(e.x(),e.y());
        if (item==null) return false;
        if (e.button()==InputConstants.MOUSE_BUTTON_RIGHT && moving==null) {
            options(item.entry,Popover.Rect.point((int) e.x(),(int) e.y()));
            return true;
        }
        if (e.button()!=InputConstants.MOUSE_BUTTON_LEFT) return false;
        pressed = item;
        downX = e.x();
        downY = e.y();
        setDragging(false);
        return true;
    }

    @Override boolean onMouseDragged(MouseButtonEvent e,double dx,double dy) {
        if (pressed==null) return super.onMouseDragged(e,dx,dy);
        if (!loaded && moving==null && Math.hypot(e.x()-downX,e.y()-downY)>4) setDragging(true);
        return true;
    }

    @Override boolean onMouseReleased(MouseButtonEvent e) {
        if (pressed==null || e.button()!=InputConstants.MOUSE_BUTTON_LEFT) return super.onMouseReleased(e);
        var entry = pressed.entry;
        boolean dragged = isDragging();
        setDragging(false);
        pressed = null;
        if (dragged) {
            Path target = dropTarget(e.x(),e.y());
            if (target!=null && !target.equals(entry.path().getParent())) move(entry.path(),target);
        } else {
            var item = itemAt(e.x(),e.y());
            if (item==null || !entry.equals(item.entry)) return true;
            if (entry.folder()) browse(entry.path(),false);
            else options(entry,Popover.Rect.point((int) e.x(),(int) e.y()));
        }
        return true;
    }

    @Override public void removed() {
        pressed = null;
        previews.close(minecraft);
    }

    @Override public void onClose() {
        if (moving!=null) { moving = null; browse(root(),false); }
        else minecraft.gui.setScreen(parent);
    }
    @Override public boolean isPauseScreen() { return false; }

    private void drawItem(GuiGraphicsExtractor g,Item item,int mx,int my,Path target) {
        var b = item.box;
        var e = item.entry;
        boolean hover = b.contains(mx,my);
        boolean selected = e.folder() && dir.startsWith(e.path());
        boolean drop = e.folder() && e.path().equals(target);
        b.fill(g,drop ? 0xff20674f : selected ? 0xff29506a : hover ? 0xff31445a : 0xff172434);
        if (columnView) {
            int room = b.w-(e.folder() ? 21 : font.width(item.action)+20);
            g.text(font,fit(e.name(),room),b.x+5,b.y+6,e.folder() ? 0xffffd980 : 0xfff2f5fb);
            if (e.folder()) g.text(font,">",b.x+b.w-11,b.y+6,0xffffd980);
            if (b.h>20) g.text(font,fit(item.detail,b.w-10),b.x+5,b.y+17,0xff91ffda);
        } else {
            int mid = b.x+b.w/2;
            int size = b.h-40;
            if (e.folder()) {
                int top = b.y+19+size/2-12;
                g.fill(mid-17,top,mid-4,top+6,0xffba8947);
                g.fill(mid-17,top+4,mid+17,top+24,0xffdcab59);
                g.fill(mid-17,top+9,mid+17,top+24,0xffffd980);
            } else previews.draw(g,minecraft,e.path(),mid,b.y+18,size);
            g.text(font,fit(e.name(),b.w-10),b.x+5,b.y+b.h-22,0xfff2f5fb);
            g.text(font,fit(item.detail,b.w-10),b.x+5,b.y+b.h-11,0xff91ffda);
        }
        if (hover && pressed==null && (e.folder() || mx<b.x+b.w-51 || my>b.y+18))
            g.setTooltipForNextFrame(font,Component.literal(e.name()+" · "+item.detail+(e.folder() ? " · Right-click for options" : "")),mx,my);
    }

    @Override void draw(GuiGraphicsExtractor g, int mx, int my) {
        g.fill(x,y,x+w,y+h,0xf509101a);
        Path target = null;
        if (pressed!=null && isDragging()) {
            var path = dropTarget(mx,my);
            if (contents.library.canDrop(pressed.entry.path(),path)) target = path;
        }
        if (loaded) g.text(font,"Loaded · "+Area.dimension(minecraft).replace("minecraft:",""),x+9,y+8,0xff91ffda);
        for (var link : links) {
            var b = link.box;
            if (link.path.equals(target)) b.fill(g,0xff20674f);
            if (b.contains(mx,my)) b.fill(g,0x4539778d);
            g.text(font,link.label,b.x+3,b.y+5,0xff91ffda);
            if (!link.path.equals(dir)) g.text(font,">",b.x+b.w+1,b.y+5,0xffa6bbd2);
        }
        for (var col : columns) {
            var b = col.box;
            b.fill(g,0xff101928);
            g.fill(b.x,b.y,b.x+b.w,b.y+18,0xff243649);
            g.text(font,fit(loaded ? "Loaded" : label(col.folder),b.w-10),b.x+5,b.y+5,0xff91ffda);
            if (col.count==0) g.text(font,"Empty",b.x+5,b.y+25,0xffa6bbd2);
        }
        for (var item : items) drawItem(g,item,mx,my,target);
        for (var col : columns) {
            var b = col.box;
            if (col.folder.equals(target)) b.fill(g,0x5549dfa9);
            if (col.count>col.visible) {
                int top = b.y+19+(int)((b.h-19)*offsets.getOrDefault(col.folder,0d)/col.count);
                g.fill(b.x+b.w-2,top,b.x+b.w,top+Math.max(4,(b.h-19)*col.visible/col.count),0xff91ffda);
            }
        }
        String message = status.isBlank() ? footer : status;
        g.text(font,fit(message,w-122),x+9,y+h-18,status.isBlank() ? 0xffa6bbd2 : 0xffffc080);
        if (my>=y+h-25 && !status.isBlank()) g.setTooltipForNextFrame(font,Component.literal(status),mx,my);
        drawWidgets(g, mx, my);
        if (toggle!=null) {
            int a = toggle.getX()+4, b = toggle.getY()+4;
            if (columnView) {
                for (int i=0;i<2;i++) for (int j=0;j<2;j++) g.fill(a+7*i,b+6*j,a+7*i+5,b+6*j+4,0xfff2f5fb);
            } else {
                for (int i=0;i<3;i++) g.fill(a+5*i,b,a+5*i+3,b+10,0xfff2f5fb);
            }
        }
        if (pressed!=null && isDragging()) {
            String name = fit(pressed.entry.name(),120);
            int left = Math.min(mx+7,width-font.width(name)-12);
            g.fill(left,my-14,left+font.width(name)+8,my+1,0xff284356);
            g.text(font,name,left+4,my-11,0xffffffff);
        }
    }
}
