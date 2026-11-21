import { z } from "zod";
import type { AgentEvent } from "../domain/event.js";
import type { LiveUpdate } from "../domain/live.js";
import { summarizeInput } from "./describe.js";
import { parseJsonLine } from "./process.js";

const itemSchema = z.union([
  z.object({ id: z.string(), type: z.literal("agentMessage"), text: z.string() }),
  z.object({
    id: z.string(),
    type: z.literal("commandExecution"),
    command: z.string(),
    aggregatedOutput: z.string().nullish(),
    exitCode: z.number().nullish(),
  }),
  z.object({
    id: z.string(),
    type: z.literal("mcpToolCall"),
    server: z.string(),
    tool: z.string(),
    arguments: z.unknown().optional(),
    result: z.unknown().optional(),
    error: z.object({ message: z.string() }).nullish(),
  }),
  z.object({ id: z.string(), type: z.literal("webSearch"), query: z.string() }),
  z.object({ type: z.string() }),
]);

const lineSchema = z.union([
  z.object({ method: z.enum(["item/started", "item/completed"]), params: z.object({ item: itemSchema }) }),
  z.object({ method: z.literal("error"), params: z.object({ error: z.object({ message: z.string() }) }) }),
  z.object({ method: z.string() }),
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

  constructor(
    private readonly cwd: string,
    private readonly onEvent: (event: AgentEvent) => void,
    private readonly onLive: (update: LiveUpdate) => void = () => {},
  ) {}

  get lastMessage(): string | null {
    return this.lastMessageValue;
  }

  push(line: string): void {
    const parsed = lineSchema.safeParse(parseJsonLine(line));
    if (!parsed.success) return;
    const message = parsed.data;

    if (message.method === "turn/started") {
      this.onLive({ phase: "thinking", fresh: true });
      return;
    }
    if (!("params" in message)) return;
    if ("item" in message.params) {
      if (message.method === "item/started") this.started(message.params.item);
      else this.completed(message.params.item);
      return;
    }
    this.onEvent({ kind: "error", text: message.params.error.message });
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
      const output = item.aggregatedOutput ?? "";
      if (item.exitCode) this.onEvent({ kind: "error", text: `exit ${item.exitCode}\n${output}`, ref: item.id });
      else this.onEvent({ kind: "output", text: output, ref: item.id });
    } else if ("tool" in item) {
      if (item.error) this.onEvent({ kind: "error", text: item.error.message, ref: item.id });
      else if (item.result) this.onEvent({ kind: "output", text: resultText(item.result), ref: item.id });
    }
  }
}
