export type RunState = { set: string; runFiles: string[] };

/** What the score command knows about one set once its newest run has been read and graded. */
export type SetResult =
  | { set: string; status: "none" }
  | { set: string; status: "incomplete"; run: string }
  | { set: string; status: "error"; run: string; reason: string }
  | { set: string; status: "scored"; run: string; pass: boolean };

/** CI rules: no run is NOT SCORED and exits 0; anything that is not a passing complete run exits 1. */
export function gate(results: SetResult[]): { lines: string[]; exitCode: 0 | 1 } {
  const lines = results.map((r) => {
    switch (r.status) {
      case "none":
        return `${r.set}: NOT SCORED`;
      case "incomplete":
        return `${r.set}: INCOMPLETE run ${r.run}`;
      case "error":
        return `${r.set}: ERROR in run ${r.run}: ${r.reason}`;
      case "scored":
        return `${r.set}: ${r.pass ? "PASS" : "FAIL"} (run ${r.run})`;
    }
  });
  const ok = results.every((r) => r.status === "none" || (r.status === "scored" && r.pass));
  return { lines, exitCode: ok ? 0 : 1 };
}

export function gateMissingRuns(states: RunState[]): { lines: string[]; exitCode: 0 | 1 } {
  return gate(
    states.map(({ set, runFiles }) =>
      runFiles.length === 0
        ? { set, status: "none" }
        : { set, status: "error", run: runFiles.at(-1) ?? "", reason: "scoring is not built yet" },
    ),
  );
}
