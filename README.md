# minecraft-ai (`mcai`)

Proof-of-concept voxel compiler, annotated multi-angle renderer, spatial linter, and A/B test harness for agent-first Minecraft building.

## Commands

Run via `bun run src/cli.ts <command>` (or `bun run mcai <command>`):

- `init <dir> --mode structured|baseline` creates an agent workspace
- `build <scene.json> [--out dir]` compiles a structured scene, renders `annotated.png`, prints 2D slices and lint checks, and exports `build.mcfunction`
- `build-raw <file.mcfunction> [--out dir]` compiles raw `setblock`/`fill` commands and renders unannotated `plain.png`
- `inspect <scene.json> [--y N] [--slice-x N] [--slice-z N] [--part id]` prints a targeted floor plan, cross-section, or part breakdown
- `lint <scene.json|file.mcfunction>` runs deterministic spatial checks on either format
- `compare <fileA> <fileB> [--out comparison.png]` produces a side-by-side comparison image and scorecard
- `view <fileA> [fileB] [--port 3456]` starts the interactive 3D browser viewer (single or side-by-side)
- `schema` prints the structured Scene JSON reference

See `benchmark/prompts.md` for the ready-to-run A/B benchmark between structured mode and raw baseline mode.
