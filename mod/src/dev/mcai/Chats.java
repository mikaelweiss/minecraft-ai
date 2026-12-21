package dev.mcai;

import dev.mcai.Agent.Provider;
import java.io.IOException;
import java.nio.file.*;
import java.util.*;
import net.minecraft.client.Minecraft;

final class Chats {
    record Chat(UUID id, Provider tool, String title, boolean archived, boolean named, boolean retained) {
        Chat(UUID id, Provider tool, String title, boolean archived) {
            this(id, tool, title, archived, false, true);
        }
        Chat title(String name, boolean manual) {
            return new Chat(id, tool, name, archived, manual, retained);
        }
        Path dir() { return Workspace.ROOT.resolve(id.toString()); }
    }

    static final class Settings {
        Provider tool;
        boolean bypass;
        boolean libraryColumns;
        Map<Provider, Models.Choice> choices = new EnumMap<>(Provider.class);
        Map<String, String> shortcuts = new LinkedHashMap<>();
        Settings() { choices.put(Provider.AGY, new Models.Choice("gemini-4-neon", "high")); }
        Models.Choice choice(Provider provider) { return choices.getOrDefault(provider, Models.Choice.DEFAULT); }
    }

    private static final Path SETTINGS = Workspace.ROOT.resolve("settings.json");
    private final Path index;
    final Minecraft mc;
    final List<Chat> chats = new ArrayList<>();
    final Map<UUID, Session> sessions = new LinkedHashMap<>();
    final Map<Provider, List<Models.Model>> models = new EnumMap<>(Provider.class);
    final List<Provider> providers = Agent.installed();
    Settings settings = new Settings();
    volatile Session active;
    int revision;

    Chats(Minecraft mc) throws IOException {
        this.mc = mc;
        Files.createDirectories(Workspace.ROOT);
        Path home = Workspace.world(mc, "minecraft:overworld");
        index = home.resolveSibling(home.getFileName() + ".threads.json");
        if (Files.exists(SETTINGS)) {
            var loaded = Workspace.JSON.fromJson(Files.readString(SETTINGS), Settings.class);
            if (loaded != null) settings = loaded;
            if (settings.choices == null) settings.choices = new EnumMap<>(Provider.class);
            if (settings.shortcuts == null) settings.shortcuts = new LinkedHashMap<>();
        } else {
            Path preferred = Workspace.ROOT.resolve("provider");
            if (Files.exists(preferred)) settings.tool = Provider.valueOf(Files.readString(preferred).strip());
        }
        if (Files.exists(index)) chats.addAll(Arrays.asList(Workspace.JSON.fromJson(Files.readString(index), Chat[].class)));
        else {
            var dimensions = new LinkedHashSet<>(List.of(Area.dimension(mc), "minecraft:overworld", "minecraft:the_nether", "minecraft:the_end"));
            for (var dimension : dimensions) importDimension(Workspace.world(mc, dimension));
        }
        for (var chat : chats) if ((!chat.archived() || chat.retained()) && Files.isDirectory(chat.dir().resolve("placements")))
            session(chat);
        var current = chats.stream().filter(c -> !c.archived()).findFirst();
        if (current.isPresent()) select(current.get());
        else create();
    }

    private void importDimension(Path dir) throws IOException {
        var file = dir.resolveSibling(dir.getFileName() + ".chats.json");
        if (Files.exists(file)) {
            chats.addAll(Arrays.asList(Workspace.JSON.fromJson(Files.readString(file), Chat[].class)));
        } else if (Files.isDirectory(dir)) {
            var messages = history(dir);
            Provider tool = null;
            for (var msg : messages)
                for (var p : Provider.values()) if (p.label.equals(msg.author())) tool = p;
            if (!messages.isEmpty() && tool == null) tool = settings.tool != null ? settings.tool : Provider.CODEX;
            chats.add(new Chat(UUID.fromString(dir.getFileName().toString()), tool, title(messages), false));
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

    Session session(Chat chat) {
        return sessions.computeIfAbsent(chat.id(), id -> new Session(this, chat));
    }

    void create() { select(new Chat(UUID.randomUUID(), null, "New Chat", false)); }

    void select(Chat chat) {
        active = session(chat);
        active.unread = false;
        if (chats.stream().noneMatch(c -> c.id().equals(chat.id()))) chats.addFirst(chat);
        try {
            Workspace.write(Workspace.ROOT.resolve("current.txt"), chat.dir().toString());
            persist();
        } catch (IOException ex) { active.status = ex.getMessage(); }
    }

    /** Moves a chat to the top: when the person posts, a turn ends, or it comes back from the archive. */
    void touch(Chat chat) {
        int i = -1;
        for (int j = 0; j < chats.size(); j++) if (chats.get(j).id().equals(chat.id())) { i = j; break; }
        if (i <= 0) return;
        chats.addFirst(chats.remove(i));
        try { persist(); } catch (IOException ignored) {}
    }

    void update(Chat chat) throws IOException {
        for (int i = 0; i < chats.size(); i++) if (chats.get(i).id().equals(chat.id())) {
            chats.set(i, chat);
            persist();
            return;
        }
    }

    void rename(Session s, String name, boolean manual) throws IOException {
        if (name.isBlank() || !manual && s.chat.named()) return;
        var renamed = s.chat.title(name.strip(), manual);
        update(renamed);
        s.chat = renamed;
    }

    void archive(Chat chat) {
        var s = sessions.get(chat.id());
        if (s != null && (s.busy || s.pending != null || s.pendingTool != null || s.creative.editing)) return;
        var updated = new Chat(chat.id(), chat.tool(), chat.title(), !chat.archived(), chat.named(), true);
        try {
            if (s != null && chat.archived() && !chat.retained()) s.placements.persist();
            update(updated);
            if (s != null) {
                s.chat = updated;
                if (updated.archived()) s.closeLive();
            }
            if (!updated.archived()) { touch(updated); select(updated); }
            else if (active == s) chats.stream().filter(c -> !c.archived()).findFirst().ifPresentOrElse(this::select, this::create);
        } catch (IOException e) { active.status = e.getMessage(); }
    }

    private void persist() throws IOException {
        revision++;
        Workspace.write(index, Workspace.JSON.toJson(chats));
    }

    void saveSettings() throws IOException { Workspace.write(SETTINGS, Workspace.JSON.toJson(settings)); }
}
