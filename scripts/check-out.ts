import { resolve } from "node:path";
import { findHoldoutLeaks } from "./public-output.ts";
import { repoRoot } from "./run-dirs.ts";

const leaks = findHoldoutLeaks(resolve(repoRoot, "out"));
if (leaks.length > 0) {
  console.error(leaks.join("\n"));
  process.exitCode = 1;
} else {
  console.log("out/: no holdout files");
}
