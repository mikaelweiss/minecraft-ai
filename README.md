# minecraft-ai (`mcai`)

Composable TypeScript SDK, real-model Minecraft renderer, 3D browser viewer, `.nbt` structure exporter, and headless Minecraft simulation harness for AI agents.

## Core model

Builds are plain TypeScript files exporting `part(name, (b) => { ... })`:
- Exact 1-block control: `set` (with optional block `nbt`), `entity` (minecarts, items, mobs), `fill`, `carve`, `line`, `door`, `layer` (2D horizontal ASCII grid), `facade` (2D vertical ASCII grid)
- Modular composition: build small units in local `(0, 0, 0)` coordinates, inspect them standalone via `--export`, then stamp with `place(..., { at, rotate, mirror, align, snap, repeat })` with automatic block-state and entity-motion transforms
- Real Minecraft block models from `blockstates/*.json` and `models/block/*.json` in both the offline PNG sheets and Three.js browser viewer
- Multi-scale zoom: inspect the full build or isolate any nested room or circuit with `--focus <path>` and `--cutaway-y <N>`
- Live physics verification: boot a headless Minecraft server, place `.nbt` structures atomically, step ticks, scan live blocks/entities back from disk, diff against design, and audit container vs escaped items

## Commands

Available globally as `mcai` (or via `bun run mcai` inside this repo):

- `mcai init <dir> --mode ts|baseline` creates a workspace
- `mcai build <build.ts> [--export name] [--focus path] [--cutaway-y N] [--out dir]` compiles, renders `annotated.png`, prints component hierarchy, 2D slices with signal-flow redstone arrows, lint report, and exports both `build.mcfunction` (with 2-pass rails + entity summons) and `build.nbt`
- `mcai build-raw <file.mcfunction> [--out dir]` compiles raw baseline commands and renders unannotated `plain.png`
- `mcai inspect <build.ts> [--export name] [--focus path] [--y N] [--slice-x N] [--slice-z N] [--cutaway-y N]` zooms into any layer, cross-section, or component
- `mcai lint <build.ts|file.mcfunction>` runs spatial and redstone checks
- `mcai compare <fileA> <fileB> [--out comparison.png]` renders side-by-side comparison PNG and scorecard
- `mcai view <fileA> [fileB] [--export name] [--focus path] [--port 3456]` opens the interactive 3D browser viewer
- `mcai sim start|stop|status|rcon|place|tick|scan|items` runs and inspects builds in a live headless Minecraft server
- `mcai bench [--out dir] [--arms list] [--tasks list] [--runner agy|claude] [--model id] [--timeout 15m]` runs parallel multi-arm benchmarks and scores outputs on a clean Minecraft 26.4 server
- `mcai api` prints the SDK reference
