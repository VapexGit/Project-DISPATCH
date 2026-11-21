import { z } from "zod";
import { parseJsonLine } from "./process.js";

export type CodexInput = { type: "text"; text: string; text_elements: [] } | { type: "localImage"; path: string };

export function codexInput(text: string, images: readonly string[]): CodexInput[] {
  return [...images.map((path) => ({ type: "localImage" as const, path })), { type: "text", text, text_elements: [] }];
}

export interface CodexThreadRequest {
  readonly resumeThreadId: string | null;
  readonly cwd: string;
  readonly model: string | null;
  readonly effort: string | null;
}

const initializeId = 1;
const openId = 2;
const unhandledRequestCode = -32601;
const fullAccess = { approvalPolicy: "never", sandbox: "danger-full-access" };

const turnSchema = z.object({ id: z.string(), status: z.string(), error: z.object({ message: z.string() }).nullish() });

type Turn = z.infer<typeof turnSchema>;

const lineSchema = z.union([
  z.object({ id: z.union([z.string(), z.number()]), method: z.string() }),
  z.object({ id: z.number(), error: z.object({ message: z.string() }) }),
  z.object({ id: z.number(), result: z.unknown() }),
  z.object({ method: z.literal("turn/completed"), params: z.object({ turn: turnSchema }) }),
]);

const threadResultSchema = z.object({ thread: z.object({ id: z.string() }) });
const turnResultSchema = z.object({ turn: turnSchema });

export class CodexSession {
  private nextId = openId + 1;
  private threadId: string | null = null;
  private waitingInputs: CodexInput[][] = [];
  private unansweredTurns = 0;
  private readonly openTurns = new Set<string>();
  private readonly endedTurns = new Set<string>();
  private failureText: string | null = null;
  private endedValue = false;

  constructor(
    private readonly thread: CodexThreadRequest,
    private readonly firstInput: CodexInput[],
    private readonly send: (message: unknown) => void,
    private readonly finish: () => void,
    private readonly onThread: (threadId: string) => void,
  ) {}

  get failure(): string | null {
    return this.failureText;
  }

  get ended(): boolean {
    return this.endedValue;
  }

  start(): void {
    this.send({ id: initializeId, method: "initialize", params: { clientInfo: { name: "dispatch", version: "1" } } });
  }

  message(input: CodexInput[]): void {
    if (this.threadId) this.startTurn(this.threadId, input);
    else this.waitingInputs = [...this.waitingInputs, input];
  }

  push(line: string): void {
    const parsed = lineSchema.safeParse(parseJsonLine(line));
    if (!parsed.success) return;
    const message = parsed.data;
    if ("method" in message && "id" in message) this.refuse(message.id, message.method);
    else if ("error" in message) this.fail(message.error.message);
    else if ("result" in message) this.answered(message.id, message.result);
    else if ("params" in message) this.turnEnded(message.params.turn);
  }

  private answered(id: number, result: unknown): void {
    if (id === initializeId) {
      this.open();
      return;
    }
    if (id === openId) {
      const opened = threadResultSchema.safeParse(result);
      if (opened.success) this.opened(opened.data.thread.id);
      else this.fail("Codex didn't open the thread");
      return;
    }
    const started = turnResultSchema.safeParse(result);
    if (started.success) this.turnStarted(started.data.turn);
    else this.fail("Codex didn't start the turn");
  }

  private open(): void {
    this.send({ method: "initialized" });
    const { resumeThreadId, cwd } = this.thread;
    if (resumeThreadId) this.send({ id: openId, method: "thread/resume", params: { threadId: resumeThreadId, cwd, excludeTurns: true, ...fullAccess } });
    else this.send({ id: openId, method: "thread/start", params: { cwd, ...fullAccess } });
  }

  private opened(threadId: string): void {
    this.threadId = threadId;
    this.onThread(threadId);
    const { model, effort } = this.thread;
    this.startTurn(threadId, this.firstInput, { ...(model ? { model } : {}), ...(effort ? { effort } : {}) });
    for (const input of this.waitingInputs) this.startTurn(threadId, input);
    this.waitingInputs = [];
  }

  private startTurn(threadId: string, input: CodexInput[], choice: Record<string, string> = {}): void {
    this.unansweredTurns += 1;
    this.send({ id: this.nextId++, method: "turn/start", params: { threadId, input, ...choice } });
  }

  private turnStarted(turn: Turn): void {
    this.unansweredTurns -= 1;
    if (!this.endedTurns.has(turn.id)) this.openTurns.add(turn.id);
    this.settle();
  }

  private turnEnded(turn: Turn): void {
    this.endedTurns.add(turn.id);
    this.openTurns.delete(turn.id);
    if (turn.status !== "completed") this.failureText = turn.error?.message ?? `The turn ended as ${turn.status}`;
    this.settle();
  }

  private settle(): void {
    if (this.unansweredTurns === 0 && this.openTurns.size === 0 && this.endedTurns.size > 0) this.end();
  }

  private refuse(id: string | number, method: string): void {
    this.send({ id, error: { code: unhandledRequestCode, message: `Dispatch doesn't answer ${method}` } });
  }

  private fail(message: string): void {
    this.failureText = message;
    this.end();
  }

  private end(): void {
    if (this.endedValue) return;
    this.endedValue = true;
    this.finish();
  }
}
