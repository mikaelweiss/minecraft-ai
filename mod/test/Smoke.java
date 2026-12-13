package dev.mcai;

import net.fabricmc.api.ClientModInitializer;
import net.fabricmc.fabric.api.client.event.lifecycle.v1.ClientTickEvents;
import com.mojang.blaze3d.platform.InputConstants;
import net.minecraft.client.input.InputQuirks;
import net.minecraft.client.input.KeyEvent;
import net.minecraft.client.gui.components.MultiLineEditBox;
import java.nio.file.Files;
import java.util.List;
import net.minecraft.core.BlockPos;
import net.minecraft.world.level.Level;
import java.nio.file.Path;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.components.Button;
import net.minecraft.world.level.block.Blocks;

public final class Smoke implements ClientModInitializer {
    int ticks, stage;
    Object confirmed;
    Session session;
    Path original;
    Session first;
    Chats reloaded;
    BlockPos origin;
    long startTime, tickStart, longestTick, maxServerTick, peakHeap, fakeStart;
    int lowestFps = Integer.MAX_VALUE;

    private void done(Minecraft mc) throws Exception {
        Files.writeString(mc.gameDirectory.toPath().resolve("success"), "pass");
        System.out.println("PROBE PASS");
        stage = 4;
        mc.stop();
    }

    void travel(Minecraft mc, boolean nether) {
        var server = mc.getSingleplayerServer();
        var uuid = mc.player.getUUID();
        server.execute(() -> {
            var player = server.getPlayerList().getPlayer(uuid);
            player.setGameMode(net.minecraft.world.level.GameType.CREATIVE);
            var level = nether ? server.getLevel(Level.NETHER) : server.overworld();
            var dest = nether ? new BlockPos(1,130,1) : origin;
            player.teleportTo(level, dest.getX()+0.5, dest.getY(), dest.getZ()+0.5, java.util.Set.of(), 0, 0, false);
        });
    }

    static void click(Minecraft mc, String label) {
        if (mc.gui.screen() instanceof ChatPanel panel) panel.tick();
        mc.gui.screen().children().stream().filter(Button.class::isInstance).map(Button.class::cast)
            .filter(b -> b.active && b.getMessage().getString().equals(label)).findFirst()
            .orElseThrow(() -> new AssertionError("Missing button " + label)).onPress(null);
    }

    static final String DICTATION = "Tower\n\n" + "Keep the gate facing north and leave a path to the village.\n".repeat(210) + "end-of-dictation";

    static final class Clipboard extends com.mojang.blaze3d.platform.ClipboardManager {
        @Override public String getClipboard() { return DICTATION; }
    }

    void paste(Minecraft mc) throws Exception {
        var panel = (ChatPanel)mc.gui.screen();
        var field = mc.keyboardHandler.getClass().getDeclaredField("clipboardManager");
        field.setAccessible(true);
        var originalClipboard = field.get(mc.keyboardHandler);
        try {
            field.set(mc.keyboardHandler, new Clipboard());
            panel.keyPressed(new KeyEvent(InputConstants.KEY_V, 'v', InputQuirks.EDIT_SHORTCUT_KEY_MODIFIER));
        } finally {
            field.set(mc.keyboardHandler, originalClipboard);
        }
        if (!session.draft.equals(DICTATION)) throw new AssertionError("Paste length " + session.draft.length());
        panel.keyPressed(new KeyEvent(InputConstants.KEY_RETURN,13, InputConstants.MOD_SHIFT));
        if (!session.draft.equals(DICTATION + "\n") || session.busy) throw new AssertionError("Shift+Enter");
        var input = (MultiLineEditBox)panel.getFocused();
        input.setScrollAmount(0);
        panel.mouseScrolled(input.getX()+4, input.getY()+4, 0,-0.5);
        if (input.scrollAmount()!=2.5 || panel.scroll!=0) throw new AssertionError("Draft scroll");
        panel.keyPressed(new KeyEvent(InputConstants.KEY_RETURN,13,0));
        if (!session.busy || !session.history.getFirst().text().equals(DICTATION)) throw new AssertionError("Enter");
    }

    void scroll(Minecraft mc) {
        var panel = (ChatPanel)mc.gui.screen();
        var input = (MultiLineEditBox)panel.getFocused();
        int x = input.getX()+10, y = input.getY()-60;
        for (int i=0; i<4; i++) panel.mouseScrolled(x,y,0,0.125);
        if (panel.scroll != 2.5) throw new AssertionError("Fractional trackpad: " + panel.scroll);
        panel.mouseScrolled(x,y,0,100);
        if (panel.scroll != 24.5) throw new AssertionError("Large scroll");
        panel.keyPressed(new KeyEvent(InputConstants.KEY_PAGEUP,0,0));
        if (panel.scroll <= 24.5) throw new AssertionError("Page Up");
        panel.mouseScrolled(input.getX()+4,input.getY()+4,0,5);
        panel.keyPressed(new KeyEvent(InputConstants.KEY_PAGEDOWN,0,0));
        if (panel.scroll != 24.5) throw new AssertionError("Page Down");
        System.out.println("PROBE paste, multiline, trackpad, paging PASS length " + DICTATION.length());
    }

    void checkReply(String expected) {
        if (!session.history.getLast().text().contains(expected)) throw new AssertionError(session.history.toString());
    }

    @Override public void onInitializeClient() {
        ClientTickEvents.START_CLIENT_TICK.register(mc -> tickStart = System.nanoTime());
        ClientTickEvents.END_CLIENT_TICK.register(mc -> {
            if (!mc.gameDirectory.toPath().toAbsolutePath().normalize().equals(Path.of(System.getProperty("mcai.test", "/no-test")))) return;
            if (++ticks % 100 == 0) System.out.println("PROBE waiting " + stage + " " + mc.gui.screen());
            if (ticks > 6800) { mc.stop(); return; }
            if (mc.gui.screen() instanceof net.minecraft.client.gui.screens.BackupConfirmScreen screen && confirmed != screen) {
                confirmed = screen;
                var buttons = screen.children().stream().filter(net.minecraft.client.gui.components.Button.class::isInstance).toList();
                ((net.minecraft.client.gui.components.Button)buttons.get(1)).onPress(null);
                return;
            }
            if (mc.player == null || mc.level == null || mc.getSingleplayerServer() == null) return;
            if (stage > 0 && stage <= 12) {
                longestTick = Math.max(longestTick, System.nanoTime()-tickStart);
                maxServerTick = Math.max(maxServerTick, mc.getSingleplayerServer().getAverageTickTimeNanos());
                var runtime = Runtime.getRuntime();
                peakHeap = Math.max(peakHeap, runtime.totalMemory() - runtime.freeMemory());
                if (mc.getFps() > 0) lowestFps = Math.min(lowestFps, mc.getFps());
            }
            try {
                if (stage == 0 && mc.gui.screen() == null) {
                    net.minecraft.client.KeyMapping.click(com.mojang.blaze3d.platform.InputConstants.getKey("key.keyboard.y"));
                    stage = 5;
                } else if (stage == 5 && mc.gui.screen() instanceof ChatPanel panel) {
                    session = panel.session;
                    stage = 1;
                } else if (stage == 1 && session.ready && !session.models.getOrDefault(Agent.Provider.CODEX, java.util.List.of()).isEmpty()) {
                    if (!Cli.tool("codex").endsWith("/fake-tools/codex") ||
                        !Cli.tool("claude").endsWith("/.local/bin/claude") ||
                        !Cli.tool("agy").endsWith("/fake-tools/agy")) throw new AssertionError("Test CLI missing");
                    original = session.dir;
                    click(mc, "CLI Default");
                    click(mc, "Test Model");
                    click(mc, "Default");
                    click(mc, "high");
                    var area = Area.current(mc, 12);
                    origin = mc.player.blockPosition();
                    var server = mc.getSingleplayerServer();
                    server.execute(() -> server.overworld().setBlockAndUpdate(area.min(), Blocks.STONE_BRICKS.defaultBlockState()));
                    fakeStart = System.nanoTime();
                    session.send("Farm");
                    if (Files.exists(session.dir.resolve("area.nbt"))) throw new AssertionError("Unrequested capture");
                    first = session;
                    click(mc, "New Chat");
                    session = first.book.active;
                    stage = 6;
                } else if (stage == 6 && session.ready) {
                    if (session.dir.equals(original) || !session.history.isEmpty() || !first.busy) throw new AssertionError("Chat leaked");
                    click(mc, "Codex");
                    click(mc, "Claude Code");
                    stage = 7;
                } else if (stage == 7 && !session.models.get(Agent.Provider.CLAUDE).isEmpty()) {
                    click(mc, "CLI Default");
                    click(mc, "Sonnet");
                    click(mc, "Default");
                    click(mc, "medium");
                    session.send("Village");
                    if (!session.busy || !first.busy) throw new AssertionError("Requests did not overlap");
                    stage = 8;
                } else if (stage == 8 && !session.busy) {
                    checkReply("Claude ready");
                    if (!first.busy) throw new AssertionError(first.history.toString());
                    click(mc, "Archive");
                    click(mc, "Archived");
                    click(mc, "Village");
                    if (session != session.book.active) throw new AssertionError("Restore failed");
                    click(mc, "New Chat");
                    session = first.book.active;
                    stage = 9;
                } else if (stage == 9 && session.ready) {
                    click(mc, "Claude Code");
                    click(mc, "Antigravity");
                    stage = 10;
                } else if (stage == 10 && !session.models.get(Agent.Provider.AGY).isEmpty()) {
                    click(mc, "high");
                    click(mc, "low");
                    paste(mc);
                    stage = 11;
                } else if (stage == 11 && !session.busy) {
                    checkReply("Antigravity ready");
                    stage = 31;
                } else if (stage == 31 && ticks % 8 == 0) {
                    scroll(mc);
                    if (!first.busy) throw new AssertionError(first.history.toString());
                    click(mc, "… Farm");
                    session = first.book.active;
                    if (first != session) throw new AssertionError("Not back in active chat");
                    stage = 12;
                } else if (stage == 12 && (!session.busy || Files.exists(original.resolve("waiting")))) {
                    if (!session.busy) throw new AssertionError(session.history.toString());
                    System.out.println("PROBE query window: " + (System.nanoTime()-fakeStart)/1e6 + "ms, client tick max " +
                        longestTick/1e6 + "ms, peak server average " + maxServerTick/1e6 + "ms, heap " +
                        peakHeap/1048576 + "MiB, min fps " + lowestFps);
                    net.minecraft.client.Screenshot.grab(mc, false);
                    stage = 13;
                } else if (stage == 13) {
                    mc.gui.setScreen(null);
                    travel(mc, true);
                    stage = 14;
                } else if (stage == 14 && mc.level.dimension() == Level.NETHER && mc.gui.screen() == null) {
                    if (session.closed || !session.busy || mc.player.blockPosition().getY() < 120) throw new AssertionError("Lost roof task");
                    Files.writeString(original.resolve("release"), "ok");
                    stage = 15;
                } else if (stage == 15 && !session.busy) {
                    checkReply("fixture ready");
                    if (!session.placements.shown.isEmpty() || session.placements.plans.size() != 1)
                        throw new AssertionError("Wrong dimension " + session.status);
                    session.command(new Session.Request("mark", null, 0, List.of("roof")));
                    session.command(new Session.Request("guide", null, 0, List.of("roof")));
                    if (!session.marks().containsAll(List.of("roof","base"))) throw new AssertionError("Missing points");
                    travel(mc, false);
                    stage = 16;
                } else if (stage == 16 && mc.level.dimension() == Level.OVERWORLD && mc.gui.screen() == null && !session.placements.shown.isEmpty()) {
                    session.choose(Agent.Provider.AGY);
                    if (session.tool != Agent.Provider.CODEX) throw new AssertionError("Unlocked saved tool");
                    mc.gui.setScreen(new ChatPanel(session));
                    var old = session.placements.latest();
                    var id = old.placement.getHashId();
                    var start = old.placement.getOrigin();
                    session.command(new Session.Request("preview", null, 0, List.of("15","64","0","90")));
                    if (session.placements.shown.size() != 2 || session.placements.latest().pose().rotation()!=90)
                        throw new AssertionError("Second schematic " + session.status);
                    var second = session.placements.latest().placement.getHashId();
                    Placements.manage(session, "move", List.of(id.toString(),"1","0","0"));
                    if (!old.placement.getOrigin().equals(start.east())) throw new AssertionError("Did not move");
                    Placements.manage(session, "rotate", List.of(id.toString(),"90"));
                    var library = fi.dy.masa.litematica.data.DataManager.getSchematicsBaseDirectory();
                    if (!library.toAbsolutePath().normalize().startsWith(mc.gameDirectory.toPath().toAbsolutePath().normalize()))
                        throw new AssertionError("Library outside test");
                    Files.createDirectories(library);
                    Files.copy(original.resolve("out/build.litematic"), library.resolve("test.litematic"));
                    var external = Placements.manage(session, "load", List.of("test.litematic","1","84","1")).toString();
                    if (!Workspace.JSON.toJson(Placements.manage(session, "schematics", List.of())).contains(external)
                            || Placements.list().size()!=3) throw new AssertionError("Missing external placement");
                    Placements.manage(session, "move", List.of(external,"2","1","0"));
                    Placements.manage(session, "hide", List.of(external));
                    Placements.manage(session, "show", List.of(external));
                    Placements.manage(session, "unload", List.of(external));
                    Placements.manage(session, "unload", List.of(second.toString()));
                    if (Placements.list().size()!=1 || !session.placements.shown.containsKey(id)) throw new AssertionError("Wrong placement removed");
                    Placements.manage(session, "show", List.of(second.toString()));
                    if (Placements.list().size()!=2) throw new AssertionError("Show failed");
                    System.out.println("PROBE concurrent chats, archive, Nether, three placements PASS");
                    click(mc,"Copy");
                    click(mc,"Confirm");
                    stage = 17;
                } else if (stage == 17 && !session.capturing) {
                    if (!session.status.equals("World copy ready")) throw new AssertionError(session.status);
                    click(mc, "high");
                    click(mc, "low");
                    click(mc, "low");
                    click(mc, "high");
                    try {
                        session.creative.edit(session, new Session.Request("place"), false);
                        throw new AssertionError("Unapproved edit");
                    } catch (IllegalStateException expected) {}
                    click(mc, "Creative");
                    click(mc, "Allow real blocks for the next request");
                    if (!session.allowBuild) throw new AssertionError("Build off");
                    Files.writeString(original.resolve("creative"),"ok");
                    session.send("Place");
                    stage = 18;
                } else if (stage == 18 && !session.busy) {
                    checkReply("placed");
                    if (!session.creative.canUndo(Area.dimension(mc))) throw new AssertionError("Undo unavailable");
                    click(mc, "Creative");
                    click(mc,"Undo");
                    stage = 19;
                } else if (stage == 19 && !session.creative.editing) {
                    if (!session.status.startsWith("Removed")) throw new AssertionError(session.status);
                    if (session.book.chats.size()!=3 || !session.marks().contains("roof")) throw new AssertionError("Lost history");
                    session.suspend();
                    var saved = new Chats(mc);
                    if (saved.chats.size()!=3 || saved.chats.getFirst().tool()!=Agent.Provider.CODEX ||
                        !saved.settings.choice(Agent.Provider.CLAUDE).effort().equals("medium"))
                        throw new AssertionError("Chat settings missing");
                    reloaded = saved;
                    stage = 32;
                } else if (stage == 32 && reloaded.active.ready) {
                    if (!reloaded.active.marks().containsAll(List.of("roof","base"))) throw new AssertionError("Missing saved points");
                    reloaded.active.placements.restore(reloaded.active);
                    if (reloaded.active.placements.shown.size()!=2) throw new AssertionError("Placements missing on reopen");
                    reloaded.sessions.values().forEach(Session::close);
                    System.out.println("PROBE creative placement, undo, saved guides and plans PASS");
                    if (System.getenv("MCAI_LIVE") != null) {
                        click(mc, "New Chat");
                        session = first.book.active;
                        stage = 20;
                    } else done(mc);
                } else if (stage == 20 && session.ready) {
                    session.choose(Agent.Provider.AGY);
                    session.configure(new Models.Choice("gemini-4-neon","high"));
                    startTime = System.nanoTime();
                    session.send("Put a small sugar cane farm near me as a schematic.");
                    stage = 21;
                } else if (stage == 21 && !session.busy) {
                    System.out.println("PROBE live " + (System.nanoTime()-startTime)/1e9 + "s " + session.status);
                    if (session.placements.shown.isEmpty()) throw new AssertionError(session.history.toString());
                    done(mc);
                }
            } catch (Throwable failure) {
                failure.printStackTrace();
                System.out.println("PROBE FAIL");
                mc.stop();
            }
        });
    }
}
