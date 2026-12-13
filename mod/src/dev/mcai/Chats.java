package dev.mcai;

import dev.mcai.Agent.Provider;
import java.io.IOException;
import java.nio.file.*;
import java.util.*;

final class Chats {
    record Chat(UUID id, Provider tool, String title) {
        Path dir() { return Workspace.ROOT.resolve(id.toString()); }
        String label() { return tool == null ? title : tool.label + " · " + title; }
    }

    static final class Settings {
        Provider tool;
        int radius = 12;
        Map<Provider, Models.Choice> choices = new EnumMap<>(Provider.class);

        Settings() {
            choices.put(Provider.AGY, new Models.Choice("gemini-4-neon", "high"));
        }

        Models.Choice choice(Provider provider) {
            return choices.getOrDefault(provider, Models.Choice.DEFAULT);
        }
    }

    private static final Path SETTINGS = Workspace.ROOT.resolve("settings.json");
    private final Path world, index;
    final List<Chat> chats = new ArrayList<>();
    Settings settings = new Settings();

    Chats(Path world) {
        this.world = world;
        index = world.resolveSibling(world.getFileName() + ".chats.json");
    }

    void load() throws IOException {
        if (Files.exists(SETTINGS)) settings = Workspace.JSON.fromJson(Files.readString(SETTINGS), Settings.class);
        else {
            Path preferred = Workspace.ROOT.resolve("provider");
            if (Files.exists(preferred)) settings.tool = Provider.valueOf(Files.readString(preferred).strip());
        }
        if (Files.exists(index)) {
            chats.addAll(Arrays.asList(Workspace.JSON.fromJson(Files.readString(index), Chat[].class)));
        } else {
            var messages = history(world);
            Provider tool = null;
            for (var msg : messages)
                for (var p : Provider.values()) if (p.label.equals(msg.author())) tool = p;
            if (!messages.isEmpty() && tool == null) tool = settings.tool != null ? settings.tool : Provider.CODEX;
            chats.add(new Chat(UUID.fromString(world.getFileName().toString()), tool, title(messages)));
        }
    }

    static String title(List<Agent.Message> messages) {
        if (messages.isEmpty()) return "New Chat";
        String text = messages.getFirst().text().replaceAll("\\s+", " ").strip();
        return text.length() > 72 ? text.substring(0, 71) + "…" : text;
    }

    static List<Agent.Message> history(Path dir) throws IOException {
        Path path = dir.resolve("conversation.json");
        if (!Files.exists(path)) return List.of();
        return Arrays.asList(Workspace.JSON.fromJson(Files.readString(path), Agent.Message[].class));
    }

    void activate(Chat chat) throws IOException {
        var next = new ArrayList<>(chats);
        next.removeIf(other -> other.id().equals(chat.id()));
        next.addFirst(chat);
        Workspace.write(index, Workspace.JSON.toJson(next));
        Workspace.write(Workspace.ROOT.resolve("current.txt"), chat.dir().toString());
        chats.clear();
        chats.addAll(next);
    }

    void saveSettings() throws IOException {
        Workspace.write(SETTINGS, Workspace.JSON.toJson(settings));
    }
}
