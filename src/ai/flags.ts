export const CLAUDE_MODEL = "claude-sonnet-5-5";

/**
 * The one set of flags for every `claude -p` run, shared by the runner and its smoke test. No
 * tools, no settings, MCP servers, skills or saved sessions; the prompt goes in on stdin.
 */
export function claudeArgs(systemPrompt: string, schema: string): string[] {
  return [
    "-p",
    "--model",
    CLAUDE_MODEL,
    "--tools",
    "",
    "--safe-mode",
    "--strict-mcp-config",
    "--setting-sources",
    "",
    "--no-session-persistence",
    "--disable-slash-commands",
    "--system-prompt",
    systemPrompt,
    "--output-format",
    "json",
    "--json-schema",
    schema,
  ];
}
