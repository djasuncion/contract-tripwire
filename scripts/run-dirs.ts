import { readdirSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const repoRoot = fileURLToPath(new URL("..", import.meta.url));

export const runDirs = [
  { set: "dev", dir: resolve(repoRoot, "data/runs/dev") },
  { set: "holdout", dir: resolve(repoRoot, "eval/runs/holdout") },
];

/** Every entry counts, directories included, so no run layout can slip past the gate. */
export function listRunEntries(dir: string): string[] {
  const stat = statSync(dir, { throwIfNoEntry: false });
  if (!stat) return [];
  if (!stat.isDirectory()) throw new Error("run path is not a directory");
  return readdirSync(dir)
    .filter((name) => name !== ".gitkeep")
    .sort();
}
