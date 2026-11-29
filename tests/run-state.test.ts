import { expect, test } from "vitest";
import { gate, gateMissingRuns } from "../src/core/run-state.ts";

test("sets without runs are NOT SCORED and do not fail", () => {
  expect(gateMissingRuns([{ set: "dev", runFiles: [] }])).toEqual({ lines: ["dev: NOT SCORED"], exitCode: 0 });
});

test("a run that cannot be graded fails", () => {
  expect(gateMissingRuns([{ set: "dev", runFiles: ["a.json"] }]).exitCode).toBe(1);
});

test("CI exit rules", () => {
  expect(gate([{ set: "dev", status: "none" }, { set: "holdout", status: "none" }])).toEqual({
    lines: ["dev: NOT SCORED", "holdout: NOT SCORED"],
    exitCode: 0,
  });
  expect(gate([{ set: "dev", status: "scored", run: "r1", pass: true }]).exitCode).toBe(0);
  expect(gate([{ set: "dev", status: "scored", run: "r1", pass: false }])).toEqual({ lines: ["dev: FAIL (run r1)"], exitCode: 1 });
  expect(gate([{ set: "dev", status: "incomplete", run: "r1" }]).exitCode).toBe(1);
  expect(gate([{ set: "dev", status: "error", run: "r1", reason: "bad" }]).lines).toEqual(["dev: ERROR in run r1: bad"]);
  expect(gate([{ set: "dev", status: "scored", run: "r1", pass: true }, { set: "holdout", status: "incomplete", run: "h" }]).exitCode).toBe(1);
});
