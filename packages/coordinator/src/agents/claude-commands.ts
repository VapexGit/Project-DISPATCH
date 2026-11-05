import { z } from "zod";
import type { AgentSkill } from "../domain/capabilities.js";
import { AgentRunError } from "../domain/errors.js";
import { collectLines } from "./capability-scan.js";
import { parseJsonLine } from "./process.js";

const initializeLine = `${JSON.stringify({ type: "control_request", request_id: "initialize", request: { subtype: "initialize" } })}\n`;

const initializeResponseSchema = z.object({
  type: z.literal("control_response"),
  response: z.object({
    subtype: z.literal("success"),
    response: z.object({
      commands: z.array(z.object({ name: z.string(), description: z.string().default(""), argumentHint: z.string().default("") })),
    }),
  }),
});

const terminalOnlyCommands = new Set([
  "advisor",
  "agents",
  "auto-mode-setup",
  "autocompact",
  "clear",
  "color",
  "compact",
  "config",
  "context",
  "debug",
  "design-consent",
  "design-revoke",
  "doctor",
  "effort",
  "extra-usage",
  "fast",
  "focus",
  "goal",
  "heapdump",
  "import",
  "insights",
  "list-agents",
  "loop",
  "mcp",
  "model",
  "output-style",
  "recap",
  "reload-plugins",
  "reload-skills",
  "rename",
  "skill-doctor",
  "team-onboarding",
  "ultrareview",
  "usage",
  "usage-credits",
  "workflow-launch-exec",
]);

function runsInDispatch(name: string): boolean {
  return !name.startsWith("_") && !terminalOnlyCommands.has(name);
}

export function parseClaudeCommands(lines: readonly string[]): AgentSkill[] {
  for (const line of lines) {
    const parsed = initializeResponseSchema.safeParse(parseJsonLine(line));
    if (!parsed.success) continue;
    const commands = parsed.data.response.response.commands.filter((command) => runsInDispatch(command.name));
    const unique = new Map(commands.map((command) => [command.name, { name: command.name, description: command.description, hint: command.argumentHint }]));
    return [...unique.values()].sort((a, b) => a.name.localeCompare(b.name));
  }
  throw new AgentRunError("Claude did not list its commands");
}

export async function claudeCommands(command: string, env: Readonly<Record<string, string>>, signal: AbortSignal): Promise<AgentSkill[]> {
  const args = ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--no-session-persistence"];
  return parseClaudeCommands(await collectLines(command, args, signal, env, initializeLine));
}
