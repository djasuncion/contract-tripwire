import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts", "tests/**/*.test.tsx"],
    exclude: ["**/eval/**", "**/.worktrees/**", "tests/e2e/**", "**/node_modules/**"],
    testTimeout: 30_000,
    coverage: { provider: "v8", include: ["src/core/**"], thresholds: { lines: 90 }, reporter: ["text-summary"] },
  },
});
