# A/B Benchmark Guide

Compare **TypeScript SDK Mode** (`part`, `place`, `layer`, `socket`, auto-rotated block states, `--focus` zoom, annotated renders, directional redstone glyphs, spatial linter) against **Baseline Mode** (raw `setblock`/`fill` + plain unannotated renders).

## 1. Create two workspaces

```sh
bun run /Users/mikaelweiss/code/minecraft-ai/src/cli.ts init ./runs/ts --mode ts
bun run /Users/mikaelweiss/code/minecraft-ai/src/cli.ts init ./runs/baseline --mode baseline
```

## 2. Benchmark Tasks (test across scales)

Give the same prompt to both agents (TS agent edits `build.ts` and runs `build`/`inspect`; baseline agent edits `build.mcfunction` and runs `build-raw`).

### Task A: Small precision redstone (2-block to 10-block scale)
> Build a compact repeater clock connected to 3 parallel observer-driven sticky piston pushers, plus a second identical clock rotated 90 degrees on the east side. Every redstone dust and repeater must rest on a solid block, and every observer, piston, and repeater must have an explicit, valid facing direction.

### Task B: Modular duplication (mob farm)
> Build a single spawning floor unit (pads, water channels, open trapdoors over canals, 3x3 center drop chute), verify it, then stack 4 identical floors above a ground-level hopper-and-chest collection chamber with a lightproof slab roof.
> Follow-up edit: Add a 5th floor and rotate every alternating floor 90 degrees.

### Task C: Macro + micro detail (castle with furnished interior)
> Build a stone castle keep with 4 crenellated corner towers, a south gatehouse with walkable doors, a detailed ground-floor throne room (carpet runner, raised throne dais, bookshelves, chandelier), and a second-floor guard barracks (beds, chests, crafting bench, furnace).
> Follow-up edit: Swap the throne room carpet color, add a spiral staircase connecting the ground and second floors without blocking any door, and extend all 4 corner towers by 3 blocks.

## 3. Score and compare

```sh
bun run /Users/mikaelweiss/code/minecraft-ai/src/cli.ts compare ./runs/ts/build.ts ./runs/baseline/build.mcfunction --out ./runs/comparison.png
bun run /Users/mikaelweiss/code/minecraft-ai/src/cli.ts view ./runs/ts/build.ts ./runs/baseline/build.mcfunction
```
