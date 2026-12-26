package dev.mcai;

import java.util.List;

interface LiveEvents {
    int TOOL_OUTPUT_CAP = 4000;

    void text(String delta);
    void activity(String line);
    void todos(List<Todo> todos);
    void turnDone(String finalText);
    void error(String message);
    void title(String title);
    default void asked(Asked asked) {}
    /** The agent no longer waits for this answer. */
    default void unasked(String id) {}
    default void toolStarted(String id, String kind, String label, String detail) {}
    default void toolFinished(String id, boolean ok, Integer exitCode, String output) {}

    static String trimOutput(String raw) {
        if (raw == null || raw.isEmpty()) return "";
        String s = raw.replace("\r\n", "\n").replace('\r', '\n');
        int start = 0;
        while (start < s.length() && s.charAt(start) == '\n') start++;
        int end = s.length();
        while (end > start && (s.charAt(end - 1) == '\n' || s.charAt(end - 1) == ' ' || s.charAt(end - 1) == '\t')) end--;
        s = s.substring(start, end);
        if (s.length() <= TOOL_OUTPUT_CAP) return s;
        String tail = s.substring(s.length() - TOOL_OUTPUT_CAP);
        int nl = tail.indexOf('\n');
        if (nl >= 0 && nl < 200 && nl + 1 < tail.length()) tail = tail.substring(nl + 1);
        return "… (earlier output omitted)\n" + tail;
    }
}
