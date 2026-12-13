package dev.mcai;

import net.fabricmc.api.ClientModInitializer;
import net.fabricmc.fabric.api.client.event.lifecycle.v1.ClientTickEvents;
import net.minecraft.core.BlockPos;

public final class Smoke implements ClientModInitializer {
    int ticks, stage;
    Object confirmed;
    Session session;
    @Override public void onInitializeClient() {
        ClientTickEvents.END_CLIENT_TICK.register(mc -> {
            if (++ticks % 100 == 0) System.out.println("PROBE waiting " + stage + " " + mc.gui.screen());
            if (ticks > 2600) { mc.stop(); return; }
            if (mc.gui.screen() instanceof net.minecraft.client.gui.screens.BackupConfirmScreen screen && confirmed != screen
                    && mc.gameDirectory.toPath().toAbsolutePath().normalize().equals(java.nio.file.Path.of(System.getProperty("mcai.test", "/no-test")))) {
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
                    session.a = new BlockPos(0, 64, 0);
                    session.b = new BlockPos(15, 79, 15);
                    stage = 1;
                } else if (stage == 1 && session.ready) {
                    if (!Workspace.tool("codex").endsWith("/fake-tools/codex")) throw new AssertionError("Test CLI missing");
                    session.choose();
                    session.choose();
                    session.choose();
                    if (session.providers.get(session.provider) != Agent.Provider.CODEX) throw new AssertionError("Wrong provider");
                    session.send("Run a local test");
                    stage = 2;
                } else if (stage == 2 && ticks % 150 == 0) {
                    net.minecraft.client.Screenshot.grab(mc, false);
                } else if (stage == 2 && !session.busy) {
                    System.out.println("PROBE " + session.status + " " + session.history);
                    if (!session.history.getLast().text().contains("fixture ready")) throw new AssertionError("Response missing");
                    session.preview(false, null);
                    System.out.println("PROBE " + session.status);
                    if (!session.preview.visible()) throw new AssertionError("No hologram");
                    net.minecraft.client.Screenshot.grab(mc, false);
                    session.capture(true, null, null);
                    stage = 3;
                } else if (stage == 3 && !session.busy) {
                    System.out.println("PROBE " + session.status);
                    if (!session.status.equals("World copy ready")) throw new AssertionError("No copy");
                    session.b = new BlockPos(13, 68, 11);
                    session.preview(false, null);
                    System.out.println("PROBE rotated " + session.status);
                    if (!session.status.contains("90°") && !session.status.contains("270°")) throw new AssertionError("Did not rotate");
                    session.preview(true, null);
                    if (session.preview.visible()) throw new AssertionError("Preview did not hide");
                    java.nio.file.Files.writeString(mc.gameDirectory.toPath().resolve("success"), "pass");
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
