package dev.mcai;

import java.io.IOException;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.components.Button;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.network.chat.Component;

final class SettingsScreen extends Screen {
    private final ChatPanel parent;
    private final Chats book;
    private String error = "";

    SettingsScreen(ChatPanel parent) {
        super(Component.literal("Settings"));
        this.parent = parent;
        book = parent.session.book;
    }

    private Component toggleLabel() {
        return Component.literal("Bypass permissions: " + (book.settings.bypass ? "On" : "Off"));
    }

    @Override protected void init() {
        int x = width/2-120, y = height/2;
        addRenderableWidget(Button.builder(toggleLabel(), b -> {
            book.settings.bypass = !book.settings.bypass;
            try {
                book.saveSettings();
                b.setMessage(toggleLabel());
            } catch (IOException e) {
                book.settings.bypass = !book.settings.bypass;
                error = "Unable to save settings";
            }
        }).bounds(x,y-39,240,20).build());
        addRenderableWidget(Button.builder(Component.literal("Done"), b -> onClose()).bounds(x,y+43,240,20).build());
    }

    @Override public void extractBackground(GuiGraphicsExtractor g,int mx,int my,float delta) {}
    @Override public boolean isPauseScreen() { return false; }
    @Override public void onClose() { minecraft.gui.setScreen(parent); }

    @Override public void extractRenderState(GuiGraphicsExtractor g,int mx,int my,float delta) {
        int x = width/2-120, y = height/2;
        g.fill(x-10,y-71,x+250,y+73,0xf509101a);
        g.text(font,"Settings",x,y-59,0xff91ffda);
        int top = y-11;
        for (var line : font.split(Component.literal("When on, AI tools can change placements and place blocks without asking. Applies to all chats and worlds in Survival and Creative."),240)) {
            g.text(font,line,x,top,0xffd2e5fa);
            top += 11;
        }
        if (!error.isBlank()) g.text(font,error,x,y+32,0xffff9999);
        super.extractRenderState(g,mx,my,delta);
    }
}
