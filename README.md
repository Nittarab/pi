# benchmark harness: Vitest CI pool (forks vs vmThreads) for pi coding-agent suite

This is a benchmark-only orphan branch. It intentionally contains **no inherited
workflows** from the fork's `main` (which mirrors upstream `earendil-works/pi`), so
`.github/workflows/bench-vmthreads-coding-agent.yml` is the only workflow that can
run from this branch.

## What it measures

Baseline vs treatment for the CI `coding-agent` test lane
(`scripts/test-suite.sh coding-agent`), at the pinned upstream source
`661489daba03cc8549adb08505a5ccd49fc4af7a`, on the standard free GitHub-hosted
`ubuntu-latest` runner, Node 22, Vitest 4.1.12 (from the upstream lockfile).

- **baseline** arm: unmodified upstream source (Vitest default pool `forks`).
- **treatment** arm: applies `bench/vmthreads.patch`, which adds a single line
  `pool: "vmThreads"` to `packages/coding-agent/vitest.config.ts`. Nothing else
  changes.

Both arms run the identical command set (install system deps fd/ripgrep,
`npm ci --ignore-scripts`, `npm run build`, then
`scripts/test-suite.sh coding-agent`), matching `.github/workflows/ci.yml`.

## Measurement

`bench/measure.mjs` wraps the test command and reports:

- wall time of the test command (ms/s)
- whole-process-tree peak RSS, interval-sampled aggregate (500 ms, via `ps`)
- exit code and the Vitest summary (test files / tests / skipped / todo)

Per-runner facts (OS, CPU model, `nproc`, `availableParallelism()`, the derived
`maxWorkers`, RAM, cgroup) are printed in the first workflow step; per-job
`started_at`/`completed_at` come from the Actions API.

## Running an arm

```
gh workflow run bench-vmthreads-coding-agent.yml \
  --repo Nittarab/pi --ref bench/vmthreads-coding-agent \
  -f arm=baseline -f pair=1
```

See `RESULTS.md` (in the worker workspace) for the paired A/B measurements.
