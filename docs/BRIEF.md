# Contract Tripwire: brief

Input for `/spec`. Demand and competitors have not been researched.

## Wow moment
Type a decision, see which contracts it touches, click to the clause.

## V1
- About 12 invented English contracts and amendments for one agency. Text PDF and Word only.
- Plain code confirms every quote exists in the file and calculates all deadlines.
- AI compares clauses and flags possible conflicts side by side.
- A person marks each: conflict, not a conflict, or ask a lawyer. Not sure is an allowed result.
- Event checks: type a decision; preset decisions work in the public replay.

## Score
Planted traps, including a fake conflict it should not flag. Report found, missed and false alarms.

## Limits
- Not legal advice. No flag does not mean safe.
- No scanned files in V1.

## Cost
$0 beyond the existing Claude plan and PC. Nothing runs unless it is started.

## Finished means
Working demo, case study (`docs/REPORT.md`) with scores and misses, and a script for a 60-second video.

## To decide in the spec
- Tech stack, and where the public demo is hosted (check that the host's terms allow portfolio use)
- Pass marks for the score
- Who creates `eval/holdout/`, so the builder does not tune on it
- Visual style
