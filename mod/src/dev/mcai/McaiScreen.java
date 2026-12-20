package dev.mcai;

import net.minecraft.client.gui.Font;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.components.AbstractWidget;
import net.minecraft.client.gui.components.Tooltip;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.input.CharacterEvent;
import net.minecraft.client.input.KeyEvent;
import net.minecraft.client.input.MouseButtonEvent;
import net.minecraft.network.chat.Component;

/** Holds the screen calls whose signatures differ between Minecraft 26.3 and 26.4, plus in-screen popover hosting. */
abstract class McaiScreen extends Screen {
    private final boolean background;
    private Popover popover;
    //? if <26.4 {
    /*private float delta;
    *///?}

    McaiScreen(Component title, boolean background) {
        super(title);
        this.background = background;
    }

    abstract void draw(GuiGraphicsExtractor g, int mx, int my);

    final Font uiFont() {
        return Ui.font(font);
    }

    final Font rawFont() {
        return font;
    }

    final Ui.Btn btn(int left, int top, int width, int height, String label, Ui.Kind kind, Runnable action) {
        return addRenderableWidget(new Ui.Btn(font, left, top, width, height, label, kind, action));
    }

    final Ui.Btn btn(int left, int top, int width, String label, Ui.Kind kind, Runnable action) {
        return btn(left, top, width, 18, label, kind, action);
    }

    static Tooltip tip(String text) {
        return Tooltip.create(Ui.text(text));
    }

    final void openPopover(Popover next) {
        popover = next;
        if (next != null) next.layout(font, width, height);
    }

    final void closePopover() {
        popover = null;
    }

    final void closePopover(Popover expected) {
        if (popover == expected) popover = null;
    }

    final boolean hasPopover() {
        return popover != null;
    }

    boolean onKeyPressed(KeyEvent event) {
        return super.keyPressed(event);
    }

    boolean onCharTyped(CharacterEvent event) {
        return super.charTyped(event);
    }

    boolean onMouseClicked(MouseButtonEvent event, boolean doubleClick) {
        return super.mouseClicked(event, doubleClick);
    }

    boolean onMouseDragged(MouseButtonEvent event, double dx, double dy) {
        return super.mouseDragged(event, dx, dy);
    }

    boolean onMouseReleased(MouseButtonEvent event) {
        return super.mouseReleased(event);
    }

    boolean onMouseScrolled(double mx, double my, double dx, double dy) {
        return super.mouseScrolled(mx, my, dx, dy);
    }

    @Override public final boolean keyPressed(KeyEvent event) {
        if (popover != null) {
            if (popover.keyPressed(this, event)) return true;
            if (event.isEscape()) {
                closePopover();
                return true;
            }
            return true;
        }
        return onKeyPressed(event);
    }

    @Override public final boolean charTyped(CharacterEvent event) {
        if (popover != null) {
            popover.charTyped(event);
            return true;
        }
        return onCharTyped(event);
    }

    @Override public final boolean mouseClicked(MouseButtonEvent event, boolean doubleClick) {
        if (popover != null) {
            popover.mouseClicked(this, event, doubleClick);
            return true;
        }
        return onMouseClicked(event, doubleClick);
    }

    @Override public final boolean mouseDragged(MouseButtonEvent event, double dx, double dy) {
        if (popover != null) {
            popover.mouseDragged(event, dx, dy);
            return true;
        }
        return onMouseDragged(event, dx, dy);
    }

    @Override public final boolean mouseReleased(MouseButtonEvent event) {
        if (popover != null) {
            popover.mouseReleased(event);
            return true;
        }
        return onMouseReleased(event);
    }

    @Override public final boolean mouseScrolled(double mx, double my, double dx, double dy) {
        if (popover != null) {
            popover.mouseScrolled(mx, my, dy);
            return true;
        }
        return onMouseScrolled(mx, my, dx, dy);
    }

    @Override public boolean isInputCaptured() {
        return (popover != null && popover.capturesInput()) || super.isInputCaptured();
    }

    private void renderAll(GuiGraphicsExtractor g, int mx, int my) {
        boolean open = popover != null;
        draw(g, open ? -1 : mx, open ? -1 : my);
        if (popover != null) {
            g.nextStratum();
            popover.draw(g, this, mx, my);
        }
    }

    //? if >=26.4 {
    @Override public void extractBackground(GuiGraphicsExtractor g) {
        if (background) super.extractBackground(g);
    }

    @Override public final void extractRenderState(GuiGraphicsExtractor g) {
        renderAll(g, g.mouseX(), g.mouseY());
    }

    final void drawWidgets(GuiGraphicsExtractor g, int mx, int my) {
        super.extractRenderState(g);
    }

    final void drawWidget(AbstractWidget widget, GuiGraphicsExtractor g, int mx, int my) {
        widget.extractRenderState(g);
    }

    static void show(AbstractWidget widget, boolean visible) {
        widget.setVisible(visible);
    }

    static boolean shown(AbstractWidget widget) {
        return widget.isVisible();
    }

    static KeyEvent keyEvent(int key, int keycode, int modifiers) {
        return new KeyEvent(key, keycode, modifiers, false);
    }

    static boolean isRepeat(KeyEvent event) {
        return event.repeat();
    }
    //?} else {
    /*@Override public void extractBackground(GuiGraphicsExtractor g, int mx, int my, float delta) {
        if (background) super.extractBackground(g, mx, my, delta);
    }

    @Override public final void extractRenderState(GuiGraphicsExtractor g, int mx, int my, float delta) {
        this.delta = delta;
        renderAll(g, mx, my);
    }

    final void drawWidgets(GuiGraphicsExtractor g, int mx, int my) {
        super.extractRenderState(g, mx, my, delta);
    }

    final void drawWidget(AbstractWidget widget, GuiGraphicsExtractor g, int mx, int my) {
        widget.extractRenderState(g, mx, my, delta);
    }

    static void show(AbstractWidget widget, boolean visible) {
        widget.visible = visible;
    }

    static boolean shown(AbstractWidget widget) {
        return widget.visible;
    }

    static KeyEvent keyEvent(int key, int keycode, int modifiers) {
        return new KeyEvent(key, keycode, modifiers);
    }

    static boolean isRepeat(KeyEvent event) {
        return false;
    }
    *///?}
}
