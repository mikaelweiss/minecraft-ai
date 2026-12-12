#!/usr/bin/env bun
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { parseMcfunction } from "./baseline";
import {
  ALL_ARMS,
  ALL_TASKS,
  type ArmId,
  type RunnerId,
  type TaskId,
  parseDurationSeconds,
  runBenchmark,
} from "./bench";
import { formatLintReport } from "./linter";
import { writeLitematic } from "./litematic";
import { loadBuild } from "./loader";
import { writeStructureNbt } from "./nbt";
import { renderBuildSheet, renderComparisonImage, renderPerspectiveView } from "./renderer";
import {
  DEFAULT_SIM_DIR,
  diffGrids,
  simBot,
  simItems,
  simPlace,
  simRcon,
  simScan,
  simStart,
  simStatus,
  simStop,
} from "./sim";
import {
  renderHorizontalSlice,
  renderKeySlices,
  renderVerticalSliceX,
  renderVerticalSliceZ,
} from "./slices";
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

function usage(): void {
  console.log(`mcai - Composable TypeScript Minecraft builder, renderer, and live simulation CLI

Commands:
  mcai init <dir> --mode ts|baseline                               Create an agent workspace
  mcai compile <build.ts> [--export name]                          Compile TS build and check syntax only (no render or lint)
  mcai build <file> [--export name] [--focus path] [--cutaway-y N] [--out dir]
                                                                   Build (.ts|.litematic|.schem|.nbt|.mcfunction), render annotated.png, print slices & lint
  mcai build-raw <file.mcfunction> [--out dir]                     Compile raw baseline commands + plain unannotated PNG
  mcai inspect <file> [--export name] [--focus path] [--y N] [--slice-x N] [--slice-z N] [--cutaway-y N] [--out dir]
                                                                   Zoom into a specific layer, cross-section, or component path
  mcai render <build.ts|.nbt|.litematic|.schem> --eye x,y,z --look tx,ty,tz [--fov 72] [--out view.png]
                                                                   First-person / eye-level perspective PNG render inside rooms or close-ups
  mcai lint <build.ts|file.mcfunction> [--export name]             Run Minecraft block physics linter
  mcai compare <fileA> <fileB> [--out comparison.png]              Side-by-side comparison PNG + scorecard
  mcai view <fileA> [fileB] [--export name] [--focus path] [--port 3456]
                                                                   Interactive 3D browser viewer
  mcai sim <start|stop|status|rcon|place|tick|scan|items> ...      Headless Minecraft test server & live physics verification
  mcai bench [--out dir] [--arms list] [--tasks list] [--runner agy|claude] [--model id] [--timeout 15m]
                                                                   Run parallel multi-arm benchmark & objective 26.4 scorer
  mcai api                                                         Print the TypeScript SDK reference
`);
}

function simUsage(): void {
  console.log(`mcai sim - Headless Minecraft server & live physics verification

Subcommands:
  mcai sim start [--jar server.jar] [--port 25566] [--rcon-port 25575] [--vanilla] [--dir ~/.mcai/sim]
  mcai sim stop [--dir ~/.mcai/sim]
  mcai sim status [--dir ~/.mcai/sim]
  mcai sim bot <spawn|kill> [--name mcai_bot] [--at x,y,z] [--gamemode creative] [--dir ~/.mcai/sim]
  mcai sim rcon "<cmd1>" ["<cmd2>" ...] [--dir ~/.mcai/sim]
  mcai sim place <build.ts|file.mcfunction> --at x,y,z [--export name] [--clear-pad 2] [--dir ~/.mcai/sim]
  mcai sim tick <step N | rate R | sprint N | freeze | unfreeze | query> [--dir ~/.mcai/sim]
  mcai sim scan --at x,y,z --size sx,sy,sz [--slices] [--render out.png] [--diff build.ts] [--dir ~/.mcai/sim]
  mcai sim items --at x,y,z --size sx,sy,sz [--pad 4] [--dir ~/.mcai/sim]
`);
}

function getFlag(args: string[], name: string): string | undefined {
  const idx = args.indexOf(name);
  if (idx === -1 || idx + 1 >= args.length) return undefined;
  return args[idx + 1];
}

function hasFlag(args: string[], name: string): boolean {
  return args.includes(name);
}

const VALUE_FLAGS = new Set([
  "--mode",
  "--export",
  "--focus",
  "--cutaway-y",
  "--out",
  "--y",
  "--slice-x",
  "--slice-z",
  "--port",
  "--rcon-port",
  "--jar",
  "--dir",
  "--at",
  "--size",
  "--clear-pad",
  "--pad",
  "--render",
  "--diff",
  "--arms",
  "--tasks",
  "--runner",
  "--model",
  "--timeout",
  "--assets",
  "--sprint-ticks",
  "--random-tick-speed",
  "--eye",
  "--look",
  "--fov",
  "--width",
  "--height",
  "--name",
  "--gamemode",
  "--prompt",
]);

function positionalArgs(args: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i].startsWith("--")) {
      if (VALUE_FLAGS.has(args[i])) i++;
      continue;
    }
    out.push(args[i]);
  }
  return out;
}

function parseTuple3(raw: string | undefined, flagName: string): [number, number, number] {
  if (!raw) {
    console.error(`Missing required flag ${flagName} x,y,z`);
    process.exit(1);
  }
  const parts = raw.split(",").map((s) => Number(s.trim()));
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) {
    console.error(`Invalid ${flagName} "${raw}" (expected x,y,z)`);
    process.exit(1);
  }
  return [parts[0], parts[1], parts[2]];
}

function runInit(args: string[]): void {
  const pos = positionalArgs(args);
  const targetDir = pos[0];
  const mode = (getFlag(args, "--mode") ?? "ts") as "ts" | "baseline";
  if (!targetDir || (mode !== "ts" && mode !== "baseline")) {
    console.error("Usage: mcai init <dir> --mode ts|baseline");
    process.exit(1);
  }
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

function requireNotBlind(cmdName: string): void {
  if (process.env.MCAI_BLIND === "1") {
    console.error(`mcai ${cmdName} is disabled in blind mode (MCAI_BLIND=1).`);
    process.exit(1);
  }
}

async function runCompileOnly(args: string[]): Promise<void> {
  const pos = positionalArgs(args);
  const inputPath = pos[0];
  if (!inputPath) {
    console.error("Usage: mcai compile <build.ts> [--export name]");
    process.exit(1);
  }
  const absIn = resolve(inputPath);
  const loaded = await loadBuild(absIn, { exportName: getFlag(args, "--export") });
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

async function runBuild(args: string[]): Promise<void> {
  requireNotBlind("build");
  const pos = positionalArgs(args);
  const inputPath = pos[0];
  if (!inputPath) {
    console.error("Usage: mcai build <build.ts> [--export name] [--focus path] [--cutaway-y N] [--out dir]");
    process.exit(1);
  }
  const absIn = resolve(inputPath);
  const exportName = getFlag(args, "--export");
  const focus = getFlag(args, "--focus");
  const cutawayStr = getFlag(args, "--cutaway-y");
  const maxY = cutawayStr !== undefined ? Number(cutawayStr) : undefined;
  const outDir = resolve(getFlag(args, "--out") ?? join(dirname(absIn), "out"));
  mkdirSync(outDir, { recursive: true });

  const loaded = await loadBuild(absIn, { exportName, focus, maxY });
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
  const nbtOut = writeStructureNbt(loaded.grid);
  writeFileSync(nbtPath, nbtOut.buffer);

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

function runBuildRaw(args: string[]): void {
  requireNotBlind("build-raw");
  const pos = positionalArgs(args);
  const inputPath = pos[0];
  if (!inputPath) {
    console.error("Usage: mcai build-raw <file.mcfunction> [--out dir]");
    process.exit(1);
  }
  const absIn = resolve(inputPath);
  const outDir = resolve(getFlag(args, "--out") ?? join(dirname(absIn), "out"));
  mkdirSync(outDir, { recursive: true });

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

async function runInspect(args: string[]): Promise<void> {
  requireNotBlind("inspect");
  const pos = positionalArgs(args);
  const inputPath = pos[0];
  if (!inputPath) {
    console.error(
      "Usage: mcai inspect <build.ts> [--export name] [--focus path] [--y N] [--slice-x N] [--slice-z N] [--cutaway-y N] [--out dir]",
    );
    process.exit(1);
  }
  const absIn = resolve(inputPath);
  const exportName = getFlag(args, "--export");
  const focus = getFlag(args, "--focus");
  const cutawayStr = getFlag(args, "--cutaway-y");
  const maxY = cutawayStr !== undefined ? Number(cutawayStr) : undefined;
  const loaded = await loadBuild(absIn, { exportName, focus, maxY });

  const yFlag = getFlag(args, "--y");
  const xFlag = getFlag(args, "--slice-x");
  const zFlag = getFlag(args, "--slice-z");

  if (yFlag !== undefined) {
    console.log(renderHorizontalSlice(loaded.grid, Number(yFlag)));
    return;
  }
  if (xFlag !== undefined) {
    console.log(renderVerticalSliceX(loaded.grid, Number(xFlag)));
    return;
  }
  if (zFlag !== undefined) {
    console.log(renderVerticalSliceZ(loaded.grid, Number(zFlag)));
    return;
  }

  const outDir = resolve(getFlag(args, "--out") ?? join(dirname(absIn), "out"));
  mkdirSync(outDir, { recursive: true });
  const rendered = renderBuildSheet(loaded.grid, {
    annotated: true,
    title: loaded.label,
    focusPrefix: focus,
    lint: loaded.lint,
  });
  const focusImg = join(outDir, "focus.png");
  writeFileSync(focusImg, rendered.sheetPng);

  console.log(`Inspect: ${loaded.label} (${loaded.grid.size} blocks)`);
  console.log(renderKeySlices(loaded.grid));
  console.log(`\nFocused Render: ${focusImg}`);
}

async function runLint(args: string[]): Promise<void> {
  requireNotBlind("lint");
  const pos = positionalArgs(args);
  const inputPath = pos[0];
  if (!inputPath) {
    console.error("Usage: mcai lint <build.ts|file.mcfunction> [--export name]");
    process.exit(1);
  }
  const loaded = await loadBuild(inputPath, { exportName: getFlag(args, "--export") });
  console.log(`Target: ${loaded.label} (${loaded.mode}, ${loaded.grid.size} blocks)`);
  if (loaded.errors.length > 0) {
    console.log("Errors:");
    for (const e of loaded.errors) console.log(`  - ${e}`);
  }
  console.log(formatLintReport(loaded.lint));
  process.exit(loaded.lint.ok ? 0 : 2);
}

async function runCompare(args: string[]): Promise<void> {
  const pos = positionalArgs(args);
  if (pos.length < 2) {
    console.error("Usage: mcai compare <fileA> <fileB> [--out comparison.png]");
    process.exit(1);
  }
  const a = await loadBuild(pos[0]);
  const b = await loadBuild(pos[1]);
  const outPath = resolve(getFlag(args, "--out") ?? "comparison.png");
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

async function runRenderPerspective(args: string[]): Promise<void> {
  requireNotBlind("render");
  const pos = positionalArgs(args);
  const inputPath = pos[0];
  if (!inputPath) {
    console.error("Usage: mcai render <build.ts|.nbt|.litematic|.schem> --eye x,y,z --look tx,ty,tz [--fov 72] [--out view.png]");
    process.exit(1);
  }
  const eye = parseTuple3(getFlag(args, "--eye"), "--eye");
  const look = parseTuple3(getFlag(args, "--look"), "--look");
  const fov = getFlag(args, "--fov") ? Number(getFlag(args, "--fov")) : 72;
  const width = getFlag(args, "--width") ? Number(getFlag(args, "--width")) : 960;
  const height = getFlag(args, "--height") ? Number(getFlag(args, "--height")) : 600;
  const outPath = resolve(getFlag(args, "--out") ?? "view.png");

  const loaded = await loadBuild(inputPath, {
    exportName: getFlag(args, "--export"),
    focus: getFlag(args, "--focus"),
  });
  mkdirSync(dirname(outPath), { recursive: true });
  const png = renderPerspectiveView(loaded.grid, {
    eye,
    look,
    fov,
    width,
    height,
    title: loaded.label,
    assetsDir: getFlag(args, "--assets"),
  });
  writeFileSync(outPath, png);
  console.log(`Rendered perspective view: ${outPath} (${width}x${height}, fov=${fov})`);
}

function runView(args: string[]): void {
  const pos = positionalArgs(args);
  if (pos.length === 0) {
    console.error("Usage: mcai view <fileA> [fileB] [--export name] [--focus path] [--port 3456]");
    process.exit(1);
  }
  const port = Number(getFlag(args, "--port") ?? "3456");
  startViewer(pos.slice(0, 2), {
    port,
    exportName: getFlag(args, "--export"),
    focus: getFlag(args, "--focus"),
  });
}

async function runSim(args: string[]): Promise<void> {
  requireNotBlind("sim");
  if (process.env.MCAI_DISABLE_SIM === "1") {
    console.error("mcai sim is disabled in this environment (MCAI_DISABLE_SIM=1).");
    process.exit(1);
  }
  const sub = args[0];
  const rest = args.slice(1);
  const dir = getFlag(rest, "--dir") ?? DEFAULT_SIM_DIR;

  switch (sub) {
    case "start": {
      const port = getFlag(rest, "--port") ? Number(getFlag(rest, "--port")) : undefined;
      const rconPort = getFlag(rest, "--rcon-port") ? Number(getFlag(rest, "--rcon-port")) : undefined;
      const jar = getFlag(rest, "--jar");
      const carpet = hasFlag(rest, "--vanilla") ? false : hasFlag(rest, "--carpet") ? true : undefined;
      const state = await simStart({ dir, jar, port, rconPort, carpet });
      console.log(`Server running (pid ${state.pid}, ${state.carpet ? "Fabric+Carpet" : "Vanilla"})`);
      console.log(`  Minecraft: localhost:${state.port}`);
      console.log(`  RCON:      localhost:${state.rconPort}`);
      console.log(`  Dir:       ${state.dir}`);
      break;
    }
    case "bot": {
      const action = positionalArgs(rest)[0] as "spawn" | "kill" | undefined;
      if (action !== "spawn" && action !== "kill") {
        console.error("Usage: mcai sim bot <spawn|kill> [--name mcai_bot] [--at x,y,z] [--gamemode creative]");
        process.exit(1);
      }
      const name = getFlag(rest, "--name") ?? "mcai_bot";
      const at = getFlag(rest, "--at") ? parseTuple3(getFlag(rest, "--at"), "--at") : undefined;
      const gamemode = (getFlag(rest, "--gamemode") ?? "creative") as "creative" | "survival" | "spectator";
      const out = await simBot(action, { name, at, gamemode, dir });
      console.log(out || `Bot ${name}: ${action} done.`);
      break;
    }
    case "stop": {
      const stopped = await simStop(dir);
      console.log(stopped ? "Server stopped." : "No running server found.");
      break;
    }
    case "status": {
      const st = await simStatus(dir);
      if (!st.running || !st.state) {
        console.log("Server: STOPPED");
      } else {
        console.log(`Server: RUNNING (pid ${st.state.pid}, localhost:${st.state.port}, RCON ${st.state.rconPort})`);
        if (st.list) console.log(`  ${st.list}`);
        if (st.tick) console.log(`  ${st.tick}`);
      }
      break;
    }
    case "rcon": {
      const cmds = positionalArgs(rest);
      if (cmds.length === 0) {
        console.error('Usage: mcai sim rcon "<cmd1>" ["<cmd2>" ...]');
        process.exit(1);
      }
      const outs = await simRcon(cmds, dir);
      for (const o of outs) {
        if (o.trim()) console.log(o.trim());
      }
      break;
    }
    case "place": {
      const pos = positionalArgs(rest);
      const file = pos[0];
      if (!file) {
        console.error("Usage: mcai sim place <build.ts|file.mcfunction> --at x,y,z [--export name]");
        process.exit(1);
      }
      const at = parseTuple3(getFlag(rest, "--at"), "--at");
      const clearPad = getFlag(rest, "--clear-pad") ? Number(getFlag(rest, "--clear-pad")) : 2;
      const res = await simPlace(file, {
        at,
        exportName: getFlag(rest, "--export"),
        clearPad,
        dir,
      });
      console.log(
        `Placed ${res.label} via ${res.method}: ${res.blockCount} blocks, ${res.entityCount} entities`,
      );
      console.log(
        `  World origin: (${res.worldOrigin.join(", ")})  Size: ${res.size.join("x")}`,
      );
      break;
    }
    case "tick": {
      const parts = positionalArgs(rest);
      if (parts.length === 0) {
        console.error("Usage: mcai sim tick <step N | rate R | sprint N | freeze | unfreeze | query>");
        process.exit(1);
      }
      const outs = await simRcon([`tick ${parts.join(" ")}`], dir);
      for (const o of outs) if (o.trim()) console.log(o.trim());
      break;
    }
    case "scan": {
      const at = parseTuple3(getFlag(rest, "--at"), "--at");
      const size = parseTuple3(getFlag(rest, "--size"), "--size");
      const scanned = await simScan({ at, size, dir });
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
      if (hasFlag(rest, "--slices")) {
        console.log("\n" + renderKeySlices(scanned.grid));
      }
      const renderOut = getFlag(rest, "--render");
      if (renderOut) {
        const absOut = resolve(renderOut);
        mkdirSync(dirname(absOut), { recursive: true });
        const rendered = renderBuildSheet(scanned.grid, {
          annotated: true,
          title: `LIVE SCAN (${at.join(",")})`,
        });
        writeFileSync(absOut, rendered.sheetPng);
        console.log(`Live Render: ${absOut}`);
      }
      const diffFile = getFlag(rest, "--diff");
      if (diffFile) {
        const expected = await loadBuild(diffFile, { exportName: getFlag(rest, "--export") });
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
      break;
    }
    case "items": {
      const at = parseTuple3(getFlag(rest, "--at"), "--at");
      const size = parseTuple3(getFlag(rest, "--size"), "--size");
      const pad = getFlag(rest, "--pad") ? Number(getFlag(rest, "--pad")) : 4;
      const audit = await simItems({ at, size, pad, dir });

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
      break;
    }
    default:
      simUsage();
      process.exit(sub ? 1 : 0);
  }
}

async function runBenchCmd(args: string[]): Promise<void> {
  const outDir = resolve(getFlag(args, "--out") ?? join(process.cwd(), "bench_runs", `run_${Date.now()}`));
  const armsRaw = getFlag(args, "--arms");
  const tasksRaw = getFlag(args, "--tasks");
  const arms = (armsRaw ? armsRaw.split(",").map((s) => s.trim()) : ALL_ARMS) as ArmId[];
  const tasks = (tasksRaw ? tasksRaw.split(",").map((s) => s.trim()) : ALL_TASKS) as TaskId[];
  const runner = (getFlag(args, "--runner") ?? "agy") as RunnerId;
  const model =
    getFlag(args, "--model") ?? (runner === "agy" ? "gemini-4-neon-high" : "claude-opus-5-5");
  const noTimeLimit = hasFlag(args, "--no-time-limit");
  const timeoutSec = parseDurationSeconds(getFlag(args, "--timeout") ?? (noTimeLimit ? "60m" : "15m"));
  const customPrompt = getFlag(args, "--prompt");
  const jar = getFlag(args, "--jar");
  const assetsDir = getFlag(args, "--assets");
  const sprintTicks = getFlag(args, "--sprint-ticks") ? Number(getFlag(args, "--sprint-ticks")) : undefined;
  const randomTickSpeed = getFlag(args, "--random-tick-speed")
    ? Number(getFlag(args, "--random-tick-speed"))
    : undefined;

  for (const a of arms) {
    if (!ALL_ARMS.includes(a)) {
      console.error(`Unknown arm "${a}". Valid arms: ${ALL_ARMS.join(", ")}`);
      process.exit(1);
    }
  }
  for (const t of tasks) {
    if (!ALL_TASKS.includes(t)) {
      console.error(`Unknown task "${t}". Valid tasks: ${ALL_TASKS.join(", ")}`);
      process.exit(1);
    }
  }

  await runBenchmark({
    outDir,
    arms,
    tasks,
    runner,
    model,
    timeoutSec,
    noTimeLimit,
    customPrompt,
    jar,
    assetsDir,
    sprintTicks,
    randomTickSpeed,
  });
}

const [, , cmd, ...rest] = process.argv;
switch (cmd) {
  case "init":
    runInit(rest);
    break;
  case "compile":
    await runCompileOnly(rest);
    break;
  case "build":
    await runBuild(rest);
    break;
  case "build-raw":
    runBuildRaw(rest);
    break;
  case "inspect":
    await runInspect(rest);
    break;
  case "render":
    await runRenderPerspective(rest);
    break;
  case "lint":
    await runLint(rest);
    break;
  case "compare":
    await runCompare(rest);
    break;
  case "view":
    runView(rest);
    break;
  case "sim":
    await runSim(rest);
    break;
  case "bench":
    await runBenchCmd(rest);
    break;
  case "api":
    console.log(API_HELP);
    break;
  default:
    usage();
    process.exit(cmd ? 1 : 0);
}
