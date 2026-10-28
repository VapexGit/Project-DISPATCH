import { z } from "zod";
import type { AgentEvent } from "../domain/event.js";
import { describeToolName, stringField, summarizeInput } from "./describe.js";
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

const lineSchema = z.union([
  z.object({ type: z.literal("system"), subtype: z.literal("init"), session_id: z.string() }),
  z.object({
    type: z.enum(["assistant", "user"]),
    parent_tool_use_id: z.string().nullable().optional(),
    message: z.object({ content: z.array(contentPartSchema) }),
  }),
  z.object({
    type: z.literal("result"),
    subtype: z.string(),
    is_error: z.boolean(),
    result: z.string().optional(),
  }),
  z.object({ type: z.string() }),
]);

const commandTools = new Set(["Bash", "PowerShell"]);
const fileTools = new Set(["Edit", "Write", "MultiEdit", "NotebookEdit"]);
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

export class ClaudeStreamParser {
  private outcomeValue: ClaudeOutcome | null = null;

  constructor(
    private readonly cwd: string,
    private readonly onEvent: (event: AgentEvent) => void,
    private readonly onSession: (sessionId: string) => void,
  ) {}

  get outcome(): ClaudeOutcome | null {
    return this.outcomeValue;
  }

  push(line: string): void {
    const parsed = lineSchema.safeParse(parseJsonLine(line));
    if (!parsed.success) return;
    const event = parsed.data;

    if ("session_id" in event) {
      this.onSession(event.session_id);
      return;
    }

    if ("message" in event) {
      const parent = event.parent_tool_use_id ?? undefined;
      for (const part of event.message.content) this.handlePart(part, parent);
      return;
    }

    if ("is_error" in event) {
      this.outcomeValue = { isError: event.is_error, subtype: event.subtype, result: event.result ?? "" };
    }
  }

  private emit(event: AgentEvent, parent: string | undefined): void {
    this.onEvent(parent ? { ...event, parent } : event);
  }

  private handlePart(part: ContentPart, parent: string | undefined): void {
    if (part.type === "text" && "text" in part) {
      this.emit({ kind: "message", text: part.text }, parent);
      return;
    }

    if ("name" in part) {
      const ref = part.id;
      const summary = summarizeInput(part.input, this.cwd);
      if (agentTools.has(part.name)) {
        const title = stringField(part.input, "subagent_type") ?? "agent";
        const text = stringField(part.input, "description") ?? summary;
        this.emit({ kind: "agent", title, text, ref }, parent);
      } else if (commandTools.has(part.name)) {
        this.emit({ kind: "command", title: part.name, text: summary, ref }, parent);
      } else if (fileTools.has(part.name)) {
        this.emit({ kind: "file", title: part.name, text: summary, ref }, parent);
      } else {
        this.emit({ kind: "tool", title: describeToolName(part.name), text: summary, ref }, parent);
      }
      return;
    }

    if ("tool_use_id" in part) {
      const text = textOf(part.content);
      this.emit({ kind: part.is_error ? "error" : "output", text, ref: part.tool_use_id }, parent);
    }
  }
}
