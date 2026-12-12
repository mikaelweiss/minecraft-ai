import { VoxelGrid, isAirId, parseBlockString } from "./voxel";

export interface McfunctionParseResult {
  grid: VoxelGrid;
  commandCount: number;
  errors: string[];
}

function parseCoord(token: string): number {
  const cleaned = token.startsWith("~") ? token.slice(1) : token;
  if (cleaned === "") return 0;
  const val = Number(cleaned);
  if (!Number.isFinite(val)) {
    throw new Error(`Invalid coordinate "${token}"`);
  }
  return Math.round(val);
}

export function parseMcfunction(source: string): McfunctionParseResult {
  const grid = new VoxelGrid();
  const errors: string[] = [];
  let commandCount = 0;

  const lines = source.split(/\r?\n/);
  for (let idx = 0; idx < lines.length; idx++) {
    const raw = lines[idx].trim();
    if (!raw || raw.startsWith("#")) continue;
    const line = raw.startsWith("/") ? raw.slice(1) : raw;
    const tokens = line.split(/\s+/);
    const cmd = tokens[0]?.toLowerCase();

    try {
      if (cmd === "setblock") {
        if (tokens.length < 5) {
          errors.push(`Line ${idx + 1}: setblock expects x y z block`);
          continue;
        }
        const x = parseCoord(tokens[1]);
        const y = parseCoord(tokens[2]);
        const z = parseCoord(tokens[3]);
        const parsed = parseBlockString(tokens[4]);
        const mode = tokens[5]?.toLowerCase() ?? "replace";
        if (mode === "keep" && grid.has(x, y, z)) {
          commandCount++;
          continue;
        }
        if (isAirId(parsed.id)) {
          grid.carve(x, y, z);
        } else {
          grid.set(x, y, z, {
            id: parsed.id,
            states: Object.keys(parsed.states).length > 0 ? parsed.states : undefined,
          });
        }
        commandCount++;
      } else if (cmd === "fill") {
        if (tokens.length < 8) {
          errors.push(`Line ${idx + 1}: fill expects x1 y1 z1 x2 y2 z2 block`);
          continue;
        }
        const x1 = parseCoord(tokens[1]);
        const y1 = parseCoord(tokens[2]);
        const z1 = parseCoord(tokens[3]);
        const x2 = parseCoord(tokens[4]);
        const y2 = parseCoord(tokens[5]);
        const z2 = parseCoord(tokens[6]);
        const parsed = parseBlockString(tokens[7]);
        const mode = tokens[8]?.toLowerCase() ?? "replace";
        const filterBlock = mode === "replace" && tokens[9] ? parseBlockString(tokens[9]).id : null;

        const minX = Math.min(x1, x2);
        const maxX = Math.max(x1, x2);
        const minY = Math.min(y1, y2);
        const maxY = Math.max(y1, y2);
        const minZ = Math.min(z1, z2);
        const maxZ = Math.max(z1, z2);

        for (let y = minY; y <= maxY; y++) {
          for (let z = minZ; z <= maxZ; z++) {
            for (let x = minX; x <= maxX; x++) {
              const onShell =
                x === minX ||
                x === maxX ||
                y === minY ||
                y === maxY ||
                z === minZ ||
                z === maxZ;

              if (mode === "outline" && !onShell) continue;
              if (mode === "hollow" && !onShell) {
                grid.carve(x, y, z);
                continue;
              }
              if (mode === "keep" && grid.has(x, y, z)) continue;
              if (filterBlock) {
                const existing = grid.get(x, y, z);
                if (!existing || existing.id !== filterBlock) continue;
              }
              if (isAirId(parsed.id)) {
                grid.carve(x, y, z);
              } else {
                grid.set(x, y, z, {
                  id: parsed.id,
                  states: Object.keys(parsed.states).length > 0 ? parsed.states : undefined,
                });
              }
            }
          }
        }
        commandCount++;
      } else {
        errors.push(`Line ${idx + 1}: unsupported command "${cmd}" (expected setblock or fill)`);
      }
    } catch (err) {
      errors.push(`Line ${idx + 1}: ${(err as Error).message}`);
    }
  }

  grid.applyAutoConnections();
  return { grid, commandCount, errors };
}
