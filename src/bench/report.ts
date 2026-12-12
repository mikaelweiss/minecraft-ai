import type { ArmResult, BenchOptions } from "./types";

function status(r: ArmResult, error?: string): string {
  return `${r.usage.status}${error ? ` (${error})` : ""}`;
}

function sugarcaneTable(results: ArmResult[]): string[] {
  return [
    `## Task: 16x16x16 Auto Sugar Cane Farm (Real-Growth Random Ticks)`,
    ``,
    `| Arm | Harvested | Eff % | Lost | 16x16x16 | Size | Blocks | Unique Blk | Lint Err | Time (s) | Tokens | Status |`,
    `| --- | ---: | ---: | ---: | :---: | --- | ---: | ---: | ---: | ---: | ---: | --- |`,
    ...results.map((r) => {
      const s = r.sugarcane;
      const lost = (s?.looseInside ?? 0) + (s?.looseOutside ?? 0);
      return `| ${r.arm} | ${s?.harvestedTotal ?? 0} | ${s?.efficiencyPct ?? 0}% | ${lost} | ${s?.fits16x16x16 ? "YES" : "NO"} | ${s ? s.size.join("x") : "-"} | ${s?.blockCount ?? 0} | ${s?.uniqueBlocks ?? 0} | ${s?.lintErrors ?? "-"} | ${r.usage.durationSec} | ${r.usage.totalTokens.toLocaleString()} | ${status(r, s?.error)} |`;
    }),
    ``,
  ];
}

function pistonDoorTable(results: ArmResult[]): string[] {
  return [
    `## Task: Flush 2x2 Piston Door`,
    ``,
    `| Arm | 2x2 Toggled | Round-Trip | Lever | Changed | Size | Blocks | Lint Err | Time (s) | Tokens | Status |`,
    `| --- | :---: | :---: | :---: | ---: | --- | ---: | ---: | ---: | ---: | --- |`,
    ...results.map((r) => {
      const d = r.pistonDoor;
      return `| ${r.arm} | ${d?.door2x2Toggled ? "YES" : "NO"} | ${d?.cleanRoundTrip ? "YES" : "NO"} | ${d?.leverFound ? "YES" : "NO"} | ${d?.blocksChanged ?? 0} | ${d ? d.size.join("x") : "-"} | ${d?.blockCount ?? 0} | ${d?.lintErrors ?? "-"} | ${r.usage.durationSec} | ${r.usage.totalTokens.toLocaleString()} | ${status(r, d?.error)} |`;
    }),
    ``,
  ];
}

function visualTable(title: string, results: ArmResult[], key: "castle" | "windmill"): string[] {
  return [
    `## Task: ${title}`,
    ``,
    `| Arm | Blocks | Unique Blk | Size | Lint Err | Time (s) | Turns | Tokens | Status |`,
    `| --- | ---: | ---: | --- | ---: | ---: | ---: | ---: | --- |`,
    ...results.map((r) => {
      const v = r[key];
      return `| ${r.arm} | ${v?.blockCount ?? 0} | ${v?.uniqueBlocks ?? 0} | ${v ? v.size.join("x") : "-"} | ${v?.lintErrors ?? "-"} | ${r.usage.durationSec} | ${r.usage.numTurns} | ${r.usage.totalTokens.toLocaleString()} | ${status(r, v?.error)} |`;
    }),
    ``,
  ];
}

export function formatReportMarkdown(results: ArmResult[], opts: BenchOptions): string {
  const byTask = (task: ArmResult["task"]) => results.filter((r) => r.task === task);
  const sections: Array<[ArmResult[], (rs: ArmResult[]) => string[]]> = [
    [byTask("sugarcane"), sugarcaneTable],
    [byTask("piston-door"), pistonDoorTable],
    [byTask("castle"), (rs) => visualTable("Castle", rs, "castle")],
    [byTask("windmill"), (rs) => visualTable("Modern Windmill", rs, "windmill")],
  ];

  const lines: string[] = [
    `# mcai Benchmark Report`,
    ``,
    `- Runner: \`${opts.runner}\` (\`${opts.model}\`)`,
    `- Timeout: ${opts.timeoutSec}s (${Math.round(opts.timeoutSec / 60)}m)`,
    `- Arms: ${opts.arms.join(", ")}`,
    `- Tasks: ${opts.tasks.join(", ")}`,
    ``,
  ];
  for (const [rs, table] of sections) {
    if (rs.length > 0) lines.push(...table(rs));
  }

  lines.push(`## Tool Usage Breakdown`, ``);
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
