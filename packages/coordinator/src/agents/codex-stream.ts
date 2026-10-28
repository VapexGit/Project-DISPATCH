import { z } from "zod";
import type { AgentEvent } from "../domain/event.js";
import { relativeTo, summarizeInput } from "./describe.js";
import { parseJsonLine, tail } from "./process.js";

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
    type: z.literal("file_change"),
    changes: z.array(z.object({ path: z.string(), kind: z.string() })),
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

const outputLength = 3000;

export function unwrapShell(command: string): string {
  const match = /-Command\s+(['"])([\s\S]*)\1$/.exec(command);
  if (!match?.[2]) return command;
  return match[1] === "'" ? match[2].replaceAll("''", "'") : match[2].replaceAll('\\"', '"');
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export class CodexStreamParser {
  private lastMessageValue: string | null = null;
  private failureValue: string | null = null;

  constructor(
    private readonly cwd: string,
    private readonly onEvent: (event: AgentEvent) => void,
    private readonly onSession: (sessionId: string) => void = () => {},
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
      this.onEvent({ kind: "command", title: "Shell", text: unwrapShell(item.command), ref: item.id });
    } else if ("tool" in item) {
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
    if (!("id" in item)) return;
    if ("text" in item) {
      this.lastMessageValue = item.text;
      this.onEvent({ kind: "message", text: item.text });
    } else if ("command" in item) {
      const output = tail(item.aggregated_output ?? "", outputLength);
      if (item.exit_code) this.onEvent({ kind: "error", text: `exit ${item.exit_code}\n${output}`, ref: item.id });
      else if (output.trim()) this.onEvent({ kind: "output", text: output, ref: item.id });
    } else if ("changes" in item) {
      for (const change of item.changes) {
        this.onEvent({ kind: "file", title: capitalize(change.kind), text: relativeTo(this.cwd, change.path) });
      }
    } else if ("tool" in item) {
      if (item.error) this.onEvent({ kind: "error", text: JSON.stringify(item.error), ref: item.id });
      else if (item.result !== undefined) {
        this.onEvent({ kind: "output", text: tail(JSON.stringify(item.result), outputLength), ref: item.id });
      }
    }
  }
}
