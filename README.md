# minecraft-ai (`mcai`)

Composable TypeScript SDK, real-model Minecraft renderer, 3D browser viewer, structure exporter, and headless Minecraft simulation harness for AI agents.

Builds are TypeScript files that export `part(name, (b) => { ... })`. Parts are built in local coordinates and stamped into larger parts with `place`, which rotates and mirrors block states for you. `mcai build` renders the result with real Minecraft block models, lints it, and exports `.mcfunction`, `.nbt`, and `.litematic`. `mcai sim` runs it on a live server to check that it actually works.

## Install

From this checkout on macOS or Linux, run

```sh
./install.sh
```

Open a fresh Claude Code, Codex, or Antigravity CLI session in any directory. Ask for a build in your own words, for example “Build me an automatic bamboo farm and give me a Litematica schematic.”

The installer uses Bun and JDK 25 if available. It downloads missing runtimes into `~/.mcai`, installs a standalone copy of the CLI there, and links `mcai` into `~/.local/bin` or `~/.bun/bin`. If neither directory is on PATH, use `~/.mcai/bin/mcai`. Run the same installer to update.

The installer registers the `minecraft-ai` skill in the user skill folders for Codex (`~/.agents/skills`), Claude Code (`~/.claude/skills`), and Antigravity (`~/.gemini/config/skills`). It leaves unrelated skills and shell profiles alone.

## Minecraft source

Installation decompiles the Minecraft Java 26.4 server locally with Vineflower. The first run needs network access and can use up to 6 GB of Java heap. The source stays under `~/.mcai/sources`. Decompilation can introduce errors. Use a game experiment to verify behavior.

```sh
mcai source                       # source directory
mcai source HopperBlockEntity     # matching Java files
mcai source net.minecraft.server.MinecraftServer
```

## Development

To work directly from the checkout with Bun installed, run

```sh
bun install
```

The first render downloads the client jar from Mojang and keeps its block models and textures. Source lookup, experiments and simulation share the server bundle. `mcai sim start --carpet` adds Fabric and Carpet.

`bun run tests/install.ts` tests installation, source lookup, skill registration, an export and a Minecraft trial in a temporary home.

## Usage

```sh
bun run mcai            # list commands
bun run mcai sim        # list simulation subcommands
bun run mcai api        # print the SDK reference
```

Examples live in `examples/` and `builds/`.

## Experiments

`bun run mcai experiment Trial.java --build build.ts` runs trusted Java code in a fresh local Minecraft world using JDK 25. The optional build becomes `input.nbt` in the run directory. Extra positional arguments go to `main`.

Use a default-package class with a `main` method that throws `Throwable`. Inside `TestWorld.launch(world -> { ... })`, use `world.level` to inspect the live ServerLevel and `world.step(ticks)` to advance it.

The test area starts at `TestWorld.ORIGIN` (0, 64, 0) and measures 16 blocks per side. `world.place(Path.of("input.nbt"))` expands the area to fit the structure and keeps every intersecting chunk loaded. `world.reset()` clears blocks and queued updates in that area and discards all Overworld entities. Trials in the same world share game time and random state.

## Environment

| Variable | Default |
| --- | --- |
| `MINECRAFT_ASSETS_DIR` | `~/.mcai/assets-26.4` |
| `MINECRAFT_SERVER_JAR` | `~/.mcai/server-26.4.jar` |
| `MCAI_SIM_DIR` | `~/.mcai/sim` |
| `MCAI_FABRIC_DIR` | `~/.mcai/fabric-26.4` |
