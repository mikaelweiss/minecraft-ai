package dev.mcai;

import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.components.Button;
import net.minecraft.client.gui.components.EditBox;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.input.KeyEvent;
import net.minecraft.network.chat.Component;

final class TextPrompt extends Screen {
    interface Save { void accept(String value) throws Exception; }
    private final Screen parent;
    private final String initial;
    private final Save save;
    private EditBox field;
    private String error = "";

    TextPrompt(Screen parent, String title, String initial, Save save) {
        super(Component.literal(title));
        this.parent = parent;
        this.initial = initial;
        this.save = save;
    }

    @Override protected void init() {
        int x = width / 2 - 130, y = height / 2;
        field = addRenderableWidget(new EditBox(font, x, y - 20, 260, 19, title));
        field.setMaxLength(96);
        field.setValue(initial);
        setInitialFocus(field);
        addRenderableWidget(Button.builder(Component.literal("Cancel"), b -> onClose()).bounds(x,y+20,126,18).build());
        addRenderableWidget(Button.builder(Component.literal("Save"), b -> submit()).bounds(x+134,y+20,126,18).build());
    }

    private void submit() {
        try {
            if (field.getValue().isBlank()) throw new IllegalArgumentException("Enter a value");
            save.accept(field.getValue().strip());
            onClose();
        } catch (Exception ex) { error = java.util.Objects.toString(ex.getMessage(), "Unable to save"); }
    }

    @Override public boolean keyPressed(KeyEvent key) {
        if (key.isConfirmation() && field.isFocused()) { submit(); return true; }
        return super.keyPressed(key);
    }

    @Override public void onClose() { minecraft.gui.setScreen(parent); }
    @Override public boolean isPauseScreen() { return false; }
    @Override public void extractRenderState(GuiGraphicsExtractor g, int mx, int my, float delta) {
        super.extractRenderState(g,mx,my,delta);
        g.text(font,title.getString(),width/2-130,height/2-36,0xff91ffda);
        g.text(font,font.plainSubstrByWidth(error,260),width/2-130,height/2+5,0xffff9999);
    }
}
