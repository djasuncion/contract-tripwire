# Changelog

Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Added
- Project folders, rules and brief.
- App scaffold with the demo and legal notice on every page.
- Quality gate: lint with no inline overrides, typecheck, tests with 90% line coverage on `src/core`, static build, and a check that the public output contains no holdout files.
- `npm run score`, which fails on any run layout it cannot grade.
- Core checks: exact quote location, amendments in force by date, dates and deadlines, periods and amounts.
- Finding checks: quote, related clause and deadline source located in force; deadline and amount proofs; UNSURE with the reason whenever a proof is missing.
- Score: matching, every score-table row, dev and holdout pass marks, CI exit rules.
- PDF and DOCX extraction into numbered blocks, with a generator for test and dev documents.
- Dev data set: 12 invented documents, 8 decisions and an answer key checked by code (`npm run data:dev`).
