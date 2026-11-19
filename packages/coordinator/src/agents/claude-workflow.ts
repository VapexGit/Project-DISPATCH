import { z } from "zod";
import type { AgentEvent } from "../domain/event.js";
import { agentDoneSummary } from "./claude-summary.js";
import { stringField } from "./describe.js";
import { parseJsonLine } from "./process.js";

const phaseSchema = z.object({ type: z.literal("workflow_phase"), index: z.number(), title: z.string() });

const agentSchema = z.object({
  type: z.literal("workflow_agent"),
  agentId: z.string(),
  label: z.string(),
  state: z.string(),
  phaseIndex: z.number().optional(),
  promptPreview: z.string().optional(),
  resultPreview: z.string().optional(),
  tokens: z.number().optional(),
  toolCalls: z.number().optional(),
  durationMs: z.number().optional(),
});

type WorkflowAgent = z.infer<typeof agentSchema>;

const outputFileSchema = z.object({ result: z.unknown() });

const transcriptLineSchema = z.object({ type: z.enum(["assistant", "user"]), message: z.unknown(), toolUseResult: z.unknown().optional() });

const launchSchema = z.object({ status: z.literal("async_launched"), transcriptDir: z.string() });

export type WorkflowAgentListener = (transcriptDir: string, agentId: string) => void;

const failedStates = new Set(["error", "failed", "stopped", "killed", "cancelled", "crashed", "blocked", "refused"]);

const metaDescription = /description\s*:\s*(['"`])((?:\\.|(?!\1).)*)\1/;

export const workflowTitle = "workflow";

export function workflowDescription(input: unknown): string | undefined {
  const script = stringField(input, "script");
  return (script && metaDescription.exec(script)?.[2]) || stringField(input, "name");
}

export function workflowTranscriptDir(toolResult: unknown): string | undefined {
  return launchSchema.safeParse(toolResult).data?.transcriptDir;
}

export function workflowAgentLine(line: string, agentId: string): string {
  const parsed = transcriptLineSchema.safeParse(parseJsonLine(line));
  if (!parsed.success) return "";
  const { type, message, toolUseResult } = parsed.data;
  return JSON.stringify({ type, message, parent_tool_use_id: agentId, tool_use_result: toolUseResult });
}

export function workflowResult(outputText: string | null): string | undefined {
  const parsed = outputFileSchema.safeParse(outputText === null ? undefined : parseJsonLine(outputText));
  if (!parsed.success || parsed.data.result === undefined) return undefined;
  const { result } = parsed.data;
  return typeof result === "string" ? result : JSON.stringify(result, null, 2);
}

export interface WorkflowUpdate {
  readonly events: readonly AgentEvent[];
  readonly tokens: ReadonlyMap<string, number>;
}

export class WorkflowRun {
  private readonly shownPhases = new Set<number>();
  private readonly started = new Set<string>();
  private readonly finished = new Set<string>();
  private transcriptDir: string | undefined;

  constructor(
    readonly ref: string,
    readonly parent: string | undefined,
    private readonly onAgent: WorkflowAgentListener,
  ) {}

  transcriptsIn(dir: string): void {
    this.transcriptDir = dir;
    for (const agentId of this.started) this.onAgent(dir, agentId);
  }

  update(progress: readonly unknown[], ended: boolean): WorkflowUpdate {
    const phases = new Map(progress.flatMap((item) => phaseSchema.safeParse(item).data ?? []).map((phase) => [phase.index, phase.title]));
    const agents = progress.flatMap((item) => agentSchema.safeParse(item).data ?? []);
    const events = agents.flatMap((agent) => [...this.phaseStart(agent, phases), ...this.agentStart(agent), ...this.agentEnd(agent, ended)]);
    const tokens = new Map(agents.flatMap((agent) => (agent.tokens === undefined ? [] : [[agent.agentId, agent.tokens] as const])));
    return { events, tokens };
  }

  private phaseStart(agent: WorkflowAgent, phases: ReadonlyMap<number, string>): AgentEvent[] {
    const title = agent.phaseIndex === undefined ? undefined : phases.get(agent.phaseIndex);
    if (agent.phaseIndex === undefined || !title || this.shownPhases.has(agent.phaseIndex)) return [];
    this.shownPhases.add(agent.phaseIndex);
    return [{ kind: "status", text: title, parent: this.ref }];
  }

  private agentStart(agent: WorkflowAgent): AgentEvent[] {
    if (this.started.has(agent.agentId)) return [];
    this.started.add(agent.agentId);
    if (this.transcriptDir) this.onAgent(this.transcriptDir, agent.agentId);
    return [{ kind: "agent", title: agent.label, text: agent.promptPreview ?? agent.label, ref: agent.agentId, parent: this.ref }];
  }

  private agentEnd(agent: WorkflowAgent, ended: boolean): AgentEvent[] {
    if (this.finished.has(agent.agentId)) return [];
    const done = agent.state === "done";
    if (!done && !ended && !failedStates.has(agent.state)) return [];
    this.finished.add(agent.agentId);
    const ref = agent.agentId;
    if (!done) return [{ kind: "error", text: `Agent ${agent.state}`, ref, parent: this.ref }];
    const { toolCalls, tokens, durationMs } = agent;
    const title = toolCalls !== undefined && tokens !== undefined && durationMs !== undefined ? { title: agentDoneSummary(toolCalls, tokens, durationMs) } : {};
    return [{ kind: "output", text: agent.resultPreview ?? "", ref, parent: this.ref, long: true, ...title }];
  }
}
