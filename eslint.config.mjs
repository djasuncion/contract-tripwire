import next from "eslint-config-next/core-web-vitals";
import ts from "eslint-config-next/typescript";

const config = [
  { ignores: [".next/**", "out/**", "eval/**", "coverage/**", "next-env.d.ts"] },
  ...next,
  ...ts,
  { files: ["**/*.ts", "**/*.tsx"], rules: { "@typescript-eslint/no-explicit-any": "error" } },
];

export default config;
