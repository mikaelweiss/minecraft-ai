# A/B Benchmark Guide

Run the same model on both tasks in two isolated workspaces to compare **Structured Mode** (scene tree + annotated renders + 2D slices + spatial linter) against **Baseline Mode** (raw `setblock`/`fill` + plain unannotated renders).

## 1. Create two workspaces

```sh
bun run /Users/mikaelweiss/code/minecraft-ai/src/cli.ts init ./runs/structured --mode structured
bun run /Users/mikaelweiss/code/minecraft-ai/src/cli.ts init ./runs/baseline --mode baseline
```

## 2. Task 1: Build from scratch

Give this exact goal to both agents, changing only the mode command:

> Build a medieval cottage with:
> - A cobblestone foundation and timber-framed oak walls (about 11x9 footprint)
> - A pitched overhanging gable roof with contrasting stone trim and filled gable walls
> - A covered front porch centered on the south face with pillars, railings, and entry steps
> - A centered front door with walkable access into the interior
> - Framed windows on the front, back, and west walls
> - A brick chimney on the east side rising 2 blocks above the roofline
>
> **Structured agent:** Edit `scene.json`, run `bun run /Users/mikaelweiss/code/minecraft-ai/src/cli.ts build scene.json`, inspect `out/annotated.png`, the 2D slices, and lint output, and iterate until clean. Run `schema` if you need the DSL reference.
>
> **Baseline agent:** Edit `build.mcfunction` using `setblock`/`fill`, run `bun run /Users/mikaelweiss/code/minecraft-ai/src/cli.ts build-raw build.mcfunction`, inspect `out/plain.png`, and iterate until clean.

## 3. Task 2: Targeted spatial edits

Once Task 1 finishes, give both agents the same follow-up edit prompt:

> Make these three edits without breaking the rest of the build:
> 1. Widen the front porch by 2 blocks while keeping it centered on the front wall, updating its railings, pillars, and roof cleanly.
> 2. Add a centered second-story dormer window on the south slope of the main roof that opens into the attic.
> 3. Swap the material palette from oak and cobblestone to spruce wood and deepslate bricks/tiles.

## 4. Score and compare

```sh
bun run /Users/mikaelweiss/code/minecraft-ai/src/cli.ts compare ./runs/structured/scene.json ./runs/baseline/build.mcfunction --out ./runs/comparison.png
bun run /Users/mikaelweiss/code/minecraft-ai/src/cli.ts view ./runs/structured/scene.json ./runs/baseline/build.mcfunction
```

Track:
1. Turns to finish Task 1 and Task 2
2. Spatial lint errors (roof leaks, floating blocks, malformed or blocked doors, missing stair facings)
3. Visual accuracy from `comparison.png` and the 3D browser viewer
4. Whether Task 2 edits damaged unrelated walls, roof slopes, or porch railings
