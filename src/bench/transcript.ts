import { existsSync, readFileSync } from "node:fs";
import type { UsageSummary } from "./types";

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

  const lines = existsSync(ndjsonPath) ? readFileSync(ndjsonPath, "utf8").split("\n").filter(Boolean) : [];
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
