#!/usr/bin/env bun
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { parseMcfunction } from "./baseline";
import { ALL_ARMS, ALL_TASKS, type ArmId, type RunnerId, type TaskId, parseDurationSeconds, runBenchmark } from "./bench";
import { formatLintReport } from "./linter";
import { writeLitematic } from "./litematic";
import { loadBuild } from "./loader";
import { writeStructureNbt } from "./nbt";
import { renderBuildSheet, renderComparisonImage, renderPerspectiveView } from "./renderer";
import { diffGrids, simBot, simItems, simPlace, simRcon, simScan, simStart, simStatus, simStop } from "./sim";
import { renderHorizontalSlice, renderKeySlices, renderVerticalSliceX, renderVerticalSliceZ } from "./slices";
import { startViewer } from "./viewer";

const SDK_PATH = resolve(join(import.meta.dir, "index.ts"));

const API_HELP = `mcai TypeScript SDK Reference
=============================
Import:
  import { part } from "${SDK_PATH}"

Define reusable units in local (0, 0, 0) coordinates:
  export const myUnit = part("my_unit", (b) => { ... })
  export default part("main_build", (b) => { ... })

Builder methods on b:
  b.set([x, y, z], block, states?, { overwrite?, nbt? })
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
  // Flag name to value hint. A null hint marks a boolean flag.
  flags?: Record<string, string | null>;
  required?: string[];
  summary: string;
  // Benchmark arms set these env vars to "1" to take tools away from the agent
  disabledBy?: string[];
  run?: (input: Input) => void | Promise<void>;
  subcommands?: Record<string, Command>;
}

const BLIND = ["MCAI_BLIND"];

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
  const disabled = cmd.disabledBy?.find((name) => process.env[name] === "1");
  if (disabled) {
    console.error(`${prefix} is disabled in this environment (${disabled}=1).`);
    process.exit(1);
  }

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

function initWorkspace(targetDir: string, mode: string): void {
  if (mode !== "ts" && mode !== "baseline") throw new UsageError(`Invalid --mode "${mode}" (expected ts or baseline)`);
  const absDir = resolve(targetDir);
  mkdirSync(absDir, { recursive: true });

  if (mode === "ts") {
    writeFileSync(
      join(absDir, "build.ts"),
      `import { part } from "${SDK_PATH}";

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
  } else {
    writeFileSync(
      join(absDir, "build.mcfunction"),
      `# Raw Minecraft commands (setblock and fill)\nfill 0 0 0 4 0 4 minecraft:stone_bricks\n`,
    );
    writeFileSync(
      join(absDir, "INSTRUCTIONS.md"),
      `# Baseline Mode Workspace

Edit \`build.mcfunction\` with standard \`setblock\` and \`fill\` commands, then render:
\`\`\`sh
mcai build-raw build.mcfunction
\`\`\`

Inspect \`out/plain.png\` after each render.
`,
    );
    console.log(`Initialized baseline workspace at ${absDir}`);
    console.log(`Starter file: ${join(absDir, "build.mcfunction")}`);
  }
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
  const rendered = renderBuildSheet(loaded.grid, {
    annotated: true,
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

  const paths = loaded.grid.listPaths();
  const bounds = loaded.grid.bounds();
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

function buildRaw(input: Input): void {
  const absIn = resolve(input.args[0]);
  const outDir = outDirFor(input, absIn);

  const parsed = parseMcfunction(readFileSync(absIn, "utf8"));
  const rendered = renderBuildSheet(parsed.grid, { annotated: false });

  const plainPath = join(outDir, "plain.png");
  writeFileSync(plainPath, rendered.sheetPng);
  for (const [viewName, buf] of Object.entries(rendered.views)) {
    writeFileSync(join(outDir, `${viewName}.png`), buf);
  }

  console.log(`Parsed ${parsed.commandCount} command(s), placed ${parsed.grid.size} block(s).`);
  if (parsed.errors.length > 0) {
    console.log("Parse Errors:");
    for (const err of parsed.errors.slice(0, 20)) console.log(`  - ${err}`);
    if (parsed.errors.length > 20) console.log(`  ... and ${parsed.errors.length - 20} more`);
  }
  console.log(`Render: ${plainPath}`);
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

  const rendered = renderBuildSheet(loaded.grid, {
    annotated: true,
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
  const png = renderPerspectiveView(loaded.grid, {
    eye: input.requiredTuple("eye"),
    look: input.requiredTuple("look"),
    fov,
    width,
    height,
    title: loaded.label,
    assetsDir: input.str("assets"),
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

async function compare(input: Input): Promise<void> {
  const a = await loadBuild(input.args[0]);
  const b = await loadBuild(input.args[1]);
  const outPath = resolve(input.str("out") ?? "comparison.png");
  mkdirSync(dirname(outPath), { recursive: true });

  const png = renderComparisonImage(
    a.grid,
    b.grid,
    { title: `${a.label} (${a.mode})`, lint: a.lint },
    { title: `${b.label} (${b.mode})`, lint: b.lint },
  );
  writeFileSync(outPath, png);

  const row = (metric: string, va: string | number, vb: string | number) =>
    `${metric.padEnd(22)} | ${String(va).padEnd(24)} | ${String(vb)}`;

  console.log(row("Metric", `${a.label} (${a.mode})`, `${b.label} (${b.mode})`));
  console.log("-".repeat(76));
  console.log(row("Blocks", a.grid.size, b.grid.size));
  console.log(row("Lint status", a.lint.ok ? "PASS" : "FAIL", b.lint.ok ? "PASS" : "FAIL"));
  console.log(row("Total errors", a.lint.errorCount, b.lint.errorCount));
  console.log(row("Total warnings", a.lint.warningCount, b.lint.warningCount));
  console.log(row("Disconnected clusters", a.lint.countsByCategory.floating, b.lint.countsByCategory.floating));
  console.log(row("Redstone support", a.lint.countsByCategory.redstone_support, b.lint.countsByCategory.redstone_support));
  console.log(row("Attachment / 2-part", a.lint.countsByCategory.attachment, b.lint.countsByCategory.attachment));
  console.log(row("Orientation issues", a.lint.countsByCategory.orientation, b.lint.countsByCategory.orientation));
  console.log(row("Part overlaps", a.lint.countsByCategory.part_overlap, b.lint.countsByCategory.part_overlap));
  console.log(`\nComparison image: ${outPath}`);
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
        const rendered = renderBuildSheet(scanned.grid, { annotated: true, title: `LIVE SCAN (${at.join(",")})` });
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

async function bench(input: Input): Promise<void> {
  const list = (raw: string | undefined) => raw?.split(",").map((s) => s.trim());
  const arms = (list(input.str("arms")) ?? ALL_ARMS) as ArmId[];
  const tasks = (list(input.str("tasks")) ?? ALL_TASKS) as TaskId[];
  for (const a of arms) {
    if (!ALL_ARMS.includes(a)) throw new UsageError(`Unknown arm "${a}". Valid arms: ${ALL_ARMS.join(", ")}`);
  }
  for (const t of tasks) {
    if (!ALL_TASKS.includes(t)) throw new UsageError(`Unknown task "${t}". Valid tasks: ${ALL_TASKS.join(", ")}`);
  }
  const runner = (input.str("runner") ?? "agy") as RunnerId;
  if (runner !== "agy" && runner !== "claude") throw new UsageError(`Unknown runner "${runner}"`);
  const noTimeLimit = input.bool("no-time-limit");

  await runBenchmark({
    outDir: resolve(input.str("out") ?? join(process.cwd(), "bench_runs", `run_${Date.now()}`)),
    arms,
    tasks,
    runner,
    model: input.str("model") ?? (runner === "agy" ? "gemini-4-neon-high" : "claude-opus-5-5"),
    timeoutSec: parseDurationSeconds(input.str("timeout") ?? (noTimeLimit ? "60m" : "15m")),
    noTimeLimit,
    customPrompt: input.str("prompt"),
    jar: input.str("jar"),
    assetsDir: input.str("assets"),
    sprintTicks: input.num("sprint-ticks"),
    randomTickSpeed: input.num("random-tick-speed"),
  });
}

const COMMANDS: Record<string, Command> = {
  init: {
    args: "<dir>",
    flags: { mode: "ts|baseline" },
    summary: "Create an agent workspace",
    run: (input) => initWorkspace(input.args[0], input.str("mode") ?? "ts"),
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
    disabledBy: BLIND,
    run: build,
  },
  "build-raw": {
    args: "<file.mcfunction>",
    flags: { out: "dir" },
    summary: "Render raw setblock and fill commands to an unannotated plain.png",
    disabledBy: BLIND,
    run: buildRaw,
  },
  inspect: {
    args: "<file>",
    flags: { ...EXPORT, focus: "path", y: "N", "slice-x": "N", "slice-z": "N", "cutaway-y": "N", out: "dir" },
    summary: "Print one layer or cross-section, or render a single component",
    disabledBy: BLIND,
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
      assets: "dir",
      out: "view.png",
    },
    required: ["eye", "look"],
    summary: "Render a first-person perspective PNG from inside or near the build",
    disabledBy: BLIND,
    run: renderPerspective,
  },
  lint: {
    args: "<file>",
    flags: EXPORT,
    summary: "Run the block physics and redstone linter",
    disabledBy: BLIND,
    run: lint,
  },
  compare: {
    args: "<fileA> <fileB>",
    flags: { out: "comparison.png" },
    summary: "Render a side-by-side comparison PNG and print a scorecard",
    run: compare,
  },
  view: {
    args: "<fileA> [fileB]",
    flags: { ...EXPORT, focus: "path", port: "3456" },
    summary: "Open the interactive 3D browser viewer",
    run: (input) => {
      startViewer(input.args.slice(0, 2), {
        port: input.num("port") ?? 3456,
        exportName: input.str("export"),
        focus: input.str("focus"),
      });
    },
  },
  sim: {
    args: "<subcommand>",
    summary: "Run and verify builds on a headless Minecraft server",
    disabledBy: ["MCAI_BLIND", "MCAI_DISABLE_SIM"],
    subcommands: SIM_COMMANDS,
  },
  bench: {
    flags: {
      out: "dir",
      arms: "list",
      tasks: "list",
      runner: "agy|claude",
      model: "id",
      timeout: "15m",
      "no-time-limit": null,
      prompt: "text",
      jar: "server.jar",
      assets: "dir",
      "sprint-ticks": "6000",
      "random-tick-speed": "300",
    },
    summary: `Run every task and arm in parallel, then score each build on a clean server. Arms: ${ALL_ARMS.join(", ")}. Tasks: ${ALL_TASKS.join(", ")}`,
    run: bench,
  },
  api: {
    summary: "Print the TypeScript SDK reference",
    run: () => console.log(API_HELP),
  },
};

await dispatch(
  "mcai",
  { summary: "Composable TypeScript Minecraft builder, renderer, and live simulation CLI", subcommands: COMMANDS },
  process.argv.slice(2),
);
