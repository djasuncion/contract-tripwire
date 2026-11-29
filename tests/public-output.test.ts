import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { scratch } from "./scratch.ts";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { findHoldoutLeaks } from "../scripts/public-output.ts";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(scratch(), "out-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function put(path: string, text = "") {
  mkdirSync(dirname(join(dir, path)), { recursive: true });
  writeFileSync(join(dir, path), text);
}

test("a normal build is clean", () => {
  put("index.html", "<p>evaluated</p>");
  put("chunks/app.js", "globalThis.eval");
  expect(findHoldoutLeaks(dir)).toEqual([]);
});

test.each(["eval/x.pdf", "docs/holdout/x.pdf", "a/Holdout.json"])("%s is a leak", (path) => {
  put(path);
  expect(findHoldoutLeaks(dir)).toEqual([`${path}: holdout file`]);
});

test("text that names the holdout path is a leak", () => {
  put("app.js", 'read("eval/holdout/expected.json")');
  put("b.js", 'read("eval\\\\runs\\\\holdout")');
  expect(findHoldoutLeaks(dir)).toHaveLength(2);
});
