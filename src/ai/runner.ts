import { spawn } from "node:child_process";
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

/** Starts the program with an argument array and no shell; the prompt goes in on stdin. */
export const spawnExec: Exec = (command, args, { cwd, input, timeoutMs }) =>
  new Promise((resolve) => {
    const env = childEnv(process.env) as NodeJS.ProcessEnv;
    const child = spawn(command, args, { cwd, env, shell: false, stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, timeoutMs);
    child.stdout.setEncoding("utf8").on("data", (d: string) => (stdout += d));
    child.stderr.setEncoding("utf8").on("data", (d: string) => (stderr += d));
    child.on("error", (error) => {
      clearTimeout(timer);
      resolve({ code: null, stdout, stderr: `${stderr}${error.message}`, timedOut });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr, timedOut });
    });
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

/** Removes session ids, account details and this machine's paths from anything saved. */
export function sanitize(value: unknown, paths: string[] = [homedir(), tmpdir()]): unknown {
  const scrub = (text: string) =>
    paths.filter(Boolean).reduce((t, p) => t.split(p).join("~").split(p.replaceAll("\\", "/")).join("~"), text);
  if (typeof value === "string") return scrub(value);
  if (Array.isArray(value)) return value.map((v) => sanitize(v, paths));
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([k]) => !STRIP.includes(k))
        .map(([k, v]) => [k, sanitize(v, paths)]),
    );
  }
  return value;
}

type Reply = { is_error?: boolean; result?: unknown; structured_output?: unknown; modelUsage?: Record<string, unknown>; api_error?: unknown };

function readReply<T>(stdout: string, schema: z.ZodType<T>): { reply: Reply | null; output: T | null; error?: string } {
  let reply: Reply;
  try {
    reply = JSON.parse(stdout) as Reply;
  } catch {
    return { reply: null, output: null, error: "reply is not JSON" };
  }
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

export type RunOptions = { command: string; prefixArgs?: string[]; exec?: Exec; timeoutMs?: number; now?: () => Date };

/**
 * One AI call in a new empty temp folder, retried once only when the process fails or the reply
 * does not match the schema, never because of what it concluded. Every attempt is returned.
 */
export async function runClaude<T>(system: string, schema: z.ZodType<T>, input: string, options: RunOptions): Promise<RunResult<T>> {
  const exec = options.exec ?? spawnExec;
  const now = options.now ?? (() => new Date());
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
        raw: sanitize(reply ?? result.stdout.slice(0, 20000)),
        stderr: String(sanitize(result.stderr.slice(0, 4000))),
        ...(error ? { error } : {}),
        ...(reply?.modelUsage ? { model: Object.keys(reply.modelUsage).join(",") } : {}),
      };
      attempts.push(attempt);
      if (output !== null) return { attempts, output };
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  }
  return { attempts, output: null };
}
