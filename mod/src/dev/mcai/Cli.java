package dev.mcai;

import java.nio.file.*;
import java.util.List;

final class Cli {
    static final Path HOME = cliHome(Path.of(System.getProperty("user.home")));
    static final String PATH = String.join(":", System.getenv().getOrDefault("PATH", ""),
        HOME + "/.local/bin", HOME + "/.npm-global/bin", HOME + "/.bun/bin", HOME + "/.cargo/bin", "/opt/homebrew/bin",
        "/usr/local/bin", "/run/current-system/sw/bin", HOME + "/.nix-profile/bin", "/usr/bin", "/bin");

    private static Path cliHome(Path home) {
        Path suffix = Path.of("Library/Application Support/ModrinthApp/instance-data/home");
        if (!home.endsWith(suffix)) return home;
        for (int i = 0; i < suffix.getNameCount(); i++) home = home.getParent();
        return home;
    }

    static ProcessBuilder command(List<String> args) {
        var builder = new ProcessBuilder(args);
        builder.environment().put("PATH", PATH);
        builder.environment().put("HOME", HOME.toString());
        builder.environment().put("USER", System.getProperty("user.name"));
        builder.environment().put("LOGNAME", System.getProperty("user.name"));
        builder.environment().remove("CLAUDECODE");
        return builder;
    }

    static String tool(String name) {
        for (String folder : PATH.split(":")) {
            Path file = Path.of(folder, name);
            if (file.isAbsolute() && Files.isExecutable(file) && Files.isRegularFile(file)) return file.toString();
        }
        return null;
    }
}
