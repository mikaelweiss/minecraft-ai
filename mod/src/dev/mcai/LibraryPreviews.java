package dev.mcai;

import java.nio.file.Path;
import java.util.*;
import java.util.concurrent.*;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.GuiGraphicsExtractor;
//? if >=26.4 {
import net.minecraft.client.renderer.texture.ExternalTextureProvider;
import net.minecraft.client.renderer.texture.TextureResources;
//?} else {
/*import net.minecraft.client.renderer.texture.DynamicTexture;
*///?}
import net.minecraft.resources.Identifier;

final class LibraryPreviews {
    private final Map<Path,Identifier> textures = new HashMap<>();
    private final Set<Path> pending = new HashSet<>();
    //? if >=26.4 {
    private final List<TextureResources> uploads = new ArrayList<>();
    //?}
    private ExecutorService worker;

    void request(Minecraft mc, Path path) {
        if (!pending.add(path)) return;
        if (worker==null) worker = Executors.newSingleThreadExecutor(Thread.ofVirtual().factory());
        var task = worker;
        task.submit(() -> {
            try {
                var image = new Thumbnail().render(path);
                mc.execute(() -> {
                    if (task != worker) { image.close(); return; }
                    var id = Identifier.fromNamespaceAndPath("mcai","preview/"+UUID.randomUUID());
                    //? if >=26.4 {
                    try (image) {
                        var texture = TextureResources.from2dImage(() -> "Schematic",image);
                        mc.getTextureManager().registerProvider(id,new ExternalTextureProvider(texture));
                        uploads.add(texture);
                    }
                    //?} else {
                    /*mc.getTextureManager().register(id,new DynamicTexture(() -> "Schematic",image));
                    *///?}
                    textures.put(path,id);
                });
            } catch (Exception ex) {
                mc.execute(() -> { if (task == worker) textures.put(path,null); });
            }
        });
    }

    void draw(GuiGraphicsExtractor g,Minecraft mc,Path path,int x,int y,int size) {
        var id = textures.get(path);
        if (id!=null) g.blit(id,x-size/2,y,x+size/2,y+size,0,1,0,1);
        else {
            String text = path==null || textures.containsKey(path) ? "No preview" : "Loading…";
            Ui.drawCentered(g, mc.font, Ui.text(text), x, y + size / 2 - 4, Ui.DIM);
        }
    }

    void close(Minecraft mc) {
        if (worker != null) worker.shutdownNow();
        worker = null;
        for (var id : textures.values()) if (id != null) mc.getTextureManager().release(id);
        //? if >=26.4 {
        // ExternalTextureProvider leaves its texture open on release.
        uploads.forEach(TextureResources::close);
        uploads.clear();
        //?}
        textures.clear();
        pending.clear();
    }
}
