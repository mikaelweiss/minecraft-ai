import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { compare } from "./score";
import { TASKS, type Score, type Task } from "./tasks";

interface Row extends Score { task: string; n: number; stage: "first" | "again"; minutes: number; usd: number; steps: number }

function load(label: string): Row[] {
  const file = join(import.meta.dir, "results", label + ".jsonl");
  if (!existsSync(file)) throw new Error("No results for " + label);
  return readFileSync(file, "utf8").trim().split("\n").map((l) => JSON.parse(l));
}

function measures(task: Task, r: Row): string {
  const names = task.better ? Object.keys(task.better) : Object.keys(r.metrics);
  return names.filter((n) => r.metrics[n] !== undefined).map((n) => `${n} ${r.metrics[n]}`).join(", ");
}

function share(a: number, b: number): string {
  return b ? `${a}/${b} (${Math.round((100 * a) / b)}%)` : "none";
}

function line(task: Task, r: Row, name: string, extra = ""): string {
  const notes = r.notes.length ? "\n             " + r.notes.slice(0, 4).join("; ") : "";
  return `${name}  ${r.works ? "works" : "FAILS"}  ${measures(task, r)}  [${r.minutes} min, ${r.steps} steps]${extra}${notes}`;
}

function summary(rows: Row[]) {
  let first = 0, works = 0, pushed = 0, improved = 0, fixed = 0, hurt = 0;
  for (const task of TASKS) {
    const mine = rows.filter((r) => r.task === task.id);
    if (!mine.length) continue;
    console.log(`\n${task.id}${task.heldOut ? " (held out)" : ""}`);
    for (const a of mine.filter((r) => r.stage === "first")) {
      if (!task.looks) {
        first++;
        if (a.works) works++;
      }
      console.log("  " + line(task, a, `#${a.n} first`));
      const b = mine.find((r) => r.stage === "again" && r.n === a.n);
      if (!b) continue;
      const v = compare(task, b, a);
      pushed++;
      if (v === "better") improved++;
      if (v === "better" && !a.works) fixed++;
      if (v === "worse") hurt++;
      console.log("  " + line(task, b, "   again", "  -> " + v));
    }
  }
  console.log(`\nFirst answers that work:          ${share(works, first)}`);
  console.log(`Better after "can you do better?": ${share(improved, pushed)}, ${fixed} of those went from broken to working`);
  console.log(`Worse after "can you do better?":  ${share(hurt, pushed)}`);
  console.log(`Time: ${Math.round(rows.reduce((a, r) => a + r.minutes, 0))} agent minutes. List price if it were billed: $${rows.reduce((a, r) => a + r.usd, 0).toFixed(2)}`);
}

function versus(rows: Row[], theirs: Row[], label: string, other: string) {
  for (const held of [false, true]) {
    let win = 0, lose = 0, pairs = 0, mw = 0, mt = 0, tw = 0, tt = 0;
    console.log(`\n${held ? "Held-out tasks" : "Tuning tasks"}: first answers, ${label} against ${other}`);
    for (const task of TASKS.filter((t) => !!t.heldOut === held && !t.looks)) {
      const a = rows.filter((r) => r.task === task.id && r.stage === "first");
      const b = theirs.filter((r) => r.task === task.id && r.stage === "first");
      if (!a.length || !b.length) continue;
      const verdicts = a.flatMap((x) => b.map((y) => compare(task, x, y)));
      const w = verdicts.filter((v) => v === "better").length, l = verdicts.filter((v) => v === "worse").length;
      const aw = a.filter((r) => r.works).length, bw = b.filter((r) => r.works).length;
      mw += aw; mt += a.length; tw += bw; tt += b.length; win += w; lose += l; pairs += verdicts.length;
      console.log(`  ${task.id.padEnd(13)} works ${aw}/${a.length} vs ${bw}/${b.length}   wins ${w}, losses ${l} of ${verdicts.length} pairings`);
    }
    console.log(`  total: works ${share(mw, mt)} vs ${share(tw, tt)}, wins ${share(win, pairs)}, losses ${share(lose, pairs)}`);
  }
}

const [label, other] = process.argv.slice(2);
if (!label) {
  console.error("Usage: bun evals/report.ts LABEL [OTHER]");
  process.exit(1);
}
if (other) versus(load(label), load(other), label, other);
else summary(load(label));
