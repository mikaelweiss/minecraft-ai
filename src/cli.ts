#!/usr/bin/env bun
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { formatMaterials, materialsOf, ownedNear } from "./materials";
import { parseArgs } from "node:util";
import { ensureAssets } from "./assets";
import { formatLintReport } from "./linter";
import { writeLitematic } from "./litematic";
import { writeLeaveAloneMask } from "./mask";
import { loadBuild } from "./loader";
import { writeStructureNbt } from "./nbt";
import { renderBuildSheet, renderPerspectiveView } from "./renderer";
import { diffGrids, simBot, simItems, simPlace, simRcon, simScan, simStart, simStatus, simStop } from "./sim";
import { renderHorizontalSlice, renderKeySlices, renderVerticalSliceX, renderVerticalSliceZ } from "./slices";
import { update, version } from "./update";
import { startViewer } from "./viewer";
import { analyzeWiring, formatWiringReport } from "./wiring";

const SDK_PATH = resolve(join(import.meta.dir, "index.ts"));

const API_HELP = `mcai TypeScript SDK Reference
=============================
Import:
  import { part } from ${JSON.stringify(SDK_PATH)}

Define reusable units in local (0, 0, 0) coordinates:
  export const myUnit = part("my_unit", (b) => { ... })
  export default part("main_build", (b) => { ... })

Builder methods on b:
  b.set([x, y, z], block, states?, { overwrite?, nbt? })
  b.include(file, { at?: [x, y, z], overwrite? })                // copies every block, block entity, and entity from a .nbt, .litematic, or .schem file (path relative to the current directory) at the coordinates ./mcai inspect shows, offset by at; later set/carve/fill calls replace those blocks. A game capture's area.nbt (0, 0, 0) is capture.json "min" in the world
  b.entity(id, [x, y, z], nbt?)                                   // e.g. b.entity("hopper_minecart", [0.5, 2.0625, 4.5], { Motion: [0, 0, 0.2] })
  b.carve([x, y, z])
  b.carveBox([x1, y1, z1], [x2, y2, z2])
  b.fill([x1, y1, z1], [x2, y2, z2], block, { mode?: "solid"|"hollow"|"walls"|"outline", states?, overwrite? })
  b.line([x1, y1, z1], [x2, y2, z2], block, states?)
  b.scatter([x1, y1, z1], [x2, y2, z2], { stone_bricks: 6, mossy_stone_bricks: 2, cracked_stone_bricks: 2 }, { mode?, seed?, overwrite? })
  b.cylinder([cx, baseY, cz], radius, height, block, { hollow?, wallThickness?, palette?, seed?, overwrite? })
  b.cone([cx, baseY, cz], baseRadius, height, block, { topRadius?, hollow?, wallThickness?, palette?, seed?, overwrite? })
  b.sphere([cx, cy, cz], radius, block, { dome?: "upper"|"lower", hollow?, wallThickness?, palette?, seed?, overwrite? })
  b.arch([cx, baseY, cz], radius, depth, "x"|"z", block, { legHeight?, wallThickness?, carveOpening?, palette?, seed?, overwrite? })
  b.layer(y, legend, rows, { origin?: [ox, oz], overwrite? })     // 2D horizontal ASCII grid (rows N->S, cols W->E; "." skips, "_" carves)
  b.facade("xy"|"zy", fixed, legend, rows, { origin?: [oh, oy] }) // 2D vertical ASCII grid (top row = highest Y)
  b.socket(name, [x, y, z], facing?)                              // named connection point (auto-rotates when placed)
  b.group(id, (sub) => { ... })                                   // inline hierarchy scope for --focus inspection
  b.place(id, childPart, {
    at?: [x, y, z],
    rotate?: 0 | 90 | 180 | 270,                                  // auto-rotates facing/axis/rail shape/16-way rotation/entity Motion
    mirror?: "x" | "z",                                           // auto-mirrors facing/hinge/rail shape/16-way rotation/entity Motion
    pivot?: "origin" | "bounds",                                  // default "origin" for both rotate and mirror; use "bounds" for in-place bbox transforms
    align?: { to: handle, mode: "on_top_of"|"below"|"flush_north"|"flush_south"|"flush_east"|"flush_west"|"centered_on"|"inside", alignX?, alignY?, alignZ?, offset? },
    snap?: { mySocket: string, to: handle, socket: string, autoRotate?: boolean, matchFacing?: boolean, offset?: [dx, dy, dz] },
    repeat?: { count: number, step: [dx, dy, dz], rotateStep?: 0|90|180|270 },
    overwrite?: boolean,
  }) -> PlacedHandle ({ id, path, box, sockets, instances, socket(name) })
  b.symmetry("x"|"z", center?)                                    // opt-in symmetry check

Block inputs:
  "stone_bricks"
  "repeater[facing=east,delay=3]"
  ["observer", { facing: "south" }]
  States accept string, number, or boolean values (e.g. { delay: 3, powered: false }).

Directions: north=-Z, south=+Z, east=+X, west=-X, up=+Y.
Cells the build never touches keep whatever is in the world. carve clears a cell.
Redstone wire without side states gets the connections it would get when placed by hand.
overwrite: true marks an intended replacement of another part's block, which lint reports otherwise.
Note: repeater/comparator facing points to input; slices and top-plan arrows show signal flow (opposite of facing).
Exports: mcai build writes build.mcfunction (2-pass rails + entities), build.nbt (vanilla structure), and build.litematic (Litematica).
`;
type Pos3 = [number, number, number];

class UsageError extends Error {}

class Input {
  constructor(
    readonly args: string[],
    private readonly values: Record<string, unknown>,
  ) {}

  str(name: string): string | undefined {
    return this.values[name] as string | undefined;
  }

  bool(name: string): boolean {
    return this.values[name] === true;
  }

  num(name: string): number | undefined {
    const raw = this.str(name);
    if (raw === undefined) return undefined;
    const n = Number(raw);
    if (!Number.isFinite(n)) throw new UsageError(`Invalid --${name} "${raw}" (expected a number)`);
    return n;
  }

  tuple(name: string): Pos3 | undefined {
    const raw = this.str(name);
    if (raw === undefined) return undefined;
    const parts = raw.split(",").map((s) => Number(s.trim()));
    if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) {
      throw new UsageError(`Invalid --${name} "${raw}" (expected x,y,z)`);
    }
    return [parts[0], parts[1], parts[2]];
  }

  requiredTuple(name: string): Pos3 {
    const t = this.tuple(name);
    if (!t) throw new UsageError(`Missing required --${name}`);
    return t;
  }
}

interface Command {
  args?: string;
  help?: string;
  // Flag name to value hint. A null hint marks a boolean flag.
  flags?: Record<string, string | null>;
  required?: string[];
  summary: string;
  run?: (input: Input) => void | Promise<void>;
  subcommands?: Record<string, Command>;
}


function usageLine(prefix: string, cmd: Command): string {
  const flags = Object.entries(cmd.flags ?? {}).map(([name, hint]) => {
    const text = hint === null ? `--${name}` : `--${name} ${hint}`;
    return cmd.required?.includes(name) ? text : `[${text}]`;
  });
  return [prefix, cmd.args, ...flags].filter(Boolean).join(" ");
}

function printHelp(prefix: string, cmd: Command): void {
  console.log(`${prefix} - ${cmd.summary}\n`);
  for (const [name, sub] of Object.entries(cmd.subcommands ?? {})) {
    console.log(`  ${usageLine(`${prefix} ${name}`, sub)}`);
    console.log(`      ${sub.summary}\n`);
  }
}

function isHelp(arg: string): boolean {
  return arg === "help" || arg === "--help" || arg === "-h";
}

// parseArgs rejects "--y -5" as ambiguous, so negative values are rewritten to "--y=-5"
function joinNegativeValues(argv: string[], flags: Record<string, string | null>): string[] {
  const out: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const name = argv[i].startsWith("--") ? argv[i].slice(2) : "";
    if (flags[name] && /^-\d/.test(argv[i + 1] ?? "")) {
      out.push(`${argv[i]}=${argv[++i]}`);
    } else {
      out.push(argv[i]);
    }
  }
  return out;
}

async function dispatch(prefix: string, cmd: Command, argv: string[]): Promise<void> {
  if (cmd.subcommands) {
    const [subName, ...rest] = argv;
    const sub = subName ? cmd.subcommands[subName] : undefined;
    if (!sub) {
      printHelp(prefix, cmd);
      process.exit(subName && !isHelp(subName) ? 1 : 0);
    }
    return dispatch(`${prefix} ${subName}`, sub, rest);
  }

  const flags = cmd.flags ?? {};
  const options: Record<string, { type: "string" | "boolean"; short?: string }> = {
    help: { type: "boolean", short: "h" },
  };
  for (const [name, hint] of Object.entries(flags)) options[name] = { type: hint === null ? "boolean" : "string" };
  const usage = usageLine(prefix, cmd);
  try {
    const { values, positionals } = parseArgs({
      args: joinNegativeValues(argv, flags),
      options,
      allowPositionals: true,
    });
    if (values.help) {
      console.log(`${usage}\n    ${cmd.summary}`);
      if (cmd.help) console.log("\n" + cmd.help);
      return;
    }
    const requiredArgs = (cmd.args ?? "").replace(/\[[^\]]*\]/g, "").split("<").length - 1;
    if (positionals.length < requiredArgs) throw new UsageError(`Missing ${cmd.args}`);
    for (const name of cmd.required ?? []) {
      if (values[name] === undefined) throw new UsageError(`Missing required --${name}`);
    }
    await cmd.run?.(new Input(positionals, values));
  } catch (err) {
    const isUsageError = err instanceof UsageError || String((err as { code?: unknown }).code).startsWith("ERR_PARSE_ARGS");
    if (!isUsageError) throw err;
    console.error(`${(err as Error).message}\nUsage: ${usage}`);
    process.exit(1);
  }
}

const EXPORT = { export: "name" };
const SIM_DIR = { dir: "~/.mcai/sim" };

function outDirFor(input: Input, file: string): string {
  const outDir = resolve(input.str("out") ?? join(dirname(file), "out"));
  mkdirSync(outDir, { recursive: true });
  return outDir;
}

function initWorkspace(targetDir: string): void {
  const absDir = resolve(targetDir);
  for (const name of ["build.ts", "INSTRUCTIONS.md"]) {
    if (existsSync(join(absDir, name))) throw new UsageError(`File already exists: ${join(absDir, name)}`);
  }
  mkdirSync(absDir, { recursive: true });

  writeFileSync(
    join(absDir, "build.ts"),
    `import { part } from ${JSON.stringify(SDK_PATH)};

export const unit = part("unit", (b) => {
  b.fill([0, 0, 0], [4, 0, 4], "stone_bricks");
  b.set([2, 1, 2], "redstone_lamp");
  b.socket("top", [0, 2, 0], "up");
});

export default part("main", (b) => {
  b.place("base", unit, { at: [0, 0, 0] });
});
`,
  );
  writeFileSync(
    join(absDir, "INSTRUCTIONS.md"),
    `# TypeScript SDK Workspace

Build your structure in \`build.ts\` using \`part()\` components.

Compile, render, and lint:
\`\`\`sh
mcai build build.ts
\`\`\`

Inspect a single exported unit in isolation:
\`\`\`sh
mcai build build.ts --export <exportName>
\`\`\`

Zoom into any nested component or room:
\`\`\`sh
mcai inspect build.ts --focus <path> --cutaway-y <Y>
\`\`\`

Look up a server class with \`mcai source ClassName\` or print the source root with \`mcai source\`.
Run a Java test in a fresh world with \`mcai experiment Trial.java --build build.ts\`.

Test live physics on a headless Minecraft server:
\`\`\`sh
mcai sim start
mcai sim place build.ts --at 48,-60,16
mcai sim tick step 40
mcai sim scan --at 48,-60,16 --size 16,12,16 --diff build.ts
mcai sim stop
\`\`\`

Print the SDK reference anytime:
\`\`\`sh
mcai api
\`\`\`
`,
  );
  console.log(`Initialized TypeScript workspace at ${absDir}`);
  console.log(`Starter file: ${join(absDir, "build.ts")}`);
}

async function compile(input: Input): Promise<void> {
  const loaded = await loadBuild(resolve(input.args[0]), { exportName: input.str("export") });
  const bounds = loaded.grid.bounds();
  const sz = bounds
    ? `${bounds.maxX - bounds.minX + 1}x${bounds.maxY - bounds.minY + 1}x${bounds.maxZ - bounds.minZ + 1}`
    : "0x0x0";
  console.log(`Compiled ${loaded.label}: ${loaded.grid.size} blocks, ${loaded.grid.entities.length} entities, size ${sz}`);
  if (loaded.errors.length > 0) {
    console.log("Errors:");
    for (const err of loaded.errors) console.log(`  - ${err}`);
    process.exit(2);
  }
}

async function build(input: Input): Promise<void> {
  const absIn = resolve(input.args[0]);
  const focus = input.str("focus");
  const outDir = outDirFor(input, absIn);

  const loaded = await loadBuild(absIn, { exportName: input.str("export"), focus, maxY: input.num("cutaway-y") });
  await ensureAssets();
  const rendered = renderBuildSheet(loaded.grid, {
    title: loaded.label,
    focusPrefix: focus,
    lint: loaded.lint,
  });

  const annotatedPath = join(outDir, "annotated.png");
  writeFileSync(annotatedPath, rendered.sheetPng);
  for (const [viewName, buf] of Object.entries(rendered.views)) {
    writeFileSync(join(outDir, `${viewName}.png`), buf);
  }
  const mcfuncPath = join(outDir, "build.mcfunction");
  writeFileSync(mcfuncPath, loaded.grid.toMcfunction());
  const nbtPath = join(outDir, "build.nbt");
  writeFileSync(nbtPath, writeStructureNbt(loaded.grid).buffer);
  const litematicPath = join(outDir, "build.litematic");
  writeFileSync(litematicPath, writeLitematic(loaded.grid, { name: loaded.label }));
  const maskPath = join(outDir, "build.mask");
  if (loaded.mode === "ts") {
    writeFileSync(maskPath, writeLeaveAloneMask(loaded.grid));
  } else if (existsSync(maskPath)) {
    rmSync(maskPath, { force: true });
  }

  const paths = loaded.grid.listPaths();
  const bounds = loaded.grid.bounds();
  const need = materialsOf(loaded.grid.entries().map(e => e.block));
  const owned = ownedNear(dirname(absIn));
  const wiring = analyzeWiring(loaded.grid);
  writeFileSync(
    join(outDir, "manifest.json"),
    JSON.stringify(
      {
        label: loaded.label,
        exports: loaded.availableExports,
        blockCount: loaded.grid.size,
        entityCount: loaded.grid.entities.length,
        bounds,
        paths,
        entities: loaded.grid.entities,
        lint: loaded.lint,
        wiring,
        materials: Object.fromEntries([...need.entries()].sort((a, b) => b[1] - a[1])),
      },
      null,
      2,
    ) + "\n",
  );

  console.log(
    `Build: ${loaded.label} (${loaded.grid.size} blocks${loaded.grid.entities.length > 0 ? `, ${loaded.grid.entities.length} entities` : ""})`,
  );
  if (loaded.availableExports.length > 1) {
    console.log(`Part exports: ${loaded.availableExports.join(", ")}`);
  }
  if (bounds) {
    console.log(
      `Bounds: (${bounds.minX}, ${bounds.minY}, ${bounds.minZ}) -> (${bounds.maxX}, ${bounds.maxY}, ${bounds.maxZ})  [${bounds.maxX - bounds.minX + 1}x${bounds.maxY - bounds.minY + 1}x${bounds.maxZ - bounds.minZ + 1}]`,
    );
  }
  if (loaded.errors.length > 0) {
    console.log("\nBuild Errors:");
    for (const err of loaded.errors) console.log(`  - ${err}`);
  }
  console.log(`\n${formatLintReport(loaded.lint)}`);
  const wiringText = formatWiringReport(wiring);
  if (wiringText) console.log(`\n${wiringText}`);
  console.log(`\n${formatMaterials(need, owned)}`);

  if (paths.length > 0) {
    console.log("\nComponent Hierarchy (pass any path to --focus):");
    for (const p of paths.slice(0, 32)) {
      const sz = `${p.box.maxX - p.box.minX + 1}x${p.box.maxY - p.box.minY + 1}x${p.box.maxZ - p.box.minZ + 1}`;
      console.log(
        `  ${p.path.padEnd(36)} ${String(p.blockCount).padStart(5)} blk  [${p.box.minX},${p.box.minY},${p.box.minZ}]->[${p.box.maxX},${p.box.maxY},${p.box.maxZ}] (${sz})`,
      );
    }
    if (paths.length > 32) {
      console.log(`  ... +${paths.length - 32} more nested paths`);
    }
  }

  if (loaded.grid.entities.length > 0) {
    console.log("\nEntities:");
    for (const ent of loaded.grid.entities) {
      console.log(`  ${ent.id} @ (${ent.pos.join(", ")})`);
    }
  }

  console.log("\n" + renderKeySlices(loaded.grid));
  console.log(`\nAnnotated Sheet: ${annotatedPath}`);
  console.log(`Minecraft Exports: ${mcfuncPath} | ${nbtPath} | ${litematicPath}`);
}

async function inspect(input: Input): Promise<void> {
  const absIn = resolve(input.args[0]);
  const focus = input.str("focus");
  const loaded = await loadBuild(absIn, { exportName: input.str("export"), focus, maxY: input.num("cutaway-y") });

  const y = input.num("y");
  const sliceX = input.num("slice-x");
  const sliceZ = input.num("slice-z");
  if (y !== undefined) {
    console.log(renderHorizontalSlice(loaded.grid, y));
    return;
  }
  if (sliceX !== undefined) {
    console.log(renderVerticalSliceX(loaded.grid, sliceX));
    return;
  }
  if (sliceZ !== undefined) {
    console.log(renderVerticalSliceZ(loaded.grid, sliceZ));
    return;
  }

  await ensureAssets();
  const rendered = renderBuildSheet(loaded.grid, {
    title: loaded.label,
    focusPrefix: focus,
    lint: loaded.lint,
  });
  const focusImg = join(outDirFor(input, absIn), "focus.png");
  writeFileSync(focusImg, rendered.sheetPng);

  console.log(`Inspect: ${loaded.label} (${loaded.grid.size} blocks)`);
  console.log(renderKeySlices(loaded.grid));
  console.log(`\nFocused Render: ${focusImg}`);
}

async function renderPerspective(input: Input): Promise<void> {
  const fov = input.num("fov") ?? 72;
  const width = input.num("width") ?? 960;
  const height = input.num("height") ?? 600;
  const outPath = resolve(input.str("out") ?? "view.png");

  const loaded = await loadBuild(input.args[0], { exportName: input.str("export"), focus: input.str("focus") });
  mkdirSync(dirname(outPath), { recursive: true });
  await ensureAssets();
  const png = renderPerspectiveView(loaded.grid, {
    eye: input.requiredTuple("eye"),
    look: input.requiredTuple("look"),
    fov,
    width,
    height,
    title: loaded.label,
  });
  writeFileSync(outPath, png);
  console.log(`Rendered perspective view: ${outPath} (${width}x${height}, fov=${fov})`);
}

async function lint(input: Input): Promise<void> {
  const loaded = await loadBuild(input.args[0], { exportName: input.str("export") });
  console.log(`Target: ${loaded.label} (${loaded.mode}, ${loaded.grid.size} blocks)`);
  if (loaded.errors.length > 0) {
    console.log("Errors:");
    for (const e of loaded.errors) console.log(`  - ${e}`);
  }
  console.log(formatLintReport(loaded.lint));
  process.exit(loaded.lint.ok ? 0 : 2);
}

const SIM_COMMANDS: Record<string, Command> = {
  start: {
    flags: { jar: "server.jar", port: "25566", "rcon-port": "25575", vanilla: null, carpet: null, ...SIM_DIR },
    summary: "Start the headless server. Uses Fabric+Carpet when it is installed, unless --vanilla",
    async run(input) {
      const carpet = input.bool("vanilla") ? false : input.bool("carpet") ? true : undefined;
      const state = await simStart({
        dir: input.str("dir"),
        jar: input.str("jar"),
        port: input.num("port"),
        rconPort: input.num("rcon-port"),
        carpet,
      });
      console.log(`Server running (pid ${state.pid}, ${state.carpet ? "Fabric+Carpet" : "Vanilla"})`);
      console.log(`  Minecraft: localhost:${state.port}`);
      console.log(`  RCON:      localhost:${state.rconPort}`);
      console.log(`  Dir:       ${state.dir}`);
    },
  },
  stop: {
    flags: SIM_DIR,
    summary: "Stop the server",
    async run(input) {
      const stopped = await simStop(input.str("dir"));
      console.log(stopped ? "Server stopped." : "No running server found.");
    },
  },
  status: {
    flags: SIM_DIR,
    summary: "Show whether the server is running, its players, and tick state",
    async run(input) {
      const st = await simStatus(input.str("dir"));
      if (!st.running || !st.state) {
        console.log("Server: STOPPED");
        return;
      }
      console.log(`Server: RUNNING (pid ${st.state.pid}, localhost:${st.state.port}, RCON ${st.state.rconPort})`);
      if (st.list) console.log(`  ${st.list}`);
      if (st.tick) console.log(`  ${st.tick}`);
    },
  },
  bot: {
    args: "<spawn|kill>",
    flags: { name: "mcai_bot", at: "x,y,z", gamemode: "creative", ...SIM_DIR },
    summary: "Spawn or remove a Carpet fake player",
    async run(input) {
      const action = input.args[0];
      if (action !== "spawn" && action !== "kill") throw new UsageError(`Invalid action "${action}"`);
      const name = input.str("name") ?? "mcai_bot";
      const gamemode = (input.str("gamemode") ?? "creative") as "creative" | "survival" | "spectator";
      const out = await simBot(action, { name, at: input.tuple("at"), gamemode, dir: input.str("dir") });
      console.log(out || `Bot ${name}: ${action} done.`);
    },
  },
  rcon: {
    args: '"<command>" ["<command>" ...]',
    flags: SIM_DIR,
    summary: "Run server commands over RCON",
    async run(input) {
      for (const o of await simRcon(input.args, input.str("dir"))) {
        if (o.trim()) console.log(o.trim());
      }
    },
  },
  place: {
    args: "<file>",
    flags: { at: "x,y,z", ...EXPORT, "clear-pad": "2", ...SIM_DIR },
    required: ["at"],
    summary: "Place a build in the world as an .nbt structure",
    async run(input) {
      const res = await simPlace(input.args[0], {
        at: input.requiredTuple("at"),
        exportName: input.str("export"),
        clearPad: input.num("clear-pad") ?? 2,
        dir: input.str("dir"),
      });
      console.log(`Placed ${res.label} via ${res.method}: ${res.blockCount} blocks, ${res.entityCount} entities`);
      console.log(`  World origin: (${res.worldOrigin.join(", ")})  Size: ${res.size.join("x")}`);
    },
  },
  tick: {
    args: "<step N | rate R | sprint N | freeze | unfreeze | query>",
    flags: SIM_DIR,
    summary: "Control the game tick",
    async run(input) {
      for (const o of await simRcon([`tick ${input.args.join(" ")}`], input.str("dir"))) {
        if (o.trim()) console.log(o.trim());
      }
    },
  },
  scan: {
    flags: { at: "x,y,z", size: "sx,sy,sz", slices: null, render: "out.png", diff: "file", ...EXPORT, ...SIM_DIR },
    required: ["at", "size"],
    summary: "Read live blocks and entities back from the world, then optionally slice, render, or diff them",
    async run(input) {
      const at = input.requiredTuple("at");
      const size = input.requiredTuple("size");
      const scanned = await simScan({ at, size, dir: input.str("dir") });
      console.log(
        `Scanned (${at.join(",")}) size ${size.join("x")}: ${scanned.grid.size} non-air blocks, ${scanned.rawEntities.length} entities`,
      );
      if (scanned.rawEntities.length > 0) {
        console.log("Entities:");
        for (const e of scanned.rawEntities.slice(0, 30)) {
          console.log(`  ${e.id} @ (${e.pos.map((n) => n.toFixed(2)).join(", ")})`);
        }
        if (scanned.rawEntities.length > 30) {
          console.log(`  ... +${scanned.rawEntities.length - 30} more`);
        }
      }
      if (input.bool("slices")) {
        console.log("\n" + renderKeySlices(scanned.grid));
      }
      const renderOut = input.str("render");
      if (renderOut) {
        const absOut = resolve(renderOut);
        mkdirSync(dirname(absOut), { recursive: true });
        await ensureAssets();
        const rendered = renderBuildSheet(scanned.grid, { title: `LIVE SCAN (${at.join(",")})` });
        writeFileSync(absOut, rendered.sheetPng);
        console.log(`Live Render: ${absOut}`);
      }
      const diffFile = input.str("diff");
      if (diffFile) {
        const expected = await loadBuild(diffFile, { exportName: input.str("export") });
        const diffs = diffGrids(expected.grid, scanned.grid);
        if (diffs.length === 0) {
          console.log("Diff vs design: EXACT MATCH (0 differences)");
        } else {
          console.log(`Diff vs design: ${diffs.length} difference(s)`);
          for (const d of diffs.slice(0, 25)) {
            console.log(`  (${d.pos.join(",")}) expected ${d.expected} | actual ${d.actual}`);
          }
          if (diffs.length > 25) console.log(`  ... +${diffs.length - 25} more`);
        }
      }
    },
  },
  items: {
    flags: { at: "x,y,z", size: "sx,sy,sz", pad: "4", ...SIM_DIR },
    required: ["at", "size"],
    summary: "Count items in containers, in entities, and loose inside or outside the build",
    async run(input) {
      const audit = await simItems({
        at: input.requiredTuple("at"),
        size: input.requiredTuple("size"),
        pad: input.num("pad") ?? 4,
        dir: input.str("dir"),
      });
      const fmtCounts = (m: Record<string, number>) => {
        const entries = Object.entries(m);
        return entries.length === 0 ? "(none)" : entries.map(([k, v]) => `${k}=${v}`).join(", ");
      };
      const looseInTotal = audit.looseInside.reduce((s, x) => s + x.count, 0);
      const looseOutTotal = audit.looseOutside.reduce((s, x) => s + x.count, 0);

      console.log(`Items in containers:   ${fmtCounts(audit.inContainers)}`);
      console.log(`Items in entities:     ${fmtCounts(audit.inEntities)}`);
      console.log(`Loose inside bounds:   ${looseInTotal} (${audit.looseInside.length} stacks)`);
      console.log(`Loose outside bounds:  ${looseOutTotal} (${audit.looseOutside.length} stacks)`);
      if (audit.looseOutside.length > 0) {
        console.log("Escaped items (build-local coords):");
        for (const item of audit.looseOutside.slice(0, 20)) {
          console.log(`  ${item.item} x${item.count} @ (${item.pos.join(", ")})`);
        }
      }
    },
  },
};

const CHECK_COMMANDS: Record<string, Command> = {
  spawn: {
    args: "<file>",
    flags: { time: "night", json: null, dimension: "overworld", world: "snapshot", ...EXPORT },
    summary: "Report hostile-mob spawnable positions in or on a schematic using the game's spawn rules and light engine",
    help: `Accepts .litematic, .ts, .schem, .nbt, and .mcfunction.
--time accepts night (default, 18000), midnight (18000), day (1000), noon (6000), dusk (13000), dawn (23000), or a tick count.
--dimension selects overworld (default), nether, or end.
--world <snapshot> runs against a disposable copy of a mod snapshot at its original coordinates and dimension.
--json prints structured output with per-layer and flat position lists.`,
    async run(input) {
      const { checkSpawn, formatSpawnReport, normalizeDimension, parseSpawnTime, SpawnCheckUsageError } = await import(
        "./check-spawn"
      );
      try {
        parseSpawnTime(input.str("time"));
        normalizeDimension(input.str("dimension"));
        const report = await checkSpawn(input.args[0], {
          time: input.str("time"),
          dimension: input.str("dimension"),
          world: input.str("world"),
          exportName: input.str("export"),
        });
        console.log(input.bool("json") ? JSON.stringify(report, null, 2) : formatSpawnReport(report));
      } catch (err) {
        if (err instanceof SpawnCheckUsageError) throw new UsageError(err.message);
        throw err;
      }
    },
  },
  fluids: {
    args: "<file>",
    flags: {
      json: null,
      "max-ticks": "2000",
      pad: "16",
      dimension: "overworld",
      world: "snapshot",
      ...EXPORT,
    },
    summary: "Simulate water and lava flow until settled and report leaks or container/redstone hits",
    help: `Accepts .litematic, .ts, .schem, .nbt, and .mcfunction.
--max-ticks sets the maximum ticks to step while waiting for fluid ticks to settle (default 2000).
--pad sets the horizontal scan margin around the schematic bounds in blocks (default 16).
--dimension selects overworld (default), nether, or end.
--world <snapshot> runs against a disposable copy of a mod snapshot at its original coordinates and dimension.
--json prints structured output with leaks, container hits, and redstone hits.
Exits with code 0 when settled with no leaks or hits, or 2 when issues are found.`,
    async run(input) {
      const { checkFluids, formatFluidCheckReport, validateFluidCheckOptions, FluidCheckUsageError } = await import(
        "./check-fluids"
      );
      try {
        const options = {
          exportName: input.str("export"),
          maxTicks: input.num("max-ticks"),
          pad: input.num("pad"),
          dimension: input.str("dimension"),
          world: input.str("world"),
        };
        validateFluidCheckOptions(options);
        const report = await checkFluids(input.args[0], options);
        console.log(input.bool("json") ? JSON.stringify(report, null, 2) : formatFluidCheckReport(report));
        process.exit(report.ok ? 0 : 2);
      } catch (err) {
        if (err instanceof FluidCheckUsageError) throw new UsageError(err.message);
        throw err;
      }
    },
  },
  layers: {
    args: "<file>",
    flags: { ...EXPORT, focus: "path", y: "N", ground: null, all: null, json: null },
    summary:
      "Report each layer's disconnected block groups when building bottom-up in survival and the smallest set of temporary bridge positions to connect them",
    help: `Accepts .litematic, .ts, .schem, .nbt, and .mcfunction.
--y <N> checks only layer Y (still using all blocks at y <= N).
--ground assumes flat walkable ground directly beneath the schematic (at minY - 1).
--all prints connected layers as well as disconnected ones.
--focus <path> restricts analysis to a component hierarchy path.
--json prints structured output with per-layer groups and temporary bridge coordinates.`,
    async run(input) {
      const { checkLayers, formatLayersReport } = await import("./check-layers");
      const loaded = await loadBuild(input.args[0], {
        exportName: input.str("export"),
        focus: input.str("focus"),
      });
      const report = checkLayers(loaded.grid, {
        y: input.num("y"),
        ground: input.bool("ground"),
      });
      if (input.bool("json")) {
        console.log(
          JSON.stringify(
            {
              ok: report.ok,
              label: loaded.label,
              mode: loaded.mode,
              blockCount: loaded.grid.size,
              bounds: report.bounds,
              totalLayers: report.totalLayers,
              disconnectedLayers: report.disconnectedLayers,
              totalBridges: report.totalBridges,
              layers: report.layers.map((layer) => ({
                y: layer.y,
                blockCount: layer.blockCount,
                connected: layer.connected,
                groups: layer.groups.map(({ id, blockCount, bounds, sample }) => ({
                  id,
                  blockCount,
                  bounds,
                  sample,
                })),
                bridges: layer.bridges,
                ...(layer.unreachable ? { unreachable: true } : {}),
              })),
            },
            null,
            2,
          ),
        );
        return;
      }
      console.log(
        formatLayersReport(report, loaded.label, {
          mode: loaded.mode,
          blockCount: loaded.grid.size,
          showAll: input.bool("all"),
        }),
      );
    },
  },
  redstone: {
    args: "<file>",
    flags: {
      ticks: "400",
      watch: "X,Y,Z[:X,Y,Z]",
      use: "X,Y,Z[@T]",
      why: "X,Y,Z[@T]",
      world: "snapshot",
      json: null,
      ...EXPORT,
    },
    summary: "Simulate a build in TestWorld and print a collapsed tick-by-tick redstone and hopper timeline",
    help: `Accepts .litematic, .ts, .schem, .nbt, and .mcfunction.
--ticks <N> sets the number of game ticks to simulate (default 400).
--watch <X,Y,Z[:X,Y,Z]> limits the timeline and summary to a build-local coordinate or box.
--use <X,Y,Z[@T]> right-clicks a lever, button or door after T ticks (default 0). Separate several with spaces, in quotes.
--why <X,Y,Z[@T]> prints what led to that block's last change, or what reaches it if it never changed, instead of the timeline.
--world <snapshot> runs against a disposable copy of a mod snapshot at its original coordinates and dimension.
--json prints structured output with collapsed timeline, per-component summary, and raw events.`,
    async run(input) {
      const { checkRedstone, formatRedstoneCheckReport, validateRedstoneCheckOptions, RedstoneCheckUsageError } =
        await import("./check-redstone");
      try {
        const options = {
          ticks: input.num("ticks"),
          watch: input.str("watch"),
          use: input.str("use"),
          why: input.str("why"),
          world: input.str("world"),
          exportName: input.str("export"),
        };
        validateRedstoneCheckOptions(options);
        const report = await checkRedstone(input.args[0], options);
        console.log(input.bool("json") ? JSON.stringify(report, null, 2) : formatRedstoneCheckReport(report));
      } catch (err) {
        if (err instanceof RedstoneCheckUsageError) throw new UsageError(err.message);
        throw err;
      }
    },
  },
};

const COMMANDS: Record<string, Command> = {
  update: {
    summary: "Install the latest stable release and refresh selected skills",
    run: () => update(true),
  },
  version: {
    summary: "Print the installed mcai version",
    run: () => console.log(`mcai ${version}`),
  },
  source: {
    args: "[class]",
    summary: "Print the local decompiled Minecraft server source directory or matching Java file paths",
    async run(input) {
      const { sourceDirectory, findClasses } = await import("./source");
      const root = await sourceDirectory();
      const name = input.args[0];
      if (!name) return console.log(root);
      const matches = findClasses(root, name);
      if (!matches.length) throw new UsageError(`No server class named ${name} under ${root}`);
      console.log(matches.join("\n"));
    },
  },
  init: {
    args: "<dir>",
    summary: "Create an agent workspace with a starter build.ts",
    run: (input) => initWorkspace(input.args[0]),
  },
  compile: {
    args: "<build.ts>",
    flags: EXPORT,
    summary: "Compile a TS build and report errors, without rendering or linting",
    run: compile,
  },
  build: {
    args: "<file>",
    flags: { ...EXPORT, focus: "path", "cutaway-y": "N", out: "dir" },
    summary:
      "Render annotated.png, print the hierarchy, slices, and lint report, and export .mcfunction, .nbt, and .litematic. Accepts .ts, .litematic, .schem, .nbt, and .mcfunction",
    run: build,
  },
  inspect: {
    args: "<file>",
    flags: { ...EXPORT, focus: "path", y: "N", "slice-x": "N", "slice-z": "N", "cutaway-y": "N", out: "dir" },
    summary: "Print one layer or cross-section, or render a single component",
    run: inspect,
  },
  render: {
    args: "<file>",
    flags: {
      eye: "x,y,z",
      look: "x,y,z",
      fov: "72",
      width: "960",
      height: "600",
      ...EXPORT,
      focus: "path",
      out: "view.png",
    },
    required: ["eye", "look"],
    summary: "Render a first-person perspective PNG from inside or near the build",
    run: renderPerspective,
  },
  lint: {
    args: "<file>",
    flags: EXPORT,
    summary: "Run the block physics and redstone linter",
    run: lint,
  },
  check: {
    args: "<subcommand>",
    summary: "Run static and simulator checks on schematics and builds",
    subcommands: CHECK_COMMANDS,
  },
  view: {
    args: "<fileA> [fileB]",
    flags: { ...EXPORT, focus: "path", port: "3456" },
    summary: "Open the interactive 3D browser viewer",
    async run(input) {
      await ensureAssets();
      startViewer(input.args.slice(0, 2), {
        port: input.num("port") ?? 3456,
        exportName: input.str("export"),
        focus: input.str("focus"),
      });
    },
  },
  experiment: {
    args: "<Trial.java> [args...]",
    flags: { build: "file", world: "snapshot", ...EXPORT },
    summary: "Run a Java experiment in a fresh Minecraft TestWorld. --build provides input.nbt",
    help: `--world <snapshot> uses a disposable copy of a mod snapshot at its original coordinates and dimension.
Use a default-package Java class with the same name as its file. Extra arguments go to main.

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

world.level is the live ServerLevel. Placement starts at TestWorld.ORIGIN ((0, 64, 0), or the snapshot origin with --world).
world.reset() clears blocks, scheduled ticks, and block events in the test area and discards all entities in world.level.
TestWorld.check(condition, message) fails the trial when the condition is false.
world.step(ticks) runs the server as fast as it can. Fresh worlds start with time, weather and mob spawning off.
world.place(file, margin) also loads that many blocks around the structure, and returns its size.
world.setTime(ticks) and world.flushLight() bring daylight and block light up to date.
world.blockEntities(), world.clearBlocks(), world.verifyEmpty() and TestWorld.elapsed(startNanos) also exist.
The run directory it prints keeps any files the trial writes.`,
    async run(input) {
      const { runExperiment } = await import("../experiments/runner");
      const file = input.str("build");
      const raw = file?.endsWith(".nbt") ? readFileSync(file) : undefined;
      const build = file && !raw ? await loadBuild(resolve(file), { exportName: input.str("export") }) : undefined;
      if (build?.errors.length) throw new UsageError(build.errors.join("\n"));
      await runExperiment("experiments", resolve(input.args[0]), input.args.slice(1), cwd => {
        if (raw) writeFileSync(join(cwd, "input.nbt"), raw);
        else if (build) writeFileSync(join(cwd, "input.nbt"), writeStructureNbt(build.grid).buffer);
      }, input.str("world"));
    },
  },
  test: {
    args: "<build.test.ts>",
    flags: { name: "text", why: "X,Y,Z[@T]" },
    summary: "Run tests for a build in the real game. A failure prints what led to it",
    help: `import { test } from ${JSON.stringify(SDK_PATH)};
import door from "./build.ts";

test("the lever opens the door", door, (t) => {   // a part(), or a path such as "door.nbt"
  t.use([0, 1, 1]);                               // right-click a lever, button, door, or repeater
  t.expectBlock([3, 1, 1], "air", { within: 20 });
});

Steps run in order, in build coordinates. Each test starts from a fresh copy of the build.
  t.use(pos)  t.put(pos, item, count)  t.set(pos, block)  t.wait(ticks)
  t.run(command)                                  // server command standing at 0,0,0: "summon cow ~3 ~1 ~2"
  t.expectBlock(pos, "redstone_lamp[lit=true]", { within? })
  t.expectItems(pos, { iron_ingot: 64 }, { within? })
--name <text> runs only the tests whose name contains it.
--why <X,Y,Z[@T]> also prints what led to that block's last change (by tick T).
Exits with code 0 when every test passes, or 1.`,
    async run(input) {
      const { formatTestResults, runTests } = await import("./test");
      const results = await runTests(input.args[0], { name: input.str("name"), why: input.str("why") });
      console.log(formatTestResults(results));
      if (results.some((r) => !r.ok)) process.exit(1);
    },
  },
  sim: {
    args: "<subcommand>",
    summary: "Run and verify builds on a headless Minecraft server",
    subcommands: SIM_COMMANDS,
  },
  api: {
    summary: "Print the TypeScript SDK reference",
    run: () => console.log(API_HELP),
  },
};

const args = process.argv.slice(2);
if (args[0] === "--version" || args[0] === "-v") args[0] = "version";
if (!["update", "version"].includes(args[0])) await update(false);

await dispatch(
  "mcai",
  { summary: "Composable TypeScript Minecraft builder, renderer, and live simulation CLI", subcommands: COMMANDS },
  args,
);
