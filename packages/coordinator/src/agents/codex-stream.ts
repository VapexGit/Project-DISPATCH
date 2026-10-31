import { z } from "zod";
import type { AgentEvent } from "../domain/event.js";
import type { LiveUpdate } from "../domain/live.js";
import { summarizeInput } from "./describe.js";
import { parseJsonLine } from "./process.js";

const itemSchema = z.union([
  z.object({ id: z.string(), type: z.literal("agent_message"), text: z.string() }),
  z.object({
    id: z.string(),
    type: z.literal("command_execution"),
    command: z.string(),
    aggregated_output: z.string().optional(),
    exit_code: z.number().nullable().optional(),
  }),
  z.object({
    id: z.string(),
    type: z.literal("mcp_tool_call"),
    server: z.string(),
    tool: z.string(),
    arguments: z.unknown().optional(),
    result: z.unknown().optional(),
    error: z.unknown().optional(),
  }),
  z.object({ id: z.string(), type: z.literal("web_search"), query: z.string() }),
  z.object({ type: z.string() }),
]);

const lineSchema = z.union([
  z.object({ type: z.literal("thread.started"), thread_id: z.string() }),
  z.object({ type: z.enum(["item.started", "item.completed"]), item: itemSchema }),
  z.object({ type: z.literal("turn.failed"), error: z.object({ message: z.string() }) }),
  z.object({ type: z.literal("error"), message: z.string() }),
  z.object({ type: z.string() }),
]);

type Item = z.infer<typeof itemSchema>;

const mcpResultSchema = z.object({ content: z.array(z.object({ type: z.string(), text: z.string().optional() })) });

function resultText(result: unknown): string {
  const parsed = mcpResultSchema.safeParse(result);
  if (!parsed.success) return JSON.stringify(result);
  return parsed.data.content.flatMap((part) => (part.text === undefined ? [] : [part.text])).join("\n");
}

export function unwrapShell(command: string): string {
  const match = /-Command\s+(['"])([\s\S]*)\1$/.exec(command);
  if (!match?.[2]) return command;
  return match[1] === "'" ? match[2].replaceAll("''", "'") : match[2].replaceAll('\\"', '"');
}

export class CodexStreamParser {
  private lastMessageValue: string | null = null;
  private failureValue: string | null = null;

  constructor(
    private readonly cwd: string,
    private readonly onEvent: (event: AgentEvent) => void,
    private readonly onSession: (sessionId: string) => void = () => {},
    private readonly onLive: (update: LiveUpdate) => void = () => {},
  ) {}

  get lastMessage(): string | null {
    return this.lastMessageValue;
  }

  get failure(): string | null {
    return this.failureValue;
  }

  push(line: string): void {
    const parsed = lineSchema.safeParse(parseJsonLine(line));
    if (!parsed.success) return;
    const event = parsed.data;

    if ("thread_id" in event) {
      this.onSession(event.thread_id);
      return;
    }
    if (event.type === "turn.started") {
      this.onLive({ phase: "thinking", fresh: true });
      return;
    }
    if ("item" in event) {
      if (event.type === "item.started") this.started(event.item);
      else this.completed(event.item);
      return;
    }
    if ("error" in event) {
      this.failureValue = event.error.message;
      this.onEvent({ kind: "error", text: event.error.message });
    } else if ("message" in event) {
      this.onEvent({ kind: "error", text: event.message });
    }
  }

  private started(item: Item): void {
    if (!("id" in item)) return;
    if ("command" in item) {
      this.onLive({ phase: "tool", detail: "Shell", fresh: true });
      this.onEvent({ kind: "command", title: "Shell", text: unwrapShell(item.command), ref: item.id });
    } else if ("tool" in item) {
      this.onLive({ phase: "tool", detail: `${item.server}.${item.tool}`, fresh: true });
      this.onEvent({
        kind: "tool",
        title: `${item.server}.${item.tool}`,
        text: summarizeInput(item.arguments, this.cwd),
        ref: item.id,
      });
    } else if ("query" in item) {
      this.onEvent({ kind: "tool", title: "Web search", text: item.query, ref: item.id });
    }
  }

  private completed(item: Item): void {
    this.onLive({ phase: "thinking", fresh: true });
    if (!("id" in item)) return;
    if ("text" in item) {
      this.lastMessageValue = item.text;
      this.onEvent({ kind: "message", text: item.text });
    } else if ("command" in item) {
      const output = item.aggregated_output ?? "";
      if (item.exit_code) this.onEvent({ kind: "error", text: `exit ${item.exit_code}\n${output}`, ref: item.id });
      else this.onEvent({ kind: "output", text: output, ref: item.id });
    } else if ("tool" in item) {
      if (item.error) this.onEvent({ kind: "error", text: JSON.stringify(item.error), ref: item.id });
      else if (item.result !== undefined) this.onEvent({ kind: "output", text: resultText(item.result), ref: item.id });
    }
  }
}
