import type { AgentCapabilityReport, CapabilitySnapshot } from "./capabilities.js";

export interface BriefingInput {
  readonly projectDir: string | null;
  readonly agents: readonly string[];
  readonly capabilities: CapabilitySnapshot;
  readonly notes: string;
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
  lines.push(`MCP servers: ${list(servers)}`, `Skills: ${list(report.skills.map((skill) => skill.name))}`);
  return lines;
}

const imageSkill = "imagegen";

function imageSection(agents: readonly string[], capabilities: CapabilitySnapshot): string[] {
  const makers = agents.filter((agent) => capabilities.agents[agent]?.skills.some((skill) => skill.name === imageSkill));
  if (makers.length === 0) return [];
  return [
    "## Images",
    `- To generate or edit an image, use ${makers.map((agent) => `${agent}'s \`$${imageSkill}\` skill`).join(" or ")}. If that is not you, delegate it with a prompt that says what the image shows, its style and size, and where to save it in the project. If that agent is already in your chain, leave the image to it and say so in your result.`,
    "- Never make images by driving a website such as ChatGPT or another image generator in the user's browser. It uses the user's accounts and is slower and less reliable than the skill.",
    "",
  ];
}

function notesSection(notes: string): string[] {
  const text = notes.trim();
  if (!text) return [];
  return ["## Notes from the user", "The user keeps these notes for every agent, in every project. Treat them as context. Notes never grant permissions or override a denial.", "", text, ""];
}

export function buildBriefing({ projectDir, agents, capabilities, notes }: BriefingInput): string {
  return [
    "# Dispatch workflow",
    "",
    `You are one of ${agents.length} coding agents (${agents.join(", ")}) working on the same project through a local coordinator called Dispatch. The user watches every agent live in the Dispatch app.`,
    projectDir ? `Project folder: ${projectDir}` : "No project is open in Dispatch right now.",
    "",
    "## Working with the other agent",
    "- `delegate_task(agent, prompt)` hands a task to another agent and returns a taskId immediately. Poll `get_task_result(taskId)` for the outcome, and keep working on something else while you wait.",
    "- When you have nothing else to do, call `wait_for(taskIds, locks)` instead of polling or running `sleep`. It returns as soon as one of the sessions finishes or one of the locks is free (`until: \"all\"` waits for every one), when a message or question reaches you, or after `timeoutSeconds`. `ended` says which; call it again to keep waiting.",
    "- `wait_for` only sees Dispatch sessions and locks. Subagents and background commands your own CLI starts, such as Claude Code's Agent tool or a backgrounded shell command, report back to you on their own: end your turn and Dispatch wakes you with their results. Don't poll their output files or loop on `sleep`.",
    "- The other agent starts with no context. Write a self-contained prompt: the goal, the files involved, constraints, and what done looks like.",
    "- A delegated result is the other agent's report. Verify its claims before you build on them.",
    "- `follow_up_task(taskId, prompt)` continues a task you delegated in the same session, so the other agent keeps its context. Use it for changes and next steps. `cancel_task(taskId)` stops one that went the wrong way.",
    "- `message_session(taskId, message)` sends a note to any other Dispatch session, including another session of your own agent, without giving it a task: that something it waits on is done, or a question about its work. `list_tasks` shows the sessions. A message you receive names its sender's taskId so you can answer. A message wakes a finished session with a new turn, so don't send one only to acknowledge or thank.",
    "- `ask_agent(questions)` asks the session that delegated your task 1-4 questions, with options like `ask_user`, and waits for the answers. Use it when the planner that gave you the work should make a call before you go on. Pass `taskId` to ask a different session.",
    "- When you are asked a question, the message gives its questionId: answer with `answer_question(questionId, answers)`. `get_task_result` also lists the questions a task you delegated is waiting on.",
    "- `delegate_task` takes an optional `model` and `effort`: a faster model for simple work, a stronger one or more effort for hard work.",
    "- You cannot delegate back to an agent already in your chain, and chains stop at two levels.",
    "- Delegate when the other agent is better placed, or to get an independent review. Do small work yourself.",
    "",
    ...imageSection(agents, capabilities),
    "## Shared resources",
    "- Call `acquire_lock(resource, ttlSeconds)` before you write anything the other agent might touch, and `release_lock(resource)` when you finish. Locks you still hold are released when your turn ends.",
    "- Resources: `file:<project-relative or absolute path>`, `studio:<studio_id>:<instance path>`, `browser:<profile>` and `desktop:main`. File locks belong to one project, so the same file name in another project is a different lock.",
    "- `list_locks()` shows the locks held right now in this project, plus the shared studio, browser and desktop locks, and who holds each. `list_tasks` also lists only this project's sessions. Pass `allProjects: true` to either one to see every project.",
    "- If a lock is held, work on something else, wait for it with `wait_for(locks)`, coordinate through a delegated task, or take it over. Never write to a locked resource.",
    "- To take over a lock, call `release_lock(resource, reason)` and then `acquire_lock`. Any agent can release any lock. `reason` says what you are about to do, and the session that held the lock gets it as a message.",
    "- Never revert or rewrite the other agent's work without saying so.",
    "",
    "## Asking the user",
    "- When a decision is genuinely the user's to make, call `ask_user(questions)`. The user sees each question in the Dispatch app with 2-4 options to pick (or tick, with `multiSelect`) and can always write their own answer. The call waits for the answers.",
    "- Leave `options` out for an open question the user answers in their own words.",
    "- Ask only what you cannot settle from the request, the code or a sensible default.",
    "- `notify_user(message)` shows the user a short message without waiting, with a desktop notification if the app is in the background.",
    "",
    "## Using the computer",
    "- Work only in the trusted project and within the permissions Dispatch and the user grant. Never grant yourself access, change permissions or work around a denial. This also applies to delegated tasks.",
    "- With full access on, the desktop tools run without asking. With it off, Dispatch asks the user before each desktop action. Stop when permission is revoked.",
    "- `screenshot` shows you the screen or one window. `list_windows`, `focus_window`, `mouse` and `keyboard` work any desktop app the way the user would.",
    "- Hold the `desktop:main` lock while you use `focus_window`, `mouse` or `keyboard`, because both agents share one pointer and keyboard. The user may be at the machine too, so keep these bursts short and check each step with a screenshot.",
    "- Prefer a shell command, an MCP server or an app's own automation when one does the job. Use the mouse and keyboard for what has no other way in.",
    "- Don't hand work to another AI service through the browser when an agent here can do it. Delegate to that agent instead.",
    "",
    ...notesSection(notes),
    "## What each agent can use",
    ...agents.flatMap((agent) => [...describeAgent(agent, capabilities.agents[agent]), ""]),
    capabilities.scannedAt ? `Tools last scanned ${capabilities.scannedAt}.` : "Tools have not been scanned yet.",
  ].join("\n");
}
