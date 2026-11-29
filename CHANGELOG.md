# Changelog

Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Added
- Project folders, rules and brief.
- App scaffold with the demo and legal notice on every page.
- Quality gate: lint with no inline overrides, typecheck, tests with 90% line coverage on `src/core`, static build, and a check that the public output contains no holdout files.
- `npm run score`, which fails on any run layout it cannot grade.
- Core checks: exact quote location, amendments in force by date, dates and deadlines, periods and amounts.
