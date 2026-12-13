---
name: minecraft-ai
description: Build, inspect, or test Minecraft Java structures, farms, and redstone contraptions. Export Litematica schematics or look up Minecraft server mechanics.
---

Use `mcai` from any directory. If it isn't on PATH, use `"$HOME/.mcai/bin/mcai"`. Run `mcai` for the command list.

- `mcai init <dir>` creates a TypeScript workspace. `mcai api` prints the SDK reference and import path.
- `mcai build <file>` renders, lints, and exports to `out/` beside the input. Use `--out <dir>` for a separate destination.
- `mcai source` prints the local decompiled server source root. `mcai source <ClassName>` prints matching file paths.
- `mcai experiment Trial.java --build <file>` runs trusted Java in a fresh Minecraft world. `mcai experiment --help` shows the test interface.
- `mcai sim` lists controls for a persistent headless server.
