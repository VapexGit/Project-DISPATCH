import { z } from "zod";
import type { TaskEvent, TokenUsage } from "./api";
import { tokenCount } from "./format";

export interface CallLine {
  readonly verb: string;
  readonly detail: string;
  readonly wrapped: boolean;
}

export interface SummaryPart {
  readonly text: string;
  readonly tone?: "added" | "removed";
}

export interface BannerInfo {
  readonly version: string | null;
  readonly model: string | null;
  readonly modelLabel: string | null;
  readonly effort: string | null;
  readonly cwd: string | null;
}

export interface CliLook {
  readonly id: string;
  readonly bullet: string;
  readonly elbow: string;
  readonly caret: string;
  readonly mode: string;
  readonly askingMode: string;
  readonly hearsMidTurn: boolean;
  readonly skillSigil: string;
  banner(info: BannerInfo): readonly string[];
  call(event: TaskEvent): CallLine;
  diffSummary(call: TaskEvent, added: number, removed: number): readonly SummaryPart[] | null;
  working(elapsed: string | null, tick: number, tokens: string | null, activity?: string): string;
  turnUsage(took: string | null, usage: TokenUsage): string;
}

const claudeSpinner = ["·", "✢", "✳", "✶", "✻", "✽"];
const claudeFileVerbs: Readonly<Record<string, string>> = { Edit: "Updated", MultiEdit: "Updated" };
const codexFileVerbs: Readonly<Record<string, string>> = { Add: "Added", Update: "Edited", Delete: "Deleted" };

function present(lines: readonly (string | null)[]): string[] {
  return lines.filter((line): line is string => Boolean(line));
}

export function liveTokens(output: number, subagentTokens: number | null): string | null {
  if (subagentTokens !== null) return `${tokenCount(subagentTokens)} tokens`;
  return output > 0 ? `↓ ${tokenCount(output)} tokens` : null;
}

function count(amount: number, one: string): string {
  return `${amount} ${amount === 1 ? one : `${one}s`}`;
}

const claudeSearchTools = new Set(["Grep", "Glob"]);

const toolInputSchema = z.record(z.string(), z.unknown());

function toolInput(detail: string): Record<string, unknown> | undefined {
  if (!detail.startsWith("{")) return undefined;
  try {
    return toolInputSchema.safeParse(JSON.parse(detail)).data;
  } catch {
    return undefined;
  }
}

function claudeArgs(detail: string): string {
  const input = toolInput(detail);
  if (!input) return detail;
  return Object.entries(input)
    .map(([key, value]) => `${key}: ${JSON.stringify(value)}`)
    .join(", ");
}

function claudeToolCall(title: string, detail: string): CallLine {
  if (claudeSearchTools.has(title)) return { verb: "Search", detail: `pattern: "${detail}"`, wrapped: true };
  if (title === "WebSearch") return { verb: "Web Search", detail: `"${detail}"`, wrapped: true };
  if (title === "WebFetch") return { verb: "Fetch", detail, wrapped: true };
  const skill = title === "Skill" ? toolInput(detail)?.["skill"] : undefined;
  if (typeof skill === "string") return { verb: "Skill", detail: skill, wrapped: true };
  return { verb: claudeToolName(title), detail: claudeArgs(detail), wrapped: true };
}

function claudeToolName(title: string): string {
  const [server, ...tool] = title.split(".");
  return tool.length > 0 ? `${server} - ${tool.join(".")} (MCP)` : title;
}

const claudeLook: CliLook = {
  id: "claude",
  bullet: "⏺",
  elbow: "⎿",
  caret: ">",
  mode: "⏵⏵ bypass permissions on",
  askingMode: "⏵⏵ accept edits on",
  hearsMidTurn: true,
  skillSigil: "/",
  banner: ({ version, modelLabel, effort, cwd }) =>
    present([`✻ Claude Code${version ? ` v${version}` : ""}`, present([modelLabel, effort]).join(" · "), cwd]),
  call: (event) => {
    const title = event.title ?? event.kind;
    if (event.kind === "agent") return { verb: title, detail: event.text, wrapped: true };
    if (event.kind === "file") return { verb: claudeFileVerbs[title] ?? title, detail: event.text, wrapped: true };
    if (event.kind === "tool") return claudeToolCall(title, event.text);
    return { verb: title, detail: event.text, wrapped: true };
  },
  diffSummary: (call, added, removed) =>
    call.title === "Write" && removed === 0
      ? [{ text: `Wrote ${count(added, "line")} to ${call.text}` }]
      : [
          { text: "with " },
          { text: count(added, "addition"), tone: "added" },
          { text: " and " },
          { text: count(removed, "removal"), tone: "removed" },
        ],
  working: (elapsed, tick, tokens, activity = "Working") => {
    const details = present([elapsed, tokens, elapsed && "esc to interrupt"]);
    return `${claudeSpinner[tick % claudeSpinner.length]} ${activity}…${details.length > 0 ? ` (${details.join(" · ")})` : ""}`;
  },
  turnUsage: (took, usage) =>
    present([took ? `✻ Worked for ${took}` : "✻ Done", `↑ ${tokenCount(usage.input)} ↓ ${tokenCount(usage.output)} tokens`]).join(" · "),
};

const codexLook: CliLook = {
  id: "codex",
  bullet: "•",
  elbow: "└",
  caret: "›",
  mode: "full access · no sandbox",
  askingMode: "asks before commands",
  hearsMidTurn: true,
  skillSigil: "$",
  banner: ({ version, model, effort, cwd }) => [
    `>_ OpenAI Codex${version ? ` (v${version})` : ""}`,
    "",
    `model:     ${present([model ?? "default", effort]).join(" ")}`,
    ...present([cwd && `directory: ${cwd}`]),
  ],
  call: (event) => {
    const title = event.title ?? event.kind;
    if (event.kind === "command") return { verb: "Ran", detail: event.text, wrapped: false };
    if (event.kind === "file") return { verb: codexFileVerbs[title] ?? "Edited", detail: event.text, wrapped: false };
    if (event.kind === "tool") return { verb: "Called", detail: `${title}(${event.text})`, wrapped: false };
    return { verb: title, detail: event.text, wrapped: false };
  },
  diffSummary: () => null,
  working: (elapsed, _tick, tokens, activity = "Working") => {
    const details = present([elapsed, tokens, elapsed && "esc to interrupt"]);
    return `${activity}${details.length > 0 ? ` (${details.join(" • ")})` : ""}`;
  },
  turnUsage: (_took, { input, output }) =>
    `Token usage: total=${tokenCount(input + output)} input=${tokenCount(input)} output=${tokenCount(output)}`,
};

function genericLook(agent: string): CliLook {
  return {
    ...claudeLook,
    id: agent,
    mode: "full access on",
    askingMode: "asks before commands",
    hearsMidTurn: false,
    banner: ({ version, modelLabel, effort, cwd }) =>
      present([`${agent}${version ? ` v${version}` : ""}`, present([modelLabel, effort]).join(" · "), cwd]),
    working: (elapsed, _tick, _tokens, activity = "Working") => `${activity}…${elapsed ? ` (${elapsed})` : ""}`,
  };
}

export function lookFor(agent: string): CliLook {
  if (agent === "claude") return claudeLook;
  if (agent === "codex") return codexLook;
  return genericLook(agent);
}
