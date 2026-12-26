package dev.mcai;

import java.util.*;
import java.util.function.Consumer;
import com.google.gson.*;

/** What the agent waits for the player to answer. The reply takes one answer for each question, in order. */
record Asked(String id, List<Question> questions, Consumer<List<String>> reply) {
    record Question(String id, String question, List<Choice> options, boolean multiSelect) {}
    record Choice(String label, String description) {}

    /** Reads the question list Claude and Codex both send. Codex sends null options when it suggests none. */
    static List<Question> read(JsonObject request) {
        var questions = new ArrayList<Question>();
        if (request == null || !(request.get("questions") instanceof JsonArray list)) return questions;
        for (var item : list) {
            if (!(item instanceof JsonObject q)) continue;
            var options = new ArrayList<Choice>();
            if (q.get("options") instanceof JsonArray choices)
                for (var choice : choices)
                    if (choice instanceof JsonObject c) options.add(new Choice(text(c, "label"), text(c, "description")));
            questions.add(new Question(text(q, "id"), text(q, "question"), options,
                q.get("multiSelect") instanceof JsonPrimitive multi && multi.getAsBoolean()));
        }
        return questions;
    }

    private static String text(JsonObject object, String key) {
        return object.get(key) instanceof JsonPrimitive value ? value.getAsString() : "";
    }
}
