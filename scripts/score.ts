import { existsSync, readdirSync } from "node:fs";
import { gateMissingRuns } from "../src/core/run-state.ts";

const sets = [
  { set: "dev", dir: "data/runs/dev" },
  { set: "holdout", dir: "eval/runs/holdout" },
];

const result = gateMissingRuns(
  sets.map(({ set, dir }) => ({
    set,
    runFiles: existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".json")) : [],
  })),
);
console.log(result.lines.join("\n"));
process.exitCode = result.exitCode;
