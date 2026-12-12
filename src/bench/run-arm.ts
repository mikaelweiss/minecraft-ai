import { spawn } from "node:child_process";
import { createWriteStream, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { resolveAssetsDir } from "../mcmodels";
import { writeStructureNbt } from "../nbt";
import { simRcon, simScan, simStart, simStop } from "../sim";
import { buildPrompt } from "./prompt";
import { parseStreamTranscript } from "./transcript";
import type { ArmId, ArmResult, BenchOptions, RunnerId, TaskId } from "./types";

const RCON_MCP_PATH = join(import.meta.dir, "rcon-mcp.ts");
const SIM_PASSWORD = "mcai";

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

function setupRconMcpWorkspace(workDir: string, rconPort: number, runner: RunnerId): string {
  const config =
    JSON.stringify(
      {
        mcpServers: {
          "minecraft-rcon": {
            command: process.execPath,
            args: ["run", RCON_MCP_PATH],
            env: { RCON_HOST: "127.0.0.1", RCON_PORT: String(rconPort), RCON_PASSWORD: SIM_PASSWORD },
          },
        },
      },
      null,
      2,
    ) + "\n";

  // agy discovers MCP servers as workspace plugins
  const pluginDir = join(workDir, ".agents", "plugins", "minecraft-rcon");
  mkdirSync(pluginDir, { recursive: true });
  writeFileSync(
    join(pluginDir, "plugin.json"),
    JSON.stringify({ name: "minecraft-rcon", version: "1.0.0", description: "Minecraft RCON MCP" }, null, 2) + "\n",
  );
  writeFileSync(join(pluginDir, "mcp_config.json"), config);

  // claude takes an explicit --mcp-config file
  const claudeMcpPath = join(workDir, "mcp_config.json");
  if (runner === "claude") writeFileSync(claudeMcpPath, config);
  return claudeMcpPath;
}

function runnerCommand(opts: BenchOptions, prompt: string, mcpConfigPath?: string): [string, string[]] {
  if (opts.runner === "agy") {
    return [
      process.env.AGY_BIN ?? "agy",
      [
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
      ],
    ];
  }
  const args = [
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
  if (mcpConfigPath) args.push("--mcp-config", mcpConfigPath);
  return [process.env.CLAUDE_BIN ?? "claude", args];
}

function spawnWithTimeout(
  bin: string,
  args: string[],
  options: { cwd: string; env: Record<string, string>; stdoutPath: string; stderrPath: string; timeoutSec: number },
): Promise<boolean> {
  return new Promise((resolveRun) => {
    let timedOut = false;
    const outStream = createWriteStream(options.stdoutPath);
    const errStream = createWriteStream(options.stderrPath);
    const child = spawn(bin, args, { cwd: options.cwd, env: options.env, stdio: ["ignore", "pipe", "pipe"] });
    child.stdout?.pipe(outStream);
    child.stderr?.pipe(errStream);

    // The grace period lets agy's own --print-timeout finish cleanly first
    const watchdog = setTimeout(() => {
      timedOut = true;
      child.kill("SIGTERM");
      setTimeout(() => child.kill("SIGKILL"), 5000);
    }, (options.timeoutSec + 8) * 1000);

    const finish = () => {
      clearTimeout(watchdog);
      outStream.end();
      errStream.end();
      resolveRun(timedOut);
    };
    child.on("close", finish);
    child.on("error", (err) => {
      errStream.write(`spawn error: ${err.message}\n`);
      finish();
    });
  });
}

export async function runSingleArm(
  task: TaskId,
  arm: ArmId,
  slotIdx: number,
  opts: BenchOptions,
  jarPath: string,
): Promise<ArmResult> {
  const workDir = resolve(join(opts.outDir, `${task}_${arm}`));
  mkdirSync(workDir, { recursive: true });

  const mcPort = 25600 + slotIdx;
  const rconPort = 25700 + slotIdx;
  const simDir = join(workDir, "_sim_server");

  // Setup runs before the agent's clock starts
  if (arm === "litemapy" || arm === "litemapy-full") {
    await setupPythonVenv(workDir, "litemapy");
  } else if (arm === "mcschematic" || arm === "mcschematic-full") {
    await setupPythonVenv(workDir, "mcschematic");
  }

  let mcpConfigPath: string | undefined;
  if (arm === "rcon-mcp") {
    await simStart({ dir: simDir, jar: jarPath, port: mcPort, rconPort, password: SIM_PASSWORD, carpet: true });
    await simRcon(["forceload add 32 0 111 79", "gamerule advance_time true"], simDir);
    const path = setupRconMcpWorkspace(workDir, rconPort, opts.runner);
    if (opts.runner === "claude") mcpConfigPath = path;
  }

  const prompt = buildPrompt(task, arm, workDir, {
    timeoutSec: opts.timeoutSec,
    noTimeLimit: opts.noTimeLimit,
    customPrompt: opts.customPrompt,
    mcPort,
    rconPort,
  });
  writeFileSync(join(workDir, "prompt.txt"), prompt + "\n");

  const transcriptPath = join(workDir, "transcript.ndjson");
  const env: Record<string, string> = {
    ...(process.env as Record<string, string>),
    MINECRAFT_ASSETS_DIR: resolveAssetsDir(opts.assetsDir),
    MINECRAFT_SERVER_JAR: jarPath,
    MCAI_SIM_DIR: simDir,
    MCAI_SIM_PORT: String(mcPort),
    MCAI_SIM_RCON_PORT: String(rconPort),
    MCAI_SIM_PASSWORD: SIM_PASSWORD,
  };
  if (arm === "mcai-static") {
    env.MCAI_DISABLE_SIM = "1";
  } else if (arm === "mcai-blind") {
    env.MCAI_BLIND = "1";
    env.MCAI_DISABLE_SIM = "1";
  }

  const [bin, args] = runnerCommand(opts, prompt, mcpConfigPath);
  console.log(`[start] ${task}/${arm} (${opts.runner} ${opts.model}, timeout ${opts.timeoutSec}s)`);
  const startMs = Date.now();
  let timedOut = await spawnWithTimeout(bin, args, {
    cwd: workDir,
    env,
    stdoutPath: transcriptPath,
    stderrPath: join(workDir, "stderr.log"),
    timeoutSec: opts.timeoutSec,
  });

  const wallSec = (Date.now() - startMs) / 1000;
  if (wallSec >= opts.timeoutSec - 1) {
    // agy's --print-timeout exits normally, so a missing SUCCESS status is the only sign it hit the limit
    const raw = existsSync(transcriptPath) ? readFileSync(transcriptPath, "utf8") : "";
    if (!raw.includes('"status":"SUCCESS"')) timedOut = true;
  }

  if (arm === "rcon-mcp") {
    // The agent may have built only in-world, so snapshot the server before stopping it
    try {
      const scanSize: [number, number, number] = task === "sugarcane" ? [16, 16, 16] : [64, 64, 64];
      const scanned = await simScan({ at: [48, -60, 16], size: scanSize, dir: simDir });
      if (scanned.grid.size > 0) {
        writeFileSync(join(workDir, "rcon_snapshot.nbt"), writeStructureNbt(scanned.grid).buffer);
      }
    } catch {
      // The server may already be unresponsive
    }
  }
  if (arm === "rcon-mcp" || arm === "mcai-full" || arm === "litemapy-full" || arm === "mcschematic-full") {
    await simStop(simDir).catch(() => {});
  }

  const usage = parseStreamTranscript(transcriptPath, timedOut, wallSec);
  console.log(
    `[done]  ${task}/${arm} status=${usage.status} time=${usage.durationSec}s turns=${usage.numTurns} tokens=${usage.totalTokens}`,
  );
  return { task, arm, workDir, transcriptPath, usage };
}
