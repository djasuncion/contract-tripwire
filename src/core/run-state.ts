export type RunState = { set: string; runFiles: string[] };

export function gateMissingRuns(states: RunState[]): { lines: string[]; exitCode: 0 | 1 } {
  const lines = states.map(({ set, runFiles }) =>
    runFiles.length === 0 ? `${set}: NOT SCORED` : `${set}: run found, but scoring is not built yet`,
  );
  return { lines, exitCode: states.some((s) => s.runFiles.length > 0) ? 1 : 0 };
}
