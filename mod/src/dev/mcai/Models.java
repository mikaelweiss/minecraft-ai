package dev.mcai;

import com.google.gson.JsonParser;
import dev.mcai.Agent.Provider;
import java.io.*;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.TimeUnit;
import java.util.regex.Pattern;

final class Models {
    record Model(String id, String label, List<String> efforts) {}
    record Choice(String model, String effort) {
        static final Choice DEFAULT = new Choice("", "");

        List<String> flags(Provider tool) {
            var args = new ArrayList<String>();
            if (!model.isEmpty()) {
                String id = tool == Provider.AGY && !effort.isEmpty() ? model + "-" + effort : model;
                args.addAll(List.of("--model", id));
            }
            if (!effort.isEmpty()) {
                if (tool == Provider.CODEX) args.addAll(List.of("-c", "model_reasoning_effort=\"" + effort + "\""));
                if (tool == Provider.CLAUDE) args.addAll(List.of("--effort", effort));
            }
            return args;
        }
    }

    static final List<String> LEVELS = List.of("low", "medium", "high", "xhigh", "max");
    private static final Pattern VARIANT = Pattern.compile("-(low|medium|high|xhigh|max)$");

    static List<Model> load(Provider tool) throws Exception {
        return switch (tool) {
            case CODEX -> codex();
            case CLAUDE -> List.of(new Model("opus", "Opus", LEVELS), new Model("sonnet", "Sonnet", LEVELS),
                new Model("haiku", "Haiku", LEVELS), new Model("fable", "Fable", LEVELS));
            case AGY -> antigravity();
        };
    }

    private static List<Model> codex() throws IOException {
        Path home = Path.of(System.getenv().getOrDefault("CODEX_HOME", Cli.HOME + "/.codex"));
        var json = JsonParser.parseString(Files.readString(home.resolve("models_cache.json"))).getAsJsonObject();
        var models = new ArrayList<Model>();
        for (var item : json.getAsJsonArray("models")) {
            var model = item.getAsJsonObject();
            if (!"list".equals(model.get("visibility").getAsString())) continue;
            var levels = new ArrayList<String>();
            for (var level : model.getAsJsonArray("supported_reasoning_levels"))
                levels.add(level.getAsJsonObject().get("effort").getAsString());
            models.add(new Model(model.get("slug").getAsString(), model.get("display_name").getAsString(), levels));
        }
        return models;
    }

    private static List<Model> antigravity() throws Exception {
        var process = Cli.command(List.of(Cli.tool("agy"), "--output-format", "json", "models"))
            .redirectError(ProcessBuilder.Redirect.DISCARD).start();
        try {
            process.getOutputStream().close();
            if (!process.waitFor(10, TimeUnit.SECONDS) || process.exitValue() != 0)
                throw new IOException("Cannot list Antigravity models");
            String json = new String(process.getInputStream().readAllBytes(), java.nio.charset.StandardCharsets.UTF_8);
            var models = new LinkedHashMap<String, Model>();
            for (String line : JsonParser.parseString(json).getAsJsonObject().get("response").getAsString().lines().toList()) {
                String[] parts = line.split("\\t", 2);
                if (parts.length != 2) continue;
                var variant = VARIANT.matcher(parts[0]);
                if (variant.find()) {
                    String id = parts[0].substring(0, variant.start());
                    String label = parts[1].replaceFirst(" \\([^)]*\\)$", "");
                    models.computeIfAbsent(id, key -> new Model(key, label, new ArrayList<>())).efforts.add(variant.group(1));
                } else models.put(parts[0], new Model(parts[0], parts[1], List.of()));
            }
            return models.values().stream().map(m -> new Model(m.id, m.label,
                LEVELS.stream().filter(m.efforts::contains).toList())).toList();
        } finally {
            process.destroyForcibly();
        }
    }
}
