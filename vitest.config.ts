import { defineConfig } from "vitest/config";

export default defineConfig({
  test: { include: ["tests/**/*.test.ts"], exclude: ["eval/**", "tests/e2e/**", "node_modules/**"] },
});
