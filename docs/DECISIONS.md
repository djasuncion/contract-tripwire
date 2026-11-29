# Decisions

One line each, newest last: `YYYY-MM-DD: decision. Why.`
2026-11-29: Next.js on Vercel Hobby (owner). GitHub Pages was offered because its terms are clearer; the public build stays static so it can move.
2026-11-29: Balanced holdout pass marks, holdout made by a separate session, Legal desk style (owner).
2026-11-29: Proposed in the spec: a cap on unneeded UNSURE results, so calling everything unsure cannot pass.
2026-11-29: V1 spec approved (owner).
2026-11-29: Shared rules now override the spec: a subagent writes the holdout, a second fresh subagent replaces the spot-check, this session merges its own holdout pull request, and the Vercel import does not block the build. A person should still check the answer key; see REPORT.md.
2026-11-29: The holdout author was already running when the worktree rule was added, so it is used as is. No builder code or data existed when it started.
2026-11-29: TypeScript 6.0.3, not 7, because typescript-eslint supports versions below 6.1. ESLint 9 for plugin compatibility.
2026-11-29: Live mode is a separate Node server on 127.0.0.1:4203 instead of a Next route. Static export cannot serve a POST route.
2026-11-29: Holdout leak. The subagent that answered the holdout decisions reported its answers to the supervising session, which had written the scaffold (finished before the leak, no product logic). From here that session writes no code, prompts, data or scoring and gives no tuning direction. A fresh builder that has not seen them does all remaining work. To be disclosed in REPORT.md.
2026-11-29: Run folders are listed by scripts/run-dirs.ts, outside the pure core. Every entry except .gitkeep counts as a run, and a path that is not a directory fails the score.
2026-11-29: verify ends with a check that out/ has no path or text naming the holdout. It does not compare contents, because only the score command may read the holdout.
2026-11-29: Blindness disclosure: while orienting, the builder listed the top level of eval/ in its own worktree (only an empty holdout folder with .gitkeep) and read no holdout file. It did not open the task-outputs folder.
