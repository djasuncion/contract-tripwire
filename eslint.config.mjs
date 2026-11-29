import next from "eslint-config-next/core-web-vitals";
import ts from "eslint-config-next/typescript";

const message = "src must not load eval/.";

const config = [
  {
    ignores: [
      "**/.worktrees/**",
      "**/eval/**",
      "**/.tmp/**",
      ".next/**",
      "out/**",
      "coverage/**",
      "playwright-report/**",
      "test-results/**",
      "next-env.d.ts",
    ],
  },
  ...next,
  ...ts,
  { linterOptions: { noInlineConfig: true } },
  { files: ["**/*.ts", "**/*.tsx"], rules: { "@typescript-eslint/no-explicit-any": "error" } },
  {
    files: ["src/**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}"],
    rules: {
      "no-restricted-imports": ["error", { patterns: [{ regex: "(^|[\\\\/])eval([\\\\/]|$)", message }] }],
      "no-restricted-syntax": [
        "error",
        { selector: "ImportExpression[source.type!='Literal']", message: "Dynamic imports need a literal path." },
        { selector: "ImportExpression > Literal[value=/(^|[\\x2f\\x5c])eval([\\x2f\\x5c]|$)/]", message },
        { selector: "CallExpression[callee.name='require']", message: "Use import." },
      ],
    },
  },
];

export default config;
