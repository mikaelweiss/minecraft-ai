package dev.mcai;

import java.io.IOException;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;

public final class CodexLiveTest {
    public static void main(String[] args) throws Exception {
        Path dir = null;
        String resume = null;
        String model = null;
        String effort = "low";
        String steer = null;
        String prompt = null;
        for (int i = 0; i < args.length; i++) {
            switch (args[i]) {
                case "--dir" -> dir = Path.of(args[++i]);
                case "--resume" -> resume = args[++i];
                case "--model" -> model = args[++i];
                case "--effort" -> effort = args[++i];
                case "--steer" -> steer = args[++i];
                default -> prompt = prompt == null ? args[i] : prompt + " " + args[i];
            }
        }
        boolean tempDir = dir == null;
        if (tempDir) dir = Files.createTempDirectory("mcai-codex-live-");
        if (prompt == null) prompt = "Run `echo hello-codex` and reply with one short sentence confirming the output.";

        var done = new CountDownLatch(1);
        var titled = new CountDownLatch(1);
        var failed = new AtomicBoolean();
        var steered = new AtomicBoolean();
        var midLine = new AtomicBoolean();
        String steerText = steer;
        LiveSession[] ref = new LiveSession[1];

        var events = new LiveEvents() {
            private void newline() {
                if (midLine.compareAndSet(true, false)) System.out.println();
            }

            @Override
            public void text(String delta) {
                midLine.set(true);
                System.out.print(delta);
                System.out.flush();
            }

            @Override
            public void activity(String line) {
                newline();
                System.out.println("[activity] " + line);
                if (steerText != null && steered.compareAndSet(false, true) && ref[0] != null) {
                    System.out.println("[steer] " + steerText);
                    ref[0].send(steerText);
                }
            }

            @Override
            public void todos(List<Todo> todos) {
                newline();
                System.out.println("[todos]");
                for (Todo todo : todos) System.out.println("  [" + todo.status() + "] " + todo.text());
            }

            @Override
            public void turnDone(String finalText) {
                newline();
                System.out.println("[done] " + finalText);
                done.countDown();
            }

            @Override
            public void error(String message) {
                newline();
                System.err.println("[error] " + message);
                failed.set(true);
                done.countDown();
            }

            @Override
            public void title(String title) {
                newline();
                System.out.println("[title] " + title);
                titled.countDown();
            }
        };

        System.out.println("[scratch] " + dir);
        try (LiveSession session = new CodexSession(dir, model, effort, resume, events)) {
            ref[0] = session;
            session.send(prompt);
            if (!done.await(150, TimeUnit.SECONDS)) {
                session.interrupt();
                System.err.println("\n[error] Timed out waiting for turn completion");
                System.exit(1);
            }
            if (resume == null) titled.await(5, TimeUnit.SECONDS);
            System.out.println("[session] " + session.sessionId() + " busy=" + session.busy());
        } finally {
            if (tempDir) deleteTree(dir);
        }
        if (failed.get()) System.exit(1);
    }

    private static void deleteTree(Path root) {
        try (var walk = Files.walk(root)) {
            for (Path path : walk.sorted(Comparator.reverseOrder()).toList()) {
                Files.deleteIfExists(path);
            }
        } catch (IOException ignored) {}
    }
}
