# minecraft-ai (`mcai`)

Composable TypeScript SDK, multi-scale annotated renderer, directional redstone inspector, 3D browser viewer, and A/B benchmark CLI for Minecraft AI agents.

## Core model

Builds are plain TypeScript files exporting `part(name, (b) => { ... })`:
- Exact 1-block control: `set`, `fill`, `carve`, `line`, `door`, `layer` (2D horizontal ASCII grid), `facade` (2D vertical ASCII grid)
- Modular composition: build small units in local `(0, 0, 0)` coordinates, inspect them standalone via `--export`, then stamp with `place(..., { at, rotate, mirror, align, snap, repeat })` with automatic block-state rotation for every redstone component, stair, slab, log, fence, and door
- Named `socket()` connection points so modules snap together without global coordinate math
- Multi-scale zoom: inspect the full build OR isolate any nested room or circuit with `--focus <path>` and `--cutaway-y <N>`

## Commands

Run via `bun run src/cli.ts <command>` (or `bun run mcai <command>`):

- `init <dir> --mode ts|baseline` creates a workspace
- `build <build.ts> [--export name] [--focus path] [--cutaway-y N] [--out dir]` compiles, renders `annotated.png`, prints component hierarchy, 2D slices with directional redstone glyphs, lint report, and exports `build.mcfunction`
- `build-raw <file.mcfunction> [--out dir]` compiles raw baseline commands and renders unannotated `plain.png`
- `inspect <build.ts> [--export name] [--focus path] [--y N] [--slice-x N] [--slice-z N] [--cutaway-y N]` zooms into any layer, cross-section, or component
- `lint <build.ts|file.mcfunction>` runs spatial and redstone checks
- `compare <fileA> <fileB> [--out comparison.png]` renders side-by-side comparison PNG and scorecard
- `view <fileA> [fileB] [--export name] [--focus path] [--port 3456]` opens the interactive 3D browser viewer
- `api` prints the SDK reference
