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
2026-11-29: A line-end hyphen is stored as an invisible soft hyphen and may match a hyphen or nothing, because the file does not say which one the author meant.
2026-11-29: A numeric date that could be day-first or month-first counts as unreadable. The wrong guess would prove a wrong deadline.
2026-11-29: A period is checked with its unit. Weeks count as 7 days and years as 12 months.
2026-11-29: Deleting or replacing a section covers everything numbered under it. A change to part of a clause is an `add`, so the original wording stays in force next to the amendment. A later replacement of the same section retires the earlier one. If a dropped operation names no known contract, every contract becomes UNSURE.
2026-11-29: PR 1 review, minor points: import rule widened to all JS and TS extensions, broken links as run folders fail. Not changed: eval/ stays ignored at any depth, because that was asked for.
2026-11-29: PR 3 review: a $ with other letters (NZ$, HK$) is an unknown currency, and a currency named in words beats a bare $ beside it. A number shares a later unit only as the low end of a rising range, never after "clause", "section" or "schedule"; years of 100 or more are not periods. Deadlines outside years 1000 to 2999 are not calculated.
2026-11-29: An amendment with no readable operation stays in force but makes its own findings UNSURE. Holding it out of force would hide real conflicts, and tainting every contract would turn one bad AI reply into a run of UNSURE results. Two changes to one section on the same day make both amendments and the contract UNSURE.
2026-11-29: PR 3 second review: a bare $ is USD only when nothing else beside the number names a currency (code before or after, letters on the $, or a currency named in words). An unreadable or conflicting marker leaves the amount unverified. Three-letter codes verify as themselves. A non-currency unit must be plain letters.
2026-11-29: PR 3 third review: a bare $ is USD only when nothing in the text passed in names another currency (any other ISO code in capitals, letters on a $, another currency symbol, a foreign currency word, or "dollars" qualified by anything but US or a number). An all-caps code that is also a word (ALL, TRY) vetoes too; that only costs an UNSURE. A currency named in another clause is not seen. "won" is not in the word list because it is a common English word. A bare "and" joins a range only after "between", and a bare "or" never does.
