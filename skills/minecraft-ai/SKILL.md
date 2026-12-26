---
name: minecraft-ai
description: Build, inspect, or test Minecraft Java structures, farms, and redstone contraptions. Export Litematica schematics or look up Minecraft server mechanics.
---

# minecraft-ai (`mcai`)

`mcai` builds Minecraft Java structures from TypeScript, draws them, and runs them in the real game. It is on `PATH`, or at `~/.mcai/bin/mcai`. In a chat inside the game, `./mcai` also has `./mcai game`, which reads the player's world and shows things in it.

```ts
import { part } from "<path from mcai api>";

export default part("hut", (b) => {
  b.fill([0, 0, 0], [4, 3, 4], "oak_planks", { mode: "walls" });
  b.set([2, 1, 0], "oak_door[facing=north,half=lower]");
  b.set([2, 2, 0], "oak_door[facing=north,half=upper]");
});
```

`mcai build hut.ts` draws it, lists its materials and problems, and writes the Litematica file to `out/`. Most commands also take `.litematic`, `.schem` and `.nbt` files.

| Command | What it answers |
| --- | --- |
| `mcai api` | How to write a build |
| `mcai build`, `compile`, `lint` | Does it compile, what does it look like, what is wrong with it |
| `mcai inspect`, `render`, `view` | One layer, one part, or the view from a point |
| `mcai check redstone` | What the redstone does, tick by tick. `--use` flips a lever, `--why` says why a block did or did not change |
| `mcai check spawn`, `fluids`, `layers` | Where mobs spawn, where water leaks, what a player cannot reach while building |
| `mcai test` | Does a build still do what its tests say |
| `mcai experiment` | Anything else about the game, from a short Java program |
| `mcai sim` | A running server to place builds in and join |
| `mcai source` | The game's own code |

`mcai --help` lists everything, and each command takes `--help`.
