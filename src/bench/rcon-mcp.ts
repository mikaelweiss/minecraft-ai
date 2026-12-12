#!/usr/bin/env bun
// Lightweight stdio MCP server bridging standard Minecraft RCON commands (for the external rcon-mcp benchmark arm)
import { withRcon } from "../rcon";

const HOST = process.env.RCON_HOST ?? "127.0.0.1";
const PORT = Number(process.env.RCON_PORT ?? "25575");
const PASSWORD = process.env.RCON_PASSWORD ?? "mcai";

const TOOLS = [
  {
    name: "run_command",
    description: "Execute a Minecraft server command via RCON (e.g. setblock, fill, summon, tick, data get).",
    inputSchema: {
      type: "object",
      properties: { command: { type: "string", description: "Minecraft command without leading slash" } },
      required: ["command"],
    },
  },
  {
    name: "run_batch",
    description: "Execute multiple Minecraft server commands sequentially over one RCON connection.",
    inputSchema: {
      type: "object",
      properties: {
        commands: {
          type: "array",
          items: { type: "string" },
          description: "Ordered list of Minecraft commands",
        },
      },
      required: ["commands"],
    },
  },
  {
    name: "setblock",
    description: "Place a single block at world coordinates (x, y, z).",
    inputSchema: {
      type: "object",
      properties: {
        x: { type: "integer" },
        y: { type: "integer" },
        z: { type: "integer" },
        block: { type: "string", description: "Block id with optional states/NBT" },
      },
      required: ["x", "y", "z", "block"],
    },
  },
  {
    name: "fill",
    description: "Fill a 3D box from (x1,y1,z1) to (x2,y2,z2) with a block.",
    inputSchema: {
      type: "object",
      properties: {
        x1: { type: "integer" },
        y1: { type: "integer" },
        z1: { type: "integer" },
        x2: { type: "integer" },
        y2: { type: "integer" },
        z2: { type: "integer" },
        block: { type: "string" },
        mode: { type: "string", enum: ["replace", "hollow", "outline", "keep", "destroy"] },
      },
      required: ["x1", "y1", "z1", "x2", "y2", "z2", "block"],
    },
  },
];

function sendMsg(obj: unknown): void {
  process.stdout.write(JSON.stringify(obj) + "\n");
}

async function handleToolCall(name: string, args: Record<string, unknown>): Promise<string> {
  if (name === "run_command") {
    const cmd = String(args.command ?? "");
    return withRcon(HOST, PORT, PASSWORD, (r) => r.send(cmd));
  }
  if (name === "run_batch") {
    const cmds = Array.isArray(args.commands) ? args.commands.map(String) : [];
    const results = await withRcon(HOST, PORT, PASSWORD, (r) => r.sendMany(cmds), 30000);
    const nonEmpty = results.filter((s) => s.trim().length > 0);
    return `Executed ${cmds.length} command(s).${nonEmpty.length > 0 ? "\n" + nonEmpty.slice(0, 40).join("\n") : ""}`;
  }
  if (name === "setblock") {
    const cmd = `setblock ${args.x} ${args.y} ${args.z} ${args.block}`;
    return withRcon(HOST, PORT, PASSWORD, (r) => r.send(cmd));
  }
  if (name === "fill") {
    const mode = args.mode ? ` ${args.mode}` : "";
    const cmd = `fill ${args.x1} ${args.y1} ${args.z1} ${args.x2} ${args.y2} ${args.z2} ${args.block}${mode}`;
    return withRcon(HOST, PORT, PASSWORD, (r) => r.send(cmd));
  }
  throw new Error(`Unknown tool: ${name}`);
}

let inputBuf = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", async (chunk: string) => {
  inputBuf += chunk;
  const lines = inputBuf.split("\n");
  inputBuf = lines.pop() ?? "";
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    let msg: { id?: unknown; method?: string; params?: Record<string, unknown> };
    try {
      msg = JSON.parse(trimmed);
    } catch {
      continue;
    }
    const { id, method, params } = msg;
    if (method === "initialize") {
      sendMsg({
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: "2024-11-05",
          capabilities: { tools: {} },
          serverInfo: { name: "minecraft-rcon-mcp", version: "1.0.0" },
        },
      });
    } else if (method === "notifications/initialized") {
      // no response
    } else if (method === "tools/list") {
      sendMsg({ jsonrpc: "2.0", id, result: { tools: TOOLS } });
    } else if (method === "tools/call") {
      try {
        const text = await handleToolCall(
          String(params?.name ?? ""),
          (params?.arguments as Record<string, unknown> | undefined) ?? {},
        );
        sendMsg({
          jsonrpc: "2.0",
          id,
          result: { content: [{ type: "text", text: text || "OK" }] },
        });
      } catch (err) {
        sendMsg({
          jsonrpc: "2.0",
          id,
          result: {
            isError: true,
            content: [{ type: "text", text: (err as Error).message }],
          },
        });
      }
    } else if (id !== undefined) {
      sendMsg({
        jsonrpc: "2.0",
        id,
        error: { code: -32601, message: `Method not found: ${method}` },
      });
    }
  }
});
