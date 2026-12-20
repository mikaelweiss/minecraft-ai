package dev.mcai;

import java.util.function.Consumer;

interface LiveSession extends AutoCloseable {
    @FunctionalInterface
    interface ToolApprover {
        void approve(String tool, String detail, Consumer<Boolean> decide);
    }

    void send(String text);
    void interrupt();
    boolean busy();
    boolean alive();
    String sessionId();
}
