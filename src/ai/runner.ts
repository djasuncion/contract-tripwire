import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import type { z } from "zod";
import { claudeArgs } from "./flags.ts";
import { jsonSchema } from "./schema.ts";

export const TIMEOUT_MS = 5 * 60 * 1000;

export type Exec = (
  command: string,
  args: string[],
  options: { cwd: string; input: string; timeoutMs: number },
) => Promise<{ code: number | null; stdout: string; stderr: string; timedOut: boolean }>;

const BLOCKED_ENV = /^(ANTHROPIC_|CLAUDECODE$|CLAUDE_(?!CODE_OAUTH_TOKEN$|CONFIG_DIR$))/i;

/** Drops API keys and other providers, which could bill a run, and settings inherited from a parent session. */
export function childEnv(env: Record<string, string | undefined>): Record<string, string | undefined> {
  return Object.fromEntries(Object.entries(env).filter(([k]) => !BLOCKED_ENV.test(k)));
}

/** How long to wait for the output pipes once the run was stopped or the program has exited. */
const GRACE_MS = 2000;

/** Ends the program and everything it started. */
function killTree(pid: number): void {
  if (process.platform === "win32") {
    spawnSync("taskkill", ["/pid", String(pid), "/T", "/F"], { windowsHide: true, timeout: 10_000 });
    return;
  }
  try {
    process.kill(-pid, "SIGKILL");
  } catch {
    // The group has already ended.
  }
}

/** Starts the program with an argument array and no shell; the prompt goes in on stdin. */
export const spawnExec: Exec = (command, args, { cwd, input, timeoutMs }) =>
  new Promise((resolve) => {
    const env = childEnv(process.env) as NodeJS.ProcessEnv;
    const detached = process.platform !== "win32";
    const child = spawn(command, args, { cwd, env, detached, shell: false, stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    let done = false;
    let grace: NodeJS.Timeout | undefined;
    const finish = (code: number | null) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      clearTimeout(grace);
      child.stdout.destroy();
      child.stderr.destroy();
      child.unref();
      resolve({ code, stdout, stderr, timedOut });
    };
    // A leftover process can hold the pipes open, so "close" alone may come late or never.
    const finishSoon = (code: number | null) => {
      grace ??= setTimeout(() => finish(code), GRACE_MS);
    };
    const timer = setTimeout(() => {
      timedOut = true;
      if (child.pid !== undefined) killTree(child.pid);
      child.kill("SIGKILL");
      finishSoon(null);
    }, timeoutMs);
    child.stdout.setEncoding("utf8").on("data", (d: string) => (stdout += d));
    child.stderr.setEncoding("utf8").on("data", (d: string) => (stderr += d));
    child.on("error", (error) => {
      stderr += error.message;
      finish(null);
    });
    child.on("exit", finishSoon);
    child.on("close", finish);
    child.stdin.on("error", () => undefined);
    child.stdin.end(input);
  });

export type Attempt = {
  startedAt: string;
  durationMs: number;
  exitCode: number | null;
  timedOut: boolean;
  /** Claude Code's JSON reply with session and account details removed. */
  raw: unknown;
  stderr: string;
  error?: string;
  model?: string;
};

export type RunResult<T> = { attempts: Attempt[]; output: T | null };

const STRIP = ["session_id", "uuid", "account", "email", "user_id", "organization", "cwd"];

/** A path as a pattern that also matches other letter case, either slash and JSON-escaped backslashes. */
function pathPattern(path: string): RegExp {
  const parts = path.split(/[\\/]+/).map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return new RegExp(parts.join(String.raw`(?:\\+|/)`), "gi");
}

/** Removes session ids, account details and this machine's paths from anything saved. */
export function sanitize(value: unknown, paths: string[] = [homedir(), tmpdir()]): unknown {
  // Longest first, so a folder inside another one is replaced whole.
  const patterns = paths.filter(Boolean).sort((a, b) => b.length - a.length).map(pathPattern);
  const walk = (v: unknown): unknown => {
    if (typeof v === "string") return patterns.reduce((t, p) => t.replace(p, "~"), v);
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === "object") {
      return Object.fromEntries(
        Object.entries(v)
          .filter(([k]) => !STRIP.includes(k))
          .map(([k, inner]) => [k, walk(inner)]),
      );
    }
    return v;
  };
  return walk(value);
}

/** Free text from the program, such as errors, can name anything, so ids and addresses go too. */
function scrubText(text: string, paths: string[], limit: number): string {
  return String(sanitize(text, paths))
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, "[email]")
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, "[id]")
    .replace(/((?:session|user|account|organization|org)_?(?:uu)?id\\?["']?\s*[:=]\s*\\?["']?)[\w-]+/gi, "$1[id]")
    .slice(0, limit);
}

type Reply = { is_error?: boolean; result?: unknown; structured_output?: unknown; modelUsage?: Record<string, unknown>; api_error?: unknown };

function readReply<T>(stdout: string, schema: z.ZodType<T>): { reply: Reply | null; output: T | null; error?: string } {
  let json: unknown;
  try {
    json = JSON.parse(stdout);
  } catch {
    return { reply: null, output: null, error: "reply is not JSON" };
  }
  if (!json || typeof json !== "object" || Array.isArray(json)) return { reply: null, output: null, error: "reply is not a JSON object" };
  const reply = json as Reply;
  if (reply.is_error) return { reply, output: null, error: `claude reported an error: ${String(reply.api_error ?? reply.result ?? "unknown")}` };
  let candidate = reply.structured_output;
  if (candidate === undefined && typeof reply.result === "string") {
    try {
      candidate = JSON.parse(reply.result);
    } catch {
      return { reply, output: null, error: "result is not JSON" };
    }
  }
  const parsed = schema.safeParse(candidate);
  if (!parsed.success) return { reply, output: null, error: `result does not match the schema: ${parsed.error.issues[0]?.message ?? ""}` };
  return { reply, output: parsed.data };
}

export type RunOptions = {
  command: string;
  prefixArgs?: string[];
  exec?: Exec;
  timeoutMs?: number;
  now?: () => Date;
  privatePaths?: string[];
  remove?: (dir: string) => void;
};

function removeFolder(dir: string): void {
  rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
}

/**
 * One AI call in a new empty temp folder, retried once only when the process fails or the reply
 * does not match the schema, never because of what it concluded. Every attempt is returned.
 */
export async function runClaude<T>(system: string, schema: z.ZodType<T>, input: string, options: RunOptions): Promise<RunResult<T>> {
  const exec = options.exec ?? spawnExec;
  const now = options.now ?? (() => new Date());
  const paths = options.privatePaths ?? [homedir(), tmpdir()];
  const remove = options.remove ?? removeFolder;
  const attempts: Attempt[] = [];
  for (let n = 0; n < 2; n += 1) {
    const cwd = mkdtempSync(join(tmpdir(), "tripwire-run-"));
    const started = now();
    try {
      const args = [...(options.prefixArgs ?? []), ...claudeArgs(system, jsonSchema(schema))];
      const result = await exec(options.command, args, { cwd, input, timeoutMs: options.timeoutMs ?? TIMEOUT_MS });
      const read = result.timedOut ? { reply: null, output: null, error: "timed out" } : readReply(result.stdout, schema);
      const failed = !result.timedOut && result.code !== 0;
      const { reply } = read;
      const output = failed ? null : read.output;
      const error = failed ? (read.error ?? `exit code ${result.code}`) : read.error;
      const attempt: Attempt = {
        startedAt: started.toISOString(),
        durationMs: now().getTime() - started.getTime(),
        exitCode: result.code,
        timedOut: result.timedOut,
        // Unreadable output cannot be cleaned reliably, so only its size is kept.
        raw: !reply
          ? `unreadable output, ${result.stdout.length} characters, not saved`
          : reply.is_error
            ? scrubText(JSON.stringify(sanitize(reply, paths)), paths, 4000)
            : sanitize(reply, paths),
        stderr: scrubText(result.stderr, paths, 4000),
        ...(error ? { error: scrubText(error, paths, 1000) } : {}),
        ...(reply?.modelUsage ? { model: Object.keys(reply.modelUsage).join(",") } : {}),
      };
      attempts.push(attempt);
      if (output !== null) return { attempts, output };
    } finally {
      try {
        remove(cwd);
      } catch {
        // A leftover temp folder is harmless; losing the answer is not.
      }
    }
  }
  return { attempts, output: null };
}
