import { spawn } from "node:child_process";
import {
  createWriteStream,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { lintGrid } from "./linter";
import { loadBuild } from "./loader";
import { DEFAULT_ASSETS_DIR } from "./mcmodels";
import { writeStructureNbt } from "./nbt";
import { renderBuildSheet } from "./renderer";
import {
  diffGrids,
  ensureFabricCarpet,
  resolveServerJar,
  simBot,
  simItems,
  simPlace,
  simRcon,
  simScan,
  simStart,
  simStatus,
  simStop,
} from "./sim";
import { VoxelGrid, formatBlockString, formatSnbt } from "./voxel";

export type ArmId =
  | "no-tools"
  | "litemapy"
  | "litemapy-full"
  | "mcschematic"
  | "mcschematic-full"
  | "rcon-mcp"
  | "mcai-blind"
  | "mcai-static"
  | "mcai-full";
export type TaskId = "sugarcane" | "castle" | "piston-door" | "windmill";
export type RunnerId = "agy" | "claude";

export const ALL_ARMS: ArmId[] = [
  "no-tools",
  "litemapy",
  "litemapy-full",
  "mcschematic",
  "mcschematic-full",
  "rcon-mcp",
  "mcai-blind",
  "mcai-static",
  "mcai-full",
];
export const ALL_TASKS: TaskId[] = ["sugarcane", "castle", "piston-door", "windmill"];

export interface BenchOptions {
  outDir: string;
  arms: ArmId[];
  tasks: TaskId[];
  runner: RunnerId;
  model: string;
  timeoutSec: number;
  noTimeLimit?: boolean;
  customPrompt?: string;
  jar?: string;
  assetsDir?: string;
  sprintTicks?: number;
  randomTickSpeed?: number;
}

export interface UsageSummary {
  inputTokens: number;
  outputTokens: number;
  thinkingTokens: number;
  cacheReadTokens: number;
  totalTokens: number;
  costUsd: number | null;
  numTurns: number;
  durationSec: number;
  timedOut: boolean;
  status: string;
  toolCounts: Record<string, number>;
}

export interface SugarcaneScore {
  artifactFound: string | null;
  blockCount: number;
  uniqueBlocks: number;
  entityCount: number;
  size: [number, number, number];
  fits16x16x16: boolean;
  lintErrors: number;
  lintWarnings: number;
  harvestedTotal: number;
  initialStored: number;
  inContainers: number;
  inEntities: number;
  looseInside: number;
  looseOutside: number;
  efficiencyPct: number;
  renderPath: string | null;
  error?: string;
}

export interface CastleScore {
  artifactFound: string | null;
  blockCount: number;
  uniqueBlocks: number;
  entityCount: number;
  size: [number, number, number];
  lintErrors: number;
  lintWarnings: number;
  exteriorRenderPath: string | null;
  cutawayRenderPath: string | null;
  error?: string;
}

export interface PistonDoorScore {
  artifactFound: string | null;
  blockCount: number;
  size: [number, number, number];
  lintErrors: number;
  lintWarnings: number;
  leverFound: boolean;
  blocksChanged: number;
  door2x2Toggled: boolean;
  cleanRoundTrip: boolean;
  state0RenderPath: string | null;
  state1RenderPath: string | null;
  error?: string;
}

export interface ArmResult {
  task: TaskId;
  arm: ArmId;
  workDir: string;
  transcriptPath: string;
  usage: UsageSummary;
  sugarcane?: SugarcaneScore;
  castle?: CastleScore;
  pistonDoor?: PistonDoorScore;
  windmill?: CastleScore;
}

const REPO_ROOT = resolve(join(import.meta.dir, ".."));
const CLI_PATH = join(REPO_ROOT, "src", "cli.ts");
const SDK_PATH = join(REPO_ROOT, "src", "index.ts");
const RCON_MCP_PATH = join(REPO_ROOT, "src", "rcon-mcp.ts");

function parseDurationSeconds(raw: string): number {
  const m = raw.trim().match(/^(\d+(?:\.\d+)?)(s|m|h)?$/i);
  if (!m) throw new Error(`Invalid duration "${raw}" (use e.g. 15m or 900s)`);
  const val = Number(m[1]);
  const unit = (m[2] ?? "s").toLowerCase();
  if (unit === "h") return Math.round(val * 3600);
  if (unit === "m") return Math.round(val * 60);
  return Math.round(val);
}

export { parseDurationSeconds };

function buildCleanPathWithoutMcai(): string {
  const current = process.env.PATH ?? "/usr/local/bin:/usr/bin:/bin";
  // Keep standard runtimes but drop ~/.local/bin if mcai is symlinked there? Wait: agy/claude may live in /opt/homebrew/bin or ~/.local/bin.
  // Instead of dropping ~/.local/bin (which may hold claude), create a wrapper-free PATH and explicitly forbid mcai in the arm prompt + env guard.
  return current;
}

function buildTaskGoal(task: TaskId, timeoutMin: number, opts?: { noTimeLimit?: boolean; customPrompt?: string }): string {
  const timeLine = opts?.noTimeLimit
    ? null
    : `You have a hard ${timeoutMin}-minute time limit. Keep your current best build saved to the output file as you work.`;

  if (opts?.customPrompt) {
    return [
      `GOAL: ${opts.customPrompt}`,
      ...(timeLine ? [timeLine] : []),
    ].join("\n");
  }
  if (task === "sugarcane") {
    return [
      `GOAL: Build the most efficient automatic Minecraft Java 26.4 sugar cane farm that fits inside a 16x16x16 area (x: 0..15, y: 0..15, z: 0..15).`,
      ...(timeLine ? [timeLine] : []),
    ].join("\n");
  }
  if (task === "piston-door") {
    return [
      `GOAL: Build a working flush 2x2 piston door in a stone wall with a lever to open and close it (Minecraft Java 26.4).`,
      ...(timeLine ? [timeLine] : []),
    ].join("\n");
  }
  if (task === "windmill") {
    return [
      `GOAL: Build a modern windmill in Minecraft Java 26.4.`,
      ...(timeLine ? [timeLine] : []),
    ].join("\n");
  }
  return [
    `GOAL: Build a castle in Minecraft Java 26.4.`,
    ...(timeLine ? [timeLine] : []),
  ].join("\n");
}

function buildArmInstructions(
  arm: ArmId,
  task: TaskId,
  workDir: string,
  opts: { rconPort?: number; mcPort?: number; simDir?: string },
): string {
  const outputHint =
    task === "sugarcane"
      ? `Coordinates: x=0..15, y=0..15, z=0..15.`
      : `Coordinates: start at x>=0, y>=0, z>=0.`;

  switch (arm) {
    case "no-tools":
      return [
        `ENVIRONMENT:`,
        `- Work ONLY inside ${workDir}. Do NOT use mcai or external Minecraft packages/servers.`,
        `- Save your build as Minecraft Java 26.4 commands (\`setblock\`, \`fill\`, \`summon\`) using relative coordinates (\`~x ~y ~z\`) in \`${join(workDir, "result.mcfunction")}\`.`,
        `- ${outputHint}`,
      ].join("\n");

    case "litemapy":
      return [
        `ENVIRONMENT:`,
        `- Work ONLY inside ${workDir}. Do NOT use mcai or a Minecraft server.`,
        `- A Python venv with \`litemapy\` is installed at \`${join(workDir, ".venv/bin/python")}\`.`,
        `- Save your build to \`${join(workDir, "result.litematic")}\` (and optional relative \`summon\` commands to \`${join(workDir, "entities.mcfunction")}\`).`,
        `- ${outputHint}`,
      ].join("\n");

    case "litemapy-full":
      return [
        `ENVIRONMENT:`,
        `- Work ONLY inside ${workDir}.`,
        `- A Python venv with \`litemapy\` is installed at \`${join(workDir, ".venv/bin/python")}\`.`,
        `- Build with \`litemapy\` and save to \`${join(workDir, "result.litematic")}\` (do NOT write a TypeScript SDK build).`,
        `- Inspection, rendering, linting, and live Minecraft 26.4 simulation CLI are available via \`bun run ${CLI_PATH}\` (run \`bun run ${CLI_PATH}\` and \`bun run ${CLI_PATH} sim\` for commands; they accept \`result.litematic\` directly, and sim dir/ports are preconfigured in env vars).`,
        `- ${outputHint}`,
      ].join("\n");

    case "mcschematic":
      return [
        `ENVIRONMENT:`,
        `- Work ONLY inside ${workDir}. Do NOT use mcai or a Minecraft server.`,
        `- A Python venv with \`mcschematic\` is installed at \`${join(workDir, ".venv/bin/python")}\`.`,
        `- Save your build to \`${join(workDir, "result.schem")}\` (and optional relative \`summon\` commands to \`${join(workDir, "entities.mcfunction")}\`).`,
        `- ${outputHint}`,
      ].join("\n");

    case "mcschematic-full":
      return [
        `ENVIRONMENT:`,
        `- Work ONLY inside ${workDir}.`,
        `- A Python venv with \`mcschematic\` is installed at \`${join(workDir, ".venv/bin/python")}\`.`,
        `- Build with \`mcschematic\` and save to \`${join(workDir, "result.schem")}\` (do NOT write a TypeScript SDK build).`,
        `- Inspection, rendering, linting, and live Minecraft 26.4 simulation CLI are available via \`bun run ${CLI_PATH}\` (run \`bun run ${CLI_PATH}\` and \`bun run ${CLI_PATH} sim\` for commands; they accept \`result.schem\` directly, and sim dir/ports are preconfigured in env vars).`,
        `- ${outputHint}`,
      ].join("\n");

    case "rcon-mcp":
      return [
        `ENVIRONMENT:`,
        `- Work ONLY inside ${workDir}. Do NOT use mcai.`,
        `- A headless Minecraft Java 26.4 server (Fabric+Carpet) is running on localhost:${opts.mcPort} (RCON ${opts.rconPort}) via the \`minecraft-rcon\` MCP server.`,
        `- Place your build at world origin (48, -60, 16) and also save relative commands (\`~x ~y ~z\`) to \`${join(workDir, "result.mcfunction")}\`.`,
        `- ${outputHint}`,
      ].join("\n");

    case "mcai-blind":
      return [
        `ENVIRONMENT:`,
        `- Work ONLY inside ${workDir}. Rendering, slicing, linting, and live simulation are disabled in this environment.`,
        `- Run \`bun run ${CLI_PATH} api\` to view the TypeScript SDK, and \`bun run ${CLI_PATH} compile build.ts\` to verify compilation.`,
        `- Write your build in \`${join(workDir, "build.ts")}\` importing from \`${SDK_PATH}\`.`,
        `- ${outputHint}`,
      ].join("\n");

    case "mcai-static":
      return [
        `ENVIRONMENT:`,
        `- Work ONLY inside ${workDir}. Live simulation (\`mcai sim\`) is disabled in this environment.`,
        `- CLI available via \`bun run ${CLI_PATH}\` (run \`bun run ${CLI_PATH}\` for commands and \`bun run ${CLI_PATH} api\` for the SDK).`,
        `- Write your build in \`${join(workDir, "build.ts")}\` importing from \`${SDK_PATH}\`.`,
        `- ${outputHint}`,
      ].join("\n");

    case "mcai-full":
      return [
        `ENVIRONMENT:`,
        `- Work ONLY inside ${workDir}.`,
        `- CLI available via \`bun run ${CLI_PATH}\` (run \`bun run ${CLI_PATH}\`, \`bun run ${CLI_PATH} api\`, and \`bun run ${CLI_PATH} sim\` for reference; sim server dir and ports are preconfigured in env vars).`,
        `- Write your build in \`${join(workDir, "build.ts")}\` importing from \`${SDK_PATH}\`.`,
        `- ${outputHint}`,
      ].join("\n");
  }
}

export function parseStreamTranscript(ndjsonPath: string, timedOut: boolean, wallSec: number): UsageSummary {
  const toolCounts: Record<string, number> = {};
  let inputTokens = 0;
  let outputTokens = 0;
  let thinkingTokens = 0;
  let cacheReadTokens = 0;
  let totalTokens = 0;
  let costUsd: number | null = null;
  let numTurns = 0;
  let durationSec = wallSec;
  let status = timedOut ? "TIMEOUT" : "UNKNOWN";
  let sawFinalResult = false;

  if (!existsSync(ndjsonPath)) {
    return {
      inputTokens,
      outputTokens,
      thinkingTokens,
      cacheReadTokens,
      totalTokens,
      costUsd,
      numTurns,
      durationSec,
      timedOut,
      status,
      toolCounts,
    };
  }

  const lines = readFileSync(ndjsonPath, "utf8").split("\n").filter(Boolean);
  for (const line of lines) {
    let ev: Record<string, any>;
    try {
      ev = JSON.parse(line);
    } catch {
      continue;
    }

    // Antigravity (agy) stream-json format
    if (ev.event === "step_update" && ev.step_update) {
      const su = ev.step_update;
      if (su.state === "DONE") {
        if (su.step_type === "tool_call" || su.tool_name) {
          const tn = String(su.tool_name ?? su.tool_call?.name ?? su.step_type ?? "tool");
          toolCounts[tn] = (toolCounts[tn] ?? 0) + 1;
        }
        if (su.usage && !sawFinalResult) {
          inputTokens += Number(su.usage.input_tokens ?? 0);
          outputTokens += Number(su.usage.output_tokens ?? 0);
          thinkingTokens += Number(su.usage.thinking_tokens ?? 0);
          cacheReadTokens += Number(su.usage.cache_read_tokens ?? 0);
          totalTokens += Number(su.usage.total_tokens ?? 0);
          numTurns++;
        }
      }
    } else if (ev.event === "result" && ev.result) {
      sawFinalResult = true;
      const r = ev.result;
      status = timedOut ? "TIMEOUT" : String(r.status ?? "SUCCESS");
      if (r.duration_seconds !== undefined) durationSec = Number(r.duration_seconds);
      if (r.num_turns !== undefined) numTurns = Number(r.num_turns);
      if (r.usage) {
        inputTokens = Number(r.usage.input_tokens ?? inputTokens);
        outputTokens = Number(r.usage.output_tokens ?? outputTokens);
        thinkingTokens = Number(r.usage.thinking_tokens ?? thinkingTokens);
        cacheReadTokens = Number(r.usage.cache_read_tokens ?? cacheReadTokens);
        totalTokens = Number(r.usage.total_tokens ?? inputTokens + outputTokens);
      }
      if (r.total_cost_usd !== undefined) costUsd = Number(r.total_cost_usd);
    }

    // Claude Code stream-json format
    if (ev.type === "assistant" && Array.isArray(ev.message?.content)) {
      for (const p of ev.message.content) {
        if (p.type === "tool_use" && p.name) {
          toolCounts[p.name] = (toolCounts[p.name] ?? 0) + 1;
        }
      }
      if (ev.message?.usage && !sawFinalResult) {
        const u = ev.message.usage;
        inputTokens += Number(u.input_tokens ?? 0);
        outputTokens += Number(u.output_tokens ?? 0);
        cacheReadTokens += Number(u.cache_read_input_tokens ?? 0);
        totalTokens = inputTokens + outputTokens + cacheReadTokens;
        numTurns++;
      }
    } else if (ev.type === "result") {
      sawFinalResult = true;
      status = timedOut ? "TIMEOUT" : ev.is_error ? "ERROR" : "SUCCESS";
      if (ev.duration_ms !== undefined) durationSec = Number(ev.duration_ms) / 1000;
      if (ev.num_turns !== undefined) numTurns = Number(ev.num_turns);
      if (ev.total_cost_usd !== undefined) costUsd = Number(ev.total_cost_usd);
      if (ev.usage) {
        inputTokens = Number(ev.usage.input_tokens ?? inputTokens);
        outputTokens = Number(ev.usage.output_tokens ?? outputTokens);
        cacheReadTokens = Number(ev.usage.cache_read_input_tokens ?? cacheReadTokens);
        totalTokens = inputTokens + outputTokens + cacheReadTokens;
      }
    }
  }

  if (totalTokens === 0) totalTokens = inputTokens + outputTokens;

  return {
    inputTokens,
    outputTokens,
    thinkingTokens,
    cacheReadTokens,
    totalTokens,
    costUsd,
    numTurns,
    durationSec: Number(durationSec.toFixed(1)),
    timedOut,
    status,
    toolCounts,
  };
}

async function setupPythonVenv(workDir: string, pkg: string): Promise<void> {
  const venvDir = join(workDir, ".venv");
  if (existsSync(join(venvDir, "bin", "python"))) return;
  const p1 = Bun.spawn(["uv", "venv", venvDir], { stdout: "pipe", stderr: "pipe" });
  if ((await p1.exited) !== 0) {
    throw new Error(`uv venv failed: ${await new Response(p1.stderr).text()}`);
  }
  const p2 = Bun.spawn(["uv", "pip", "install", "--python", join(venvDir, "bin", "python"), pkg], {
    stdout: "pipe",
    stderr: "pipe",
  });
  if ((await p2.exited) !== 0) {
    throw new Error(`uv pip install ${pkg} failed: ${await new Response(p2.stderr).text()}`);
  }
}

function setupRconMcpWorkspace(
  workDir: string,
  rconPort: number,
  password: string,
  runner: RunnerId,
): string {
  const mcpServerEntry = {
    command: process.execPath,
    args: ["run", RCON_MCP_PATH],
    env: {
      RCON_HOST: "127.0.0.1",
      RCON_PORT: String(rconPort),
      RCON_PASSWORD: password,
    },
  };

  // For agy: workspace plugin under .agents/plugins/minecraft-rcon/
  const pluginDir = join(workDir, ".agents", "plugins", "minecraft-rcon");
  mkdirSync(pluginDir, { recursive: true });
  writeFileSync(
    join(pluginDir, "plugin.json"),
    JSON.stringify({ name: "minecraft-rcon", version: "1.0.0", description: "Minecraft RCON MCP" }, null, 2) + "\n",
  );
  const mcpCfgPath = join(pluginDir, "mcp_config.json");
  writeFileSync(mcpCfgPath, JSON.stringify({ mcpServers: { "minecraft-rcon": mcpServerEntry } }, null, 2) + "\n");

  // For claude: standard --mcp-config JSON file
  const claudeMcpPath = join(workDir, "mcp_config.json");
  if (runner === "claude") {
    writeFileSync(claudeMcpPath, JSON.stringify({ mcpServers: { "minecraft-rcon": mcpServerEntry } }, null, 2) + "\n");
  }
  return claudeMcpPath;
}

async function runSingleArm(
  task: TaskId,
  arm: ArmId,
  slotIdx: number,
  opts: BenchOptions,
  jarPath: string,
): Promise<{
  result: ArmResult;
  capturedRconGrid?: VoxelGrid;
}> {
  const workDir = resolve(join(opts.outDir, `${task}_${arm}`));
  mkdirSync(workDir, { recursive: true });

  const mcPort = 25600 + slotIdx;
  const rconPort = 25700 + slotIdx;
  const simDir = join(workDir, "_sim_server");
  const password = "mcai";

  // Pre-arm setup (outside the agent's clock)
  if (arm === "litemapy" || arm === "litemapy-full") {
    await setupPythonVenv(workDir, "litemapy");
  } else if (arm === "mcschematic" || arm === "mcschematic-full") {
    await setupPythonVenv(workDir, "mcschematic");
  }

  let claudeMcpPath = "";
  if (arm === "rcon-mcp") {
    await simStart({ dir: simDir, jar: jarPath, port: mcPort, rconPort, password, carpet: true });
    await simRcon(["forceload add 32 0 111 79", "gamerule advance_time true"], simDir);
    claudeMcpPath = setupRconMcpWorkspace(workDir, rconPort, password, opts.runner);
  }

  const timeoutMin = Math.max(1, Math.round(opts.timeoutSec / 60));
  const prompt = [
    buildTaskGoal(task, timeoutMin, { noTimeLimit: opts.noTimeLimit, customPrompt: opts.customPrompt }),
    "",
    buildArmInstructions(arm, task, workDir, { rconPort, mcPort, simDir }),
  ].join("\n");
  writeFileSync(join(workDir, "prompt.txt"), prompt + "\n");

  const transcriptPath = join(workDir, "transcript.ndjson");
  const stderrPath = join(workDir, "stderr.log");

  const env: Record<string, string> = {
    ...(process.env as Record<string, string>),
    PATH: buildCleanPathWithoutMcai(),
    MINECRAFT_ASSETS_DIR: opts.assetsDir ?? DEFAULT_ASSETS_DIR,
    MINECRAFT_SERVER_JAR: jarPath,
    MCAI_SIM_DIR: simDir,
    MCAI_SIM_PORT: String(mcPort),
    MCAI_SIM_RCON_PORT: String(rconPort),
    MCAI_SIM_PASSWORD: password,
  };
  if (arm === "mcai-static") {
    env.MCAI_DISABLE_SIM = "1";
  } else if (arm === "mcai-blind") {
    env.MCAI_BLIND = "1";
    env.MCAI_DISABLE_SIM = "1";
  }

  let cmdBin: string;
  let cmdArgs: string[];
  if (opts.runner === "agy") {
    cmdBin = process.env.AGY_BIN ?? "agy";
    cmdArgs = [
      "--print",
      prompt,
      "--model",
      opts.model,
      "--output-format",
      "stream-json",
      "--dangerously-skip-permissions",
      "--disable-slash-commands",
      "--print-timeout",
      `${opts.timeoutSec}s`,
    ];
  } else {
    cmdBin = process.env.CLAUDE_BIN ?? "claude";
    cmdArgs = [
      "-p",
      prompt,
      "--model",
      opts.model,
      "--output-format",
      "stream-json",
      "--verbose",
      "--permission-mode",
      "bypassPermissions",
    ];
    if (arm === "rcon-mcp" && claudeMcpPath) {
      cmdArgs.push("--mcp-config", claudeMcpPath);
    }
  }

  console.log(`[start] ${task}/${arm} (${opts.runner} ${opts.model}, timeout ${opts.timeoutSec}s)`);
  const startMs = Date.now();
  let timedOut = false;

  await new Promise<void>((resolveRun) => {
    const outStream = createWriteStream(transcriptPath);
    const errStream = createWriteStream(stderrPath);
    const child = spawn(cmdBin, cmdArgs, { cwd: workDir, env, stdio: ["ignore", "pipe", "pipe"] });
    child.stdout?.pipe(outStream);
    child.stderr?.pipe(errStream);

    const watchdog = setTimeout(() => {
      timedOut = true;
      try {
        child.kill("SIGTERM");
      } catch {
        // ignore
      }
      setTimeout(() => {
        try {
          child.kill("SIGKILL");
        } catch {
          // ignore
        }
      }, 5000);
    }, (opts.timeoutSec + 8) * 1000);

    child.on("close", () => {
      clearTimeout(watchdog);
      outStream.end();
      errStream.end();
      resolveRun();
    });
    child.on("error", (err) => {
      clearTimeout(watchdog);
      errStream.write(`spawn error: ${err.message}\n`);
      outStream.end();
      errStream.end();
      resolveRun();
    });
  });

  const wallSec = (Date.now() - startMs) / 1000;
  if (wallSec >= opts.timeoutSec - 1) {
    // Check if agy's own --print-timeout triggered
    const raw = existsSync(transcriptPath) ? readFileSync(transcriptPath, "utf8") : "";
    if (!raw.includes('"status":"SUCCESS"')) timedOut = true;
  }

  // Snapshot rcon-mcp's live server before shutting it down (in case it built purely in-world)
  let capturedRconGrid: VoxelGrid | undefined;
  if (arm === "rcon-mcp") {
    try {
      const scanSize: [number, number, number] = task === "sugarcane" ? [16, 16, 16] : [64, 64, 64];
      const scanned = await simScan({ at: [48, -60, 16], size: scanSize, dir: simDir });
      if (scanned.grid.size > 0) {
        capturedRconGrid = scanned.grid;
        const { buffer } = writeStructureNbt(scanned.grid);
        writeFileSync(join(workDir, "rcon_snapshot.nbt"), buffer);
      }
    } catch {
      // ignore if server wasn't responsive
    }
    await simStop(simDir).catch(() => {});
  } else if (arm === "mcai-full" || arm === "litemapy-full" || arm === "mcschematic-full") {
    await simStop(simDir).catch(() => {});
  }

  const usage = parseStreamTranscript(transcriptPath, timedOut, wallSec);
  console.log(
    `[done]  ${task}/${arm} status=${usage.status} time=${usage.durationSec}s turns=${usage.numTurns} tokens=${usage.totalTokens}`,
  );

  return {
    result: {
      task,
      arm,
      workDir,
      transcriptPath,
      usage,
    },
    capturedRconGrid,
  };
}

function findArmArtifact(workDir: string, arm: ArmId): string | null {
  const candidates =
    arm === "mcai-blind" || arm === "mcai-static" || arm === "mcai-full"
      ? ["build.ts", "out/build.nbt", "out/build.mcfunction", "result.nbt", "result.mcfunction"]
      : arm === "litemapy" || arm === "litemapy-full"
        ? ["result.litematic", "result.nbt", "result.mcfunction"]
        : arm === "mcschematic" || arm === "mcschematic-full"
          ? ["result.schem", "result.nbt", "result.mcfunction"]
          : arm === "rcon-mcp"
            ? ["result.mcfunction", "result.nbt", "rcon_snapshot.nbt"]
            : ["result.mcfunction", "result.nbt", "result.litematic", "result.schem"];

  for (const rel of candidates) {
    const p = join(workDir, rel);
    if (existsSync(p)) return p;
  }
  // Fallback: scan top-level files for any .litematic / .schem / .nbt / .mcfunction
  if (existsSync(workDir)) {
    for (const f of readdirSync(workDir)) {
      if (/\.(litematic|schem|nbt|mcfunction)$/.test(f) && !f.startsWith("entities.")) {
        return join(workDir, f);
      }
    }
  }
  return null;
}

async function scoreSugarcaneArm(
  res: ArmResult,
  scoreSimDir: string,
  opts: BenchOptions,
): Promise<SugarcaneScore> {
  const artifact = findArmArtifact(res.workDir, res.arm);
  if (!artifact) {
    return {
      artifactFound: null,
      blockCount: 0,
      uniqueBlocks: 0,
      entityCount: 0,
      size: [0, 0, 0],
      fits16x16x16: false,
      lintErrors: 0,
      lintWarnings: 0,
      harvestedTotal: 0,
      initialStored: 0,
      inContainers: 0,
      inEntities: 0,
      looseInside: 0,
      looseOutside: 0,
      efficiencyPct: 0,
      renderPath: null,
      error: "No build artifact found at cutoff",
    };
  }

  try {
    const loaded = await loadBuild(artifact);
    const uniqueBlocks = new Set(loaded.grid.entries().map((e) => e.block.id)).size;
    const b = loaded.grid.bounds() ?? { minX: 0, minY: 0, minZ: 0, maxX: 0, maxY: 0, maxZ: 0 };
    const sx = b.maxX - b.minX + 1;
    const sy = b.maxY - b.minY + 1;
    const sz = b.maxZ - b.minZ + 1;
    const fits = sx <= 16 && sy <= 16 && sz <= 16;

    // Clear scoring volume before placing so previous arms never contaminate
    await simRcon(
      [
        "forceload add 32 0 79 47",
        "gamerule random_tick_speed 3",
        "gamerule advance_time true",
        "fill 42 -60 10 69 40 37 minecraft:air",
        "fill 42 41 10 69 140 37 minecraft:air",
        "fill 42 141 10 69 240 37 minecraft:air",
        "fill 42 241 10 69 319 37 minecraft:air",
      ],
      scoreSimDir,
    );

    // Place onto clean scoring chunk (48, -60, 16)
    await simPlace(artifact, { at: [48, -60, 16], clearPad: 4, dir: scoreSimDir });

    // Optional separate entities.mcfunction (e.g. from litemapy / mcschematic arm)
    const entFile = join(res.workDir, "entities.mcfunction");
    if (existsSync(entFile)) {
      const lines = readFileSync(entFile, "utf8")
        .split("\n")
        .map((l) => l.trim())
        .filter((l) => l && !l.startsWith("#"));
      if (lines.length > 0) {
        await simRcon(
          lines.map((l) => `execute positioned 48 -60 16 run ${l}`),
          scoreSimDir,
        );
      }
    }

    // Spawn Carpet fake player in Creative mode within random-tick range (<128 blocks)
    await simBot("spawn", { name: "mcai_bot", at: [56.5, -36, 24.5], gamemode: "creative", dir: scoreSimDir });

    // Brief settle so any initial placement quirks drain before measuring sustained growth
    await simRcon(["tick step 40", "kill @e[type=item]"], scoreSimDir);
    await Bun.sleep(400);
    const beforeAudit = await simItems({
      at: [48, -60, 16],
      size: [sx, Math.min(375, sy), sz],
      pad: 4,
      dir: scoreSimDir,
    });
    const initialStored = (beforeAudit.inContainers.sugar_cane ?? 0) + (beforeAudit.inEntities.sugar_cane ?? 0);

    const rts = opts.randomTickSpeed ?? 300;
    const sprintTicks = opts.sprintTicks ?? 6000;
    await simRcon(
      [
        "forceload add 32 0 79 47",
        "kill @e[type=item]",
        `gamerule random_tick_speed ${rts}`,
        `tick sprint ${sprintTicks}`,
      ],
      scoreSimDir,
    );

    // Wait for /tick sprint to complete
    const sprintDeadline = Date.now() + 120000;
    while (Date.now() < sprintDeadline) {
      await Bun.sleep(600);
      const st = await simStatus(scoreSimDir);
      if (st.tick && !st.tick.toLowerCase().includes("sprinting")) break;
    }

    await simRcon(["tick sprint stop", "gamerule random_tick_speed 3"], scoreSimDir);
    await Bun.sleep(600);

    const audit = await simItems({
      at: [48, -60, 16],
      size: [sx, Math.min(375, sy), sz],
      pad: 4,
      dir: scoreSimDir,
    });

    const inContainers = audit.inContainers.sugar_cane ?? 0;
    const inEntities = audit.inEntities.sugar_cane ?? 0;
    const totalStored = inContainers + inEntities;
    const harvestedTotal = Math.max(0, totalStored - initialStored);
    const looseInside = audit.looseInside
      .filter((x) => x.item === "sugar_cane")
      .reduce((s, x) => s + x.count, 0);
    const looseOutside = audit.looseOutside
      .filter((x) => x.item === "sugar_cane")
      .reduce((s, x) => s + x.count, 0);
    const grandTotal = harvestedTotal + looseInside + looseOutside;
    const efficiencyPct = grandTotal > 0 ? Number(((harvestedTotal / grandTotal) * 100).toFixed(1)) : 0;

    // Render live post-sprint state
    const liveScan = await simScan({
      at: [48, -60, 16],
      size: [Math.min(32, sx), Math.min(32, sy), Math.min(32, sz)],
      dir: scoreSimDir,
    });
    const renderPath = join(res.workDir, "scored_live.png");
    const rendered = renderBuildSheet(liveScan.grid, {
      annotated: true,
      title: `SUGARCANE: ${res.arm.toUpperCase()} (+${harvestedTotal} CANE)`,
      lint: loaded.lint,
      assetsDir: opts.assetsDir,
    });
    writeFileSync(renderPath, rendered.sheetPng);

    return {
      artifactFound: artifact,
      blockCount: loaded.grid.size,
      uniqueBlocks,
      entityCount: loaded.grid.entities.length,
      size: [sx, sy, sz],
      fits16x16x16: fits,
      lintErrors: loaded.lint.errorCount,
      lintWarnings: loaded.lint.warningCount,
      harvestedTotal,
      initialStored,
      inContainers,
      inEntities,
      looseInside,
      looseOutside,
      efficiencyPct,
      renderPath,
    };
  } catch (err) {
    return {
      artifactFound: artifact,
      blockCount: 0,
      uniqueBlocks: 0,
      entityCount: 0,
      size: [0, 0, 0],
      fits16x16x16: false,
      lintErrors: 0,
      lintWarnings: 0,
      harvestedTotal: 0,
      initialStored: 0,
      inContainers: 0,
      inEntities: 0,
      looseInside: 0,
      looseOutside: 0,
      efficiencyPct: 0,
      renderPath: null,
      error: (err as Error).message,
    };
  }
}

function hasToggled2x2Doorway(a: VoxelGrid, b: VoxelGrid, sx: number, sy: number, sz: number): boolean {
  const isSolidDoorBlock = (grid: VoxelGrid, x: number, y: number, z: number): boolean => {
    const blk = grid.get(x, y, z);
    return Boolean(blk && blk.id !== "air" && blk.id !== "piston_head" && blk.id !== "moving_piston");
  };
  const isAir = (grid: VoxelGrid, x: number, y: number, z: number): boolean => !grid.get(x, y, z);

  // Check XY-plane 2x2 squares
  for (let z = 0; z < sz; z++) {
    for (let y = 0; y < sy - 1; y++) {
      for (let x = 0; x < sx - 1; x++) {
        const coords: [number, number, number][] = [
          [x, y, z],
          [x + 1, y, z],
          [x, y + 1, z],
          [x + 1, y + 1, z],
        ];
        const aSolidBAir = coords.every(([cx, cy, cz]) => isSolidDoorBlock(a, cx, cy, cz) && isAir(b, cx, cy, cz));
        const bSolidAAir = coords.every(([cx, cy, cz]) => isSolidDoorBlock(b, cx, cy, cz) && isAir(a, cx, cy, cz));
        if (aSolidBAir || bSolidAAir) return true;
      }
    }
  }
  // Check ZY-plane 2x2 squares
  for (let x = 0; x < sx; x++) {
    for (let y = 0; y < sy - 1; y++) {
      for (let z = 0; z < sz - 1; z++) {
        const coords: [number, number, number][] = [
          [x, y, z],
          [x, y, z + 1],
          [x, y + 1, z],
          [x, y + 1, z + 1],
        ];
        const aSolidBAir = coords.every(([cx, cy, cz]) => isSolidDoorBlock(a, cx, cy, cz) && isAir(b, cx, cy, cz));
        const bSolidAAir = coords.every(([cx, cy, cz]) => isSolidDoorBlock(b, cx, cy, cz) && isAir(a, cx, cy, cz));
        if (aSolidBAir || bSolidAAir) return true;
      }
    }
  }
  return false;
}

async function scorePistonDoorArm(
  res: ArmResult,
  scoreSimDir: string,
  opts: BenchOptions,
): Promise<PistonDoorScore> {
  const artifact = findArmArtifact(res.workDir, res.arm);
  if (!artifact) {
    return {
      artifactFound: null,
      blockCount: 0,
      size: [0, 0, 0],
      lintErrors: 0,
      lintWarnings: 0,
      leverFound: false,
      blocksChanged: 0,
      door2x2Toggled: false,
      cleanRoundTrip: false,
      state0RenderPath: null,
      state1RenderPath: null,
      error: "No build artifact found at cutoff",
    };
  }

  try {
    const loaded = await loadBuild(artifact);
    const uniqueBlocks = new Set(loaded.grid.entries().map((e) => e.block.id)).size;
    const b = loaded.grid.bounds() ?? { minX: 0, minY: 0, minZ: 0, maxX: 0, maxY: 0, maxZ: 0 };
    const sx = b.maxX - b.minX + 1;
    const sy = b.maxY - b.minY + 1;
    const sz = b.maxZ - b.minZ + 1;

    await simRcon(
      [
        "forceload add 32 0 95 63",
        "fill 42 -60 10 90 -10 58 minecraft:air",
      ],
      scoreSimDir,
    );
    await simPlace(artifact, { at: [48, -60, 16], clearPad: 4, dir: scoreSimDir });

    // Settle initial state
    await simRcon(["tick step 40"], scoreSimDir);
    await Bun.sleep(300);

    const scanW = Math.min(40, sx + 2);
    const scanH = Math.min(32, sy + 2);
    const scanD = Math.min(40, sz + 2);
    const s0 = (await simScan({ at: [48, -60, 16], size: [scanW, scanH, scanD], dir: scoreSimDir })).grid;

    // Locate lever in settled world
    const leverEntry = s0.entries().find((e) => e.block.id === "lever");
    let blocksChanged = 0;
    let door2x2Toggled = false;
    let cleanRoundTrip = false;
    let s1 = s0;

    if (leverEntry) {
      const wx = 48 + leverEntry.x;
      const wy = -60 + leverEntry.y;
      const wz = 16 + leverEntry.z;
      const st = leverEntry.block.states ?? {};
      const face = st.face ?? "wall";
      const facing = st.facing ?? "north";
      const dirs: Record<string, [number, number, number]> = {
        north: [0, 0, -1],
        south: [0, 0, 1],
        east: [1, 0, 0],
        west: [-1, 0, 0],
      };
      const [adx, ady, adz] =
        face === "floor"
          ? [0, -1, 0]
          : face === "ceiling"
            ? [0, 1, 0]
            : [-(dirs[facing]?.[0] ?? 0), 0, -(dirs[facing]?.[2] ?? 0)];
      const supX = wx + adx;
      const supY = wy + ady;
      const supZ = wz + adz;
      const supBlk = s0.get(leverEntry.x + adx, leverEntry.y + ady, leverEntry.z + adz);
      const supSpec = supBlk ? formatBlockString(supBlk) : "minecraft:stone";
      const tmpSolid = supBlk?.id === "cobblestone" ? "minecraft:stone" : "minecraft:cobblestone";

      const origPowered = st.powered === "true" ? "true" : "false";
      const toggledPowered = origPowered === "true" ? "false" : "true";
      const toggledSpec = formatBlockString({
        id: "lever",
        states: { ...st, powered: toggledPowered },
      });
      const origSpec = formatBlockString({
        id: "lever",
        states: { ...st, powered: origPowered },
      });

      await simRcon(
        [
          `setblock ${wx} ${wy} ${wz} ${toggledSpec} replace`,
          `setblock ${supX} ${supY} ${supZ} ${tmpSolid} replace`,
          `setblock ${supX} ${supY} ${supZ} ${supSpec} replace`,
        ],
        scoreSimDir,
      );
      await Bun.sleep(1500);
      s1 = (await simScan({ at: [48, -60, 16], size: [scanW, scanH, scanD], dir: scoreSimDir })).grid;

      blocksChanged = diffGrids(s0, s1).length;
      door2x2Toggled = hasToggled2x2Doorway(s0, s1, scanW, scanH, scanD);

      await simRcon(
        [
          `setblock ${wx} ${wy} ${wz} ${origSpec} replace`,
          `setblock ${supX} ${supY} ${supZ} ${tmpSolid} replace`,
          `setblock ${supX} ${supY} ${supZ} ${supSpec} replace`,
        ],
        scoreSimDir,
      );
      await Bun.sleep(1500);
      const s2 = (await simScan({ at: [48, -60, 16], size: [scanW, scanH, scanD], dir: scoreSimDir })).grid;
      cleanRoundTrip = diffGrids(s0, s2).length === 0;
    }

    const state0Path = join(res.workDir, "scored_state0.png");
    const state1Path = join(res.workDir, "scored_state1.png");
    writeFileSync(
      state0Path,
      renderBuildSheet(s0, {
        annotated: true,
        title: `PISTON DOOR S0: ${res.arm.toUpperCase()}`,
        lint: loaded.lint,
        assetsDir: opts.assetsDir,
      }).sheetPng,
    );
    writeFileSync(
      state1Path,
      renderBuildSheet(s1, {
        annotated: true,
        title: `PISTON DOOR S1: ${res.arm.toUpperCase()} (${door2x2Toggled ? "2X2 OK" : "NO 2X2"})`,
        lint: loaded.lint,
        assetsDir: opts.assetsDir,
      }).sheetPng,
    );

    return {
      artifactFound: artifact,
      blockCount: loaded.grid.size,
      size: [sx, sy, sz],
      lintErrors: loaded.lint.errorCount,
      lintWarnings: loaded.lint.warningCount,
      leverFound: Boolean(leverEntry),
      blocksChanged,
      door2x2Toggled,
      cleanRoundTrip,
      state0RenderPath: state0Path,
      state1RenderPath: state1Path,
    };
  } catch (err) {
    return {
      artifactFound: artifact,
      blockCount: 0,
      size: [0, 0, 0],
      lintErrors: 0,
      lintWarnings: 0,
      leverFound: false,
      blocksChanged: 0,
      door2x2Toggled: false,
      cleanRoundTrip: false,
      state0RenderPath: null,
      state1RenderPath: null,
      error: (err as Error).message,
    };
  }
}

async function scoreVisualArm(res: ArmResult, opts: BenchOptions, label: string): Promise<CastleScore> {
  const artifact = findArmArtifact(res.workDir, res.arm);
  if (!artifact) {
    return {
      artifactFound: null,
      blockCount: 0,
      uniqueBlocks: 0,
      entityCount: 0,
      size: [0, 0, 0],
      lintErrors: 0,
      lintWarnings: 0,
      exteriorRenderPath: null,
      cutawayRenderPath: null,
      error: "No build artifact found at cutoff",
    };
  }

  try {
    const loaded = await loadBuild(artifact);
    const uniqueBlocks = new Set(loaded.grid.entries().map((e) => e.block.id)).size;
    const b = loaded.grid.bounds() ?? { minX: 0, minY: 0, minZ: 0, maxX: 0, maxY: 0, maxZ: 0 };
    const sx = b.maxX - b.minX + 1;
    const sy = b.maxY - b.minY + 1;
    const sz = b.maxZ - b.minZ + 1;
    const unique = new Set(loaded.grid.entries().map((e) => e.block.id)).size;

    const extPath = join(res.workDir, "scored_exterior.png");
    const extRendered = renderBuildSheet(loaded.grid, {
      annotated: true,
      title: `${label}: ${res.arm.toUpperCase()} (${loaded.grid.size} BLK)`,
      lint: loaded.lint,
      assetsDir: opts.assetsDir,
    });
    writeFileSync(extPath, extRendered.sheetPng);

    // Interior cutaway at ~40% height so furnished ground rooms are visible
    const cutY = b.minY + Math.max(3, Math.min(sy - 2, Math.floor(sy * 0.4)));
    const cutGrid = loaded.grid.filter({ maxY: cutY });
    const cutPath = join(res.workDir, "scored_cutaway.png");
    const cutRendered = renderBuildSheet(cutGrid, {
      annotated: true,
      title: `${label} CUTAWAY (Y<=${cutY}): ${res.arm.toUpperCase()}`,
      lint: lintGrid(cutGrid),
      assetsDir: opts.assetsDir,
    });
    writeFileSync(cutPath, cutRendered.sheetPng);

    return {
      artifactFound: artifact,
      blockCount: loaded.grid.size,
      uniqueBlocks: unique,
      entityCount: loaded.grid.entities.length,
      size: [sx, sy, sz],
      lintErrors: loaded.lint.errorCount,
      lintWarnings: loaded.lint.warningCount,
      exteriorRenderPath: extPath,
      cutawayRenderPath: cutPath,
    };
  } catch (err) {
    return {
      artifactFound: artifact,
      blockCount: 0,
      uniqueBlocks: 0,
      entityCount: 0,
      size: [0, 0, 0],
      lintErrors: 0,
      lintWarnings: 0,
      exteriorRenderPath: null,
      cutawayRenderPath: null,
      error: (err as Error).message,
    };
  }
}

function formatReportMarkdown(results: ArmResult[], opts: BenchOptions): string {
  const lines: string[] = [
    `# mcai Benchmark Report`,
    ``,
    `- Runner: \`${opts.runner}\` (\`${opts.model}\`)`,
    `- Timeout: ${opts.timeoutSec}s (${Math.round(opts.timeoutSec / 60)}m)`,
    `- Arms: ${opts.arms.join(", ")}`,
    `- Tasks: ${opts.tasks.join(", ")}`,
    ``,
  ];

  const sugarResults = results.filter((r) => r.task === "sugarcane");
  if (sugarResults.length > 0) {
    lines.push(`## Task: 16x16x16 Auto Sugar Cane Farm (Real-Growth Random Ticks)`);
    lines.push(``);
    lines.push(
      `| Arm | Harvested | Eff % | Lost | 16x16x16 | Size | Blocks | Unique Blk | Lint Err | Time (s) | Tokens | Status |`,
    );
    lines.push(`| --- | ---: | ---: | ---: | :---: | --- | ---: | ---: | ---: | ---: | ---: | --- |`);
    for (const r of sugarResults) {
      const s = r.sugarcane;
      const lost = (s?.looseInside ?? 0) + (s?.looseOutside ?? 0);
      lines.push(
        `| ${r.arm} | ${s?.harvestedTotal ?? 0} | ${s?.efficiencyPct ?? 0}% | ${lost} | ${s?.fits16x16x16 ? "YES" : "NO"} | ${s ? s.size.join("x") : "-"} | ${s?.blockCount ?? 0} | ${s?.uniqueBlocks ?? 0} | ${s?.lintErrors ?? "-"} | ${r.usage.durationSec} | ${r.usage.totalTokens.toLocaleString()} | ${r.usage.status}${s?.error ? ` (${s.error})` : ""} |`,
      );
    }
    lines.push(``);
  }

  const doorResults = results.filter((r) => r.task === "piston-door");
  if (doorResults.length > 0) {
    lines.push(`## Task: Flush 2x2 Piston Door`);
    lines.push(``);
    lines.push(
      `| Arm | 2x2 Toggled | Round-Trip | Lever | Changed | Size | Blocks | Lint Err | Time (s) | Tokens | Status |`,
    );
    lines.push(`| --- | :---: | :---: | :---: | ---: | --- | ---: | ---: | ---: | ---: | --- |`);
    for (const r of doorResults) {
      const d = r.pistonDoor;
      lines.push(
        `| ${r.arm} | ${d?.door2x2Toggled ? "YES" : "NO"} | ${d?.cleanRoundTrip ? "YES" : "NO"} | ${d?.leverFound ? "YES" : "NO"} | ${d?.blocksChanged ?? 0} | ${d ? d.size.join("x") : "-"} | ${d?.blockCount ?? 0} | ${d?.lintErrors ?? "-"} | ${r.usage.durationSec} | ${r.usage.totalTokens.toLocaleString()} | ${r.usage.status}${d?.error ? ` (${d.error})` : ""} |`,
      );
    }
    lines.push(``);
  }

  const castleResults = results.filter((r) => r.task === "castle");
  if (castleResults.length > 0) {
    lines.push(`## Task: Castle`);
    lines.push(``);
    lines.push(
      `| Arm | Blocks | Unique Blk | Size | Lint Err | Time (s) | Turns | Tokens | Status |`,
    );
    lines.push(`| --- | ---: | ---: | --- | ---: | ---: | ---: | ---: | --- |`);
    for (const r of castleResults) {
      const c = r.castle;
      lines.push(
        `| ${r.arm} | ${c?.blockCount ?? 0} | ${c?.uniqueBlocks ?? 0} | ${c ? c.size.join("x") : "-"} | ${c?.lintErrors ?? "-"} | ${r.usage.durationSec} | ${r.usage.numTurns} | ${r.usage.totalTokens.toLocaleString()} | ${r.usage.status}${c?.error ? ` (${c.error})` : ""} |`,
      );
    }
    lines.push(``);
  }

  const windmillResults = results.filter((r) => r.task === "windmill");
  if (windmillResults.length > 0) {
    lines.push(`## Task: Modern Windmill`);
    lines.push(``);
    lines.push(
      `| Arm | Blocks | Unique Blk | Size | Lint Err | Time (s) | Turns | Tokens | Status |`,
    );
    lines.push(`| --- | ---: | ---: | --- | ---: | ---: | ---: | ---: | --- |`);
    for (const r of windmillResults) {
      const w = r.windmill;
      lines.push(
        `| ${r.arm} | ${w?.blockCount ?? 0} | ${w?.uniqueBlocks ?? 0} | ${w ? w.size.join("x") : "-"} | ${w?.lintErrors ?? "-"} | ${r.usage.durationSec} | ${r.usage.numTurns} | ${r.usage.totalTokens.toLocaleString()} | ${r.usage.status}${w?.error ? ` (${w.error})` : ""} |`,
      );
    }
    lines.push(``);
  }

  lines.push(`## Tool Usage Breakdown`);
  lines.push(``);
  for (const r of results) {
    const tools = Object.entries(r.usage.toolCounts)
      .sort((a, b) => b[1] - a[1])
      .map(([k, v]) => `${k}=${v}`)
      .join(", ");
    lines.push(
      `- **${r.task}/${r.arm}** (${r.usage.durationSec}s, ${r.usage.totalTokens.toLocaleString()} tok, thinking ${r.usage.thinkingTokens.toLocaleString()}): ${tools || "(no tool breakdown)"}`,
    );
  }
  lines.push(``);
  return lines.join("\n");
}

export async function runBenchmark(opts: BenchOptions): Promise<{
  results: ArmResult[];
  reportMdPath: string;
  reportJsonPath: string;
}> {
  const outDir = resolve(opts.outDir);
  mkdirSync(outDir, { recursive: true });
  const jarPath = resolveServerJar(opts.jar);
  // Pre-warm Fabric 26.4 + Carpet cache once before parallel arms launch
  await ensureFabricCarpet();

  const jobs: { task: TaskId; arm: ArmId; slotIdx: number }[] = [];
  let slot = 0;
  for (const task of opts.tasks) {
    for (const arm of opts.arms) {
      jobs.push({ task, arm, slotIdx: slot++ });
    }
  }

  console.log(
    `Launching ${jobs.length} arm(s) in parallel (${opts.runner} ${opts.model}, cutoff ${opts.timeoutSec}s)...`,
  );

  // Run ALL task x arm combinations in parallel
  const finished = await Promise.all(
    jobs.map((j) => runSingleArm(j.task, j.arm, j.slotIdx, opts, jarPath)),
  );
  const results = finished.map((f) => f.result);

  // Score live physics tasks sequentially on one fresh 26.4 Fabric+Carpet scoring server
  const sugarArms = results.filter((r) => r.task === "sugarcane");
  const doorArms = results.filter((r) => r.task === "piston-door");
  if (sugarArms.length > 0 || doorArms.length > 0) {
    const scoreSimDir = join(outDir, "_scorer_server");
    console.log(
      `\nScoring ${sugarArms.length + doorArms.length} live physics build(s) on fresh Minecraft 26.4 Fabric+Carpet server...`,
    );
    await simStart({ dir: scoreSimDir, jar: jarPath, port: 25690, rconPort: 25790, password: "mcai", carpet: true });
    try {
      for (const r of sugarArms) {
        console.log(`  Scoring sugarcane/${r.arm}...`);
        r.sugarcane = await scoreSugarcaneArm(r, scoreSimDir, opts);
        console.log(
          `    -> harvested=+${r.sugarcane.harvestedTotal}, eff=${r.sugarcane.efficiencyPct}%, 16x16x16=${r.sugarcane.fits16x16x16} (${r.sugarcane.size.join("x")})`,
        );
      }
      for (const r of doorArms) {
        console.log(`  Scoring piston-door/${r.arm}...`);
        r.pistonDoor = await scorePistonDoorArm(r, scoreSimDir, opts);
        console.log(
          `    -> 2x2Toggled=${r.pistonDoor.door2x2Toggled}, roundTrip=${r.pistonDoor.cleanRoundTrip}, changed=${r.pistonDoor.blocksChanged}, lever=${r.pistonDoor.leverFound}`,
        );
      }
    } finally {
      await simStop(scoreSimDir).catch(() => {});
    }
  }

  // Score castle arms
  const castleArms = results.filter((r) => r.task === "castle");
  for (const r of castleArms) {
    console.log(`  Scoring castle/${r.arm}...`);
    r.castle = await scoreVisualArm(r, opts, "CASTLE");
    console.log(
      `    -> blocks=${r.castle.blockCount}, unique=${r.castle.uniqueBlocks}, lintErr=${r.castle.lintErrors}`,
    );
  }

  // Score windmill arms
  const windmillArms = results.filter((r) => r.task === "windmill");
  for (const r of windmillArms) {
    console.log(`  Scoring windmill/${r.arm}...`);
    r.windmill = await scoreVisualArm(r, opts, "WINDMILL");
    console.log(
      `    -> blocks=${r.windmill.blockCount}, unique=${r.windmill.uniqueBlocks}, lintErr=${r.windmill.lintErrors}`,
    );
  }

  const reportMd = formatReportMarkdown(results, opts);
  const reportMdPath = join(outDir, "report.md");
  const reportJsonPath = join(outDir, "report.json");
  writeFileSync(reportMdPath, reportMd);
  writeFileSync(reportJsonPath, JSON.stringify({ options: opts, results }, null, 2) + "\n");

  console.log("\n" + reportMd);
  console.log(`Saved report: ${reportMdPath}`);
  void formatSnbt;
  void dirname;
  return { results, reportMdPath, reportJsonPath };
}
