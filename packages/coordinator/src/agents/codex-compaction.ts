import { z } from "zod";
import type { TokenUsage } from "../domain/task.js";
import { parseJsonLine } from "./process.js";

const initializeId = 1;
const resumeId = 2;
const compactId = 3;

const lineSchema = z.union([
  z.object({ id: z.number(), error: z.object({ message: z.string() }) }),
  z.object({ id: z.number(), result: z.unknown() }),
  z.object({
    method: z.literal("thread/tokenUsage/updated"),
    params: z.object({
      tokenUsage: z.object({ last: z.object({ totalTokens: z.number() }), modelContextWindow: z.number().nullish() }),
    }),
  }),
  z.object({
    method: z.literal("turn/completed"),
    params: z.object({ turn: z.object({ status: z.string(), error: z.object({ message: z.string() }).nullish() }) }),
  }),
]);

export class CodexCompaction {
  private failureText: string | null = null;

  constructor(
    private readonly threadId: string,
    private readonly send: (message: unknown) => void,
    private readonly finish: () => void,
    private readonly onUsage: (usage: TokenUsage) => void,
  ) {}

  get failure(): string | null {
    return this.failureText;
  }

  start(): void {
    this.send({ id: initializeId, method: "initialize", params: { clientInfo: { name: "dispatch", version: "1" } } });
  }

  push(line: string): void {
    const parsed = lineSchema.safeParse(parseJsonLine(line));
    if (!parsed.success) return;
    const message = parsed.data;
    if ("error" in message) this.fail(message.error.message);
    else if ("id" in message) this.responded(message.id);
    else if (message.method === "turn/completed") this.completed(message.params.turn.status, message.params.turn.error?.message);
    else this.counted(message.params.tokenUsage.last.totalTokens, message.params.tokenUsage.modelContextWindow);
  }

  private responded(id: number): void {
    if (id === initializeId) {
      this.send({ method: "initialized" });
      this.send({ id: resumeId, method: "thread/resume", params: { threadId: this.threadId, excludeTurns: true } });
    } else if (id === resumeId) {
      this.send({ id: compactId, method: "thread/compact/start", params: { threadId: this.threadId } });
    }
  }

  private completed(status: string, error: string | undefined): void {
    if (status === "completed") this.finish();
    else this.fail(error ?? `Compaction ended as ${status}`);
  }

  private counted(used: number, limit: number | null | undefined): void {
    this.onUsage({ input: 0, output: 0, ...(limit ? { context: { used, limit } } : {}) });
  }

  private fail(message: string): void {
    this.failureText = message;
    this.finish();
  }
}
