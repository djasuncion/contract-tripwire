# Spec: Contract Tripwire — V1

Status: Draft

Do not build until the owner changes the line above to `Status: Approved`.

Date: 2026-11-29. Source: `docs/BRIEF.md`. Choices marked **(owner)** were made by the owner. Everything else is a proposed default that approval accepts. Demand and competitors have not been researched.

## Objective

An owner or operations lead at a small agency types a decision ("Hire Northpine Studio to build the Harrow site"). The app shows which contracts it may break, opens the exact clause, and calculates any deadline. The person decides what each flag means.

The portfolio goal is a working demo, a case study with honest scores, and a 60-second video script. The thing to prove is that AI finds the clause and plain code refuses anything it cannot verify.

### User flow

1. Pick a preset decision, or type one in local live mode. Each decision has an as-of date (a typed decision defaults to today and can be changed).
2. See affected documents, each labeled `TRIPPED` (possible conflict) or `UNSURE`. Other documents read "No flag", with "No flag does not mean safe".
3. Open a finding: the decision, or a second clause that it clashes with, sits beside the clause. The quote is highlighted in the document's extracted text, with section, page (PDF only) and a link to the original file.
4. Mark it: conflict, not a conflict, or ask a lawyer. Marks stay in this browser, can be undone, and never change the AI result or score.

### Modes

| | Public demo | Local live |
|---|---|---|
| Runs on | Vercel Hobby, static files only | `127.0.0.1:4103` |
| AI | None. Saved runs of the 8 dev decisions, labeled "Replay", with run date and model | Local Claude Code, existing plan, no API key |
| Typed decision | Field is disabled and says live checks run only locally. Never matched to a preset or faked | Any text, 10 to 500 characters |

Every page shows "Demo data. Invented companies." and "Not legal advice."

## Tech Stack

| Part | Choice |
|---|---|
| App | Next.js App Router, React, TypeScript strict **(owner: Next.js)**, static export for the public build |
| UI | Tailwind, shadcn/ui, themed to the Legal desk style |
| Extraction | `pdfjs-dist` (PDF), `mammoth` (DOCX) |
| Dev documents | Generated as real PDF and DOCX with `pdf-lib` and `docx` |
| Validation | `zod` |
| Tests | Vitest, Playwright and axe (browser tests run locally, not in CI) |
| AI | `claude -p`, model `claude-sonnet-5-5` |
| Host | Vercel Hobby **(owner)** |
| Runtime | Node 24 in CI; must also run on the local Node 26 |

Use current stable releases when scaffolding, check their docs through Context7, and commit the lockfile. No database, accounts, analytics or file upload.

**Hosting terms (checked 2026-11-29).** Section 4 of Vercel's Terms limits Hobby to "personal or non-commercial use" and allows removal without notice. Whether a portfolio meant to win clients counts is unclear; the example lists on the fair-use page could not be read. GitHub Pages was offered as an alternative. The owner chose Vercel. The public build stays static so it can move to another host if needed.

## Commands

| Command | Does |
|---|---|
| `npm run dev` | App in replay mode on 127.0.0.1:4103 |
| `npm run dev:live` | Same, with local AI enabled |
| `npm run data:dev` | Regenerates the dev documents |
| `npm run ai -- --set dev` | Runs AI on dev data and saves the run |
| `npm run ai -- --set holdout` | The one final holdout run; refuses if a complete one exists, resumes an interrupted one |
| `npm run verify` | Lint, typecheck, unit tests, build |
| `npm run score` | Grades saved runs with plain code. No AI and no network |
| `npm run test:e2e` | Playwright against the built replay app |

## Project Structure

```
src/app/            pages; the live-only API route
src/components/     UI
src/core/           pure code: normalize, locate quote, amendments, dates, amounts, score
src/extract/        PDF and DOCX reading
src/ai/             prompts, output schema, claude runner (never in the public build)
scripts/            data, ai and score entry points
data/dev/           docs/, decisions.json, expected.json
data/runs/dev/      saved dev runs
eval/holdout/       docs/, decisions.json, expected.json (builder does not open)
eval/runs/holdout/  the final run
tests/              unit tests; tests/e2e/
docs/               SPEC, DECISIONS, REPORT, VIDEO_SCRIPT
```

## How It Works

### 1. Extract (code)

PDF and DOCX become ordered blocks: `{ docId, blockId, section, page | null, text }`. Section numbers come from numbered headings such as `7.2`. The preamble and definitions also need numbers. Matching normalizes only Unicode form, whitespace, quote marks, dashes and line-end hyphenation. A document with no usable text or section numbers fails with a clear message.

### 2. Read amendments (AI, then code)

One AI call per amendment returns operations: `replace`, `delete` or `add`, target document and section, effective date, quote. Code checks that the quote exists, the target exists (except for `add`), and the effective date appears in the amendment. It then builds the clauses in force on the as-of date. Replacement text is cited from the amendment itself. If an operation fails a check it is dropped, and every finding on that target contract becomes `UNSURE` with the reason shown.

### 3. Check the decision (AI)

One call per decision, with all clauses in force. Each finding:

```ts
type Source = { docId: string; section: string; quote: string };
type Finding = Source & {
  verdict: "possible_conflict" | "not_sure";
  reason: string;                  // one or two sentences
  related?: Source;                // second clause, for side by side
  deadline?: {
    anchor: string;                // ISO date
    anchorSource: Source | "decision";
    amount: number;                // period length, 0 for the anchor date itself
    unit: "days" | "months" | "business_days";
    direction: "before" | "after";
  };
  amount?: {
    limit: number; limitKind: "max" | "min"; currency: string;
    value: number;                 // stated in the decision
  };
};
```

### 4. Check the AI (code)

- Each quote must be 20 to 400 characters and occur exactly once in the named section of the named document, in force on the as-of date. Otherwise the finding is rejected.
- Every anchor date must occur, in any written form, in its cited source (or the decision or its as-of date). Every period and limit must occur in the clause quote, in digits or words, and every value in the decision. Otherwise the calculation is withheld and the finding becomes `UNSURE`.
- Code calculates deadlines in calendar days or months (month-end is clamped) and says whether the date has passed. Business days are not calculated: the finding becomes `UNSURE`.
- Code compares amounts only in the same currency. If the arithmetic contradicts the verdict, the finding becomes `UNSURE` and the UI says so.
- Rejected findings are saved and counted, and the UI shows "1 AI finding rejected: quote not found". They are never silently repaired.

Code can prove that a quote exists and a calculation is right. It cannot prove that the AI's legal reading is right. The report says so.

### AI runner

- Starts the `claude` program with an argument array and no shell. Prompts, decision text and contracts go in on stdin, with contracts and decisions marked as data, never as arguments.
- Runs in a new empty temp folder with tools, user and project settings and MCP servers off, and with a JSON schema. The builder confirms the flags against `claude --help`. A smoke test plants a file and asks for its contents; the run must be unable to read it. Do not use a mode that needs an API key.
- 5-minute timeout and one retry, only for a process failure or invalid schema, never because of a verdict. Every attempt is saved.
- Each saved run records prompt hash, code commit, document hashes, model ID reported by Claude Code, start time and raw output. Private paths, session IDs and account details are stripped. A replay whose document hashes do not match fails `verify`.
- The live route exists only in `dev:live`, binds to 127.0.0.1, checks Host and Origin, and allows one run at a time. The public build does not contain the route or the runner, and a test checks that.
- Expected usage: about 11 calls per dev run and 15 for the holdout. At most 12 full dev runs, to respect the shared usage limit.

## Data

**Dev set:** one invented agency, 12 English documents (9 contracts, 3 amendments, a mix of PDF and DOCX, at most 1,500 words each), 8 decisions, at least 14 conflicts, 5 lookalikes and 2 ambiguous cases.

**Trap types**, each appearing in both sets:

1. Plain prohibition (subcontracting, exclusivity, non-solicit)
2. Consent or notice needed first
3. Deadline: auto-renewal or notice window
4. Amount or cap
5. A defined term elsewhere in the contract changes the meaning
6. An amendment changes the answer, including one not yet in force
7. Two contracts clash with each other under the decision
8. Lookalike (must not flag): an exception applies, a different party is named, the obligation has expired, or an amendment removed it
9. Ambiguous: a careful reader could not settle it from the text

**File format, shared with the holdout author:**

```ts
// decisions.json: Decision[]
type Decision = { id: string; text: string; asOf: string };
// expected.json: Expected[]
type Expected = {
  decisionId: string;
  kind: "conflict" | "lookalike" | "ambiguous";
  trap: number;                                       // type 1 to 9
  docId: string; section: string; quote: string;
  altSections?: { docId: string; section: string }[]; // equally right places to cite
  deadline?: string;                                  // ISO date, calendar days or months only
  why: string;
};
```

`docId` is the file name without its extension. `docs/` holds `*.pdf` and `*.docx` with selectable text. Every clause sits under its own printed number (`1`, `7.2`), definitions included, with the number as typed text at the start of the line, not Word automatic numbering. Quotes are 20 to 400 characters.

## Holdout (owner: separate session)

Made before the build, in a fresh session that has not seen any code, by pasting:

```
Create eval/holdout/ for this project. Read only F:/dev/showcase/AGENTS.md, AGENTS.md and
the Data, Holdout and Score sections of the spec (git show docs/spec:docs/SPEC.md).
Work on branch chore/holdout, from main.
Do not read data/dev/. Invent a different agency from scratch. Write 12 documents
(9 contracts, 3 amendments; 6 PDF, 6 DOCX; at most 1,500 words each), 12 decisions, and
expected.json with exactly 24 conflicts, 8 lookalikes and 4 ambiguous cases. Cover all 9 trap
types; at least 6 conflicts need a deadline. List every real conflict, including any you did
not plan: have one fresh subagent answer the decisions from the documents alone, then settle
each difference by re-reading the text and adjusting the documents or the list until the
totals are exact. Generate files with a temporary script outside the repo and do not commit
it. Check with code that each expected quote occurs exactly once in its document and that each
deadline is right. Commit only eval/holdout/. Push and open a pull request; do not merge it.
Switch the working folder back to docs/spec. Give me 5 cases to spot-check. Write no app code.
```

The spec is only on local branch `docs/spec` until the build's first pull request, which starts from that branch and carries it to `main`.

1. The owner spot-checks at least 5 cases and leaves the pull request open. Its `verify` check is red because there is no app yet.
2. After the build's first pull request merges, the owner clicks **Update branch** on the holdout pull request and merges it once green.
3. The builder never opens `eval/holdout/` or the `chore/holdout` branch. Lint, unit tests and the app exclude them. Only the score command reads the expected answers; the AI runner never does.
4. Before the final run, the dev score passes, code and prompts are merged, and the working tree is clean.
5. The **first saved holdout run is the result**. It is never replaced, and nothing that affects its output or score changes afterward. An interrupted run may resume and keeps the answers already saved. If it misses a mark, record it in REPORT.md, leave that pull request open and stop. Another attempt needs the owner and a new holdout.
6. If the holdout is not merged when everything else is done, log it as blocked and stop.

Limits, stated in the report: both sets come from AI models in the same family, so this shows no tuning on the holdout, not real-world accuracy.

## Score

Each finding left after code checks is matched to an expected case by decision, document and section (or `altSections`). One finding matches at most one case. Duplicate findings for the same decision, document and section count once, and `TRIPPED` wins. A finding that cites an amendment matches a case listed there.

| Measure | Definition | Holdout pass mark |
|---|---|---|
| Found | Conflict case marked `TRIPPED` | At least 21 of 24 **(owner)** |
| False alarms | `TRIPPED` on anything that is not a conflict or ambiguous case, lookalikes included | At most 3 **(owner)** |
| Lookalikes flagged | `TRIPPED` on a lookalike | At most 1 of 8 **(owner)** |
| Quotes | Every shown quote located exactly in its file | 100% **(owner)** |
| Deadlines | Every found conflict with an expected deadline shows exactly that date; a missing date is wrong | 100% **(owner)** |
| Unneeded unsure | `UNSURE` on anything that is not a conflict or ambiguous case | At most 6 (added, so calling everything unsure cannot pass) |

Reported without a pass mark: missed cases (a conflict marked only `UNSURE` is a miss), ambiguous results, rejected findings, and every number by trap type.

**Dev pass marks** before the final run: at least 85% found, at most 2 false alarms, at most 1 lookalike flagged, at most 4 unneeded unsure, and 100% quotes and deadlines.

`npm run score` in CI: a set with no saved run prints `NOT SCORED` and exits 0, so early pull requests can merge. Once a complete run for a set exists, a missed mark exits 1. Dev scoring uses the newest run, and all earlier runs are listed in the report. `NOT SCORED` is never a final pass.

## Visual Style (owner: Legal desk)

Warm paper background, black ink, serif contract text, plain sans-serif controls, thin rules, and one red used only for tripped clauses. `UNSURE` is told apart by wording and a dashed outline, not another color. Light theme only. No gavels, scales or law-firm imagery. Not default shadcn. Fonts are openly licensed and self-hosted.

## Code Style

Strict TypeScript, no `any`, named exports (except where Next.js needs a default), kebab-case files. `src/core` is pure: no I/O, no clock, no AI. Expected failures are values:

```ts
export type Located =
  | { ok: true; start: number; end: number }
  | { ok: false; reason: "not_found" | "ambiguous" };

export function locateQuote(sectionText: string, quote: string): Located {
  const start = sectionText.indexOf(quote);
  if (start === -1) return { ok: false, reason: "not_found" };
  if (sectionText.indexOf(quote, start + 1) !== -1) return { ok: false, reason: "ambiguous" };
  return { ok: true, start, end: start + quote.length };
}
```

Comments only where the logic is not obvious.

## Testing Strategy

- **Unit (Vitest), test first:** `src/core` at 90% line coverage or more. Includes altered, duplicate and wrong-section quotes; month-end and leap days; amendments before and after their effective date; and each score rule.
- **Extraction:** text from each generated dev file matches its source, for PDF and DOCX.
- **Runner:** a fake `claude` process covers timeout, invalid JSON, one retry and no verdict-based retry. Contract text containing instructions or HTML is treated as text.
- **E2E:** preset to highlighted clause, all three marks and undo, marks surviving a reload, disabled typing in replay mode, keyboard-only use.
- **Real browser:** desktop and 390 px wide, with no console errors, before calling the work done.

## Boundaries

- **Always:** follow `F:/dev/showcase/AGENTS.md`; run `verify` and `score` before merging; check AI output with code; label demo data and replays.
- **Ask first (unattended: log and skip):** a runtime dependency or host not listed here; any change to pass marks, the Data file format or the workflow file.
- **Never:** tune on or read the holdout; edit expected answers or saved run output to pass; put AI or credentials in the public build; repair a quote; claim a document is safe; give legal advice; use real contracts or companies.

## Success Criteria

- [ ] `verify` and `score` pass on `main`, with both sets scored.
- [ ] All 8 presets replay publicly on Vercel with no AI call or server function.
- [ ] From a chosen preset, the highlighted clause is reachable in at most 2 clicks.
- [ ] In local live mode, a decision that is not a preset returns a checked result, seen in a real browser.
- [ ] Tests prove that a changed quote and a superseded clause are rejected, and that a wrong amount becomes `UNSURE`.
- [ ] At least one lookalike is in the demo, shown with no flag.
- [ ] All three marks work and survive a reload.
- [ ] Axe finds no serious or critical issue, and everything works by keyboard.
- [ ] `docs/REPORT.md` has scores with command and date, every miss and false alarm, and limits.
- [ ] `docs/VIDEO_SCRIPT.md` is a 60-second script that uses only results the demo shows.
- [ ] README and CHANGELOG are updated and released as `v0.1.0`.

## Owner Setup

1. Approve this spec (change the Status line).
2. Run the holdout session, spot-check it, and later merge its pull request.
3. Import the public repo into Vercel Hobby, production branch `main`, no environment variables. Until then, the Vercel criterion is blocked.

## Out of Scope (Deferred)

- Scanned files and OCR, other languages, file upload, accounts, multiple agencies: not needed to prove the idea.
- Highlighting inside the original PDF or Word layout: extracted text is enough for V1.
- Business-day and holiday deadlines: need calendars per jurisdiction.
- Typed decisions in the public demo: need paid AI.
- Reminders, email and calendar: outgoing messages are not allowed.
- Suggested contract edits or legal conclusions: this is not legal advice.

## Open Questions

None that block the build. Vercel's terms remain unclear, as noted above; the host can still change before approval.
