#!/usr/bin/env bun
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { parseMcfunction } from "./baseline";
import { formatLintReport, lintGrid } from "./linter";
import { renderBuildSheet, renderComparisonImage } from "./renderer";
import { type SceneDoc, compileScene } from "./scene";
import {
  renderHorizontalSlice,
  renderKeySlices,
  renderVerticalSliceX,
  renderVerticalSliceZ,
} from "./slices";
import { loadBuildTarget, startViewer } from "./viewer";

const SCHEMA_HELP = `mcai Scene JSON Schema
======================
Top-level fields:
  name: string
  palette: Record<string, string>  (semantic role -> minecraft block id, e.g. "wall": "oak_planks")
  symmetry?: { axis: "x" | "z", center?: number }
  parts: ScenePart[]

Common fields on every part:
  id: string                       (unique name used by anchors and #id image labels)
  at?: [x, y, z]                   (explicit origin when not anchored)
  anchor?: {
    ref: string,                   (id of a previously declared part)
    mode: "on_top_of" | "below" | "flush_north" | "flush_south" | "flush_east" | "flush_west" | "centered_on" | "inside",
    alignX?: "start" | "center" | "end",
    alignZ?: "start" | "center" | "end",
    alignY?: "bottom" | "center" | "top",
    offset?: [dx, dy, dz]
  }
  mirror?: "x" | "z"               (mirror part blocks across mirrorCenter or symmetry center)
  mirrorCenter?: number

Part types:
  1. box:        { type: "box", size: [w,h,d], role, hollow?, floorRole?, ceilingRole?, cornerRole? }
  2. room:       { type: "room", size: [w,h,d], wallRole, floorRole?, ceilingRole?, cornerRole?, baseRole?, beamRole? }
  3. gable_roof: { type: "gable_roof", ridgeAxis: "x"|"z", size?: [w,d], roofRole, trimRole?, ridgeRole?, gableWallRole?, gableFrameRole?, overhang?, gableOverhang? }
  4. porch:      { type: "porch", size: [w,h,d], floorRole, pillarRole?, railingRole?, roofRole?, roofTrimRole?, stepsRole?, stepsSide?, stepsWidth?, attachSide?, deckHeight? }
  5. door:       { type: "door", on: "<part_id>", side: "north"|"south"|"east"|"west", align?, offset?, floorOffset?, width?: 1|2, role, frameRole? }
  6. window:     { type: "window", on: "<part_id>", side, align?, offset?, elevation?, width?, height?, role, sillRole?, shutterRole?, headerRole? }
  7. dormer:     { type: "dormer", on: "<gable_roof_id>", side, align?, offset?, width?, height?, wallRole, roofRole, trimRole?, windowRole, sillRole? }
  8. chimney:    { type: "chimney", size?: [w,d], height?, aboveRoof?, role, capRole?, accentRole? }
  9. pillar:     { type: "pillar", height, role, baseRole?, capRole? }
 10. stairs:     { type: "stairs", facing, width, height, role, solidBaseRole?, railingRole? }
 11. wall:       { type: "wall", from: [x,y,z], to: [x,y,z], height, role, capRole?, postRole?, postEvery? }
 12. blocks:     { type: "blocks", blocks: [{ pos: [dx,dy,dz], role, states? }] }

Directions: north=-Z, south=+Z (front), east=+X (right), west=-X (left), up=+Y.
`;

function usage(): void {
  console.log(`mcai - Agent-first Minecraft building & A/B benchmark CLI

Commands:
  mcai init <dir> --mode structured|baseline   Create an agent workspace with starter file
  mcai build <scene.json> [--out dir]          Compile structured scene + annotated renders + slices + lint
  mcai build-raw <file.mcfunction> [--out dir] Compile raw baseline commands + plain unannotated render
  mcai inspect <scene.json> [--y N] [--slice-x N] [--slice-z N] [--part id]
  mcai lint <scene.json|file.mcfunction>       Run spatial linter on any build
  mcai compare <fileA> <fileB> [--out img.png] Side-by-side comparison PNG + scorecard
  mcai view <fileA> [fileB] [--port 3456]      Interactive 3D browser viewer
  mcai schema                                  Print the structured Scene JSON schema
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
  const mode = (getFlag(args, "--mode") ?? "structured") as "structured" | "baseline";
  if (!targetDir || (mode !== "structured" && mode !== "baseline")) {
    console.error("Usage: mcai init <dir> --mode structured|baseline");
    process.exit(1);
  }
  const absDir = resolve(targetDir);
  mkdirSync(absDir, { recursive: true });

  if (mode === "structured") {
    const starter: SceneDoc = {
      name: "new_build",
      palette: {
        foundation: "cobblestone",
        wall: "oak_planks",
        frame: "oak_log",
        floor: "oak_planks",
        roof: "spruce_stairs",
        roof_trim: "cobblestone_stairs",
        ridge: "cobblestone_slab",
        glass: "glass_pane",
        door: "oak_door",
      },
      parts: [
        { id: "foundation", type: "box", at: [0, 0, 0], size: [9, 1, 7], role: "foundation" },
        {
          id: "main_room",
          type: "room",
          size: [9, 4, 7],
          anchor: { ref: "foundation", mode: "on_top_of" },
          wallRole: "wall",
          cornerRole: "frame",
        },
        {
          id: "main_roof",
          type: "gable_roof",
          anchor: { ref: "main_room", mode: "on_top_of" },
          ridgeAxis: "x",
          roofRole: "roof",
          trimRole: "roof_trim",
          ridgeRole: "ridge",
          gableWallRole: "wall",
          overhang: 1,
        },
        { id: "front_door", type: "door", on: "main_room", side: "south", align: "center", role: "door" },
      ],
    };
    writeFileSync(join(absDir, "scene.json"), JSON.stringify(starter, null, 2) + "\n");
    writeFileSync(
      join(absDir, "INSTRUCTIONS.md"),
      `# Structured Mode Workspace

Edit \`scene.json\`, then compile and inspect with:

\`\`\`
bun run /Users/mikaelweiss/code/minecraft-ai/src/cli.ts build scene.json
\`\`\`

Run \`bun run /Users/mikaelweiss/code/minecraft-ai/src/cli.ts schema\` to see all part types and anchors.
Inspect \`out/annotated.png\`, the 2D floor plans, and the lint output after every edit until there are 0 errors.
`,
    );
    console.log(`Initialized structured workspace at ${absDir}`);
    console.log(`Starter file: ${join(absDir, "scene.json")}`);
  } else {
    writeFileSync(
      join(absDir, "build.mcfunction"),
      `# Raw Minecraft commands (setblock and fill)\nfill 0 0 0 8 0 6 minecraft:cobblestone\n`,
    );
    writeFileSync(
      join(absDir, "INSTRUCTIONS.md"),
      `# Baseline Mode Workspace

Edit \`build.mcfunction\` using standard Minecraft \`setblock\` and \`fill\` commands, then render with:

\`\`\`
bun run /Users/mikaelweiss/code/minecraft-ai/src/cli.ts build-raw build.mcfunction
\`\`\`

Inspect \`out/plain.png\` after each render to verify your work visually.
`,
    );
    console.log(`Initialized baseline workspace at ${absDir}`);
    console.log(`Starter file: ${join(absDir, "build.mcfunction")}`);
  }
}

function runBuildStructured(args: string[]): void {
  const pos = positionalArgs(args);
  const inputPath = pos[0];
  if (!inputPath) {
    console.error("Usage: mcai build <scene.json> [--out dir]");
    process.exit(1);
  }
  const absIn = resolve(inputPath);
  const outDir = resolve(getFlag(args, "--out") ?? join(dirname(absIn), "out"));
  mkdirSync(outDir, { recursive: true });

  const doc = JSON.parse(readFileSync(absIn, "utf8")) as SceneDoc;
  const compiled = compileScene(doc);
  const lint = lintGrid(compiled.grid, { rooms: compiled.rooms, symmetry: doc.symmetry });
  const rendered = renderBuildSheet(compiled.grid, {
    annotated: true,
    title: doc.name || basename(absIn),
    lint,
  });

  const annotatedPath = join(outDir, "annotated.png");
  writeFileSync(annotatedPath, rendered.sheetPng);
  for (const [viewName, buf] of Object.entries(rendered.views)) {
    writeFileSync(join(outDir, `${viewName}.png`), buf);
  }
  const mcfuncPath = join(outDir, "build.mcfunction");
  writeFileSync(mcfuncPath, compiled.grid.toMcfunction());

  const partBounds = [...compiled.grid.computePartBounds().entries()].map(([id, b]) => ({
    id,
    min: [b.minX, b.minY, b.minZ],
    max: [b.maxX, b.maxY, b.maxZ],
    size: [b.maxX - b.minX + 1, b.maxY - b.minY + 1, b.maxZ - b.minZ + 1],
  }));
  const bounds = compiled.grid.bounds();
  writeFileSync(
    join(outDir, "manifest.json"),
    JSON.stringify({ name: doc.name, blockCount: compiled.grid.size, bounds, parts: partBounds, lint }, null, 2) +
      "\n",
  );

  console.log(`Build: ${doc.name} (${compiled.grid.size} blocks)`);
  if (bounds) {
    console.log(
      `Bounds: (${bounds.minX}, ${bounds.minY}, ${bounds.minZ}) -> (${bounds.maxX}, ${bounds.maxY}, ${bounds.maxZ})  [${bounds.maxX - bounds.minX + 1}x${bounds.maxY - bounds.minY + 1}x${bounds.maxZ - bounds.minZ + 1}]`,
    );
  }
  if (compiled.errors.length > 0) {
    console.log("\nCompile Errors:");
    for (const err of compiled.errors) console.log(`  - ${err}`);
  }
  console.log(`\n${formatLintReport(lint)}`);

  console.log("\nParts Manifest:");
  for (const p of partBounds) {
    console.log(
      `  #${p.id.padEnd(18)} [${p.min.join(",")}] -> [${p.max.join(",")}]  (${p.size.join("x")})`,
    );
  }

  console.log("\n" + renderKeySlices(compiled.grid, compiled.rooms));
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

function runInspect(args: string[]): void {
  const pos = positionalArgs(args);
  const inputPath = pos[0];
  if (!inputPath) {
    console.error("Usage: mcai inspect <scene.json> [--y N] [--slice-x N] [--slice-z N] [--part id]");
    process.exit(1);
  }
  const target = loadBuildTarget(inputPath);
  const yFlag = getFlag(args, "--y");
  const xFlag = getFlag(args, "--slice-x");
  const zFlag = getFlag(args, "--slice-z");
  const partFlag = getFlag(args, "--part");

  if (yFlag !== undefined) {
    console.log(renderHorizontalSlice(target.grid, Number(yFlag)));
    return;
  }
  if (xFlag !== undefined) {
    console.log(renderVerticalSliceX(target.grid, Number(xFlag)));
    return;
  }
  if (zFlag !== undefined) {
    console.log(renderVerticalSliceZ(target.grid, Number(zFlag)));
    return;
  }
  if (partFlag !== undefined) {
    const clean = partFlag.replace(/^#/, "");
    const boxes = target.grid.computePartBounds();
    const box = boxes.get(clean);
    if (!box) {
      console.error(`Part "${clean}" not found. Available: ${[...boxes.keys()].join(", ")}`);
      process.exit(1);
    }
    const entries = target.grid.entries().filter((e) => e.block.partId === clean);
    console.log(`Part #${clean}: ${entries.length} block(s)`);
    console.log(
      `Bounds: (${box.minX}, ${box.minY}, ${box.minZ}) -> (${box.maxX}, ${box.maxY}, ${box.maxZ})`,
    );
    const counts = new Map<string, number>();
    for (const e of entries) {
      counts.set(e.block.id, (counts.get(e.block.id) ?? 0) + 1);
    }
    for (const [id, n] of counts) console.log(`  ${id}: ${n}`);
    return;
  }

  console.log(renderKeySlices(target.grid));
}

function runLint(args: string[]): void {
  const pos = positionalArgs(args);
  const inputPath = pos[0];
  if (!inputPath) {
    console.error("Usage: mcai lint <scene.json|file.mcfunction>");
    process.exit(1);
  }
  const target = loadBuildTarget(inputPath);
  console.log(`Target: ${target.label} (${target.mode}, ${target.grid.size} blocks)`);
  if (target.errors.length > 0) {
    console.log("Parse/Compile Errors:");
    for (const e of target.errors) console.log(`  - ${e}`);
  }
  console.log(formatLintReport(target.lint));
  process.exit(target.lint.ok ? 0 : 2);
}

function runCompare(args: string[]): void {
  const pos = positionalArgs(args);
  if (pos.length < 2) {
    console.error("Usage: mcai compare <fileA> <fileB> [--out comparison.png]");
    process.exit(1);
  }
  const a = loadBuildTarget(pos[0]);
  const b = loadBuildTarget(pos[1]);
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
    `${metric.padEnd(22)} | ${String(va).padEnd(22)} | ${String(vb)}`;

  console.log(row("Metric", `${a.label} (${a.mode})`, `${b.label} (${b.mode})`));
  console.log("-".repeat(72));
  console.log(row("Blocks", a.grid.size, b.grid.size));
  console.log(row("Lint status", a.lint.ok ? "PASS" : "FAIL", b.lint.ok ? "PASS" : "FAIL"));
  console.log(row("Total errors", a.lint.errorCount, b.lint.errorCount));
  console.log(row("Total warnings", a.lint.warningCount, b.lint.warningCount));
  console.log(row("Floating clusters", a.lint.countsByCategory.floating, b.lint.countsByCategory.floating));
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
    console.error("Usage: mcai view <fileA> [fileB] [--port 3456]");
    process.exit(1);
  }
  const port = Number(getFlag(args, "--port") ?? "3456");
  startViewer(pos.slice(0, 2), port);
}

const [, , cmd, ...rest] = process.argv;
switch (cmd) {
  case "init":
    runInit(rest);
    break;
  case "build":
    runBuildStructured(rest);
    break;
  case "build-raw":
    runBuildRaw(rest);
    break;
  case "inspect":
    runInspect(rest);
    break;
  case "lint":
    runLint(rest);
    break;
  case "compare":
    runCompare(rest);
    break;
  case "view":
    runView(rest);
    break;
  case "schema":
    console.log(SCHEMA_HELP);
    break;
  default:
    usage();
    process.exit(cmd ? 1 : 0);
}
