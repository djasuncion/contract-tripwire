# Tasks

Each task: tests first, `npm run verify` and `npm run score` pass, fresh review, pull request (small neighbors may share one).

## Foundation
- [x] 1. Scaffold. Accept: verify and score run locally and in CI; static export builds.
- [x] 2. Normalize and locate quotes. Accept: altered, duplicate and wrong-section quotes fail.
- [x] 3. Clauses in force. Accept: replace, delete, add before and after the effective date.
- [x] 4. Dates and amounts. Accept: month-end, leap day, business days, written numbers, currencies.
- [x] 5. Check findings. Accept: every rule in "Check the AI" has a test.
- [x] 6. Score. Accept: every row of the score table has a test, including the CI exit rules.

### Checkpoint: core at 90% line coverage or more; holdout author finished

## Pipeline
- [x] 7. Extract PDF and DOCX. Accept: text and sections match the source.
- [x] 8. Dev data. Accept: counts and trap types meet the spec; answers checked by code.
- [x] 9. Runner and prompts. Accept: fake-process tests and the planted-file smoke test.
- [ ] 10. Pipeline and saved runs. Accept: hashes checked, private paths stripped.
- [ ] 11. Dev run and tuning. Accept: dev marks met; at most 12 runs, all listed.

### Checkpoint: dev scored

## Product
- [ ] 12. Replay UI in the Legal desk style. Accept: preset to clause in 2 clicks, marks persist.
- [ ] 13. Live server. Accept: Host and Origin checks, one run at a time, absent from the export.
- [ ] 14. E2E, axe, real browser at desktop and 390 px. Accept: no serious issue, no console errors.

### Checkpoint: demo works in a real browser

## Finish
- [ ] 15. Holdout checked by a fresh subagent and merged. Accept: green check.
- [ ] 16. Final run and score. Accept: one run, recorded as it lands.
- [ ] 17. REPORT, VIDEO_SCRIPT, README, `v0.1.0`. Accept: every number traces to a command.
