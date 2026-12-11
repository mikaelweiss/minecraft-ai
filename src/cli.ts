#!/usr/bin/env bun
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { parseMcfunction } from "./baseline";
import { formatLintReport } from "./linter";
import { loadBuild } from "./loader";
import { renderBuildSheet, renderComparisonImage } from "./renderer";
import {
  renderHorizontalSlice,
  renderKeySlices,
  renderVerticalSliceX,
  renderVerticalSliceZ,
} from "./slices";
import { startViewer } from "./viewer";

const SDK_PATH = resolve(join(import.meta.dir, "index.ts"));
const CLI_PATH = resolve(join(import.meta.dir, "cli.ts"));

const API_HELP = `mcai TypeScript SDK Reference
=============================
Import:
  import { part } from "${SDK_PATH}"

Define reusable units in local (0, 0, 0) coordinates:
  export const myUnit = part("my_unit", (b) => { ... })
  export default part("main_build", (b) => { ... })

Builder methods on b:
  b.set([x, y, z], block, states?, { overwrite? })
  b.carve([x, y, z])
  b.carveBox([x1, y1, z1], [x2, y2, z2])
  b.fill([x1, y1, z1], [x2, y2, z2], block, { mode?: "solid"|"hollow"|"walls"|"outline", states?, overwrite? })
  b.line([x1, y1, z1], [x2, y2, z2], block, states?)
  b.door([x, y, z], "oak_door", facing, { hinge?, open? })
  b.layer(y, legend, rows, { origin?: [ox, oz], overwrite? })     // 2D horizontal ASCII grid (rows N->S, cols W->E; "." skips, "_" carves)
  b.facade("xy"|"zy", fixed, legend, rows, { origin?: [oh, oy] }) // 2D vertical ASCII grid (top row = highest Y)
  b.socket(name, [x, y, z], facing?)                              // named connection point (auto-rotates when placed)
  b.group(id, (sub) => { ... })                                   // inline hierarchy scope for --focus inspection
  b.place(id, childPart, {
    at?: [x, y, z],
    rotate?: 0 | 90 | 180 | 270,                                  // auto-rotates all facing/axis/connections
    mirror?: "x" | "z",                                           // auto-mirrors facing/hinge/stair shapes
    align?: { to: handle, mode: "on_top_of"|"below"|"flush_north"|"flush_south"|"flush_east"|"flush_west"|"centered_on"|"inside", alignX?, alignY?, alignZ?, offset? },
    snap?: { mySocket: string, to: handle, socket: string, autoRotate?: boolean, matchFacing?: boolean, offset?: [dx, dy, dz] },
    repeat?: { count: number, step: [dx, dy, dz], rotateStep?: 0|90|180|270 },
    overwrite?: boolean,
  }) -> PlacedHandle ({ id, path, box, sockets, instances, socket(name) })
  b.markInterior([x1, y1, z1], [x2, y2, z2])                      // opt-in roof-leak check for enclosed rooms
  b.symmetry("x"|"z", center?)                                    // opt-in symmetry check

Block inputs:
  "stone_bricks"
  "repeater[facing=east,delay=3]"
  ["observer", { facing: "south" }]

Directions: north=-Z, south=+Z, east=+X, west=-X, up=+Y.
`;

function usage(): void {
  console.log(`mcai - Composable TypeScript Minecraft builder & A/B benchmark CLI

Commands:
  mcai init <dir> --mode ts|baseline                               Create an agent workspace
  mcai build <build.ts> [--export name] [--focus path] [--cutaway-y N] [--out dir]
                                                                   Compile TS build, render annotated PNG, print hierarchy, slices, lint, and export .mcfunction
  mcai build-raw <file.mcfunction> [--out dir]                     Compile raw baseline commands + plain unannotated PNG
  mcai inspect <build.ts> [--export name] [--focus path] [--y N] [--slice-x N] [--slice-z N] [--cutaway-y N] [--out dir]
                                                                   Zoom into a specific layer, cross-section, or component path
  mcai lint <build.ts|file.mcfunction> [--export name]             Run spatial & redstone linter
  mcai compare <fileA> <fileB> [--out comparison.png]              Side-by-side comparison PNG + scorecard
  mcai view <fileA> [fileB] [--export name] [--focus path] [--port 3456]
                                                                   Interactive 3D browser viewer
  mcai api                                                         Print the TypeScript SDK reference
`);
}

function getFlag(args: string[], name: string): string | undefined {
  const idx = args.indexOf(name);
  if (idx === -1 || idx + 1 >= args.length) return undefined;
  return args[idx + 1];
}

function positionalArgs(args: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i].startsWith("--")) {
      i++;
      continue;
    }
    out.push(args[i]);
  }
  return out;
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
bun run ${CLI_PATH} build build.ts
\`\`\`

Inspect a single exported unit in isolation:
\`\`\`sh
bun run ${CLI_PATH} build build.ts --export <exportName>
\`\`\`

Zoom into any nested component or room (with optional ceiling cutaway):
\`\`\`sh
bun run ${CLI_PATH} inspect build.ts --focus <path> --cutaway-y <Y>
\`\`\`

Print the SDK reference anytime:
\`\`\`sh
bun run ${CLI_PATH} api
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
bun run ${CLI_PATH} build-raw build.mcfunction
\`\`\`

Inspect \`out/plain.png\` after each render.
`,
    );
    console.log(`Initialized baseline workspace at ${absDir}`);
    console.log(`Starter file: ${join(absDir, "build.mcfunction")}`);
  }
}

async function runBuild(args: string[]): Promise<void> {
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

  const paths = loaded.grid.listPaths();
  const bounds = loaded.grid.bounds();
  writeFileSync(
    join(outDir, "manifest.json"),
    JSON.stringify(
      {
        label: loaded.label,
        exports: loaded.availableExports,
        blockCount: loaded.grid.size,
        bounds,
        paths,
        lint: loaded.lint,
      },
      null,
      2,
    ) + "\n",
  );

  console.log(`Build: ${loaded.label} (${loaded.grid.size} blocks)`);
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

  console.log("\n" + renderKeySlices(loaded.grid));
  console.log(`\nAnnotated Sheet: ${annotatedPath}`);
  console.log(`Minecraft Export: ${mcfuncPath}`);
}

function runBuildRaw(args: string[]): void {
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
  console.log(row("Floating clusters", a.lint.countsByCategory.floating, b.lint.countsByCategory.floating));
  console.log(row("Redstone support", a.lint.countsByCategory.redstone_support, b.lint.countsByCategory.redstone_support));
  console.log(row("Roof leaks", a.lint.countsByCategory.roof_leak, b.lint.countsByCategory.roof_leak));
  console.log(row("Door malformed", a.lint.countsByCategory.door_malformed, b.lint.countsByCategory.door_malformed));
  console.log(row("Door blocked", a.lint.countsByCategory.door_blocked, b.lint.countsByCategory.door_blocked));
  console.log(row("Orientation issues", a.lint.countsByCategory.orientation, b.lint.countsByCategory.orientation));
  console.log(row("Part overlaps", a.lint.countsByCategory.part_overlap, b.lint.countsByCategory.part_overlap));
  console.log(`\nComparison image: ${outPath}`);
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

const [, , cmd, ...rest] = process.argv;
switch (cmd) {
  case "init":
    runInit(rest);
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
  case "lint":
    await runLint(rest);
    break;
  case "compare":
    await runCompare(rest);
    break;
  case "view":
    runView(rest);
    break;
  case "api":
    console.log(API_HELP);
    break;
  default:
    usage();
    process.exit(cmd ? 1 : 0);
}
