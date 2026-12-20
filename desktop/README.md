# Minecraft AI Desktop

Read-only Tauri v2 + React desktop app for Minecraft AI, styled after Aspen.

- **Left sidebar**: Scans `~/Library/Application Support/ModrinthApp/profiles/*/minecraft-ai/*/conversation.json` (read-only), merging titles, providers, and archive flags from `*.threads.json` / `*.chats.json`, with search (`⌘K`), profile filtering, active/archived grouping, and keyboard navigation (`⌥↑`/`⌥↓`).
- **Center chat pane**: Renders the selected conversation with user message bubbles, GFM Markdown assistant responses, error alerts, and message copy actions.
- **Right preview pane**: Resizable simulation view placeholder (`⇧⌘P`), showing read-only build manifest stats (`out/manifest.json`), workspace artifacts (`.litematic`, `.nbt`, `.java` trials), world context (`context.json`), and a Renders tab when `out/*.png` files exist.

Nothing in `ModrinthApp` is ever written or modified.

## Build & Run

```sh
cd desktop
bun install

# Typecheck and bundle the frontend
bun run build

# Run Rust backend unit tests
(cd src-tauri && CARGO_BUILD_JOBS=4 cargo test)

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
To point the app at a different profiles directory, set `MCAI_PROFILES_DIR`.
