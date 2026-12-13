// measure.mjs — wall time + whole-process-tree peak RSS (interval-sampled aggregate)
// Usage: node measure.mjs -- <command string...>   (run under a shell)
// Prints a JSON summary block on stdout after the command finishes.

import { spawn } from "node:child_process";
import { execFile } from "node:child_process";

const sep = process.argv.indexOf("--");
const command = sep === -1 ? process.argv.slice(2).join(" ") : process.argv.slice(sep + 1).join(" ");
if (!command) {
  console.error("usage: node measure.mjs -- <command>");
  process.exit(2);
}

const started = process.hrtime.bigint();
const child = spawn(command, { shell: true, stdio: ["inherit", "pipe", "pipe"] });

let log = "";
child.stdout.on("data", (d) => { log += d; process.stdout.write(d); });
child.stderr.on("data", (d) => { log += d; process.stderr.write(d); });

// ---- process-tree RSS sampling ----
function readProcTable() {
  return new Promise((resolve) => {
    execFile("ps", ["-eo", "pid=,ppid=,rss="], { maxBuffer: 32 * 1024 * 1024 }, (err, out) => {
      if (err) return resolve(new Map());
      const pid2ppid = new Map();
      const pid2rss = new Map();
      for (const line of out.split("\n")) {
        const m = line.trim().split(/\s+/);
        if (m.length < 3) continue;
        const pid = Number(m[0]), ppid = Number(m[1]), rss = Number(m[2]);
        if (!Number.isFinite(pid) || !Number.isFinite(ppid) || !Number.isFinite(rss)) continue;
        pid2ppid.set(pid, ppid);
        pid2rss.set(pid, rss);
      }
      resolve({ pid2ppid, pid2rss });
    });
  });
}

function treeRss(pid2ppid, pid2rss, root) {
  const children = new Map();
  for (const [pid, ppid] of pid2ppid) {
    if (pid === ppid) continue;
    if (!children.has(ppid)) children.set(ppid, []);
    children.get(ppid).push(pid);
  }
  let total = 0;
  const stack = [root];
  const seen = new Set();
  while (stack.length) {
    const pid = stack.pop();
    if (seen.has(pid)) continue;
    seen.add(pid);
    total += pid2rss.get(pid) ?? 0;
    for (const c of children.get(pid) ?? []) stack.push(c);
  }
  return total;
}

let peakKb = 0;
let peakAt = 0;
let samples = 0;
let lastTable = { pid2ppid: new Map(), pid2rss: new Map() };

const timer = setInterval(async () => {
  lastTable = await readProcTable();
  samples++;
  const rss = treeRss(lastTable.pid2ppid, lastTable.pid2rss, child.pid);
  if (rss > peakKb) { peakKb = rss; peakAt = samples; }
}, 500);

const intervalMs = 500;

child.on("close", async (code, signal) => {
  clearInterval(timer);
  // final sample
  const t = await readProcTable();
  const rss = treeRss(t.pid2ppid, t.pid2rss, child.pid);
  if (rss > peakKb) { peakKb = rss; }
  const ended = process.hrtime.bigint();
  const wallMs = Number(ended - started) / 1e6;

  // parse vitest summary lines
  const summary = {};
  const lines = log.split("\n");
  for (const line of lines) {
    const mTestFiles = line.match(/Test Files\s+(\d+)\s+(?:passed|failed).*?\((\d+)\)/);
    if (mTestFiles) { summary.testFiles = mTestFiles[1]; summary.testFilesTotal = mTestFiles[2]; }
    const mTests = line.match(/Tests\s+(\d+)\s+(?:passed|failed).*?\((\d+)\)/);
    if (mTests) { summary.tests = mTests[1]; summary.testsTotal = mTests[2]; }
    const mSkips = line.match(/(\d+)\s+skipped/);
    if (mSkips) summary.skipped = mSkips[1];
    const mTodo = line.match(/(\d+)\s+todo/);
    if (mTodo) summary.todo = mTodo[1];
    const mDur = line.match(/Duration\s+([\d.]+[a-zµms]+)/);
    if (mDur) summary.vitestDuration = mDur[1];
  }

  console.log("\n\n===== BENCH-MEASURE =====");
  console.log(JSON.stringify({
    exitCode: code,
    signal: signal ?? null,
    wallMs: Math.round(wallMs),
    wallSeconds: +(wallMs / 1000).toFixed(3),
    peakRssKb: peakKb,
    peakRssMb: +(peakKb / 1024).toFixed(2),
    samples,
    intervalMs,
    summary,
  }, null, 2));
  console.log("===== END BENCH-MEASURE =====");

  process.exit(code ?? (signal ? 1 : 0));
});
