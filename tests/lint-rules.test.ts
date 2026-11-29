import { join } from "node:path";
import { ESLint } from "eslint";
import { expect, test } from "vitest";

const root = join(import.meta.dirname, "..");
const eslint = new ESLint({ cwd: root });

async function ruleIds(code: string, file = "src/core/probe.ts") {
  const [result] = await eslint.lintText(code, { filePath: join(root, file) });
  return result?.messages.map((m) => m.ruleId) ?? [];
}

test.each([
  'import x from "../../eval/holdout/expected.json"; console.log(x);',
  'import x from "@/../eval/a"; console.log(x);',
  'export * from "../../eval/a";',
])("src cannot import eval: %s", async (code) => {
  expect(await ruleIds(code)).toContain("no-restricted-imports");
});

test.each([
  'void import("../../eval/holdout/a.json");',
  "void import(`../../eval/a.json`);",
  'const name = "a"; void import("../../" + name);',
  'const f = require("../../eval/a.json"); console.log(f);',
])("src cannot load eval dynamically: %s", async (code) => {
  expect(await ruleIds(code)).toContain("no-restricted-syntax");
});

test("ordinary imports pass", async () => {
  expect(await ruleIds('import { a } from "./evaluate.ts"; console.log(a); void import("./evaluate.ts");')).toEqual([]);
});

test("inline config cannot switch rules off", async () => {
  expect(await ruleIds('/* eslint-disable */\nexport const a: any = "x";')).toContain(
    "@typescript-eslint/no-explicit-any",
  );
});

test.each(["eval/a.ts", "x/eval/a.ts", ".worktrees/a/b.ts", "x/.worktrees/a.ts", ".tmp/a.ts"])(
  "%s is not linted",
  async (file) => {
    expect(await eslint.isPathIgnored(join(root, file))).toBe(true);
  },
);
