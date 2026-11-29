import { expect, test } from "vitest";
import { gateMissingRuns } from "../src/core/run-state.ts";

test("sets without runs are NOT SCORED and do not fail", () => {
  expect(gateMissingRuns([{ set: "dev", runFiles: [] }])).toEqual({ lines: ["dev: NOT SCORED"], exitCode: 0 });
});

test("a run that cannot be graded fails", () => {
  expect(gateMissingRuns([{ set: "dev", runFiles: ["a.json"] }]).exitCode).toBe(1);
});
