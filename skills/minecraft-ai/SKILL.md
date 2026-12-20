---
name: minecraft-ai
description: Build, inspect, or test Minecraft Java structures, farms, and redstone contraptions. Export Litematica schematics or look up Minecraft server mechanics.
---

# minecraft-ai (`mcai`)

CLI and TypeScript SDK for building, inspecting, rendering, linting, exporting, and testing Minecraft Java structures, plus looking up decompiled Minecraft server source.

- Binary: `mcai` on `PATH` (fallback: `"$HOME/.mcai/bin/mcai"`). Inside a Minecraft AI mod chat workspace, `./mcai` runs the workspace's version-matched binary and adds `./mcai game` (live world queries, captures, snapshots, marks/guide, Litematica schematics and placements; `./mcai game help` prints the full reference).
- Help & flags: any command accepts `--help` or `-h`; negative flag values work as either `--y -5` or `--y=-5`.
- Minecraft version: defaults to `26.4` (`MCAI_MINECRAFT_VERSION=26.3` targets `26.3`).
- Accepted `<file>` inputs: `.ts`/`.js`/`.mts`/`.mjs` (exporting a `part()`), `.litematic`, `.schem`, `.nbt` (vanilla structure), and `.mcfunction`.

## Workspace & SDK Commands

### `mcai init <dir>`
Creates a TypeScript workspace directory containing a starter `build.ts` (wired to the local SDK import path) and `INSTRUCTIONS.md`. Fails if either file already exists.

### `mcai api`
Prints the TypeScript SDK reference along with the absolute local import path for `part`.

## Build, Inspect, Render, Lint & View

### `mcai compile <build.ts> [--export name]`
Compiles a TypeScript build without rendering or linting. Prints the build label, block count, entity count, bounding dimensions (`WxHxD`), and any build errors. Exits with code `2` if build errors exist.
- `--export <name>`: named `part()` export (defaults to `default`, or the first exported `part()`).

### `mcai build <file> [--export name] [--focus path] [--cutaway-y N] [--out dir]`
Compiles or loads `<file>`, renders views, runs the static linter, and exports Minecraft formats.
- `--export <name>`: named `part()` export for `.ts` inputs.
- `--focus <path>`: filters rendered output and exports to a component hierarchy path.
- `--cutaway-y <N>`: excludes blocks above `Y = N`.
- `--out <dir>`: output directory (default: `out/` beside `<file>`).
- Writes: `annotated.png`, `iso_se.png`, `iso_nw.png`, `front.png`, `right.png`, `top.png`, `build.mcfunction` (2-pass rails + entities), `build.nbt` (vanilla structure), `build.litematic` (Litematica), `build.mask` (for `.ts` builds), and `manifest.json`.
- Cells a build never touches are shown as "keep whatever is there"; `carve` marks a cell that must be cleared.
- Prints: block/entity counts, part exports, bounds, build errors, lint report, wiring report, materials, component hierarchy paths, entities, key ASCII slices, and output file paths.
- Materials: the items a survival player spends to build it (wire → redstone, water → water bucket, container contents included). Inside a mod chat workspace each row also shows how many are in containers the player has opened on the current server. `manifest.json` has the full list under `materials` and full static redstone/hopper wiring under `wiring`.
- Redstone wire without `north`/`east`/`south`/`west` states gets the connections the game would give it when placed by hand.

### `mcai inspect <file> [--export name] [--focus path] [--y N] [--slice-x N] [--slice-z N] [--cutaway-y N] [--out dir]`
Prints one ASCII cross-section or renders a focused view of a component.
- `--y <N>`, `--slice-x <N>`, `--slice-z <N>`: prints that horizontal or vertical ASCII slice to stdout without writing PNGs.
- Without a slice flag: prints key ASCII slices and writes `focus.png` into `--out <dir>` (default: `out/` beside `<file>`).
- `--export <name>`, `--focus <path>`, `--cutaway-y <N>`: same filtering behavior as `build`.

### `mcai render <file> --eye x,y,z --look x,y,z [--fov 72] [--width 960] [--height 600] [--export name] [--focus path] [--out view.png]`
Renders a first-person perspective PNG from inside or near `<file>`.
- `--eye x,y,z` (required): camera position in build coordinates.
- `--look x,y,z` (required): look-at target in build coordinates.
- Defaults: `--fov 72`, `--width 960`, `--height 600`, `--out view.png`.

### `mcai lint <file> [--export name]`
Runs the static block-physics and redstone linter (`floating`, `redstone_support`, `attachment`, `part_overlap`, `symmetry`, `orientation`). Prints the lint report and exits with code `0` when error-free (including warnings) or `2` when errors are reported.

### `mcai check spawn <file> [--time night] [--dimension overworld] [--world snapshot] [--export name] [--json]`
Runs `<file>` inside a `GameTestServer` world and reports hostile-mob spawnable positions in and on the build using Minecraft's `SpawnPlacements`, `Monster.isDarkEnoughToSpawn`, `Mob` spawn rules/obstruction checks, and light engine.
- `--time <spec>`: `night` (default, `18000`), `midnight` (`18000`), `day` (`1000`), `noon` (`6000`), `dusk` (`13000`), `dawn` (`23000`), or a nonnegative tick count.
- `--dimension <dim>`: `overworld` (default), `nether`, or `end`.
- `--world <snapshot>`: runs against a disposable copy of a mod world snapshot at its original coordinates and dimension.
- `--export <name>`: named `part()` export for `.ts` inputs.
- `--json`: prints structured JSON (`file`, `label`, `time`, `ticks`, `skyDarken`, `dimension`, `size`, `origin`, `count`, `layers`, `positions`) instead of the layer-grouped text summary.

### `mcai check fluids <file> [--max-ticks 2000] [--pad 16] [--dimension overworld] [--world snapshot] [--export name] [--json]`
Places `<file>` inside a `GameTestServer` world, steps ticks until scheduled fluid ticks settle (with `random_tick_speed=0`), and reports any water or lava that flowed outside the schematic's intended fluid blocks or reached containers or redstone. Exits with code `0` when settled with no leaks or hits, or `2` when issues are reported.
- `--max-ticks <N>`: maximum simulation ticks to wait for fluids to settle (default `2000`).
- `--pad <N>`: horizontal scan margin in blocks around the schematic bounds (default `16`).
- `--dimension <dim>`: `overworld` (default), `nether`, or `end`.
- `--world <snapshot>`: runs against a disposable copy of a mod world snapshot at its original coordinates and dimension, treating pre-existing fluids outside the schematic as intended.
- `--export <name>`: named `part()` export for `.ts` inputs.
- `--json`: prints structured JSON (`ok`, `file`, `label`, `dimension`, `origin`, `size`, `settled`, `ticks`, `maxTicks`, `initialFluids`, `finalFluids`, `summary`, `leaks`, `containers`, `redstone`) instead of the text summary.

### `mcai check layers <file> [--y N] [--ground] [--all] [--focus path] [--export name] [--json]`
Analyzes `<file>` layer by layer from the bottom up and reports groups of blocks on each layer that a player cannot walk between using only already-built blocks (`y <= layer`), along with the smallest set of face-placeable temporary bridge positions to connect them.
- `--y <N>`: checks only layer `Y` (using all blocks at `y <= Y`).
- `--ground`: assumes flat walkable ground directly beneath the schematic at `minY - 1`.
- `--all`: includes connected layers in the text summary.
- `--focus <path>`: restricts analysis to a component hierarchy path.
- `--export <name>`: named `part()` export for `.ts` inputs.
- `--json`: prints structured JSON (`ok`, `label`, `mode`, `blockCount`, `bounds`, `totalLayers`, `disconnectedLayers`, `totalBridges`, `layers`).

### `mcai check redstone <file> [--ticks 400] [--watch X,Y,Z[:X,Y,Z]] [--world snapshot] [--export name] [--json]`
Places `<file>` in a fresh `GameTestServer` world, runs it for `N` game ticks, and prints a collapsed tick-by-tick timeline of redstone component activity (pistons, dispensers/droppers/crafters, observers, repeaters, comparators, redstone torches, copper bulbs, redstone lamps, note blocks), hopper item transfers and lock/unlocks, and machine-caused block changes, followed by a per-component firing summary with detected periods.
- `--ticks <N>`: number of game ticks to simulate (default `400`).
- `--watch <X,Y,Z[:X,Y,Z]>`: restricts timeline and summary to a build-local coordinate or bounding box.
- `--world <snapshot>`: runs against a disposable copy of a mod snapshot at its original coordinates and dimension.
- `--export <name>`: named `part()` export for `.ts` inputs.
- `--json`: prints structured JSON (`file`, `label`, `dimension`, `origin`, `size`, `ticks`, `activeTicks`, `lastActivityTick`, `timeline`, `components`, `transfers`, `blockChangeTotals`, `raw`).

### `mcai view <fileA> [fileB] [--export name] [--focus path] [--port 3456]`
Starts a local HTTP server (default port `3456`) serving an interactive 3D browser viewer for `<fileA>`, or a side-by-side comparison when `[fileB]` is provided.

## Decompiled Server Source

### `mcai source [class]`
Locates the local Vineflower-decompiled Minecraft Java server source tree (downloads and decompiles on first run).
- No arguments: prints the source root directory.
- `[class]` (simple name such as `HopperBlockEntity` or qualified name such as `net.minecraft.server.MinecraftServer`): prints matching `.java` file paths, one per line.

## Java Experiments (`TestWorld`)

### `mcai experiment <Trial.java> [args...] [--build file] [--world snapshot] [--export name]`
Compiles `<Trial.java>` against the Minecraft server jar and `TestWorld.java`, then runs it in an unthrottled `GameTestServer` JVM (`-Xms512m -Xmx2g`) inside a fresh temporary run directory.
- `<Trial.java>`: default-package Java class whose name matches the filename, with `public static void main(String[] args) throws Throwable`.
- `[args...]`: extra positional arguments forwarded to `main`.
- `--build <file>`: converts `<file>` (or copies raw `.nbt`) to `input.nbt` in the run directory. `--export <name>` selects a named TS export.
- `--world <snapshot>`: runs against a disposable copy of a mod world snapshot at its original coordinates and dimension from `mcai.json` (players and Fabric mods are absent; the copy is deleted when the run ends).
- Prints the run directory, trial stdout/stderr, peak JVM RSS, and the path to `results.csv` if created.

```java
import java.nio.file.Path;

public class Trial {
    public static void main(String[] args) throws Throwable {
        TestWorld.launch(world -> {
            world.place(Path.of("input.nbt"));
            world.step(20);
            System.out.println(world.level.getBlockState(TestWorld.ORIGIN));
        });
    }
}
```

`TestWorld` interface (in the default package alongside `<Trial.java>`):
- `TestWorld.launch(world -> { ... })`: boots the server with auto-save off, force-loads the test area, runs the trial, and shuts down. Fresh worlds start with a 16×16×16 area and `ADVANCE_TIME`, `ADVANCE_WEATHER`, and `SPAWN_MOBS` set to `false`.
- `TestWorld.ORIGIN`: `BlockPos` at `(0, 64, 0)`, or the snapshot's minimum corner when `--world` is set.
- `world.level`: live `ServerLevel` (Overworld by default, or the snapshot's dimension with `--world`).
- `world.place(Path file)` / `world.place(Path file, int margin)`: loads and places a structure `.nbt` at `TestWorld.ORIGIN`, expanding and force-loading intersecting chunks (plus an optional horizontal block `margin`), and returns its `Vec3i` size.
- `world.setTime(long ticks)`: sets the dimension's default world clock to `ticks` and updates sky brightness.
- `world.flushLight()` / `world.flushLight(int margin)`: drains pending light-engine updates across the test area plus an optional horizontal block `margin` (default `16`).
- `world.step()` / `world.step(int ticks)`: advances the server by 1 or `ticks` game ticks without idle throttling and drains pending chunk/light tasks across dimensions.
- `world.blockEntities()`: returns `Iterable<BlockEntity>` in chunks intersecting the test area.
- `world.clearBlocks()`: clears non-air blocks in the test area without side effects.
- `world.reset()`: clears blocks, scheduled block/fluid ticks, and block events in the test area, and discards all entities in `world.level`.
- `world.verifyEmpty()`: throws if any entity or scheduled block/fluid tick remains in `world.level`, or any block entity or non-air block remains in the test area.
- `TestWorld.check(boolean pass, String message)`: throws `IllegalStateException(message)` when `pass` is false.
- `TestWorld.elapsed(long startNanos)`: elapsed milliseconds (`double`) since `System.nanoTime()`.

## Persistent Headless Server (`mcai sim`)

Controls a detached headless Minecraft server (superflat, peaceful, offline-mode, RCON enabled, time/weather/mob-spawning disabled). All subcommands accept `--dir <path>` (default: `$MCAI_SIM_DIR` or `~/.mcai/sim`).

- `mcai sim start [--jar server.jar] [--port 25566] [--rcon-port 25575] [--vanilla] [--carpet] [--dir ~/.mcai/sim]`
  Starts the server and waits for RCON. Runs Fabric+Carpet when already cached unless `--vanilla` is passed; `--carpet` downloads and enables Fabric+Carpet if missing. Prints PID, mode, ports, and directory.
- `mcai sim stop [--dir ~/.mcai/sim]`
  Stops the running server over RCON `stop` (falling back to `SIGTERM`) and removes `state.json`.
- `mcai sim status [--dir ~/.mcai/sim]`
  Prints running state, PID, ports, online players, and `tick query` output.
- `mcai sim bot <spawn|kill> [--name mcai_bot] [--at x,y,z] [--gamemode creative] [--dir ~/.mcai/sim]`
  Spawns or removes a Carpet fake player (requires Fabric+Carpet; defaults: `--name mcai_bot`, `--at 56,-50,24`, `--gamemode creative` | `survival` | `spectator`).
- `mcai sim rcon "<command>" ["<command>" ...] [--dir ~/.mcai/sim]`
  Executes one or more server commands over RCON and prints non-empty responses.
- `mcai sim place <file> --at x,y,z [--export name] [--clear-pad 2] [--dir ~/.mcai/sim]`
  Forceloads and clears blocks and non-player entities in the padded volume (`--clear-pad`, default `2`), places `<file>` tiled into 48×48×48 `.nbt` structures via `/place template`, and summons entities with NBT. Prints placement method, block/entity counts, world origin, and size.
- `mcai sim tick <step N | rate R | sprint N | freeze | unfreeze | query> [--dir ~/.mcai/sim]`
  Sends `/tick <args>` over RCON and prints the response.
- `mcai sim scan --at x,y,z --size sx,sy,sz [--slices] [--render out.png] [--diff file] [--export name] [--dir ~/.mcai/sim]`
  Flushes chunks (`save-all flush`) and reads live blocks and entities from Anvil region files. Prints block/entity counts and up to 30 entities. Optional `--slices` prints key ASCII slices; `--render <out.png>` writes an annotated build sheet; `--diff <file>` compares block IDs and explicit block states against `<file>` (printing up to 25 differences).
- `mcai sim items --at x,y,z --size sx,sy,sz [--pad 4] [--dir ~/.mcai/sim]`
  Scans the volume padded by `--pad` on X/Z and `+2` on Y, reporting item counts in containers, in entities, loose inside bounds, and loose outside bounds (with build-local coordinates for up to 20 escaped stacks).

## Maintenance Commands

- `mcai version` (also `mcai --version`, `mcai -v`): prints the installed `mcai` version.
- `mcai update`: installs the latest stable GitHub release and refreshes configured skills.

## TypeScript SDK Reference

`mcai api` prints the exact `import { part } from "..."` path for the local checkout.

```ts
import { part } from "<path from mcai api>";

export const unit = part("unit", (b) => { ... });
export default part("main", (b) => { ... });
```

### `PartBuilder` Methods (`b`)

- `b.set([x, y, z], block, states?, { overwrite?, nbt? })`
- `b.include(file, { at?, overwrite? })`: copies every block, block entity, and entity from a `.nbt`, `.litematic`, or `.schem` file (path relative to the current directory) at the coordinates `mcai inspect` shows, offset by `at`; later calls replace those blocks.
- `b.entity(id, [x, y, z], nbt?)`
- `b.carve([x, y, z])`
- `b.carveBox([x1, y1, z1], [x2, y2, z2])`
- `b.fill([x1, y1, z1], [x2, y2, z2], block, { mode?: "solid"|"hollow"|"walls"|"outline", states?, overwrite? })`
- `b.line([x1, y1, z1], [x2, y2, z2], block, states?, { overwrite?, nbt? })`
- `b.scatter([x1, y1, z1], [x2, y2, z2], palette, { mode?: "solid"|"hollow"|"walls"|"outline", seed?, overwrite? })`
- `b.cylinder([cx, baseY, cz], radius, height, block, { hollow?, wallThickness?, states?, palette?, seed?, overwrite? })`
- `b.cone([cx, baseY, cz], baseRadius, height, block, { topRadius?, hollow?, wallThickness?, states?, palette?, seed?, overwrite? })`
- `b.sphere([cx, cy, cz], radius, block, { dome?: "upper"|"lower", hollow?, wallThickness?, states?, palette?, seed?, overwrite? })`
- `b.arch([cx, baseY, cz], radius, depth, "x"|"z", block, { legHeight?, wallThickness?, carveOpening?, states?, palette?, seed?, overwrite? })`
- `b.layer(y, legend, rows, { origin?: [ox, oz], overwrite? })`
- `b.facade("xy"|"zy", fixed, legend, rows, { origin?: [oh, oy], overwrite? })`
- `b.socket(name, [x, y, z], facing?)`
- `b.group(id, (sub) => { ... }) -> PlacedHandle`
- `b.place(id, childPart, options?) -> PlacedHandle`
- `b.symmetry("x"|"z", center?)`

`b.place` options:
- `at?: [x, y, z]`
- `rotate?: 0 | 90 | 180 | 270` (clockwise; transforms `facing`, `axis`, rail `shape`, 16-way `rotation`, sockets, and entity `Motion`)
- `mirror?: "x" | "z"` (transforms `facing`, `hinge`, rail `shape`, 16-way `rotation`, sockets, and entity `Motion`)
- `pivot?: "origin" | "bounds"` (default `"origin"`; `"bounds"` transforms in place around the child bounding box)
- `align?: { to: handle, mode: "on_top_of"|"below"|"flush_north"|"flush_south"|"flush_east"|"flush_west"|"centered_on"|"inside", alignX?: "start"|"center"|"end", alignY?: "bottom"|"center"|"top", alignZ?: "start"|"center"|"end", offset?: [dx, dy, dz] }`
- `snap?: { mySocket: string, to: handle, socket: string, autoRotate?: boolean, matchFacing?: boolean, offset?: [dx, dy, dz] }`
- `repeat?: { count: number, step: [dx, dy, dz], rotateStep?: 0|90|180|270 }`
- `overwrite?: boolean`

`PlacedHandle` returned by `b.place` and `b.group`:
`{ id, path, box: { minX, minY, minZ, maxX, maxY, maxZ, width, height, depth, center }, sockets, instances, socket(name) }`.

### Block Inputs, Palettes & Conventions

- Block inputs: `"stone_bricks"`, `"repeater[facing=east,delay=3]"`, or `["observer", { facing: "south" }]`. State values accept string, number, or boolean.
- `palette`: `Record<string, number>` or `Array<[BlockInput, number]>` of weighted block inputs.
- Directions: `north=-Z`, `south=+Z`, `east=+X`, `west=-X`, `up=+Y`, `down=-Y`.
- `repeater` and `comparator` `facing` points toward the input; ASCII slices and top-plan arrows indicate signal flow (opposite of `facing`), while arrows for `observer`, `piston`, `hopper`, and `dropper` indicate `facing`.
- `b.layer`: rows run north-to-south (`+Z`), columns west-to-east (`+X`); `.` and space skip, `_` carves; legends with multi-character keys split rows on whitespace.
- `b.facade`: top row is highest `Y`; `"xy"` varies `(X, Y)` at fixed `Z`, `"zy"` varies `(Z, Y)` at fixed `X`.
- `overwrite`: defaults to `false`; later writes still replace earlier blocks at the same coordinate, and writes from unrelated component paths record a `part_overlap` lint issue unless `overwrite: true`.
