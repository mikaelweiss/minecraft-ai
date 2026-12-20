package dev.mcai;

import com.mojang.blaze3d.platform.InputConstants;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Objects;
import net.minecraft.client.KeyMapping;
import net.minecraft.client.Minecraft;
import net.minecraft.client.input.KeyEvent;

/** Keyboard shortcut bindings, formatting, persistence helpers, and KeyMapping sync. */
final class Shortcuts {
    static final int SHIFT = 1;
    static final int CTRL = 2;
    static final int ALT = 4;
    static final int SUPER = 8;

    private static final boolean MAC = System.getProperty("os.name", "").toLowerCase(Locale.ROOT).contains("mac");

    record Binding(InputConstants.Key key, int mods) {
        static final Binding UNBOUND = new Binding(InputConstants.UNKNOWN, 0);

        Binding {
            key = key == null ? InputConstants.UNKNOWN : key;
            mods = key.equals(InputConstants.UNKNOWN) ? 0 : (mods & (SHIFT | CTRL | ALT | SUPER));
        }

        boolean isUnbound() {
            return key.equals(InputConstants.UNKNOWN);
        }

        boolean matches(KeyEvent event) {
            if (isUnbound()) return false;
            if (mods != eventMods(event)) return false;
            int k = event.key();
            if (key.getType() != InputConstants.Type.KEYBOARD) return false;
            if (key.getValue() == InputConstants.KEY_RETURN) {
                return k == InputConstants.KEY_RETURN || k == InputConstants.KEY_NUMPADENTER;
            }
            return key.getValue() == k;
        }

        String display() {
            if (isUnbound()) return "";
            var sb = new StringBuilder();
            if ((mods & CTRL) != 0) sb.append("Ctrl+");
            if ((mods & ALT) != 0) sb.append("Alt+");
            if ((mods & SHIFT) != 0) sb.append("Shift+");
            if ((mods & SUPER) != 0) sb.append(MAC ? "Cmd+" : "Super+");
            sb.append(key.getDisplayName().getString());
            return sb.toString();
        }

        String buttonLabel() {
            return isUnbound() ? InputConstants.UNKNOWN.getDisplayName().getString() : display();
        }

        String spec() {
            if (isUnbound()) return InputConstants.UNKNOWN.getName();
            var sb = new StringBuilder();
            if ((mods & CTRL) != 0) sb.append("ctrl+");
            if ((mods & ALT) != 0) sb.append("alt+");
            if ((mods & SHIFT) != 0) sb.append("shift+");
            if ((mods & SUPER) != 0) sb.append("super+");
            sb.append(key.getName());
            return sb.toString();
        }

        static Binding key(int scancode) {
            return key(scancode, 0);
        }

        static Binding key(int scancode, int mods) {
            return new Binding(InputConstants.Type.KEYBOARD.getOrCreate(scancode), mods);
        }

        static Binding parse(String spec, Binding fallback) {
            if (spec == null || spec.isBlank()) return fallback;
            String[] parts = spec.strip().split("\\+");
            if (parts.length == 0) return fallback;
            int mods = 0;
            for (int i = 0; i < parts.length - 1; i++) {
                switch (parts[i].toLowerCase(Locale.ROOT)) {
                    case "ctrl" -> mods |= CTRL;
                    case "alt" -> mods |= ALT;
                    case "shift" -> mods |= SHIFT;
                    case "super" -> mods |= SUPER;
                    default -> { return fallback; }
                }
            }
            try {
                return new Binding(InputConstants.getKey(parts[parts.length - 1]), mods);
            } catch (IllegalArgumentException ex) {
                return fallback;
            }
        }
    }

    enum Action {
        SCHEMATICS("schematics", "Open schematics second key", Binding.key(InputConstants.KEY_S)),
        SEND("send", "Send message", Binding.key(InputConstants.KEY_RETURN)),
        NEWLINE("newline", "New line", Binding.key(InputConstants.KEY_RETURN, SHIFT)),
        SCROLL_UP("scrollUp", "Scroll up", Binding.key(InputConstants.KEY_PAGEUP)),
        SCROLL_DOWN("scrollDown", "Scroll down", Binding.key(InputConstants.KEY_PAGEDOWN));

        final String id;
        final String label;
        final Binding defaultBinding;

        Action(String id, String label, Binding defaultBinding) {
            this.id = id;
            this.label = label;
            this.defaultBinding = defaultBinding;
        }
    }

    private Shortcuts() {}

    static boolean isModifierKey(int key) {
        return key == InputConstants.KEY_LSHIFT || key == InputConstants.KEY_RSHIFT
            || key == InputConstants.KEY_LCONTROL || key == InputConstants.KEY_RCONTROL
            || key == InputConstants.KEY_LALT || key == InputConstants.KEY_RALT
            || key == InputConstants.KEY_LGUI || key == InputConstants.KEY_RGUI;
    }

    static int eventMods(KeyEvent event) {
        int raw = event.modifiers();
        int m = 0;
        if ((raw & InputConstants.MOD_SHIFT) != 0) m |= SHIFT;
        if ((raw & InputConstants.MOD_CONTROL) != 0) m |= CTRL;
        if ((raw & InputConstants.MOD_ALT) != 0) m |= ALT;
        if ((raw & InputConstants.MOD_SUPER) != 0) m |= SUPER;
        return m;
    }

    static Binding fromEvent(KeyEvent event) {
        if (isModifierKey(event.key())) return null;
        var key = InputConstants.getKey(event);
        if (key.equals(InputConstants.UNKNOWN)) return null;
        return new Binding(key, eventMods(event));
    }

    static Binding get(Chats.Settings settings, Action action) {
        if (settings == null || settings.shortcuts == null) return action.defaultBinding;
        return Binding.parse(settings.shortcuts.get(action.id), action.defaultBinding);
    }

    static void set(Chats.Settings settings, Action action, Binding binding) {
        if (settings.shortcuts == null) settings.shortcuts = new LinkedHashMap<>();
        if (Objects.equals(binding, action.defaultBinding)) {
            settings.shortcuts.remove(action.id);
        } else {
            settings.shortcuts.put(action.id, binding.spec());
        }
    }

    static void reset(Chats.Settings settings, Action action) {
        if (settings.shortcuts != null) settings.shortcuts.remove(action.id);
    }

    static boolean isModified(Chats.Settings settings, Action action) {
        return !get(settings, action).equals(action.defaultBinding);
    }

    static String openChatButtonLabel() {
        KeyMapping km = MinecraftAI.openChatKey();
        return km == null ? InputConstants.UNKNOWN.getDisplayName().getString() : km.getTranslatedKeyMessage().getString();
    }

    static String openChatDisplay() {
        KeyMapping km = MinecraftAI.openChatKey();
        return km == null || km.isUnbound() ? "" : km.getTranslatedKeyMessage().getString();
    }

    static boolean isOpenChatModified() {
        KeyMapping km = MinecraftAI.openChatKey();
        return km != null && !km.isDefault();
    }

    static boolean setOpenChat(Minecraft mc, KeyEvent event) {
        KeyMapping km = MinecraftAI.openChatKey();
        if (km == null) return false;
        var key = InputConstants.getKey(event);
        if (key.equals(InputConstants.UNKNOWN)) return false;
        km.setKey(key);
        KeyMapping.resetMapping();
        mc.options.save();
        return true;
    }

    static void resetOpenChat(Minecraft mc) {
        KeyMapping km = MinecraftAI.openChatKey();
        if (km == null) return;
        km.setKey(km.getDefaultKey());
        KeyMapping.resetMapping();
        mc.options.save();
    }

    static String finishedPreviewButtonLabel() {
        KeyMapping km = MinecraftAI.finishedPreviewKey();
        return km == null ? InputConstants.UNKNOWN.getDisplayName().getString() : km.getTranslatedKeyMessage().getString();
    }

    static String finishedPreviewDisplay() {
        KeyMapping km = MinecraftAI.finishedPreviewKey();
        return km == null || km.isUnbound() ? "" : km.getTranslatedKeyMessage().getString();
    }

    static boolean isFinishedPreviewModified() {
        KeyMapping km = MinecraftAI.finishedPreviewKey();
        return km != null && !km.isDefault();
    }

    static boolean setFinishedPreview(Minecraft mc, KeyEvent event) {
        KeyMapping km = MinecraftAI.finishedPreviewKey();
        if (km == null) return false;
        var key = InputConstants.getKey(event);
        if (key.equals(InputConstants.UNKNOWN)) return false;
        km.setKey(key);
        KeyMapping.resetMapping();
        mc.options.save();
        return true;
    }

    static void resetFinishedPreview(Minecraft mc) {
        KeyMapping km = MinecraftAI.finishedPreviewKey();
        if (km == null) return;
        km.setKey(km.getDefaultKey());
        KeyMapping.resetMapping();
        mc.options.save();
    }

    static String schematicsTooltip(Chats.Settings settings) {
        String open = openChatDisplay();
        String second = get(settings, Action.SCHEMATICS).display();
        if (open.isEmpty() || second.isEmpty()) return "Schematics";
        return "Schematics  " + open + " then " + second;
    }

    static String sendTooltip(Chats.Settings settings, boolean steering) {
        String verb = steering ? "Steer" : "Send";
        String sendKey = get(settings, Action.SEND).display();
        String nlKey = get(settings, Action.NEWLINE).display();
        if (!sendKey.isEmpty() && !nlKey.isEmpty()) return verb + "  " + sendKey + " · " + nlKey + " for newline";
        if (!sendKey.isEmpty()) return verb + "  " + sendKey;
        if (!nlKey.isEmpty()) return verb + " · " + nlKey + " for newline";
        return verb;
    }
}
