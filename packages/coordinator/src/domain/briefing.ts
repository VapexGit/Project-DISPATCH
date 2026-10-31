import type { AgentCapabilityReport, CapabilitySnapshot } from "./capabilities.js";

export interface BriefingInput {
  readonly projectDir: string | null;
  readonly agents: readonly string[];
  readonly capabilities: CapabilitySnapshot;
}

const agentDescriptions: Readonly<Record<string, string>> = {
  claude: "Claude Code (Anthropic). Strong at planning, multi-file implementation, Roblox UI work and orchestrating subagents.",
  codex: "OpenAI Codex. Strong at focused implementation, code review and debugging. It can generate images with its $imagegen skill.",
};

function list(items: readonly string[]): string {
  return items.length > 0 ? items.join(", ") : "none found";
}

function describeAgent(agent: string, report: AgentCapabilityReport | undefined): string[] {
  const lines = [`### ${agent}`, agentDescriptions[agent] ?? "A coding agent connected to the coordinator."];
  if (!report) return [...lines, "Its tools have not been scanned yet."];
  if (report.error) lines.push(`Tool scan failed: ${report.error}`);
  const servers = report.mcpServers.map((server) => `${server.name} (${server.status})`);
  lines.push(`MCP servers: ${list(servers)}`, `Skills: ${list(report.skills)}`);
  return lines;
}

export function buildBriefing({ projectDir, agents, capabilities }: BriefingInput): string {
  return [
    "# Dispatch workflow",
    "",
    `You are one of ${agents.length} coding agents (${agents.join(", ")}) working on the same project through a local coordinator called Dispatch. The user watches every agent live in the Dispatch app.`,
    projectDir ? `Project folder: ${projectDir}` : "No project is open in Dispatch right now.",
    "",
    "## Working with the other agent",
    "- `delegate_task(agent, prompt)` hands a task to another agent and returns a taskId immediately. Poll `get_task_result(taskId)` for the outcome, and keep working on something else while you wait.",
    "- The other agent starts with no context. Write a self-contained prompt: the goal, the files involved, constraints, and what done looks like.",
    "- A delegated result is the other agent's report. Verify its claims before you build on them.",
    "- You cannot delegate back to an agent already in your chain, and chains stop at two levels.",
    "- Delegate when the other agent is better placed, or to get an independent review. Do small work yourself.",
    "",
    "## Shared resources",
    "- Call `acquire_lock(resource, ttlSeconds)` before you write anything the other agent might touch, and `release_lock(resource)` when you finish.",
    "- Resources: `file:<project-relative path>`, `studio:<studio_id>:<instance path>` and `browser:<profile>`.",
    "- If a lock is held, work on something else, coordinate through a delegated task, or take it over. Never write to a locked resource.",
    "- To take over a lock, call `release_lock(resource, reason)` and then `acquire_lock`. Any agent can release any lock. `reason` says what you are about to do, and the session that held the lock gets it as a message.",
    "- Never revert or rewrite the other agent's work without saying so.",
    "",
    "## Asking the user",
    "- When a decision is genuinely the user's to make, call `ask_user(questions)`. The user sees each question in the Dispatch app with 2-4 options to pick (or tick, with `multiSelect`) and can always write their own answer. The call waits for the answers.",
    "- Ask only what you cannot settle from the request, the code or a sensible default.",
    "",
    "## What each agent can use",
    ...agents.flatMap((agent) => [...describeAgent(agent, capabilities.agents[agent]), ""]),
    capabilities.scannedAt ? `Tools last scanned ${capabilities.scannedAt}.` : "Tools have not been scanned yet.",
  ].join("\n");
}
