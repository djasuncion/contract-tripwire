import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { scratch } from "./scratch.ts";
import { isAbsolute, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, expect, test } from "vitest";
import { listRunEntries, repoRoot, runDirs } from "../scripts/run-dirs.ts";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(scratch(), "run-dirs-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

test("a missing folder has no runs", () => {
  expect(listRunEntries(join(dir, "none"))).toEqual([]);
});

test("only .gitkeep means no runs", () => {
  writeFileSync(join(dir, ".gitkeep"), "");
  expect(listRunEntries(dir)).toEqual([]);
});

test("a directory counts, even when empty", () => {
  mkdirSync(join(dir, "run-1"));
  expect(listRunEntries(dir)).toEqual(["run-1"]);
});

test("files of any name count", () => {
  for (const name of [".hidden", "a.txt", "b.JSON"]) writeFileSync(join(dir, name), "");
  expect(listRunEntries(dir)).toEqual([".hidden", "a.txt", "b.JSON"]);
});

test("a path that is a file is an error", () => {
  const file = join(dir, "dev");
  writeFileSync(file, "");
  expect(() => listRunEntries(file)).toThrow("not a directory");
});

test("run paths come from the script, not the cwd", () => {
  expect(runDirs.every((d) => isAbsolute(d.dir) && d.dir.startsWith(resolve(repoRoot)))).toBe(true);
  expect(resolve(repoRoot)).toBe(resolve(import.meta.dirname, ".."));
  const url = pathToFileURL(join(repoRoot, "scripts/run-dirs.ts")).href;
  const code = `const m = await import("${url}"); console.log(JSON.stringify(m.runDirs));`;
  const out = execFileSync(process.execPath, ["--input-type=module", "-e", code], { cwd: dir, encoding: "utf8" });
  expect(JSON.parse(out)).toEqual(runDirs);
});
