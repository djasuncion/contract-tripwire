import { mkdirSync } from "node:fs";
import { join } from "node:path";

/** The repo's own gitignored .tmp folder. System temp folders are shared with other projects. */
export function scratch(): string {
  const dir = join(import.meta.dirname, "..", ".tmp", "tests");
  mkdirSync(dir, { recursive: true });
  return dir;
}
