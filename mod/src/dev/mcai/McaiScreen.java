package dev.mcai;

import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.components.AbstractWidget;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.network.chat.Component;

/** Holds the screen calls whose signatures differ between Minecraft 26.3 and 26.4. */
abstract class McaiScreen extends Screen {
    private final boolean background;
    //? if <26.4 {
    /*private float delta;
    *///?}

    McaiScreen(Component title, boolean background) {
        super(title);
        this.background = background;
    }

    abstract void draw(GuiGraphicsExtractor g, int mx, int my);

    //? if >=26.4 {
    @Override public void extractBackground(GuiGraphicsExtractor g) {
        if (background) super.extractBackground(g);
    }

    @Override public final void extractRenderState(GuiGraphicsExtractor g) {
        draw(g, g.mouseX(), g.mouseY());
    }

    final void drawWidgets(GuiGraphicsExtractor g, int mx, int my) {
        super.extractRenderState(g);
    }

    static void show(AbstractWidget widget, boolean visible) {
        widget.setVisible(visible);
    }

    static boolean shown(AbstractWidget widget) {
        return widget.isVisible();
    }
    //?} else {
    /*@Override public void extractBackground(GuiGraphicsExtractor g, int mx, int my, float delta) {
        if (background) super.extractBackground(g, mx, my, delta);
    }

    @Override public final void extractRenderState(GuiGraphicsExtractor g, int mx, int my, float delta) {
        this.delta = delta;
        draw(g, mx, my);
    }

    final void drawWidgets(GuiGraphicsExtractor g, int mx, int my) {
        super.extractRenderState(g, mx, my, delta);
    }

    static void show(AbstractWidget widget, boolean visible) {
        widget.visible = visible;
    }

    static boolean shown(AbstractWidget widget) {
        return widget.visible;
    }
    *///?}
}
