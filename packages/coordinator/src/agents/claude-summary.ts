import { z } from "zod";

const readSchema = z.object({ file: z.object({ numLines: z.number() }) });
const globSchema = z.object({ numFiles: z.number() });
const grepSchema = z.object({
  mode: z.string().optional(),
  numFiles: z.number(),
  numLines: z.number().optional(),
  numMatches: z.number().optional(),
});
const webSearchSchema = z.object({ searchCount: z.number().optional(), durationSeconds: z.number() });
const backgroundCommandSchema = z.object({ backgroundTaskId: z.string() });
const monitorSchema = z.object({ taskId: z.string(), timeoutMs: z.number() });
const webFetchSchema = z.object({ bytes: z.number(), code: z.number(), codeText: z.string() });

function count(amount: number, one: string, many = `${one}s`): string {
  return `${amount} ${amount === 1 ? one : many}`;
}

function size(bytes: number): string {
  if (bytes < 1024) return `${bytes} bytes`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)}KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)}MB`;
}

function tokens(amount: number): string {
  return amount < 1000 ? `${amount} tokens` : `${(amount / 1000).toFixed(1)}k tokens`;
}

function elapsed(ms: number): string {
  const seconds = ms / 1000;
  if (seconds < 60) return `${seconds.toFixed(1)}s`;
  const whole = Math.round(seconds);
  return `${Math.floor(whole / 60)}m ${whole % 60}s`;
}

export function compactSummary(before: number, after: number): string {
  return `Compacted the conversation from ${tokens(before)} to ${tokens(after)}`;
}

export function backgroundWorkSummary(agents: number, shells: number): string {
  const parts = [agents > 0 ? count(agents, "agent") : "", shells > 0 ? count(shells, "background command") : ""];
  return parts.filter(Boolean).join(" and ");
}

export function queuedMessagesSummary(messages: number): string {
  return count(messages, "queued message");
}

export function agentDoneSummary(toolUses: number, totalTokens: number, durationMs: number): string {
  return `Done (${count(toolUses, "tool use")} · ${tokens(totalTokens)} · ${elapsed(durationMs)})`;
}

const agentResultSchema = z.object({ totalToolUseCount: z.number(), totalTokens: z.number(), totalDurationMs: z.number() });

function agentSummary(result: unknown): string | undefined {
  const parsed = agentResultSchema.safeParse(result);
  if (!parsed.success) return undefined;
  return agentDoneSummary(parsed.data.totalToolUseCount, parsed.data.totalTokens, parsed.data.totalDurationMs);
}

function backgroundCommandSummary(result: unknown): string | undefined {
  return backgroundCommandSchema.safeParse(result).success ? "Running in the background" : undefined;
}

function grepSummary({ mode, numFiles, numLines, numMatches }: z.infer<typeof grepSchema>): string {
  if (mode === "content" && numLines !== undefined) return `Found ${count(numLines, "line")}`;
  if (mode === "count" && numMatches !== undefined) {
    return `Found ${count(numMatches, "match", "matches")} across ${count(numFiles, "file")}`;
  }
  return `Found ${count(numFiles, "file")}`;
}

const summarizers: Readonly<Record<string, (result: unknown) => string | undefined>> = {
  Agent: agentSummary,
  Task: agentSummary,
  Bash: backgroundCommandSummary,
  PowerShell: backgroundCommandSummary,
  Monitor: (result) => (monitorSchema.safeParse(result).success ? "Watching in the background" : undefined),
  Read: (result) => {
    const parsed = readSchema.safeParse(result);
    return parsed.success ? `Read ${count(parsed.data.file.numLines, "line")}` : undefined;
  },
  Glob: (result) => {
    const parsed = globSchema.safeParse(result);
    return parsed.success ? `Found ${count(parsed.data.numFiles, "file")}` : undefined;
  },
  Grep: (result) => {
    const parsed = grepSchema.safeParse(result);
    return parsed.success ? grepSummary(parsed.data) : undefined;
  },
  WebSearch: (result) => {
    const parsed = webSearchSchema.safeParse(result);
    if (!parsed.success) return undefined;
    const { searchCount = 1, durationSeconds } = parsed.data;
    return `Did ${count(searchCount, "search", "searches")} in ${Math.round(durationSeconds)}s`;
  },
  WebFetch: (result) => {
    const parsed = webFetchSchema.safeParse(result);
    return parsed.success ? `Received ${size(parsed.data.bytes)} (${parsed.data.code} ${parsed.data.codeText})` : undefined;
  },
};

export function claudeToolSummary(tool: string, result: unknown): string | undefined {
  return summarizers[tool]?.(result);
}
