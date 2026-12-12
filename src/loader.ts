import { readFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseMcfunction } from "./baseline";
import { type LintReport, lintGrid } from "./linter";
import { readLitematic } from "./litematic";
import { readStructureNbt } from "./nbt";
import { readSpongeSchematic } from "./schematic";
import { type InteriorZone, type PartDef, type SymmetryDecl, compilePart, isPartDef } from "./sdk";
import type { VoxelGrid } from "./voxel";

export interface LoadedBuild {
  label: string;
  path: string;
  mode: "ts" | "baseline" | "litematic" | "schem" | "nbt";
  exportName?: string;
  availableExports: string[];
  grid: VoxelGrid;
  interiors: InteriorZone[];
  symmetry?: SymmetryDecl;
  lint: LintReport;
  errors: string[];
}

export interface LoadOptions {
  exportName?: string;
  focus?: string;
  maxY?: number;
  bustCache?: boolean;
}

export async function loadBuild(filePath: string, options?: LoadOptions): Promise<LoadedBuild> {
  const abs = resolve(filePath);
  const isTs = abs.endsWith(".ts") || abs.endsWith(".js") || abs.endsWith(".mts") || abs.endsWith(".mjs");

  if (isTs) {
    const url = pathToFileURL(abs).href + (options?.bustCache ? `?t=${Date.now()}` : "");
    const mod = (await import(url)) as Record<string, unknown>;
    const availableExports = Object.entries(mod)
      .filter(([, val]) => isPartDef(val))
      .map(([k]) => k);

    let chosen: PartDef | undefined;
    let exportName = options?.exportName;

    if (exportName) {
      const candidate = mod[exportName];
      if (!isPartDef(candidate)) {
        throw new Error(
          `Export "${exportName}" in ${basename(abs)} is not a part(). Available part exports: ${availableExports.join(", ") || "(none)"}`,
        );
      }
      chosen = candidate;
    } else if (isPartDef(mod.default)) {
      chosen = mod.default;
      exportName = "default";
    } else if (availableExports.length > 0) {
      exportName = availableExports[0];
      chosen = mod[exportName] as PartDef;
    }

    if (!chosen) {
      throw new Error(`No part() export found in ${abs}. Export a default part("name", (b) => { ... }).`);
    }

    const compiled = compilePart(chosen);
    const fullLint = lintGrid(compiled.grid, {
      interiors: compiled.interiors,
      symmetry: compiled.symmetry,
    });

    let grid = compiled.grid;
    if (options?.focus || options?.maxY !== undefined) {
      grid = compiled.grid.filter({ focus: options.focus, maxY: options.maxY });
    }

    const label = options?.focus
      ? `${compiled.name} [${options.focus}]`
      : exportName && exportName !== "default"
        ? `${compiled.name} (${exportName})`
        : compiled.name;

    return {
      label,
      path: abs,
      mode: "ts",
      exportName,
      availableExports,
      grid,
      interiors: compiled.interiors,
      symmetry: compiled.symmetry,
      lint: fullLint,
      errors: compiled.errors,
    };
  }

  if (abs.endsWith(".litematic")) {
    const rawGrid = readLitematic(readFileSync(abs));
    const lint = lintGrid(rawGrid);
    const grid = options?.maxY !== undefined ? rawGrid.filter({ maxY: options.maxY }) : rawGrid;
    return {
      label: basename(abs),
      path: abs,
      mode: "litematic",
      availableExports: [],
      grid,
      interiors: [],
      lint,
      errors: [],
    };
  }

  if (abs.endsWith(".schem")) {
    const rawGrid = readSpongeSchematic(readFileSync(abs));
    const lint = lintGrid(rawGrid);
    const grid = options?.maxY !== undefined ? rawGrid.filter({ maxY: options.maxY }) : rawGrid;
    return {
      label: basename(abs),
      path: abs,
      mode: "schem",
      availableExports: [],
      grid,
      interiors: [],
      lint,
      errors: [],
    };
  }

  if (abs.endsWith(".nbt")) {
    const parsedNbt = readStructureNbt(readFileSync(abs));
    const lint = lintGrid(parsedNbt.grid);
    const grid =
      options?.maxY !== undefined ? parsedNbt.grid.filter({ maxY: options.maxY }) : parsedNbt.grid;
    return {
      label: basename(abs),
      path: abs,
      mode: "nbt",
      availableExports: [],
      grid,
      interiors: [],
      lint,
      errors: [],
    };
  }

  const parsed = parseMcfunction(readFileSync(abs, "utf8"));
  const lint = lintGrid(parsed.grid);
  const grid =
    options?.maxY !== undefined ? parsed.grid.filter({ maxY: options.maxY }) : parsed.grid;

  return {
    label: basename(abs),
    path: abs,
    mode: "baseline",
    availableExports: [],
    grid,
    interiors: [],
    lint,
    errors: parsed.errors,
  };
}
