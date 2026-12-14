package dev.mcai;

import fi.dy.masa.litematica.data.SchematicHolder;
import fi.dy.masa.litematica.schematic.placement.SchematicPlacement;
import java.io.IOException;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.*;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.components.Button;
import net.minecraft.client.gui.components.EditBox;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.input.MouseButtonEvent;
import net.minecraft.client.renderer.texture.DynamicTexture;
import net.minecraft.network.chat.Component;
import net.minecraft.resources.Identifier;

final class LibraryScreen extends Screen {
    record Tile(String name, Path path, boolean folder, SchematicPlacement placement) {}
    private final ChatPanel parent;
    private final List<Tile> tiles = new ArrayList<>();
    private final Map<Path,Identifier> textures = new HashMap<>();
    private final Set<Path> loadedFiles = new HashSet<>();
    private final Set<Path> pending = new HashSet<>();
    private ExecutorService worker;
    private Library library;
    private Path dir, moving;
    private boolean loaded;
    private int columns, page, rows, cell, x, y, w, h;
    private String query = "", status = "";
    private double wheel;

    LibraryScreen(ChatPanel parent) {
        super(Component.literal("Schematics"));
        this.parent = parent;
    }

    private Button button(int x, int y, int width, String label, Runnable action) {
        return addRenderableWidget(Button.builder(Component.literal(label), b -> action.run())
            .bounds(x,y,width,18).build());
    }

    @Override protected void init() {
        w = Math.min(660,width-12);
        h = Math.min(420,height-12);
        x = (width-w)/2;
        y = (height-h)/2;
        columns = Math.max(2,(w-16)/104);
        rows = Math.max(1,(h-85)/88);
        cell = (w-16)/columns;
        if (worker == null) worker = Executors.newSingleThreadExecutor(Thread.ofVirtual().factory());
        if (library == null) {
            try {
                library = new Library();
                dir = library.root;
                var chats = List.copyOf(parent.session.book.chats);
                var task = worker;
                task.submit(() -> {
                    try {
                        Library.importBuilds(chats);
                        minecraft.execute(() -> { if (task == worker) refresh(); });
                    } catch (Exception e) {
                        minecraft.execute(() -> { if (task == worker) status = "Import failed: " + e.getMessage(); });
                    }
                });
            } catch (IOException e) { status = e.getMessage(); return; }
        }
        if (moving == null) {
            button(x+8,y+23,40,"All",() -> browse(library.root,false)).active = loaded || !dir.equals(library.root);
            button(x+50,y+23,54,"Loaded",() -> browse(library.root,true)).active = !loaded;
        } else button(x+8,y+23,96,"Move Here",() -> {
            try {
                library.move(moving,dir,moving.getFileName().toString());
                moving = null;
                browse(dir,false);
            } catch (Exception ex) { status = ex.getMessage(); }
        });
        int end = x+w-8;
        if (!loaded) {
            end -= 77;
            button(end,y+23,77,"New Folder",() -> prompt("New Folder","",name -> library.folder(dir,name)));
        }
        var search = addRenderableWidget(new EditBox(font,x+110,y+23,end-x-116,18,Component.literal("Search")));
        search.setHint(Component.literal("Search"));
        search.setValue(query);
        search.setResponder(q -> { query = q; page = 0; refresh(); });
        if (!loaded && !dir.equals(library.root)) button(x+w-120,y+2,46,"Up",() -> browse(dir.getParent(),false));
        button(x+w-70,y+2,62,moving == null ? "Done" : "Cancel",this::onClose);
        button(x+w-106,y+h-25,47,"Prev",() -> turn(-1));
        button(x+w-55,y+h-25,47,"Next",() -> turn(1));
        refresh();
    }

    private void browse(Path folder, boolean showLoaded) {
        dir = folder;
        loaded = showLoaded;
        status = query = "";
        page = 0;
        rebuildWidgets();
    }

    private void refresh() {
        tiles.clear();
        loadedFiles.clear();
        for (var s : SchematicHolder.getInstance().getAllSchematics())
            if (s.getFile()!=null) loadedFiles.add(s.getFile().toAbsolutePath().normalize());
        try {
            if (loaded) {
                for (var p : Placements.loaded())
                    tiles.add(new Tile(p.getName(),p.getSchematic().getFile(),false,p));
                for (var s : SchematicHolder.getInstance().getAllSchematics())
                    if (Placements.loaded().stream().noneMatch(p -> p.getSchematic()==s))
                        tiles.add(new Tile(Objects.toString(s.getMetadata().getName(),"Schematic"),s.getFile(),false,null));
            } else {
                for (var file : library.list(dir,!query.isBlank())) {
                    boolean folder = Files.isDirectory(file);
                    if (moving != null && !folder) continue;
                    String name = file.getFileName().toString();
                    tiles.add(new Tile(folder ? name : name.substring(0,name.length()-Library.EXT.length()),file,folder,null));
                }
            }
            tiles.removeIf(t -> !t.name.toLowerCase(Locale.ROOT).contains(query.toLowerCase(Locale.ROOT)));
            turn(0);
        } catch (Exception e) { status = e.getMessage(); }
    }

    private int pages() { return Math.max(1,Math.ceilDiv(tiles.size(),columns*rows)); }
    private void turn(int delta) {
        page = Math.clamp(page+delta,0,pages()-1);
        for (int i=page*columns*rows;i<Math.min(tiles.size(),(page+1)*columns*rows);i++) {
            var tile = tiles.get(i);
            Path path = tile.path;
            if (tile.folder || path == null || !pending.add(path)) continue;
            var task = worker;
            task.submit(() -> {
                try {
                    var image = new Thumbnail().render(path);
                    minecraft.execute(() -> {
                        if (task != worker) { image.close(); return; }
                        var id = Identifier.fromNamespaceAndPath("mcai","preview/"+UUID.randomUUID());
                        minecraft.getTextureManager().register(id,new DynamicTexture(() -> "Schematic",image));
                        textures.put(path,id);
                    });
                } catch (Exception ex) {
                    minecraft.execute(() -> { if (task == worker) textures.put(path,null); });
                }
            });
        }
    }

    private void prompt(String title, String value, TextPrompt.Save save) {
        minecraft.gui.setScreen(new TextPrompt(this,title,value,save));
    }

    private void manage(String action, String... args) throws IOException {
        try {
            Placements.manage(parent.session, action, List.of(args));
            status = "";
        } catch (RuntimeException e) { throw new IOException(e.getMessage()); }
    }

    private void action(String action, String... args) {
        try { manage(action,args); }
        catch (IOException e) { status = e.getMessage(); }
    }

    private void open(Tile tile) {
        if (tile.folder) { browse(tile.path,false); return; }
        var options = new ArrayList<Picker.Option>();
        var p = tile.placement;
        if (p != null) {
            String id = p.getHashId().toString();
            options.add(new Picker.Option(p.isEnabled() ? "Disable Placement" : "Enable Placement",
                () -> action(p.isEnabled() ? "hide" : "show",id)));
            options.add(new Picker.Option("Move to Player",() -> {
                var d = minecraft.player.blockPosition().subtract(p.getOrigin());
                action("move",id,""+d.getX(),""+d.getY(),""+d.getZ());
            }));
            options.add(new Picker.Option("Move to Coordinates",() -> prompt("Placement origin (X Y Z)",
                p.getOrigin().toShortString().replace(",",""), value -> {
                    var pos = value.split("[, ]+");
                    if (pos.length != 3) throw new IOException("Enter X Y Z");
                    manage("move",id,""+(Integer.parseInt(pos[0])-p.getOrigin().getX()),
                        ""+(Integer.parseInt(pos[1])-p.getOrigin().getY()),""+(Integer.parseInt(pos[2])-p.getOrigin().getZ()));
                })));
            options.add(new Picker.Option("Rotate 90°",() -> action("rotate",id,"90")));
            options.add(new Picker.Option("Unload",() -> action("unload",id)));
        } else if (tile.path != null && tile.path.toAbsolutePath().normalize().startsWith(library.root)) {
            options.add(new Picker.Option("Load Schematic",() -> {
                var pos = Area.focus(minecraft).above();
                action("load",library.root.relativize(tile.path.toAbsolutePath()).toString(),""+pos.getX(),""+pos.getY(),""+pos.getZ());
            }));
            options.add(new Picker.Option("Rename",() -> prompt("Rename schematic",tile.name,
                name -> library.move(tile.path,tile.path.getParent(),name))));
            options.add(new Picker.Option("Move",() -> { moving = tile.path; browse(library.root,false); }));
        }
        if (options.isEmpty()) { status = "Manage this in Litematica"; return; }
        minecraft.gui.setScreen(new Picker(this,font.plainSubstrByWidth(tile.name,Math.min(330,width-44)),options));
    }

    @Override public boolean mouseScrolled(double mx,double my,double dx,double dy) {
        wheel -= dy;
        if (Math.abs(wheel)>=3) { turn(wheel>0 ? 1 : -1); wheel = 0; }
        return true;
    }

    @Override public boolean mouseClicked(MouseButtonEvent e, boolean twice) {
        int col = (int)Math.floor((e.x()-x-8)/cell), row = (int)Math.floor((e.y()-y-47)/88);
        int i = page*columns*rows+row*columns+col;
        if (e.button()==0 && col>=0 && col<columns && row>=0 && row<rows && i<tiles.size()) {
            open(tiles.get(i));
            return true;
        }
        return super.mouseClicked(e,twice);
    }

    @Override public void removed() {
        if (worker != null) worker.shutdownNow();
        worker = null;
        for (var id : textures.values()) if (id != null) minecraft.getTextureManager().release(id);
        textures.clear();
        pending.clear();
    }

    @Override public void onClose() {
        if (moving != null) { moving = null; browse(library.root,false); }
        else minecraft.gui.setScreen(parent);
    }
    @Override public boolean isPauseScreen() { return false; }
    @Override public void extractBackground(GuiGraphicsExtractor g,int mx,int my,float delta) {}

    @Override public void extractRenderState(GuiGraphicsExtractor g,int mx,int my,float delta) {
        g.fill(x,y,x+w,y+h,0xf509101a);
        String heading = moving != null ? "Move to" : "Schematics";
        if (dir != null && !dir.equals(library.root)) heading += " / " + library.root.relativize(dir);
        if (loaded) heading += " · " + Area.dimension(minecraft).replace("minecraft:","");
        g.text(font,font.plainSubstrByWidth(heading,w-133),x+9,y+7,0xff91ffda);
        for (int n=0;n<columns*rows && page*columns*rows+n<tiles.size();n++) {
            var tile = tiles.get(page*columns*rows+n);
            int a = x+8+n%columns*cell,b = y+47+n/columns*88;
            boolean hover = mx>=a && mx<a+cell && my>=b && my<b+88;
            g.fill(a,b,a+cell-3,b+85,hover ? 0xff31445a : 0xff172434);
            int mid = a+cell/2;
            if (tile.folder) {
                g.fill(mid-19,b+16,mid-4,b+24,0xffba8947);
                g.fill(mid-19,b+20,mid+19,b+44,0xffdcab59);
                g.fill(mid-19,b+25,mid+19,b+44,0xffffd980);
            } else {
                var id = textures.get(tile.path);
                if (id != null) g.blit(id,mid-30,b+1,mid+30,b+61,0,1,0,1);
                else g.text(font,previewStatus(tile),a+6,b+25,0xffa6bbd2);
            }
            var p = tile.placement;
            String subtitle = tile.folder ? "Folder" : p == null ? (loaded || loadedFiles.contains(tile.path) ? "Loaded" : "Litematic")
                : (p.isEnabled() ? "" : "Off · ") + p.getOrigin().toShortString();
            g.text(font,font.plainSubstrByWidth(tile.name,cell-12),a+5,b+62,0xfff2f5fb);
            g.text(font,font.plainSubstrByWidth(subtitle,cell-12),a+5,b+73,0xff91ffda);
            if (hover) g.setTooltipForNextFrame(font,Component.literal(tile.name + (p == null ? "" : " · " + subtitle)),mx,my);
        }
        String info = tiles.isEmpty() ? "No results" : (page+1)+" / "+pages()+" · "+tiles.size()+" items";
        g.text(font,font.plainSubstrByWidth(status.isBlank() ? info : status,w-122),x+9,y+h-19,
            status.isBlank() ? 0xffa6bbd2 : 0xffff9999);
        super.extractRenderState(g,mx,my,delta);
    }

    private String previewStatus(Tile t) {
        return t.path == null || textures.containsKey(t.path) ? "No preview" : "Loading…";
    }
}
