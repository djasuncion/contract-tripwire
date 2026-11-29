import { gateMissingRuns, type RunState } from "../src/core/run-state.ts";
import { listRunEntries, runDirs } from "./run-dirs.ts";

let failed = false;
const states: RunState[] = [];
for (const { set, dir } of runDirs) {
  try {
    states.push({ set, runFiles: listRunEntries(dir) });
  } catch (error) {
    failed = true;
    console.error(`${set}: ${error instanceof Error ? error.message : String(error)}`);
  }
}
const result = gateMissingRuns(states);
console.log(result.lines.join("\n"));
process.exitCode = failed ? 1 : result.exitCode;
