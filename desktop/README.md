# Minecraft AI Redstone Lab

Standalone Tauri v2 + React desktop app for running autonomous Minecraft redstone experiments. Each conversation gets its own isolated workspace and persistent headless Fabric + Carpet test world, completely separate from the in-game Fabric mod.

## Features

- **Isolated workspaces & test worlds (`~/.mcai/lab/<uuid>/`)**: Every conversation persists its metadata (`chat.json`), history (`messages.json`), TypeScript workspace (`workspace/`), and dedicated test world (`sim/`). Non-colliding Minecraft and RCON ports are allocated automatically and persisted per conversation.
- **Live agent sessions**: Runs `claude` (`stream-json`), `codex` (`app-server`), or `agy` (`acp`) with streamed text deltas, expandable inline tool rows, live Plan cards while a turn is running, Stop/interrupt, model and reasoning-effort pickers, and session resume across restarts.
- **Lazy & idle-managed servers**: A conversation's test world starts via `mcai sim start --carpet` on its first turn (not on app launch), stops automatically after 10 minutes idle with no running turn, and stops cleanly when the app quits.
- **Live right pane**: Shows server state (`stopped` / `starting` / `running`), live tick rate from `mcai sim status`, Start/Stop controls, latest build manifest stats, and renders (`workspace/out/*.png`, newest first) that update automatically as files change.

## Prerequisites

- [Bun](https://bun.sh) and Rust (`cargo`)
- Installed `mcai` CLI (`~/.mcai/installation.json` or `mcai` on `PATH`)
- At least one supported agent CLI installed and signed in: `agy` (Antigravity), `claude` (Claude Code), or `codex` (Codex)

## Build & Run

```sh
cd desktop
bun install

# Typecheck and bundle the frontend
bun run build

# Run Rust backend unit tests
(cd src-tauri && CARGO_BUILD_JOBS=4 cargo test)

# Run the live test-world lifecycle integration test (boots a real Fabric+Carpet server)
(cd src-tauri && CARGO_BUILD_JOBS=4 cargo test sim_world_lifecycle -- --ignored --nocapture)

# Launch in dev mode (Vite + Tauri)
CARGO_BUILD_JOBS=4 bun run tauri:dev

# Build debug macOS .app bundle
CARGO_BUILD_JOBS=4 bun tauri build --debug

# Launch the built debug .app
open "src-tauri/target/debug/bundle/macos/Minecraft AI.app"

# Build release macOS .app bundle
CARGO_BUILD_JOBS=4 bun run tauri:build
```

The debug bundle is written to `desktop/src-tauri/target/debug/bundle/macos/Minecraft AI.app`.
