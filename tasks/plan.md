# Implementation Plan: Contract Tripwire V1

Source spec: `docs/SPEC.md`. Overrides from the shared rules are in `docs/DECISIONS.md`.

## Architecture decisions

- `src/core` is pure and tested first. Extraction, AI and UI depend on it, never the reverse.
- The public app is a Next.js static export reading saved runs. Live mode is a separate Node server on 127.0.0.1:4203, outside the export.
- Scripts run TypeScript directly in Node, so relative imports carry `.ts`.
- Scoring fails closed: a saved run that cannot be graded is an error; only a missing run is `NOT SCORED`.
- The holdout stays unmerged until just before the final run. After that, searches and diffs exclude `eval/holdout`.

## Order

1 scaffold, 2 quotes, 3 amendments, 4 dates and amounts, 5 finding checks, 6 score, 7 extraction, 8 dev data, 9 runner, 10 pipeline, 11 tuning, 12 UI, 13 live, 14 e2e, 15 to 17 finish.

Tasks 8 to 11 start only after the holdout author has finished, so neither side sees the other's work.

## Risks

| Risk | Impact | Mitigation |
|---|---|---|
| PDF text extraction breaks sections or quotes | High | Round-trip tests on every dev file |
| CI (Node 24) differs from local (Node 26) | Medium | CI on every pull request |
| Holdout misses a mark | High | Publish the result and stop, as the spec says |
| Shared usage limit | Medium | At most 12 dev runs, two subagents at a time |
