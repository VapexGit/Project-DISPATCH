import { readFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { z } from "zod";
import type { AgentEvent } from "../domain/event.js";
import { type AgentLimits, type LimitWindow, limitWindow } from "../domain/limits.js";
import type { LivePhase, LiveUpdate } from "../domain/live.js";
import type { TokenUsage } from "../domain/task.js";
import type { ImageStore } from "../domain/ports.js";
import { agentDoneSummary, backgroundWorkSummary, claudeToolSummary, compactSummary, queuedMessagesSummary } from "./claude-summary.js";
import {
  type WorkflowAgentListener,
  WorkflowRun,
  workflowDescription,
  workflowResult,
  workflowTitle,
  workflowTranscriptDir,
} from "./claude-workflow.js";
import { describeToolName, stringField, summarizeInput } from "./describe.js";
import { hunksToDiff, replacementDiff, wholeFileDiff } from "./diff-text.js";
import { parseJsonLine } from "./process.js";

const contentPartSchema = z.union([
  z.object({ type: z.literal("text"), text: z.string() }),
  z.object({ type: z.literal("tool_use"), id: z.string(), name: z.string(), input: z.unknown() }),
  z.object({
    type: z.literal("tool_result"),
    tool_use_id: z.string(),
    is_error: z.boolean().optional(),
    content: z.unknown(),
  }),
  z.object({ type: z.string() }),
]);

type ContentPart = z.infer<typeof contentPartSchema>;

const blockDeltaSchema = z.object({
  type: z.string(),
  text: z.string().optional(),
  partial_json: z.string().optional(),
  estimated_tokens: z.number().nullish(),
});

type BlockDelta = z.infer<typeof blockDeltaSchema>;

const streamEventSchema = z.union([
  z.object({ type: z.literal("message_start"), message: z.object({ usage: z.unknown() }) }),
  z.object({ type: z.literal("message_delta"), usage: z.unknown() }),
  z.object({ type: z.literal("content_block_start"), content_block: z.object({ type: z.string(), name: z.string().optional() }) }),
  z.object({ type: z.literal("content_block_delta"), delta: blockDeltaSchema }),
  z.object({ type: z.literal("content_block_stop") }),
]);

type StreamEvent = z.infer<typeof streamEventSchema>;

const unifiedWindowSchema = z.object({ utilization: z.number(), resetsAt: z.number() });

type UnifiedWindow = z.infer<typeof unifiedWindowSchema>;

const taskNotificationSchema = z.object({
  type: z.literal("system"),
  subtype: z.literal("task_notification"),
  tool_use_id: z.string(),
  status: z.string(),
  summary: z.string().optional(),
  usage: z.object({ total_tokens: z.number(), tool_uses: z.number(), duration_ms: z.number() }).optional(),
  output_file: z.string().optional(),
  workflow_progress: z.array(z.unknown()).optional(),
});

type TaskNotification = z.infer<typeof taskNotificationSchema>;

const lineSchema = z.union([
  z.object({ type: z.literal("system"), subtype: z.literal("init"), session_id: z.string(), model: z.string().optional() }),
  taskNotificationSchema,
  z.object({
    type: z.literal("system"),
    subtype: z.literal("task_started"),
    tool_use_id: z.string(),
    task_id: z.string(),
    description: z.string().optional(),
  }),
  z.object({
    type: z.literal("system"),
    subtype: z.literal("task_progress"),
    tool_use_id: z.string(),
    usage: z.object({ total_tokens: z.number() }),
    workflow_progress: z.array(z.unknown()).optional(),
  }),
  z.object({ type: z.literal("system"), subtype: z.literal("status"), status: z.string().nullable() }),
  z.object({ type: z.literal("system"), subtype: z.literal("api_retry"), attempt: z.number() }),
  z.object({
    type: z.literal("system"),
    subtype: z.literal("compact_boundary"),
    compact_metadata: z.object({ pre_tokens: z.number(), post_tokens: z.number() }),
  }),
  z.object({
    type: z.literal("rate_limit_event"),
    rate_limit_info: z.object({
      unifiedWindows: z.object({ five_hour: unifiedWindowSchema.optional(), seven_day: unifiedWindowSchema.optional() }).optional(),
    }),
  }),
  z.object({ type: z.literal("control_response"), response: z.object({ response: z.object({ maxTokens: z.number() }) }) }),
  z.object({ type: z.literal("user"), isReplay: z.literal(true), message: z.object({ content: z.unknown() }).optional() }),
  z.object({
    type: z.enum(["assistant", "user"]),
    parent_tool_use_id: z.string().nullable().optional(),
    message: z.object({ content: z.array(contentPartSchema) }),
    tool_use_result: z.unknown().optional(),
  }),
  z.object({
    type: z.literal("stream_event"),
    parent_tool_use_id: z.string().nullable().optional(),
    event: streamEventSchema,
  }),
  z.object({
    type: z.literal("result"),
    subtype: z.string(),
    is_error: z.boolean(),
    result: z.string().optional(),
    usage: z.unknown().optional(),
    model_usage_since_last_result: z.unknown().optional(),
  }),
  z.object({ type: z.string() }),
]);

const fileResultSchema = z.object({
  type: z.string().optional(),
  content: z.string().optional(),
  structuredPatch: z
    .array(
      z.object({
        oldStart: z.number(),
        oldLines: z.number(),
        newStart: z.number(),
        newLines: z.number(),
        lines: z.array(z.string()),
      }),
    )
    .optional(),
});

const apiUsageSchema = z.object({
  input_tokens: z.number().default(0),
  cache_creation_input_tokens: z.number().default(0),
  cache_read_input_tokens: z.number().default(0),
  output_tokens: z.number().default(0),
});

const modelUsageSchema = z.record(
  z.string(),
  z.object({ inputTokens: z.number(), outputTokens: z.number(), cacheCreationInputTokens: z.number() }),
);

const noUsage: TokenUsage = { input: 0, output: 0 };
const charsPerToken = 4;

function tokensOf(usage: unknown): TokenUsage {
  const parsed = apiUsageSchema.safeParse(usage);
  if (!parsed.success) return noUsage;
  const { input_tokens, cache_creation_input_tokens, output_tokens } = parsed.data;
  return { input: input_tokens + cache_creation_input_tokens, output: output_tokens };
}

function contextOf(usage: unknown): number {
  const parsed = apiUsageSchema.safeParse(usage);
  if (!parsed.success) return 0;
  const { input_tokens, cache_creation_input_tokens, cache_read_input_tokens } = parsed.data;
  return input_tokens + cache_creation_input_tokens + cache_read_input_tokens;
}

function addUsage(a: TokenUsage, b: TokenUsage): TokenUsage {
  return { input: a.input + b.input, output: a.output + b.output };
}

function allModelsTokens(modelUsage: unknown, mainThreadUsage: unknown): TokenUsage {
  const parsed = modelUsageSchema.safeParse(modelUsage);
  if (!parsed.success) return tokensOf(mainThreadUsage);
  return Object.values(parsed.data).reduce(
    (total, model) =>
      addUsage(total, {
        input: model.inputTokens + model.cacheCreationInputTokens,
        output: model.outputTokens,
      }),
    noUsage,
  );
}

function unifiedWindow(window: UnifiedWindow | undefined): LimitWindow | null {
  return window ? limitWindow(window.utilization * 100, window.resetsAt) : null;
}

const imagePartSchema = z.object({
  type: z.literal("image"),
  source: z.object({ type: z.literal("base64"), media_type: z.string(), data: z.string() }),
});

const backgroundInputSchema = z.object({ run_in_background: z.literal(true) });

const asyncLaunchSchema = z.object({ status: z.literal("async_launched") });

const imageSourceNote = /^\[Image: source: .*\]$/gm;

const commandTools = new Set(["Bash", "PowerShell"]);
const fileTools = new Set(["Edit", "Write", "MultiEdit", "NotebookEdit"]);
const thinkingBlocks = new Set(["thinking", "redacted_thinking"]);
const agentTools = new Set(["Task", "Agent"]);

export interface ClaudeOutcome {
  readonly isError: boolean;
  readonly subtype: string;
  readonly result: string;
}

function textOf(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => (typeof part === "object" && part && "text" in part ? String(part.text) : ""))
      .filter(Boolean)
      .join("\n");
  }
  return JSON.stringify(content);
}

function mergedCount(echo: string, sent: readonly string[]): number {
  let rest = echo.trim();
  let count = 0;
  for (const text of sent) {
    const message = text.trim();
    const after = rest.slice(message.length);
    if (!rest.startsWith(message) || (after && !/^\s/.test(after))) break;
    rest = after.trimStart();
    count++;
  }
  return count;
}

function writtenLength(part: ContentPart): number {
  if ("text" in part) return part.text.length;
  return "input" in part ? JSON.stringify(part.input ?? null).length : 0;
}

function imagesOf(content: unknown): z.infer<typeof imagePartSchema>["source"][] {
  if (!Array.isArray(content)) return [];
  return content.flatMap((part) => {
    const parsed = imagePartSchema.safeParse(part);
    return parsed.success ? [parsed.data.source] : [];
  });
}

const replacementSchema = z.object({ old_string: z.string(), new_string: z.string() });
const editInputSchema = replacementSchema.extend({ file_path: z.string() });
const multiEditInputSchema = z.object({ file_path: z.string(), edits: z.array(replacementSchema) });
const writeInputSchema = z.object({ file_path: z.string(), content: z.string() });

export type ReadText = (path: string) => string | null;

function readTextFile(path: string): string | null {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return null;
  }
}

function inputDiff(input: unknown, cwd: string, readText: ReadText): string {
  const write = writeInputSchema.safeParse(input);
  if (write.success) return wholeFileDiff(write.data.content, "add");
  const edit = editInputSchema.safeParse(input);
  const multi = multiEditInputSchema.safeParse(input);
  const filePath = edit.data?.file_path ?? multi.data?.file_path;
  if (!filePath) return "";
  const fileText = readText(isAbsolute(filePath) ? filePath : join(cwd, filePath));
  const replacements = edit.data ? [edit.data] : (multi.data?.edits ?? []);
  return replacements
    .map((replacement) => replacementDiff(replacement.old_string, replacement.new_string, fileText))
    .filter(Boolean)
    .join("\n");
}

function diffOf(toolResult: unknown): string {
  const parsed = fileResultSchema.safeParse(toolResult);
  if (!parsed.success) return "";
  const { type, content, structuredPatch = [] } = parsed.data;
  if (structuredPatch.length > 0) return hunksToDiff(structuredPatch);
  return type === "create" && content ? wholeFileDiff(content, "add") : "";
}

interface PendingSend {
  readonly input: unknown;
  readonly summary: string;
  readonly parent: string | undefined;
}

interface PendingWorkflowResult {
  readonly event: AgentEvent;
  readonly parent: string | undefined;
  readonly outputFile: string;
}

interface Revival {
  readonly ref: string;
  readonly agentId: string;
}

const sendMessageTool = "SendMessage";
const workflowTool = "Workflow";

export class ClaudeStreamParser {
  private outcomeValue: ClaudeOutcome | null = null;
  private awaitingResult = true;
  private readonly untakenMessages: string[] = [];
  private turnStartClaim: string | null = null;
  private readonly fileInputs = new Map<string, unknown>();
  private readonly agentParents = new Map<string, string | undefined>();
  private readonly toolNames = new Map<string, string>();
  private readonly backgroundAgentReplies = new Map<string, string>();
  private readonly backgroundShells = new Set<string>();
  private readonly taskNames = new Map<string, string>();
  private readonly subagentTokens = new Map<string, number>();
  private readonly agentTitles = new Map<string, string>();
  private readonly streamedRefs = new Map<string, string>();
  private readonly pendingSends = new Map<string, PendingSend>();
  private readonly revivedParents = new Map<string, string>();
  private readonly unmatchedRevivals: Revival[] = [];
  private readonly workflows = new Map<string, WorkflowRun>();
  private pendingResults: readonly PendingWorkflowResult[] = [];
  private finishedTurns: TokenUsage = noUsage;
  private currentTurn: TokenUsage = noUsage;
  private openMessage: TokenUsage = noUsage;
  private messageEstimate = 0;
  private subagentEstimate = 0;
  private contextUsed: number | null = null;
  private contextLimit: number | null = null;
  private phase: LivePhase = "requesting";
  private thinkingSince: number | null = null;

  constructor(
    private readonly cwd: string,
    private readonly images: ImageStore,
    private readonly onEvent: (event: AgentEvent) => void,
    private readonly onSession: (sessionId: string, model: string | null) => void,
    private readonly onUsage: (usage: TokenUsage) => void = () => {},
    private readonly onLive: (update: LiveUpdate) => void = () => {},
    private readonly onLimits: (limits: AgentLimits) => void = () => {},
    private readonly readText: ReadText = readTextFile,
    private readonly now: () => number = Date.now,
    private readonly onWorkflowAgent: WorkflowAgentListener = () => {},
  ) {}

  get outcome(): ClaudeOutcome | null {
    return this.outcomeValue;
  }

  get done(): boolean {
    return (
      this.outcomeValue !== null &&
      !this.awaitingResult &&
      this.untakenMessages.length === 0 &&
      this.backgroundAgentReplies.size === 0 &&
      this.backgroundShells.size === 0
    );
  }

  messageSent(text: string): void {
    this.untakenMessages.push(text);
  }

  push(line: string): void {
    this.settleWorkflowResults(false);
    const parsed = lineSchema.safeParse(parseJsonLine(line));
    if (!parsed.success) return;
    const event = parsed.data;

    if ("session_id" in event) {
      this.onSession(event.session_id, event.model ?? null);
      this.turnStarted();
      return;
    }

    if ("isReplay" in event) {
      this.messageReplayed(event.message ? textOf(event.message.content) : "");
      return;
    }

    if ("task_id" in event) {
      if (event.description) this.taskNames.set(event.task_id, event.description);
      this.startBackgroundTask(event.tool_use_id, event.task_id);
      return;
    }

    if ("tool_use_id" in event) {
      if (event.subtype === "task_progress") {
        this.subagentTokens.set(event.tool_use_id, event.usage.total_tokens);
        this.trackWorkflow(event.tool_use_id, event.workflow_progress, false);
        this.reportUsage(this.confirmedUsage());
        return;
      }
      const workflow = this.workflows.get(event.tool_use_id);
      if (workflow) {
        this.finishWorkflow(workflow, event);
        return;
      }
      if (this.backgroundShells.delete(event.tool_use_id)) {
        this.finishShell(event);
        return;
      }
      const reply = this.backgroundAgentReplies.get(event.tool_use_id);
      if (reply === undefined) return;
      this.backgroundAgentReplies.delete(event.tool_use_id);
      this.awaitingResult = true;
      const ref = event.tool_use_id;
      const parent = this.agentParents.get(ref);
      const done = event.usage
        ? { title: agentDoneSummary(event.usage.tool_uses, event.usage.total_tokens, event.usage.duration_ms) }
        : {};
      if (event.status === "completed") this.emit({ kind: "output", text: reply || (event.summary ?? ""), ref, long: true, ...done }, parent);
      else if (event.status === "stopped") this.emit({ kind: "error", text: "Agent stopped", ref }, parent);
      else this.emit({ kind: "error", text: event.summary ?? `Agent ${event.status}`, ref }, parent);
      return;
    }

    if ("status" in event) {
      if (event.status === "requesting" || event.status === "compacting") this.live({ phase: event.status, fresh: true });
      return;
    }

    if ("attempt" in event) {
      this.live({ phase: "retrying", detail: `attempt ${event.attempt}` });
      return;
    }

    if ("compact_metadata" in event) {
      const { pre_tokens, post_tokens } = event.compact_metadata;
      this.contextUsed = post_tokens;
      this.onEvent({ kind: "status", text: compactSummary(pre_tokens, post_tokens) });
      this.reportUsage(this.confirmedUsage());
      return;
    }

    if ("rate_limit_info" in event) {
      const windows = event.rate_limit_info.unifiedWindows;
      if (windows) this.onLimits({ session: unifiedWindow(windows.five_hour), weekly: unifiedWindow(windows.seven_day) });
      return;
    }

    if ("response" in event) {
      this.contextLimit = event.response.response.maxTokens;
      return;
    }

    if ("message" in event) {
      const parent = this.streamedParent(event.parent_tool_use_id ?? undefined);
      const toolResult = "tool_use_result" in event ? event.tool_use_result : undefined;
      const fromAssistant = event.type === "assistant";
      for (const part of event.message.content) this.handlePart(part, parent, toolResult, fromAssistant);
      if (parent && fromAssistant) this.countSubagentMessage(event.message.content);
      return;
    }

    if ("event" in event) {
      if (!event.parent_tool_use_id) this.handleStream(event.event);
      return;
    }

    if ("is_error" in event) {
      this.outcomeValue = { isError: event.is_error, subtype: event.subtype, result: event.result ?? "" };
      this.awaitingResult = false;
      this.turnStartClaim = null;
      this.finishedTurns = addUsage(this.finishedTurns, allModelsTokens(event.model_usage_since_last_result, event.usage));
      this.currentTurn = noUsage;
      this.openMessage = noUsage;
      this.messageEstimate = 0;
      this.subagentEstimate = 0;
      this.reportUsage(this.finishedTurns);
      this.reportWaiting();
    }
  }

  private handleStream(event: StreamEvent): void {
    if (event.type === "message_start") this.startMessage(event.message.usage);
    else if (event.type === "message_delta") this.countMessage(event.usage);
    else if (event.type === "content_block_start") this.startBlock(event.content_block.type, event.content_block.name);
    else if (event.type === "content_block_stop") this.finishThinking();
    else this.handleDelta(event.delta);
  }

  private handleDelta(delta: BlockDelta): void {
    if (delta.type === "text_delta" && delta.text) {
      this.messageEstimate += delta.text.length / charsPerToken;
      this.live({ phase: "writing", delta: delta.text });
    } else if (delta.partial_json) {
      this.messageEstimate += delta.partial_json.length / charsPerToken;
      this.live({ phase: this.phase });
    } else if (delta.estimated_tokens) {
      this.messageEstimate += delta.estimated_tokens;
      this.live({ phase: this.phase });
    }
  }

  private startBlock(type: string, name: string | undefined): void {
    if (type === "text") {
      this.live({ phase: "writing", fresh: true });
    } else if (type === "tool_use") {
      this.live({ phase: "tool", detail: describeToolName(name ?? "tool"), fresh: true });
    } else if (thinkingBlocks.has(type)) {
      this.thinkingSince = this.now();
      this.live({ phase: "thinking", fresh: true });
    }
  }

  private live(update: LiveUpdate): void {
    this.phase = update.phase;
    this.onLive({ ...update, tokens: this.liveOutput() });
  }

  private liveOutput(): number {
    return Math.round(this.confirmedUsage().output + this.messageEstimate + this.subagentEstimate);
  }

  private countSubagentMessage(content: readonly ContentPart[]): void {
    this.subagentEstimate += content.reduce((length, part) => length + writtenLength(part), 0) / charsPerToken;
    this.live({ phase: this.phase });
  }

  private finishThinking(): void {
    if (this.thinkingSince === null) return;
    const seconds = Math.round((this.now() - this.thinkingSince) / 1000);
    this.thinkingSince = null;
    if (seconds >= 1) this.onEvent({ kind: "thinking", text: `Thought for ${seconds}s` });
  }

  private startMessage(usage: unknown): void {
    this.openMessage = { input: tokensOf(usage).input, output: 0 };
    this.contextUsed = contextOf(usage);
    this.messageEstimate = 0;
    this.reportUsage(this.confirmedUsage());
  }

  private countMessage(usage: unknown): void {
    this.currentTurn = addUsage(this.currentTurn, tokensOf(usage));
    this.openMessage = noUsage;
    this.messageEstimate = 0;
    this.reportUsage(this.confirmedUsage());
  }

  private confirmedUsage(): TokenUsage {
    return addUsage(addUsage(this.finishedTurns, this.currentTurn), this.openMessage);
  }

  private reportUsage(usage: TokenUsage): void {
    const subagents = this.subagentTokens.size > 0 ? { subagents: Object.fromEntries(this.subagentTokens) } : {};
    const context = this.contextUsed !== null && this.contextLimit !== null ? { context: { used: this.contextUsed, limit: this.contextLimit } } : {};
    this.onUsage({ ...usage, ...subagents, ...context });
  }

  reportUnfinishedUsage(): void {
    if (this.openMessage === noUsage && this.subagentEstimate === 0) return;
    this.reportUsage({ ...this.confirmedUsage(), output: this.liveOutput() });
  }

  finish(): void {
    this.settleWorkflowResults(true);
    for (const ref of this.backgroundAgentReplies.keys()) {
      this.emit({ kind: "error", text: "Stopped: Claude exited before this agent finished", ref }, this.agentParents.get(ref));
    }
    this.backgroundAgentReplies.clear();
    this.backgroundShells.clear();
    for (const [ref, send] of this.pendingSends) {
      this.emit({ kind: "tool", title: describeToolName(sendMessageTool), text: send.summary, ref }, send.parent);
    }
    this.pendingSends.clear();
  }

  private emit(event: AgentEvent, parent: string | undefined): void {
    this.onEvent(parent ? { ...event, parent } : event);
  }

  private trackWorkflow(ref: string, progress: readonly unknown[] | undefined, ended: boolean): void {
    const workflow = this.workflows.get(ref);
    if (!workflow || !progress) return;
    const { events, tokens } = workflow.update(progress, ended);
    for (const [agentId, total] of tokens) this.subagentTokens.set(agentId, total);
    for (const event of events) this.onEvent(event);
  }

  private finishWorkflow(workflow: WorkflowRun, notice: TaskNotification): void {
    const { ref, parent } = workflow;
    this.trackWorkflow(ref, notice.workflow_progress ?? [], true);
    this.workflows.delete(ref);
    this.backgroundAgentReplies.delete(ref);
    this.awaitingResult = true;
    if (notice.status === "completed") {
      const done = notice.usage ? { title: agentDoneSummary(notice.usage.tool_uses, notice.usage.total_tokens, notice.usage.duration_ms) } : {};
      const event: AgentEvent = { kind: "output", text: notice.summary ?? "", ref, long: true, ...done };
      if (!notice.output_file) this.emit(event, parent);
      else {
        this.pendingResults = [...this.pendingResults, { event, parent, outputFile: notice.output_file }];
        this.settleWorkflowResults(false);
      }
    } else if (notice.status === "stopped") this.emit({ kind: "error", text: "Workflow stopped", ref }, parent);
    else this.emit({ kind: "error", text: notice.summary ?? `Workflow ${notice.status}`, ref }, parent);
    this.reportUsage(this.confirmedUsage());
  }

  private settleWorkflowResults(final: boolean): void {
    if (this.pendingResults.length === 0) return;
    this.pendingResults = this.pendingResults.filter(({ event, parent, outputFile }) => {
      const result = workflowResult(this.readText(outputFile));
      if (result === undefined && !final) return true;
      this.emit(result === undefined ? event : { ...event, text: result }, parent);
      return false;
    });
  }

  private startBackgroundTask(ref: string, agentId: string): void {
    if (this.workflows.has(ref)) return;
    const send = this.pendingSends.get(ref);
    if (!send) {
      if (!this.agentParents.has(ref)) {
        this.backgroundShells.add(ref);
        this.onEvent({ kind: "handle", text: agentId, ref });
        return;
      }
      this.streamedRefs.set(agentId, ref);
      this.emit({ kind: "handle", text: agentId, ref }, this.agentParents.get(ref));
      return;
    }
    this.pendingSends.delete(ref);
    this.backgroundAgentReplies.set(ref, "");
    this.agentParents.set(ref, send.parent);
    const streamed = this.streamedRefs.get(agentId);
    const title = (streamed && this.agentTitles.get(streamed)) || "agent";
    this.agentTitles.set(ref, title);
    this.emit({ kind: "agent", title, text: stringField(send.input, "message") ?? send.summary, ref }, send.parent);
    this.emit({ kind: "handle", text: agentId, ref }, send.parent);
    if (streamed) this.revivedParents.set(streamed, ref);
    else this.unmatchedRevivals.push({ ref, agentId });
  }

  private reportWaiting(): void {
    const backgroundWork = backgroundWorkSummary(this.backgroundAgentReplies.size, this.backgroundShells.size);
    const waitingFor = backgroundWork || (this.untakenMessages.length > 0 ? queuedMessagesSummary(this.untakenMessages.length) : "");
    const waitingOn = [...this.backgroundAgentReplies.keys(), ...this.backgroundShells];
    if (waitingFor) this.live({ phase: "waiting", detail: waitingFor, fresh: true, waitingOn });
  }

  private turnStarted(): void {
    const claimed = this.untakenMessages.shift();
    if (claimed !== undefined) this.turnStartClaim = claimed;
    this.awaitingResult = true;
  }

  private messageReplayed(echo: string): void {
    const claimed = this.turnStartClaim === null ? [] : [this.turnStartClaim];
    const merged = Math.max(1, mergedCount(echo, [...claimed, ...this.untakenMessages]));
    this.untakenMessages.splice(0, merged - claimed.length);
    this.turnStartClaim = null;
    this.awaitingResult = true;
  }

  private finishShell(notice: TaskNotification): void {
    const stopped = notice.status === "stopped";
    if (!stopped) this.awaitingResult = true;
    if (notice.summary) {
      const label = this.toolNames.get(notice.tool_use_id) === "Monitor" ? "Monitor" : "Background command";
      this.onEvent({ kind: "status", text: stopped ? `${label} "${notice.summary}" stopped` : notice.summary });
    }
    if (stopped && !this.awaitingResult) this.reportWaiting();
  }

  private taskName(input: unknown): string | undefined {
    const taskId = stringField(input, "task_id");
    return taskId ? this.taskNames.get(taskId) : undefined;
  }

  private streamedParent(raw: string | undefined): string | undefined {
    if (!raw) return undefined;
    const revived = this.revivedParents.get(raw);
    if (revived) return revived;
    if (this.agentParents.has(raw)) return raw;
    const revival = this.unmatchedRevivals.shift();
    if (!revival) return raw;
    this.revivedParents.set(raw, revival.ref);
    this.streamedRefs.set(revival.agentId, raw);
    return revival.ref;
  }

  private handlePart(part: ContentPart, parent: string | undefined, toolResult: unknown, fromAssistant: boolean): void {
    if (part.type === "text" && "text" in part) {
      if (!fromAssistant) return;
      if (parent && this.backgroundAgentReplies.has(parent)) this.backgroundAgentReplies.set(parent, part.text);
      this.emit({ kind: "message", text: part.text }, parent);
      return;
    }

    if ("name" in part) {
      const ref = part.id;
      this.toolNames.set(ref, part.name);
      const summary = this.taskName(part.input) ?? summarizeInput(part.input, this.cwd);
      if (agentTools.has(part.name)) {
        const title = stringField(part.input, "subagent_type") ?? "agent";
        const text = stringField(part.input, "description") ?? summary;
        if (backgroundInputSchema.safeParse(part.input).success) this.backgroundAgentReplies.set(ref, "");
        this.agentParents.set(ref, parent);
        this.agentTitles.set(ref, title);
        this.emit({ kind: "agent", title, text, ref }, parent);
      } else if (part.name === workflowTool) {
        this.workflows.set(ref, new WorkflowRun(ref, parent, this.onWorkflowAgent));
        this.emit({ kind: "agent", title: workflowTitle, text: workflowDescription(part.input) ?? summary, ref }, parent);
      } else if (part.name === sendMessageTool) {
        this.pendingSends.set(ref, { input: part.input, summary, parent });
      } else if (commandTools.has(part.name)) {
        this.emit({ kind: "command", title: part.name, text: summary, ref }, parent);
      } else if (fileTools.has(part.name)) {
        this.fileInputs.set(ref, part.input);
        this.emit({ kind: "file", title: part.name, text: summary, ref }, parent);
      } else {
        this.emit({ kind: "tool", title: describeToolName(part.name), text: summary, ref }, parent);
      }
      return;
    }

    if ("tool_use_id" in part) {
      const ref = part.tool_use_id;
      const send = this.pendingSends.get(ref);
      if (send) {
        this.pendingSends.delete(ref);
        this.emit({ kind: "tool", title: describeToolName(sendMessageTool), text: send.summary, ref }, send.parent);
      }
      if (!part.is_error && asyncLaunchSchema.safeParse(toolResult).success) {
        const transcriptDir = workflowTranscriptDir(toolResult);
        if (transcriptDir) this.workflows.get(ref)?.transcriptsIn(transcriptDir);
        if (!this.backgroundAgentReplies.has(ref)) this.backgroundAgentReplies.set(ref, "");
        return;
      }
      if (this.backgroundAgentReplies.has(ref)) {
        if (!part.is_error) return;
        this.backgroundAgentReplies.delete(ref);
      }
      const input = this.fileInputs.get(ref);
      const diff = !part.is_error && this.fileInputs.has(ref) ? diffOf(toolResult) || inputDiff(input, this.cwd, this.readText) : "";
      if (diff) {
        this.emit({ kind: "diff", text: diff, ref }, parent);
        return;
      }
      const pictures = imagesOf(part.content).flatMap((image) => this.images.save(image.data, image.media_type) ?? []);
      for (const path of pictures) this.emit({ kind: "picture", text: path, ref }, parent);
      const text = textOf(part.content).replace(imageSourceNote, "").trim();
      if (pictures.length > 0 && !text) return;
      const tool = this.toolNames.get(ref) ?? "";
      const title = part.is_error ? undefined : claudeToolSummary(tool, toolResult);
      const report = agentTools.has(tool) ? { long: true } : {};
      this.emit({ kind: part.is_error ? "error" : "output", text, ref, ...report, ...(title ? { title } : {}) }, parent);
    }
  }
}
