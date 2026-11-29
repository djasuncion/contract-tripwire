# Contract Tripwire

Says which contracts a decision would affect, with the exact clause.

**Status:** planning, nothing built yet.

## Problem
Companies agree to things that break promises in contracts they already signed.

## Solution
Extract dates, amounts and promises with exact quotes, then check a planned decision against them.

## Tech stack

| Part | Choice |
|---|---|
| All | Not chosen yet, decided in `docs/SPEC.md` |

## Versioning policy
[Semantic Versioning](https://semver.org/), with changes in [CHANGELOG.md](CHANGELOG.md).

## Project Guidelines for AI Contributors
Follow [AGENTS.md](AGENTS.md). Scope and architecture limits are in [docs/BRIEF.md](docs/BRIEF.md). Primary goal: Type a decision, see which contracts it touches, click to the clause.
