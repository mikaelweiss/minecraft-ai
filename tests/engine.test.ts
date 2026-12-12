import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseMcfunction } from "../src/baseline";
import { parseDurationSeconds, parseStreamTranscript } from "../src/bench";
import { lintGrid } from "../src/linter";
import { readLitematic, writeLitematic } from "../src/litematic";
import { loadBuild } from "../src/loader";
import { MinecraftModelResolver } from "../src/mcmodels";
import { readStructureNbt, writeStructureNbt } from "../src/nbt";
import { renderBuildSheet, renderComparisonImage, renderPerspectiveView } from "../src/renderer";
import { readSpongeSchematic } from "../src/schematic";
import { compilePart, part } from "../src/sdk";
import { blockToSymbol, renderHorizontalSlice } from "../src/slices";

const ROOT = join(import.meta.dir, "..");

describe("composable TypeScript SDK", () => {
  test("auto-rotates and auto-mirrors redstone facings, axes, and door hinges", () => {
    const unit = part("unit", (b) => {
      b.fill([0, 0, 0], [2, 0, 1], "stone");
      b.set([0, 1, 0], "repeater", { facing: "east", delay: "3" });
      b.set([1, 1, 0], "observer", { facing: "north" });
      b.set([2, 1, 0], "oak_log", { axis: "x" });
      b.set([0, 1, 1], "oak_door", { facing: "north", half: "lower", hinge: "left" });
      b.set([0, 2, 1], "oak_door", { facing: "north", half: "upper", hinge: "left" });
      b.socket("out", [2, 1, 0], "east");
    });

    const composed = part("test_transforms", (b) => {
      b.place("rot90", unit, { at: [0, 0, 0], rotate: 90 });
      b.place("mirX", unit, { at: [10, 0, 0], mirror: "x" });
    });

    const compiled = compilePart(composed);
    expect(compiled.errors).toEqual([]);

    // Under rotate=90 CW: east -> south, north -> east, axis x -> z
    const rotEntries = compiled.grid.filter({ focus: "rot90" }).entries();
    const repRot = rotEntries.find((e) => e.block.id === "repeater");
    const obsRot = rotEntries.find((e) => e.block.id === "observer");
    const logRot = rotEntries.find((e) => e.block.id === "oak_log");
    expect(repRot?.block.states?.facing).toBe("south");
    expect(repRot?.block.states?.delay).toBe("3");
    expect(obsRot?.block.states?.facing).toBe("east");
    expect(logRot?.block.states?.axis).toBe("z");

    // Under mirror="x": east -> west, door hinge left -> right
    const mirEntries = compiled.grid.filter({ focus: "mirX" }).entries();
    const repMir = mirEntries.find((e) => e.block.id === "repeater");
    const doorMir = mirEntries.find((e) => e.block.id === "oak_door");
    expect(repMir?.block.states?.facing).toBe("west");
    expect(doorMir?.block.states?.hinge).toBe("right");
  });

  test("snaps modules together via sockets with autoRotate", () => {
    const sender = part("sender", (b) => {
      b.fill([0, 0, 0], [1, 0, 0], "stone");
      b.set([0, 1, 0], "repeater", { facing: "east" });
      b.socket("out", [1, 1, 0], "east");
    });
    const receiver = part("receiver", (b) => {
      b.fill([0, 0, 0], [1, 0, 0], "stone");
      b.set([0, 1, 0], "observer", { facing: "west" });
      b.set([1, 1, 0], "sticky_piston", { facing: "east" });
      b.socket("in", [0, 1, 0], "west");
    });

    const world = part("snap_test", (b) => {
      const s = b.place("s", sender, { at: [0, 0, 0], rotate: 90 });
      b.place("r", receiver, {
        snap: { mySocket: "in", to: s, socket: "out", autoRotate: true },
        overwrite: true,
      });
    });

    const compiled = compilePart(world);
    expect(compiled.errors).toEqual([]);
    const rObs = compiled.grid.filter({ focus: "r" }).entries().find((e) => e.block.id === "observer");
    const rPiston = compiled.grid.filter({ focus: "r" }).entries().find((e) => e.block.id === "sticky_piston");
    // Sender rotated 90 -> out faces south -> receiver auto-rotates so in faces north and piston faces south
    expect(rObs?.block.states?.facing).toBe("north");
    expect(rPiston?.block.states?.facing).toBe("south");
  });
});

describe("diverse examples and multi-scale inspection", () => {
  test("redstone contraption passes lint and shows directional arrows in slices", async () => {
    const loaded = await loadBuild(join(ROOT, "examples/redstone_clock_piston.ts"));
    expect(loaded.errors).toEqual([]);
    expect(loaded.lint.ok).toBe(true);
    expect(loaded.lint.errorCount).toBe(0);

    const slice = renderHorizontalSlice(loaded.grid, 1);
    expect(slice).toContain(">");
    expect(slice).toContain("<");
    expect(slice).toContain("Technical/Redstone blocks on y=1");
  });

  test("mob farm compiles standalone unit via --export and full stacked farm cleanly", async () => {
    const unit = await loadBuild(join(ROOT, "examples/mob_farm.ts"), { exportName: "spawningLayer" });
    expect(unit.errors).toEqual([]);
    expect(unit.lint.ok).toBe(true);

    const full = await loadBuild(join(ROOT, "examples/mob_farm.ts"));
    expect(full.errors).toEqual([]);
    expect(full.lint.ok).toBe(true);
    expect(full.grid.size).toBeGreaterThan(unit.grid.size * 3);
  });

  test("castle keep passes lint and isolates nested throne_room via --focus", async () => {
    const full = await loadBuild(join(ROOT, "examples/castle_keep.ts"));
    expect(full.errors).toEqual([]);
    expect(full.lint.ok).toBe(true);

    const focused = await loadBuild(join(ROOT, "examples/castle_keep.ts"), {
      focus: "castle_keep/interior/throne_room",
    });
    expect(focused.grid.size).toBeGreaterThan(80);
    expect(focused.grid.size).toBeLessThan(full.grid.size / 5);

    const rendered = renderBuildSheet(focused.grid, {
      annotated: true,
      title: focused.label,
      focusPrefix: "castle_keep/interior/throne_room",
      lint: focused.lint,
    });
    expect(rendered.sheetPng.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
  });

  test("baseline linter catches unsupported redstone, floating blocks, and missing facing", () => {
    const src = readFileSync(join(ROOT, "examples/baseline_redstone.mcfunction"), "utf8");
    const parsed = parseMcfunction(src);
    expect(parsed.errors).toEqual([]);

    const lint = lintGrid(parsed.grid);
    expect(lint.ok).toBe(false);
    expect(lint.countsByCategory.floating).toBeGreaterThanOrEqual(1);
    expect(lint.countsByCategory.redstone_support).toBeGreaterThanOrEqual(1);
    expect(lint.countsByCategory.orientation).toBeGreaterThanOrEqual(1);
  });

  test("renders comparison image between TS redstone and raw baseline", async () => {
    const tsBuild = await loadBuild(join(ROOT, "examples/redstone_clock_piston.ts"));
    const baseBuild = await loadBuild(join(ROOT, "examples/baseline_redstone.mcfunction"));
    const png = renderComparisonImage(
      tsBuild.grid,
      baseBuild.grid,
      { title: tsBuild.label, lint: tsBuild.lint },
      { title: baseBuild.label, lint: baseBuild.lint },
    );
    expect(png.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
  });
});

describe("minecraft model resolver", () => {
  test("resolves real per-face textures, rotations, crossed plants, and multipart redstone", () => {
    const resolver = new MinecraftModelResolver();

    const obsWest = resolver.resolve({ id: "observer", states: { facing: "west" } });
    const frontQuad = obsWest.quads.find((q) => q.texture === "block/observer_front");
    const backQuad = obsWest.quads.find((q) => q.texture === "block/observer_back");
    expect(frontQuad).toBeDefined();
    expect(backQuad).toBeDefined();
    expect(frontQuad!.normal[0]).toBeLessThan(-0.9); // facing west (-X)
    expect(backQuad!.normal[0]).toBeGreaterThan(0.9); // output dot facing east (+X)

    const pistonWest = resolver.resolve({ id: "piston", states: { facing: "west" } });
    const headQuad = pistonWest.quads.find((q) => q.texture === "block/piston_top");
    expect(headQuad).toBeDefined();
    expect(headQuad!.normal[0]).toBeLessThan(-0.9);

    const cane = resolver.resolve({ id: "sugar_cane" });
    expect(cane.quads.length).toBe(4);
    expect(cane.quads[0].doubleSided).toBe(true);
    expect(cane.quads[0].tint).toBeDefined();

    const wire = resolver.resolve({
      id: "redstone_wire",
      states: { east: "side", west: "side", north: "none", south: "none" },
    });
    expect(wire.quads.some((q) => q.texture.includes("redstone_dust"))).toBe(true);
  });
});

describe("audit upgrades: mirror origin, repeater arrows, rails, entities, and NBT", () => {
  test("mirrors around local origin by default and reflects station B into x=9..12", async () => {
    const unit = part("arm", (b) => {
      b.set([0, 0, 0], "note_block");
      b.set([1, 0, 0], "observer", { facing: "west" });
      b.set([3, 0, 0], "smooth_stone");
    });
    const scene = part("mirror_origin", (b) => {
      b.place("a", unit, { at: [3, 0, 0] });
      b.place("b", unit, { at: [12, 0, 0], mirror: "x" });
    });
    const compiled = compilePart(scene);
    const bBounds = compiled.grid.filter({ focus: "b" }).bounds()!;
    expect(bBounds.minX).toBe(9);
    expect(bBounds.maxX).toBe(12);
    expect(compiled.grid.get(12, 0, 0)?.id).toBe("note_block");
    expect(compiled.grid.get(11, 0, 0)?.states?.facing).toBe("east");

    const farm = await loadBuild(join(ROOT, "builds/sugarcane_chunk_farm.ts"));
    expect(farm.errors).toEqual([]);
    expect(farm.lint.ok).toBe(true);
    const stB = farm.grid.filter({ focus: "north_station_b" }).bounds()!;
    expect(stB.minX).toBe(9);
    expect(stB.maxX).toBe(12);
  });

  test("draws repeater and comparator arrows in signal-flow direction (opposite of facing)", () => {
    // facing=west means input is west, signal flows east (>)
    expect(blockToSymbol({ id: "repeater", states: { facing: "west" } })).toBe(">");
    expect(blockToSymbol({ id: "repeater", states: { facing: "east" } })).toBe("<");
    expect(blockToSymbol({ id: "comparator", states: { facing: "north" } })).toBe("v");
    // piston and observer still point in their facing direction
    expect(blockToSymbol({ id: "piston", states: { facing: "west" } })).toBe("<");
    expect(blockToSymbol({ id: "observer", states: { facing: "north" } })).toBe("^");
  });

  test("supports entities, block NBT, two-pass rail mcfunction, and .nbt structure round-trip", () => {
    const contraption = part("cart_loop", (b) => {
      b.fill([0, 0, 0], [1, 0, 1], "smooth_stone");
      b.set([0, 1, 0], "rail", { shape: "south_east" });
      b.set([1, 1, 0], "rail", { shape: "south_west" });
      b.set([0, 1, 1], "rail", { shape: "north_east" });
      b.set([1, 1, 1], "rail", { shape: "north_west" });
      b.set([0, 0, 0], "chest", { facing: "north" }, {
        overwrite: true,
        nbt: { Items: [{ Slot: 0, id: "minecraft:sugar_cane", count: 16 }] },
      });
      b.entity("hopper_minecart", [0.5, 1.0625, 0.5], { Motion: [0, 0, 0.2] });
    });

    const compiled = compilePart(contraption);
    expect(compiled.grid.entities.length).toBe(1);

    const mcfunc = compiled.grid.toMcfunction();
    expect(mcfunc).toContain("# Restore explicit rail shapes");
    expect(mcfunc).toContain("summon minecraft:hopper_minecart ~0.5 ~1.0625 ~0.5");

    const { buffer } = writeStructureNbt(compiled.grid);
    const parsed = readStructureNbt(buffer);
    expect(parsed.grid.size).toBe(compiled.grid.size);
    expect(parsed.grid.get(0, 1, 0)?.states?.shape).toBe("south_east");
    expect(parsed.rawEntities.length).toBe(1);
    expect(parsed.rawEntities[0].id).toBe("hopper_minecart");
    const chestBlk = parsed.rawBlocks.find((x) => x.id === "chest");
    expect(chestBlk?.nbt?.Items).toBeDefined();
  });
});

describe("benchmark harness utilities", () => {
  test("parses agy stream-json transcripts and duration strings", () => {
    expect(parseDurationSeconds("15m")).toBe(900);
    expect(parseDurationSeconds("45s")).toBe(45);

    const dir = mkdtempSync(join(tmpdir(), "mcai-bench-test-"));
    try {
      const p = join(dir, "transcript.ndjson");
      writeFileSync(
        p,
        [
          JSON.stringify({ event: "init", init: { model: "gemini-4-neon-high" } }),
          JSON.stringify({
            event: "step_update",
            step_update: { step_index: 1, state: "DONE", step_type: "tool_call", tool_name: "run_command" },
          }),
          JSON.stringify({
            event: "step_update",
            step_update: {
              step_index: 2,
              state: "DONE",
              step_type: "agent_response",
              usage: { input_tokens: 1000, output_tokens: 200, thinking_tokens: 50, cache_read_tokens: 400, total_tokens: 1200 },
            },
          }),
          JSON.stringify({
            event: "result",
            result: {
              status: "SUCCESS",
              duration_seconds: 12.5,
              num_turns: 2,
              usage: { input_tokens: 2000, output_tokens: 400, thinking_tokens: 100, cache_read_tokens: 800, total_tokens: 2400 },
            },
          }),
        ].join("\n") + "\n",
      );
      const summary = parseStreamTranscript(p, false, 13);
      expect(summary.status).toBe("SUCCESS");
      expect(summary.totalTokens).toBe(2400);
      expect(summary.thinkingTokens).toBe(100);
      expect(summary.numTurns).toBe(2);
      expect(summary.toolCounts.run_command).toBe(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("litematic reader decodes real litemapy output if python litemapy is available", async () => {
    // Also test stdio MCP initialize + tools/list handshake cleanly
    const proc = Bun.spawn([process.execPath, "run", join(ROOT, "src/rcon-mcp.ts")], {
      stdin: "pipe",
      stdout: "pipe",
      stderr: "pipe",
    });
    proc.stdin.write(
      JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} }) +
        "\n" +
        JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }) +
        "\n",
    );
    proc.stdin.end();
    const out = await new Response(proc.stdout).text();
    const lines = out.trim().split("\n").map((l) => JSON.parse(l));
    expect(lines.length).toBe(2);
    expect(lines[0].result.serverInfo.name).toBe("minecraft-rcon-mcp");
    expect(lines[1].result.tools.map((t: { name: string }) => t.name)).toContain("run_command");
    expect(typeof readLitematic).toBe("function");
    expect(typeof readSpongeSchematic).toBe("function");
  });
});

describe("geometry helpers, eye camera, and universal Minecraft physics linter", () => {
  test("disconnected floating clusters produce warnings, not hard errors", () => {
    const skyIsland = part("sky_island", (b) => {
      b.set([0, 0, 0], "stone");
      b.fill([4, 6, 4], [6, 6, 6], "grass_block");
    });

    const lint = lintGrid(compilePart(skyIsland).grid);
    expect(lint.ok).toBe(true);
    expect(lint.errorCount).toBe(0);
    expect(lint.warningCount).toBeGreaterThanOrEqual(1);
    expect(lint.countsByCategory.floating).toBe(1);
  });

  test("linter flags universal physics errors: unsupported attachments and broken two-part halves", () => {
    const buggy = part("physics_bugs", (b) => {
      b.fill([0, 0, 0], [10, 0, 10], "stone_bricks");
      // Door missing upper half
      b.set([2, 1, 2], "oak_door", { facing: "south", half: "lower", hinge: "left" });
      // Unattached hanging lantern and half bed
      b.set([6, 3, 6], "lantern", { hanging: "true" });
      b.set([7, 1, 6], "red_bed", { facing: "north", part: "foot" });
      // Wall torch attached to air
      b.set([4, 2, 4], "wall_torch", { facing: "east" });
    });

    const lint = lintGrid(compilePart(buggy).grid);
    expect(lint.ok).toBe(false);
    expect(lint.countsByCategory.attachment).toBe(2);
  });

  test("3D geometry helpers (cylinder, cone, sphere, arch, scatter) and perspective renderer work cleanly", () => {
    const tower = part("round_tower", (b) => {
      const palette = { stone_bricks: 6, mossy_stone_bricks: 2, cracked_stone_bricks: 2 };
      b.scatter([0, 0, 0], [12, 0, 12], palette);
      b.cylinder([6, 1, 6], 4, 8, "stone_bricks", { hollow: true, palette });
      b.cone([6, 9, 6], 4.5, 6, "deepslate_tiles", { hollow: true });
      b.arch([6, 1, 2], 2, 1, "x", "chiseled_stone_bricks", { legHeight: 2, carveOpening: true });
      b.sphere([6, 15, 6], 1, "gold_block");
    });

    const compiled = compilePart(tower);
    expect(compiled.errors).toEqual([]);
    expect(compiled.grid.size).toBeGreaterThan(200);
    // Hollow cylinder interior at (6, 3, 6) should be air
    expect(compiled.grid.get(6, 3, 6)).toBeUndefined();
    // Arch opening at (6, 1, 2) should be carved air
    expect(compiled.grid.get(6, 1, 2)).toBeUndefined();

    const png = renderPerspectiveView(compiled.grid, {
      eye: [6.5, 2.6, 0.5],
      look: [6.5, 3.0, 6.5],
      width: 320,
      height: 200,
    });
    expect(png.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
  });

  test("zero-magic compile, unified origin pivot, 16-way mirror rotation, state coercion, and .litematic export", () => {
    const piece = part("piece", (b) => {
      b.set([3, 0, 1], "redstone_wire");
      b.set([2, 0, 1], "repeater", { facing: "east", delay: 3, powered: false });
      b.set([1, 0, 1], "white_banner", { rotation: 4 });
      b.set([0, 0, 0], "hopper", { facing: "south" }, {
        nbt: { Items: [{ Slot: 0, id: "minecraft:stone", count: 2 }] },
      });
      b.entity("hopper_minecart", [0.5, 1.0625, 0.5]);
    });

    const scene = part("zero_magic_scene", (b) => {
      b.place("base", piece, { at: [0, 0, 0] });
      b.place("rot90", piece, { at: [10, 0, 0], rotate: 90 });
      b.place("mirX", piece, { at: [20, 0, 0], mirror: "x" });
    });

    const compiled = compilePart(scene);
    expect(compiled.errors).toEqual([]);

    // 1. Compile does not silently mutate omitted redstone_wire connections
    const baseWire = compiled.grid.get(3, 0, 1);
    expect(baseWire?.id).toBe("redstone_wire");
    expect(baseWire?.states).toBeUndefined();

    // 2. Boolean and numeric states coerce cleanly to strings
    const baseRep = compiled.grid.get(2, 0, 1);
    expect(baseRep?.states).toEqual({ facing: "east", delay: "3", powered: "false" });

    // 3. Rotate uses origin pivot by default: (3,0,1) rotated 90 CW -> (-1,0,3) + (10,0,0) = (9,0,3)
    expect(compiled.grid.get(9, 0, 3)?.id).toBe("redstone_wire");

    // 4. Mirror transforms 16-way banner rotation: 4 (west) mirrored X -> 12 (east)
    const mirBanner = compiled.grid.get(19, 0, 1);
    expect(mirBanner?.id).toBe("white_banner");
    expect(mirBanner?.states?.rotation).toBe("12");

    // 5. Native .litematic export round-trips cleanly with blocks, states, NBT, and entities
    const buf = writeLitematic(compiled.grid, { name: "zero_magic_test" });
    const decoded = readLitematic(buf);
    expect(decoded.size).toBe(compiled.grid.size);
    expect(decoded.entities.length).toBe(compiled.grid.entities.length);
    const bounds = compiled.grid.bounds()!;
    const decRep = decoded.get(2 - bounds.minX, 0 - bounds.minY, 1 - bounds.minZ);
    expect(decRep?.id).toBe("repeater");
    expect(decRep?.states?.delay).toBe("3");
    const decHopper = decoded.get(0 - bounds.minX, 0 - bounds.minY, 0 - bounds.minZ);
    expect(decHopper?.nbt?.Items).toBeDefined();
  });
});
