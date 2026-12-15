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
    static KeyEvent key(int key, int keycode, int modifiers) {
        //? if >=26.4 {
        return new KeyEvent(key, keycode, modifiers, false);
        //?} else {
        /*return new KeyEvent(key, keycode, modifiers);
        *///?}
    }

    int ticks, stage;
    Object confirmed;
    Session session;
    Path original;
    Session first;
    String originalHash;
    String initialPlacements;

    void checkFloor(net.minecraft.world.level.block.Block material) throws Exception {
        var library = new Library();
        var view = session.placements.latest();
        if (session.pending != null || session.placements.plans.size() != 1 || Placements.loaded().size() != 1
                || library.list(library.root,true).stream().filter(Library::schematic).count() != 1
                || view == null || !view.placement.isEnabled() || view.blocks().size() != 25
                || view.blocks().values().stream().anyMatch(state -> !state.is(material)))
            throw new AssertionError("Unexpected floor: " + session.history.getLast());
        var file = library.root.resolve("Minecraft AI").resolve(view.placement.getName() + Library.EXT);
        if (Files.mismatch(file,view.placement.getSchematic().getFile()) != -1) throw new AssertionError("Stale file");
    }

    void liveRevision(Minecraft mc) throws Exception {
        if (stage == 1 && session.ready) {
            session.choose(Agent.Provider.AGY);
            session.configure(new Models.Choice("gemini-4-neon","high"));
            session.send("Show me a 5 by 5 stone floor schematic, one block thick, at 0 100 0.");
            stage = 2;
        } else if (session.pending != null) {
            String action = session.pending.request().action();
            if (!(stage == 2 && action.equals("preview") || stage == 4 && action.equals("update")))
                throw new AssertionError("Unexpected permission: " + action);
            System.out.println("PROBE live permission " + action);
            click(mc,"Confirm");
            stage++;
        } else if (!session.busy && stage > 1) {
            if (stage == 3) {
                checkFloor(Blocks.STONE);
                initialPlacements = Workspace.JSON.toJson(Placements.list());
                session.send("That looks too gray. Make it dark oak planks.");
                stage = 4;
            } else if (stage == 5) {
                checkFloor(Blocks.DARK_OAK_PLANKS);
                if (!initialPlacements.equals(Workspace.JSON.toJson(Placements.list())))
                    throw new AssertionError("Placement changed");
                System.out.println("PROBE live floor revision in place PASS");
                done(mc);
            } else throw new AssertionError("Missing permission: " + session.history.getLast());
        }
    }

    void checkRevision() throws Exception {
        var library = new Library();
        var path = library.root.resolve("Minecraft AI/Compact Item Filter.litematic");
        if (session.pending!=null || Placements.loaded().size()!=4 || session.placements.plans.size()!=3 ||
                library.list(library.root,true).stream().filter(Library::schematic).count()!=2)
            throw new AssertionError("Unexpected update count " + session.status);
        for (var view : session.placements.shown.values()) {
            var p = view.placement;
            if (!p.getName().equals("Compact Item Filter") || !p.getSchematic().getMetadata().getName().equals("Compact Item Filter")
                    || Files.mismatch(path,p.getSchematic().getFile())!=-1 || view.blocks().size()!=85
                    || !view.blocks().get(p.getOrigin()).is(Blocks.EMERALD_BLOCK))
                throw new AssertionError("Wrong updated material or identity " + p.getName());
        }
    }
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
            panel.keyPressed(key(InputConstants.KEY_V, 'v', InputQuirks.EDIT_SHORTCUT_KEY_MODIFIER));
        } finally {
            field.set(mc.keyboardHandler, originalClipboard);
        }
        if (!session.draft.equals(DICTATION)) throw new AssertionError("Paste length " + session.draft.length());
        panel.keyPressed(key(InputConstants.KEY_RETURN,13, InputConstants.MOD_SHIFT));
        if (!session.draft.equals(DICTATION + "\n") || session.busy) throw new AssertionError("Shift+Enter");
        var input = (MultiLineEditBox)panel.getFocused();
        input.setScrollAmount(0);
        panel.mouseScrolled(input.getX()+4, input.getY()+4, 0,-0.5);
        if (input.scrollAmount()!=2.5 || panel.scroll!=0) throw new AssertionError("Draft scroll");
        panel.keyPressed(key(InputConstants.KEY_RETURN,13,0));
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
        panel.keyPressed(key(InputConstants.KEY_PAGEUP,0,0));
        if (panel.scroll <= 24.5) throw new AssertionError("Page Up");
        panel.mouseScrolled(input.getX()+4,input.getY()+4,0,5);
        panel.keyPressed(key(InputConstants.KEY_PAGEDOWN,0,0));
        if (panel.scroll != 24.5) throw new AssertionError("Page Down");
        System.out.println("PROBE paste, multiline, trackpad, paging PASS length " + DICTATION.length());
    }

    void text(Minecraft mc, String value) {
        var input = mc.gui.screen().children().stream().filter(net.minecraft.client.gui.components.EditBox.class::isInstance)
            .map(net.minecraft.client.gui.components.EditBox.class::cast).findFirst().orElseThrow();
        input.setValue(value);
    }

    net.minecraft.client.input.MouseButtonEvent mouse(int x,int y,int button) {
        return new net.minecraft.client.input.MouseButtonEvent(x,y,new net.minecraft.client.input.MouseButtonInfo(button,0));
    }

    void tap(Minecraft mc,int x,int y,int button) {
        var screen = mc.gui.screen();
        var event = mouse(x,y,button);
        if (!screen.mouseClicked(event,false)) throw new AssertionError("Click missed at " + x + "," + y);
        if (mc.gui.screen()==screen) screen.mouseReleased(event);
    }

    void tile(Minecraft mc) {
        var s = mc.gui.screen();
        tap(mc,(s.width-Math.min(s.width-12,700))/2+24,(s.height-Math.min(s.height-12,440))/2+72,InputConstants.MOUSE_BUTTON_LEFT);
    }

    void drag(Minecraft mc,int x,int y,int toX,int toY) {
        var screen = mc.gui.screen();
        if (!screen.mouseClicked(mouse(x,y,InputConstants.MOUSE_BUTTON_LEFT),false) || !screen.mouseDragged(mouse(toX,toY,InputConstants.MOUSE_BUTTON_LEFT),toX-x,toY-y)
            || !screen.mouseReleased(mouse(toX,toY,InputConstants.MOUSE_BUTTON_LEFT))) throw new AssertionError("Drag failed from "+x+", "+y+" to "+toX+", "+toY);
    }

    List<Button> buttons(Minecraft mc,String label) {
        return mc.gui.screen().children().stream().filter(Button.class::isInstance).map(Button.class::cast)
            .filter(b -> b.getMessage().getString().equals(label)).toList();
    }

    void tapAction(Minecraft mc,String label) {
        var b = buttons(mc,label).getFirst();
        tap(mc,b.getX()+4,b.getY()+4,InputConstants.MOUSE_BUTTON_LEFT);
    }

    void request(Minecraft mc, String action, String... args) {
        session.command(new Session.Request(action,null,System.currentTimeMillis(),List.of(args)));
        if (session.pending == null) throw new AssertionError("Missing permission " + action + ": " + session.status);
        click(mc,"Confirm");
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
                if (System.getenv("MCAI_LIVE_REVISION") != null && session != null) {
                    liveRevision(mc);
                } else if (stage == 0 && mc.gui.screen() == null) {
                    net.minecraft.client.KeyMapping.click(com.mojang.blaze3d.platform.InputConstants.getKey("key.keyboard.y"));
                    stage = 5;
                } else if (stage == 5 && mc.gui.screen() instanceof ChatPanel panel) {
                    session = panel.session;
                    if (System.getenv("MCAI_REOPEN") != null) {
                        click(mc,"Archived");
                        click(mc,"Manual title");
                        session = panel.session;
                        stage = 32;
                    } else stage = 1;
                } else if (stage == 32 && session.ready && ticks % 50 == 0) {
                    if (!session.chat.archived() || session.book.settings.bypass || !session.book.settings.libraryColumns ||
                        !session.book.settings.choice(Agent.Provider.CLAUDE).effort().equals("medium") ||
                        !session.marks().containsAll(List.of("roof","base"))) throw new AssertionError("Missing archive settings");
                    if (session.placements.shown.size()!=3 || Placements.loaded().size()!=4 ||
                        Placements.loaded().stream().filter(p -> !p.isEnabled()).count()!=1)
                        throw new AssertionError("Restart placements: " + Placements.list());
                    if (Placements.loaded().stream().noneMatch(p -> p.getOrigin().equals(new BlockPos(2,88,3))
                            && p.getRotation().ordinal()==1)) throw new AssertionError("Lost library placement");
                    checkRevision();
                    click(mc,"Unarchive");
                    if (Placements.loaded().size()!=4) throw new AssertionError("Duplicate placement");
                    Files.writeString(mc.gameDirectory.toPath().resolve("reopened"), "pass");
                    System.out.println("PROBE restart, native and archived placements, guides, settings PASS");
                    done(mc);
                } else if (stage == 1 && session.ready && !session.models.getOrDefault(Agent.Provider.CODEX, java.util.List.of()).isEmpty()) {
                    if (!Cli.tool("codex").endsWith("/fake-tools/codex") ||
                        !Cli.tool("claude").endsWith("/.local/bin/claude") ||
                        !Cli.tool("agy").endsWith("/fake-tools/agy")) throw new AssertionError("Test CLI missing");
                    original = session.dir;
                    click(mc, "CLI Default");
                    click(mc, "Test Model");
                    click(mc, "Default");
                    click(mc, "high");
                    if (System.getenv("MCAI_RETRY") != null) {
                        session.send("Show the floor");
                        stage = 50;
                        return;
                    }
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
                } else if (stage >= 50 && stage <= 52 && !session.busy) {
                    switch (stage) {
                        case 50 -> { checkReply("code 17"); checkReply("Connection interrupted"); }
                        case 51 -> { checkReply("code 18"); checkReply("Service unavailable"); }
                        case 52 -> checkReply("code 0 without a reply");
                    }
                    if (session.history.getLast().text().contains("sign-in")) throw new AssertionError(session.history);
                    var input = mc.gui.screen().children().stream().filter(MultiLineEditBox.class::isInstance)
                        .map(MultiLineEditBox.class::cast).findFirst().orElseThrow();
                    input.setValue("Next question");
                    click(mc, "Retry");
                    if (!session.busy || session.canRetry() || session.history.size() != 1 ||
                        !input.getValue().equals("Next question")) throw new AssertionError(session.history);
                    stage++;
                } else if (stage == 53 && !session.busy) {
                    checkReply("Recovered");
                    if (session.canRetry() || session.history.size() != 2 ||
                        !session.history.getFirst().text().equals("Show the floor") ||
                        !Chats.history(session.dir).equals(session.history)) throw new AssertionError(session.history);
                    done(mc);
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
                    if (!session.chat.archived() || session.book.active == session || ((ChatPanel)mc.gui.screen()).session != session)
                        throw new AssertionError("Reading archived chat changed it");
                    click(mc,"Unarchive");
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
                    if (!session.chat.title().equals("Item Sorter")) throw new AssertionError("Generated title");
                    if (session.pending==null || !session.placements.plans.isEmpty()) throw new AssertionError("Missing automatic load permission");
                    mc.gui.setScreen(new ChatPanel(session));
                    click(mc,"Confirm");
                    mc.gui.setScreen(null);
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
                    if (!old.placement.getName().equals("Compact Item Filter") ||
                        !old.placement.getSchematic().getMetadata().getName().equals("Compact Item Filter"))
                        throw new AssertionError("Name lost");
                    if (!Session.notice("x".repeat(300)).equals("x".repeat(239)+"…")) throw new AssertionError("Notice length");
                    var id = old.placement.getHashId();
                    var start = old.placement.getOrigin();
                    request(mc,"preview","15","64","0","90");
                    if (session.placements.shown.size() != 2 || session.placements.latest().pose().rotation()!=90)
                        throw new AssertionError("Second schematic " + session.status);
                    var second = session.placements.latest().placement.getHashId();
                    request(mc,"move",id.toString(),"1","0","0");
                    if (!old.placement.getOrigin().equals(start.east())) throw new AssertionError("Did not move");
                    request(mc,"rotate",id.toString(),"90");
                    var library = fi.dy.masa.litematica.data.DataManager.getSchematicsBaseDirectory();
                    if (!library.toAbsolutePath().normalize().startsWith(mc.gameDirectory.toPath().toAbsolutePath().normalize()))
                        throw new AssertionError("Library outside test");
                    Files.createDirectories(library);
                    var otherBuild = net.minecraft.nbt.NbtIo.readCompressed(original.resolve("out/build.litematic"),net.minecraft.nbt.NbtAccounter.uncompressedQuota());
                    otherBuild.getCompoundOrEmpty("Metadata").putString("Name","Unrelated");
                    net.minecraft.nbt.NbtIo.writeCompressed(otherBuild,library.resolve("test.litematic"));
                    var lib = new Library();
                    var folder = lib.folder(lib.root,"Farms");
                    lib.move(library.resolve("test.litematic"),folder,"Test Farm");
                    var file = folder.resolve("Test Farm.litematic");
                    try {
                        lib.folder(lib.root,"../outside");
                        throw new AssertionError("Traversal");
                    } catch (java.io.IOException expected) {}
                    try {
                        lib.move(file,folder,"Test Farm");
                        throw new AssertionError("Overwrite");
                    } catch (java.io.IOException expected) {}
                    try (var thumbnail = new Thumbnail().render(file)) {
                        if (java.util.Arrays.stream(thumbnail.getPixels()).filter(pixel -> pixel != 0).count()<50)
                            throw new AssertionError("Empty thumbnail");
                    }
                    request(mc,"load","Farms/Test Farm.litematic","1","84","1");
                    var other = Placements.loaded().stream().filter(p -> !session.placements.shown.containsKey(p.getHashId())).findFirst().orElseThrow();
                    var external = other.getHashId().toString();
                    if (!Workspace.JSON.toJson(Placements.manage(session, "schematics", List.of())).contains(external)
                            || Placements.list().size()!=3) throw new AssertionError("Missing external placement");
                    session.command(new Session.Request("unload",null,System.currentTimeMillis(),List.of(external)));
                    var canceled = session.pending;
                    if (canceled == null || Placements.list().size()!=3) throw new AssertionError("Unapproved unload");
                    click(mc,"Cancel");
                    session.command(new Session.Request("unload",null,System.currentTimeMillis(),List.of(external)));
                    session.decide(canceled,true);
                    if (session.pending == null || Placements.list().size()!=3) throw new AssertionError("Stale confirmation");
                    Placements.manage(session,"move",List.of(external,"2","1","0"));
                    click(mc,"Confirm");
                    if (Placements.list().size()!=3) throw new AssertionError("Changed target");
                    session.command(new Session.Request("unload",null,System.currentTimeMillis()-600000,List.of(external)));
                    click(mc,"Confirm");
                    if (Placements.list().size()!=3) throw new AssertionError("Expired confirmation");
                    request(mc,"hide",external);
                    if (other.isEnabled()) throw new AssertionError("Still enabled");
                    request(mc,"show",external);
                    if (!other.isEnabled()) throw new AssertionError("Still disabled");
                    click(mc,"");
                    click(mc,"Bypass permissions: Off");
                    click(mc,"Done");
                    session.command(new Session.Request("unload",null,System.currentTimeMillis(),List.of(external)));
                    if (session.pending!=null || Placements.list().size()!=2) throw new AssertionError("Bypass");
                    click(mc,"");
                    click(mc,"Bypass permissions: On");
                    click(mc,"Done");
                    click(mc,"Archive");
                    if (Placements.list().size()!=2 || !session.chat.archived()) throw new AssertionError("Archive unloaded placements");
                    var owner = session;
                    session = owner.book.active;
                    request(mc,"unload",second.toString());
                    click(mc,"Archived");
                    click(mc,owner.chat.title());
                    click(mc,"Unarchive");
                    session = owner;
                    if (Placements.list().size()!=1 || !session.placements.shown.containsKey(id)) throw new AssertionError("Wrong placement removed");
                    request(mc,"show",second.toString());
                    if (Placements.list().size()!=2) throw new AssertionError("Show failed");
                    System.out.println("PROBE concurrent chats, archive, Nether, three placements PASS");
                    click(mc,"Schematics");
                    click(mc,"Loaded");
                    confirmed = ticks;
                    stage = 40;
                } else if (stage == 40 && ticks - (int)confirmed > 24) {
                    net.minecraft.client.Screenshot.grab(mc,false);
                    stage = 41;
                } else if (stage == 41) {
                    click(mc,"All");
                    if (!buttons(mc,"Load").isEmpty() || buttons(mc,"Open").size()!=2) throw new AssertionError("Nested entries at root");
                    tapAction(mc,"Open");
                    if (buttons(mc,"Load").size()!=1) throw new AssertionError("Open button");
                    click(mc,"All");
                    tile(mc);
                    if (buttons(mc,"Load").size()!=1) throw new AssertionError("Folder click");
                    click(mc,"All");
                    click(mc,"New Folder");
                    text(mc,"Sorters");
                    click(mc,"Save");
                    text(mc,"Test Farm");
                    tile(mc);
                    click(mc,"Rename");
                    text(mc,"Splitter");
                    click(mc,"Save");
                    text(mc,"Splitter");
                    tile(mc);
                    click(mc,"Move");
                    text(mc,"Sorters");
                    tile(mc);
                    click(mc,"Move Here");
                    var lib = new Library();
                    if (!Files.exists(lib.root.resolve("Sorters/Splitter.litematic"))) throw new AssertionError("UI move failed");
                    tapAction(mc,"Load");
                    if (Placements.loaded().size()!=3) throw new AssertionError("UI load failed");
                    try {
                        lib.move(lib.root.resolve("Sorters"),lib.root,"Moved");
                        throw new AssertionError("Moved loaded folder");
                    } catch (java.io.IOException expected) {
                        if (!expected.getMessage().contains("Unload")) throw expected;
                    }
                    tile(mc);
                    click(mc,"Load Schematic");
                    if (Placements.loaded().size()!=4) throw new AssertionError("Second placement");
                    tapAction(mc,"Unload");
                    if (!(mc.gui.screen() instanceof Picker)) throw new AssertionError("Missing placement picker");
                    var choice = mc.gui.screen().children().stream().filter(Button.class::isInstance).map(Button.class::cast)
                        .filter(b -> b.getMessage().getString().contains(" · ")).findFirst().orElseThrow();
                    choice.onPress(null);
                    if (Placements.loaded().size()!=3) throw new AssertionError("Wrong number of unloads");
                    click(mc,"Loaded");
                    text(mc,"Splitter");
                    tile(mc);
                    click(mc,"Unload");
                    if (Placements.loaded().size()!=2) throw new AssertionError("UI unload failed");
                    click(mc,"All");
                    var view = mc.gui.screen();
                    int w = Math.min(700,view.width-12), h = Math.min(440,view.height-12);
                    int left = (view.width-w)/2, top = (view.height-h)/2;
                    int cell = (w-16)/Math.max(2,(w-16)/96);
                    drag(mc,left+20+2*cell,top+70,left+20,top+70);
                    Path nested = lib.root.resolve("Farms/Sorters");
                    if (!Files.exists(nested.resolve("Splitter.litematic"))) throw new AssertionError("Grid folder drop");
                    tapAction(mc,"Open");
                    tap(mc,left+24,top+72,InputConstants.MOUSE_BUTTON_RIGHT);
                    click(mc,"Rename");
                    text(mc,"Storage");
                    click(mc,"Save");
                    if (!Files.exists(lib.root.resolve("Farms/Storage"))) throw new AssertionError("Rename folder");
                    tap(mc,left+w-76,top+10,InputConstants.MOUSE_BUTTON_LEFT);
                    int col = (w-16)/Math.max(2,(w-16)/120);
                    tap(mc,left+col+25,top+75,InputConstants.MOUSE_BUTTON_LEFT);
                    confirmed = ticks;
                    stage = 46;
                } else if (stage == 46 && ticks-(int)confirmed>5) {
                    net.minecraft.client.Screenshot.grab(mc,false);
                    stage = 47;
                } else if (stage == 47) {
                    var lib = new Library();
                    var view = mc.gui.screen();
                    int w = Math.min(700,view.width-12), h = Math.min(440,view.height-12);
                    int left = (view.width-w)/2, top = (view.height-h)/2;
                    int col = (w-16)/Math.max(2,(w-16)/120);
                    drag(mc,left+2*col+20,top+75,left+col+20,top+55);
                    if (!Files.exists(lib.root.resolve("Farms/Splitter.litematic"))) throw new AssertionError("Column parent drop");
                    drag(mc,left+col+20,top+95,left+col+20,top+75);
                    if (!Files.exists(lib.root.resolve("Farms/Storage/Splitter.litematic"))) throw new AssertionError("Column folder drop");
                    drag(mc,left+col+20,top+75,left+22,top+55);
                    if (!Files.exists(lib.root.resolve("Storage/Splitter.litematic"))) throw new AssertionError("Column root drop");
                    lib.move(lib.root.resolve("Storage"),lib.root,"Sorters");
                    click(mc,"Done");
                    click(mc,"Rename");
                    text(mc,"Manual title");
                    click(mc,"Save");
                    if (!session.chat.title().equals("Manual title")) throw new AssertionError("Rename failed");
                    System.out.println("PROBE folder, search, rename, move, load, unload PASS");
                    session.command(new Session.Request("snapshot"));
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
                    Files.writeString(original.resolve("creative"),"ok");
                    session.send("Place");
                    stage = 18;
                } else if (stage == 18 && session.pending != null) {
                    if (!session.pending.question().equals("Load schematic?")) throw new AssertionError(session.pending);
                    click(mc,"Confirm");
                    stage = 42;
                } else if (stage == 42 && session.pending != null) {
                    if (!session.pending.question().equals("Place blocks?") || session.creative.editing) throw new AssertionError(session.pending);
                    ((ChatPanel)mc.gui.screen()).tick();
                    stage = 44;
                } else if (stage == 44) {
                    net.minecraft.client.Screenshot.grab(mc,false);
                    stage = 45;
                } else if (stage == 45) {
                    click(mc,"Confirm");
                    stage = 43;
                } else if (stage == 43 && !session.busy) {
                    checkReply("placed");
                    if (!session.creative.canUndo(Area.dimension(mc))) throw new AssertionError("Undo unavailable");
                    if (session.placements.shown.size()!=3) throw new AssertionError("Build unloaded a placement");
                    click(mc,"Undo");
                    stage = 19;
                } else if (stage == 19 && !session.creative.editing) {
                    if (!session.status.startsWith("Removed")) throw new AssertionError(session.status);
                    if (session.book.chats.size()!=3 || !session.marks().contains("roof")) throw new AssertionError("Lost history");
                    if (!session.chat.title().equals("Manual title")) throw new AssertionError("Lost manual title");
                    request(mc,"hide",session.placements.latest().placement.getHashId().toString());
                    request(mc,"load","Sorters/Splitter.litematic","2","88","3","90");
                    System.out.println("PROBE creative placement and undo PASS");
                    var target = session.placements.latest().placement;
                    var ref = target.getHashId().toString();
                    var path = new Library().root.resolve("Minecraft AI/Compact Item Filter.litematic");
                    originalHash = Library.hash(path);
                    var req = new Session.Request("update",null,System.currentTimeMillis(),List.of(ref));
                    session.command(req);
                    if (session.pending==null) throw new AssertionError("No update card: "+session.status);
                    click(mc,"Cancel");
                    if (!Library.hash(path).equals(originalHash)) throw new AssertionError("Canceled update");
                    session.command(req);
                    Placements.manage(session,"rotate",List.of(ref,"90"));
                    click(mc,"Confirm");
                    if (!session.status.contains("changed") || !Library.hash(path).equals(originalHash)) throw new AssertionError("Stale request");
                    Placements.manage(session,"rotate",List.of(ref,"-90"));
                    var source = original.resolve("out/build.litematic");
                    byte[] valid = Files.readAllBytes(source);
                    session.command(req);
                    Files.writeString(source,"invalid draft");
                    click(mc,"Confirm");
                    if (!session.status.contains("changed") || !Library.hash(path).equals(originalHash))
                        throw new AssertionError("Draft changed after permission");
                    request(mc,"update",ref);
                    if (!Library.hash(path).equals(originalHash) || Placements.loaded().size()!=4)
                        throw new AssertionError("Damaged placement on invalid draft");
                    Files.write(source,valid);
                    target.toggleLocked();
                    session.command(req);
                    if (session.pending!=null || !session.status.contains("locked")) throw new AssertionError("Updated locked placement");
                    target.toggleLocked();
                    Files.writeString(original.resolve("revise"),ref);
                    initialPlacements = Workspace.JSON.toJson(Placements.list());
                    session.send("Update the schematic");
                    stage = 48;
                } else if (stage == 48 && session.pending!=null) {
                    var permission = session.pending;
                    if (!permission.question().equals("Update schematic?") || permission.update().placements().size()!=3)
                        throw new AssertionError("Wrong permission "+permission.question());
                    var path = new Library().root.resolve("Minecraft AI/Compact Item Filter.litematic");
                    if (!Library.hash(path).equals(originalHash)) throw new AssertionError("Update before consent");
                    click(mc,"Confirm");
                    stage = 49;
                } else if (stage == 48 && !session.busy) {
                    throw new AssertionError(session.history.getLast().text());
                } else if (stage == 49 && !session.busy) {
                    checkReply("Revised in place");
                    if (!initialPlacements.equals(Workspace.JSON.toJson(Placements.list()))) throw new AssertionError("Placement settings changed");
                    checkRevision();
                    var nativeFile = new Library().root.resolve("Sorters/Splitter.litematic");
                    var nativeHash = Library.hash(nativeFile);
                    if (nativeHash.equals(Library.hash(new Library().root.resolve("Minecraft AI/Compact Item Filter.litematic"))))
                        throw new AssertionError("Updated unrelated file");
                    request(mc,"update","Sorters/Splitter.litematic");
                    if (Library.hash(nativeFile).equals(nativeHash) || !initialPlacements.equals(Workspace.JSON.toJson(Placements.list())))
                        throw new AssertionError("Native update failed: "+session.status);
                    System.out.println("PROBE single approval, update, cancel, lock, stale draft and native placement PASS");
                    click(mc,"Archive");
                    if (System.getenv("MCAI_LIVE") != null) {
                        click(mc, "New Chat");
                        session = first.book.active;
                        stage = 20;
                    } else done(mc);
                } else if (stage == 20 && session.ready) {
                    session.book.settings.bypass = true;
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
