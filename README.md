# minecraft-ai (`mcai`)

Composable TypeScript SDK, real-model Minecraft renderer, 3D browser viewer, structure exporter, and headless Minecraft simulation harness for AI agents.

Builds are TypeScript files that export `part(name, (b) => { ... })`. Parts are built in local coordinates and stamped into larger parts with `place`, which rotates and mirrors block states for you. `mcai build` renders the result with real Minecraft block models, lints it, and exports `.mcfunction`, `.nbt`, and `.litematic`. `mcai sim` runs it on a live server to check that it actually works.

## Setup

```sh
bun install
unzip <minecraft-26.4-client.jar> 'assets/minecraft/*' -d ~/.mcai
cp <minecraft-26.4-server.jar> ~/.mcai/server.jar
```

The textures are needed for every render. The server jar is needed only for `mcai sim` and `mcai bench`. Fabric and Carpet download on first use.

## Usage

```sh
bun run mcai            # list commands
bun run mcai sim        # list simulation subcommands
bun run mcai api        # print the SDK reference
```

Examples live in `examples/` and `builds/`.

## Environment

| Variable | Default |
| --- | --- |
| `MINECRAFT_ASSETS_DIR` | `~/.mcai/assets/minecraft` |
| `MINECRAFT_SERVER_JAR` | `~/.mcai/server.jar` |
| `MCAI_SIM_DIR` | `~/.mcai/sim` |
| `MCAI_FABRIC_DIR` | `~/.mcai/fabric-26.4` |
| `AGY_BIN`, `CLAUDE_BIN` | `agy`, `claude` (benchmark runners) |

`mcai bench` also needs `uv` for the Python arms.
