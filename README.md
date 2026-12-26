# minecraft-ai (`mcai`)

Ask a coding agent to design a Minecraft Java build, test it in a local Minecraft world, and export a Litematica schematic.

For in-game chat, world copies and hologram previews, see the [Fabric mod](mod/README.md) for 26.3 and 26.4. The install command below sets up the standalone CLI.

## Install

On macOS or Linux, run this from any directory.

```sh
curl -fsSL https://raw.githubusercontent.com/mikaelweiss/minecraft-ai/main/install.sh | sh
```

Choose Claude Code, Codex, or Antigravity with the arrow keys and Space. Press Enter to install. Detected tools start selected. Deselect all for CLI only. Tools that share a skills folder will see the same skill.

Open a fresh session and try “Build me an automatic bamboo farm and give me a Litematica schematic.”

The installer verifies the GitHub release archive, uses Bun and JDK 25 if available, and downloads missing runtimes into `~/.mcai`. It links `mcai` into `~/.local/bin` or `~/.bun/bin`. If neither directory is on PATH, use `~/.mcai/bin/mcai`. Shell profiles stay unchanged.

Rerun the command to change integrations. For unattended installation replace `| sh` with `| sh -s -- --tools claude,codex`. The flag accepts `all`, `none`, or a comma-separated selection of `claude`, `codex`, and `antigravity`.

## Updates

`mcai --version` prints the installed version. `mcai update` checks for a newer stable [GitHub release](https://github.com/mikaelweiss/minecraft-ai/releases/latest) and installs it immediately.

During normal use, mcai checks at most once every 24 hours. Updates refresh the CLI, SDK, and selected skills. The next command uses the updated CLI. Restart your agent session to reload skills. If an update fails, the existing installation stays active. Set `MCAI_AUTO_UPDATE=0` to disable automatic checks.

## Minecraft source

Installation decompiles the Minecraft Java 26.4 server locally with Vineflower. The first run needs network access and can use up to 6 GB of Java heap. The source stays under `~/.mcai/sources`. Decompilation can introduce errors. Use a game experiment to verify behavior.

```sh
mcai source                       # source directory
mcai source HopperBlockEntity     # matching Java files
mcai source net.minecraft.server.MinecraftServer
```

## Development

To install from a checkout, run `./install.sh`. To develop with Bun, run

```sh
bun install
```

The first render downloads the client jar from Mojang and keeps its block models and textures. Source lookup, experiments and simulation share the server bundle. `mcai sim start --carpet` adds Fabric and Carpet.

To publish a stable release, set `version` in `package.json`, commit it and push a matching `vX.Y.Z` tag. The release workflow checks the version and publishes the installer archive and its SHA-256 checksum.

## Usage

```sh
bun run mcai            # list commands
bun run mcai sim        # list simulation subcommands
bun run mcai api        # print the SDK reference
```

## Experiments

`bun run mcai experiment Trial.java --build build.ts` runs trusted Java code in a fresh local Minecraft world using JDK 25. The optional build becomes `input.nbt` in the run directory. Extra positional arguments go to `main`.

Use a default-package class with a `main` method that throws `Throwable`. Inside `TestWorld.launch(world -> { ... })`, use `world.level` to inspect the live ServerLevel and `world.step(ticks)` to advance it.

The test area starts at `TestWorld.ORIGIN` (0, 64, 0) and measures 16 blocks per side. `world.place(Path.of("input.nbt"))` expands the area to fit the structure and keeps every intersecting chunk loaded. `world.reset()` clears blocks and queued updates in that area and discards all Overworld entities. Trials in the same world share game time and random state.

## Tests

`bun run mcai test build.test.ts` runs a build in the real game and checks what you expect of it, such as a door that opens when its lever is used. A failure prints what led to it. `bun run mcai test --help` shows how to write one.

## Environment

| Variable | Default |
| --- | --- |
| `MINECRAFT_ASSETS_DIR` | `~/.mcai/assets-26.4` |
| `MINECRAFT_SERVER_JAR` | `~/.mcai/server-26.4.jar` |
| `MCAI_SIM_DIR` | `~/.mcai/sim` |
| `MCAI_FABRIC_DIR` | `~/.mcai/fabric-26.4` |
