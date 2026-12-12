import { join } from "node:path";
import type { ArmId, TaskId } from "./types";

const CLI_PATH = join(import.meta.dir, "..", "cli.ts");
const SDK_PATH = join(import.meta.dir, "..", "index.ts");

const TASK_GOALS: Record<TaskId, string> = {
  sugarcane:
    "Build the most efficient automatic Minecraft Java 26.4 sugar cane farm that fits inside a 16x16x16 area (x: 0..15, y: 0..15, z: 0..15).",
  "piston-door": "Build a working flush 2x2 piston door in a stone wall with a lever to open and close it (Minecraft Java 26.4).",
  windmill: "Build a modern windmill in Minecraft Java 26.4.",
  castle: "Build a castle in Minecraft Java 26.4.",
};

export interface PromptOptions {
  timeoutSec: number;
  noTimeLimit?: boolean;
  customPrompt?: string;
  mcPort: number;
  rconPort: number;
}

export function buildPrompt(task: TaskId, arm: ArmId, workDir: string, opts: PromptOptions): string {
  const timeoutMin = Math.max(1, Math.round(opts.timeoutSec / 60));
  const goal = [`GOAL: ${opts.customPrompt ?? TASK_GOALS[task]}`];
  if (!opts.noTimeLimit) {
    goal.push(`You have a hard ${timeoutMin}-minute time limit. Keep your current best build saved to the output file as you work.`);
  }
  return [...goal, "", armInstructions(arm, task, workDir, opts)].join("\n");
}

function armInstructions(arm: ArmId, task: TaskId, workDir: string, opts: PromptOptions): string {
  const outputHint =
    task === "sugarcane" ? `Coordinates: x=0..15, y=0..15, z=0..15.` : `Coordinates: start at x>=0, y>=0, z>=0.`;
  const python = join(workDir, ".venv/bin/python");

  const lines = ((): string[] => {
    switch (arm) {
      case "no-tools":
        return [
          `- Work ONLY inside ${workDir}. Do NOT use mcai or external Minecraft packages/servers.`,
          `- Save your build as Minecraft Java 26.4 commands (\`setblock\`, \`fill\`, \`summon\`) using relative coordinates (\`~x ~y ~z\`) in \`${join(workDir, "result.mcfunction")}\`.`,
        ];
      case "litemapy":
        return [
          `- Work ONLY inside ${workDir}. Do NOT use mcai or a Minecraft server.`,
          `- A Python venv with \`litemapy\` is installed at \`${python}\`.`,
          `- Save your build to \`${join(workDir, "result.litematic")}\` (and optional relative \`summon\` commands to \`${join(workDir, "entities.mcfunction")}\`).`,
        ];
      case "litemapy-full":
        return [
          `- Work ONLY inside ${workDir}.`,
          `- A Python venv with \`litemapy\` is installed at \`${python}\`.`,
          `- Build with \`litemapy\` and save to \`${join(workDir, "result.litematic")}\` (do NOT write a TypeScript SDK build).`,
          `- Inspection, rendering, linting, and live Minecraft 26.4 simulation CLI are available via \`bun run ${CLI_PATH}\` (run \`bun run ${CLI_PATH}\` and \`bun run ${CLI_PATH} sim\` for commands; they accept \`result.litematic\` directly, and sim dir/ports are preconfigured in env vars).`,
        ];
      case "mcschematic":
        return [
          `- Work ONLY inside ${workDir}. Do NOT use mcai or a Minecraft server.`,
          `- A Python venv with \`mcschematic\` is installed at \`${python}\`.`,
          `- Save your build to \`${join(workDir, "result.schem")}\` (and optional relative \`summon\` commands to \`${join(workDir, "entities.mcfunction")}\`).`,
        ];
      case "mcschematic-full":
        return [
          `- Work ONLY inside ${workDir}.`,
          `- A Python venv with \`mcschematic\` is installed at \`${python}\`.`,
          `- Build with \`mcschematic\` and save to \`${join(workDir, "result.schem")}\` (do NOT write a TypeScript SDK build).`,
          `- Inspection, rendering, linting, and live Minecraft 26.4 simulation CLI are available via \`bun run ${CLI_PATH}\` (run \`bun run ${CLI_PATH}\` and \`bun run ${CLI_PATH} sim\` for commands; they accept \`result.schem\` directly, and sim dir/ports are preconfigured in env vars).`,
        ];
      case "rcon-mcp":
        return [
          `- Work ONLY inside ${workDir}. Do NOT use mcai.`,
          `- A headless Minecraft Java 26.4 server (Fabric+Carpet) is running on localhost:${opts.mcPort} (RCON ${opts.rconPort}) via the \`minecraft-rcon\` MCP server.`,
          `- Place your build at world origin (48, -60, 16) and also save relative commands (\`~x ~y ~z\`) to \`${join(workDir, "result.mcfunction")}\`.`,
        ];
      case "mcai-blind":
        return [
          `- Work ONLY inside ${workDir}. Rendering, slicing, linting, and live simulation are disabled in this environment.`,
          `- Run \`bun run ${CLI_PATH} api\` to view the TypeScript SDK, and \`bun run ${CLI_PATH} compile build.ts\` to verify compilation.`,
          `- Write your build in \`${join(workDir, "build.ts")}\` importing from \`${SDK_PATH}\`.`,
        ];
      case "mcai-static":
        return [
          `- Work ONLY inside ${workDir}. Live simulation (\`mcai sim\`) is disabled in this environment.`,
          `- CLI available via \`bun run ${CLI_PATH}\` (run \`bun run ${CLI_PATH}\` for commands and \`bun run ${CLI_PATH} api\` for the SDK).`,
          `- Write your build in \`${join(workDir, "build.ts")}\` importing from \`${SDK_PATH}\`.`,
        ];
      case "mcai-full":
        return [
          `- Work ONLY inside ${workDir}.`,
          `- CLI available via \`bun run ${CLI_PATH}\` (run \`bun run ${CLI_PATH}\`, \`bun run ${CLI_PATH} api\`, and \`bun run ${CLI_PATH} sim\` for reference; sim server dir and ports are preconfigured in env vars).`,
          `- Write your build in \`${join(workDir, "build.ts")}\` importing from \`${SDK_PATH}\`.`,
        ];
    }
  })();

  return ["ENVIRONMENT:", ...lines, `- ${outputHint}`].join("\n");
}
