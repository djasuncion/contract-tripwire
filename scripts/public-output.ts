import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";

const forbiddenPath = /(^|\/)eval(\/|$)|holdout/i;
const forbiddenText = /eval[\\/]+(runs[\\/]+)?holdout/i;

export function findHoldoutLeaks(dir: string): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => !entry.isDirectory())
    .flatMap((entry) => {
      const full = join(entry.parentPath, entry.name);
      const path = relative(dir, full).replaceAll("\\", "/");
      if (forbiddenPath.test(path)) return [`${path}: holdout file`];
      return forbiddenText.test(readFileSync(full).toString("latin1")) ? [`${path}: mentions the holdout`] : [];
    });
}
