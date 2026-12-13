package dev.mcai;

import net.fabricmc.api.ClientModInitializer;
import net.fabricmc.fabric.api.client.event.lifecycle.v1.ClientTickEvents;
import java.nio.file.Files;
import java.nio.file.Path;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.components.Button;
import net.minecraft.world.level.block.Blocks;

public final class Smoke implements ClientModInitializer {
    int ticks, stage;
    Object confirmed;
    Session session;
    Path original;

    static void click(Minecraft mc, String label) {
        if (mc.gui.screen() instanceof ChatPanel panel) panel.tick();
        mc.gui.screen().children().stream().filter(Button.class::isInstance).map(Button.class::cast)
            .filter(b -> b.active && b.getMessage().getString().equals(label)).findFirst()
            .orElseThrow(() -> new AssertionError("Missing button " + label)).onPress(null);
    }

    void checkReply(String expected) {
        if (!session.history.getLast().text().contains(expected)) throw new AssertionError(session.history.toString());
    }

    @Override public void onInitializeClient() {
        ClientTickEvents.END_CLIENT_TICK.register(mc -> {
            if (!mc.gameDirectory.toPath().toAbsolutePath().normalize().equals(Path.of(System.getProperty("mcai.test", "/no-test")))) return;
            if (++ticks % 100 == 0) System.out.println("PROBE waiting " + stage + " " + mc.gui.screen());
            if (ticks > 2600) { mc.stop(); return; }
            if (mc.gui.screen() instanceof net.minecraft.client.gui.screens.BackupConfirmScreen screen && confirmed != screen) {
                confirmed = screen;
                var buttons = screen.children().stream().filter(net.minecraft.client.gui.components.Button.class::isInstance).toList();
                ((net.minecraft.client.gui.components.Button)buttons.get(1)).onPress(null);
                return;
            }
            if (mc.player == null || mc.level == null || mc.getSingleplayerServer() == null) return;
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
                    click(mc, "Radius: 12");
                    click(mc, "8 blocks");
                    var area = Area.current(mc, session.book.settings.radius);
                    if (!area.min().equals(mc.player.blockPosition().offset(-8, -8, -8)) || area.size().getX() != 17)
                        throw new AssertionError("Wrong capture bounds");
                    var server = mc.getSingleplayerServer();
                    server.execute(() -> server.overworld().setBlockAndUpdate(area.min(), Blocks.STONE_BRICKS.defaultBlockState()));
                    session.send("Run a local test");
                    stage = 2;
                } else if (stage == 2 && ticks % 150 == 0) {
                    net.minecraft.client.Screenshot.grab(mc, false);
                } else if (stage == 2 && !session.busy) {
                    System.out.println("PROBE " + session.status + " " + session.history);
                    checkReply("fixture ready");
                    session.choose(Agent.Provider.CLAUDE);
                    if (session.tool != Agent.Provider.CODEX) throw new AssertionError("Unlocked tool");
                    session.preview(false, null);
                    System.out.println("PROBE " + session.status);
                    if (!session.preview.visible()) throw new AssertionError("No hologram");
                    net.minecraft.client.Screenshot.grab(mc, false);
                    session.capture(true, null, null);
                    stage = 3;
                } else if (stage == 3 && !session.busy) {
                    System.out.println("PROBE " + session.status);
                    if (!session.status.equals("World copy ready")) throw new AssertionError("No copy");
                    Files.writeString(session.dir.resolve("out/placement.json"), "{\"x\":0,\"y\":64,\"z\":0,\"rotation\":90}");
                    session.preview(false, null);
                    System.out.println("PROBE rotated " + session.status);
                    if (!session.status.contains("90°") && !session.status.contains("270°")) throw new AssertionError("Did not rotate");
                    session.preview(true, null);
                    if (session.preview.visible()) throw new AssertionError("Preview did not hide");
                    click(mc, "New Chat");
                    stage = 6;
                } else if (stage == 6 && !session.busy) {
                    if (session.dir.equals(original) || !session.history.isEmpty() || Files.exists(session.dir.resolve("snapshot.txt"))
                        || Files.exists(session.dir.resolve("out/build.litematic"))) throw new AssertionError("Chat leaked");
                    click(mc, "Codex");
                    click(mc, "Claude Code");
                    stage = 7;
                } else if (stage == 7 && !session.models.get(Agent.Provider.CLAUDE).isEmpty()) {
                    click(mc, "CLI Default");
                    click(mc, "Sonnet");
                    click(mc, "Default");
                    click(mc, "medium");
                    session.send("Test Claude");
                    stage = 8;
                } else if (stage == 8 && !session.busy) {
                    checkReply("Claude ready");
                    click(mc, "New Chat");
                    stage = 9;
                } else if (stage == 9 && !session.busy) {
                    click(mc, "Claude Code");
                    click(mc, "Antigravity");
                    stage = 10;
                } else if (stage == 10 && !session.models.get(Agent.Provider.AGY).isEmpty()) {
                    click(mc, "high");
                    click(mc, "low");
                    session.send("Test Antigravity");
                    stage = 11;
                } else if (stage == 11 && !session.busy) {
                    checkReply("Antigravity ready");
                    click(mc, "History");
                    click(mc, "Codex · Run a local test");
                    stage = 12;
                } else if (stage == 12 && !session.busy) {
                    if (!session.dir.equals(original) || session.tool != Agent.Provider.CODEX ||
                        !Files.exists(session.dir.resolve("out/build.litematic"))) throw new AssertionError("Wrong workspace");
                    checkReply("fixture ready");
                    session.choose(Agent.Provider.AGY);
                    if (session.tool != Agent.Provider.CODEX) throw new AssertionError("Unlocked saved tool");
                    click(mc, "high");
                    click(mc, "low");
                    var saved = new Chats(original);
                    saved.load();
                    if (saved.chats.size() != 3 || saved.chats.getFirst().tool() != Agent.Provider.CODEX ||
                        saved.settings.radius != 8 || !saved.settings.choice(Agent.Provider.CODEX).effort().equals("low"))
                        throw new AssertionError("Chat settings missing");
                    var legacy = Files.createDirectory(Workspace.ROOT.resolve(java.util.UUID.randomUUID().toString()));
                    Files.copy(original.resolve("conversation.json"), legacy.resolve("conversation.json"));
                    var existing = new Chats(legacy);
                    existing.load();
                    if (existing.chats.getFirst().tool() != Agent.Provider.CODEX ||
                        !existing.chats.getFirst().dir().equals(legacy)) throw new AssertionError("Existing chat misidentified");
                    Files.writeString(mc.gameDirectory.toPath().resolve("success"), "pass");
                    session.close();
                    System.out.println("PROBE PASS");
                    stage = 4;
                    mc.stop();
                }
            } catch (Throwable failure) {
                failure.printStackTrace();
                System.out.println("PROBE FAIL");
                mc.stop();
            }
        });
    }
}
