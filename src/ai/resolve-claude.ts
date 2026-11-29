import { existsSync, readFileSync } from "node:fs";
import { delimiter, dirname, join } from "node:path";

/**
 * The `claude` program to start without a shell. On Windows the npm install is a .cmd shim, which
 * cannot run without a shell, so the executable it points to is used instead.
 */
export function resolveClaude(env: Record<string, string | undefined> = process.env, platform: string = process.platform): string {
  if (env.CLAUDE_BIN) return env.CLAUDE_BIN;
  if (platform !== "win32") return "claude";
  for (const dir of (env.PATH ?? env.Path ?? "").split(delimiter).filter(Boolean)) {
    const exe = join(dir, "claude.exe");
    if (existsSync(exe)) return exe;
    const shim = join(dir, "claude.cmd");
    if (!existsSync(shim)) continue;
    const target = /"%dp0%\\?([^"]+\.exe)"/i.exec(readFileSync(shim, "utf8"))?.[1];
    const path = target ? join(dirname(shim), ...target.split(/[\\/]/)) : null;
    if (path && existsSync(path)) return path;
  }
  throw new Error("The claude program was not found on PATH. Set CLAUDE_BIN to its path.");
}
