# minecraft-ai (`mcai`)

Composable TypeScript SDK, real-model Minecraft renderer, 3D browser viewer, structure exporter, and headless Minecraft simulation harness for AI agents.

Builds are TypeScript files that export `part(name, (b) => { ... })`. Parts are built in local coordinates and stamped into larger parts with `place`, which rotates and mirrors block states for you. `mcai build` renders the result with real Minecraft block models, lints it, and exports `.mcfunction`, `.nbt`, and `.litematic`. `mcai sim` runs it on a live server to check that it actually works.

## Setup

```sh
bun install
```

The first render downloads the Minecraft 26.4 client jar from Mojang and keeps its block models and textures. The first `mcai sim start` downloads the server jar, and `--carpet` adds Fabric and Carpet. Each download happens once. `mcai sim` also needs Java.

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
