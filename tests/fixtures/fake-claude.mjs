// A stand-in for the claude program. FAKE_MODE picks the behaviour; FAKE_LOG collects what it saw.
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import { appendFileSync, existsSync, readdirSync, readFileSync } from "node:fs";

const mode = process.env.FAKE_MODE ?? "ok";
const log = process.env.FAKE_LOG;
const args = process.argv.slice(2);
let input = "";
process.stdin.on("data", (d) => (input += d));
process.stdin.on("end", () => {
  const calls = log && existsSync(log) ? readFileSync(log, "utf8").split("\n").filter(Boolean).length : 0;
  if (log) appendFileSync(log, `${JSON.stringify({ args, input, cwdEntries: readdirSync(process.cwd()) })}\n`);
  const reply = (structured) =>
    process.stdout.write(JSON.stringify({ type: "result", is_error: false, session_id: "secret-session", uuid: "u-1", result: JSON.stringify(structured), structured_output: structured, modelUsage: { "claude-sonnet-5-5": {} } }));
  const findings = { findings: [{ docId: "a", section: "1", quote: "a quote of twenty characters", verdict: "possible_conflict", reason: "r" }] };
  switch (mode) {
    case "ok":
      return reply(findings);
    case "no-finding":
      return reply({ findings: [] });
    case "invalid-json":
      return process.stdout.write("this is not json");
    case "bad-schema":
      return reply({ findings: [{ docId: "a" }] });
    case "bad-schema-once":
      return calls === 0 ? reply({ wrong: true }) : reply(findings);
    case "crash-once":
      if (calls === 0) process.exit(3);
      return reply(findings);
    case "failed-exit-once":
      if (calls === 0) process.exitCode = 1;
      return reply(findings);
    case "error-reply":
      return process.stdout.write(JSON.stringify({ is_error: true, result: "usage limit", api_error: "usage_limit_reached" }));
    case "hang-with-child":
    case "exit-with-child": {
      // A leftover process that keeps this one's output pipes open for 12 seconds.
      spawn(process.execPath, ["-e", "setTimeout(() => {}, 12000)"], { cwd: tmpdir(), detached: true, stdio: ["ignore", "inherit", "inherit"] }).unref();
      if (mode === "exit-with-child") return reply(findings);
      return setTimeout(() => {}, 12_000);
    }
    case "sleep":
      return setTimeout(() => reply(findings), 10_000);
    default:
      return process.exit(9);
  }
});
