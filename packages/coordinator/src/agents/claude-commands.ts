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
      models: z.array(z.object({ value: z.string(), resolvedModel: z.string().optional() })).catch([]),
    }),
  }),
});

export interface ClaudeInitialize {
  readonly skills: AgentSkill[];
  readonly defaultModel: string | null;
}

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

export function parseClaudeInitialize(lines: readonly string[]): ClaudeInitialize {
  for (const line of lines) {
    const parsed = initializeResponseSchema.safeParse(parseJsonLine(line));
    if (!parsed.success) continue;
    const { commands, models } = parsed.data.response.response;
    const usable = commands.filter((command) => runsInDispatch(command.name));
    const unique = new Map(usable.map((command) => [command.name, { name: command.name, description: command.description, hint: command.argumentHint }]));
    return {
      skills: [...unique.values()].sort((a, b) => a.name.localeCompare(b.name)),
      defaultModel: models.find((model) => model.value === "default")?.resolvedModel ?? null,
    };
  }
  throw new AgentRunError("Claude did not list its commands");
}

export async function claudeInitialize(command: string, env: Readonly<Record<string, string>>, signal: AbortSignal): Promise<ClaudeInitialize> {
  const args = ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--no-session-persistence"];
  return parseClaudeInitialize(await collectLines(command, args, signal, env, initializeLine));
}
