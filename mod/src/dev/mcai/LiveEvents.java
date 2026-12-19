package dev.mcai;

import java.util.List;

interface LiveEvents {
    void text(String delta);
    void activity(String line);
    void todos(List<Todo> todos);
    void turnDone(String finalText);
    void error(String message);
    void title(String title);
}
