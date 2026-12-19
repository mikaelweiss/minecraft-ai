package dev.mcai;

interface LiveSession extends AutoCloseable {
    void send(String text);
    void interrupt();
    boolean busy();
    String sessionId();
}
