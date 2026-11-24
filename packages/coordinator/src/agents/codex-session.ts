import { isAbsolute, relative } from "node:path";
import { z } from "zod";
import { type Approval, type ApprovalSubject, denialMessage } from "../domain/access.js";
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
  readonly fullAccess: boolean;
}

const initializeId = 1;
const openId = 2;
const unhandledRequestCode = -32601;
const fullAccess = { approvalPolicy: "never", sandbox: "danger-full-access" };
const askFirst = { approvalPolicy: "untrusted", sandbox: "workspace-write" };
const commandApproval = "item/commandExecution/requestApproval";
const fileChangeApproval = "item/fileChange/requestApproval";
const shellWrapper = /^"?[^"]*?\b(?:pwsh|powershell)(?:\.exe)?"?\s+(?:-\S+\s+)*?-Command\s+"([\s\S]*)"$/i;
const commandParamsSchema = z.object({ command: z.string().nullish() });
const fileChangeParamsSchema = z.object({ itemId: z.string() });
const fileChangeItemSchema = z.object({ type: z.literal("fileChange"), id: z.string(), changes: z.array(z.object({ path: z.string() })) });

const turnSchema = z.object({ id: z.string(), status: z.string(), error: z.object({ message: z.string() }).nullish() });

type Turn = z.infer<typeof turnSchema>;

const lineSchema = z.union([
  z.object({ id: z.union([z.string(), z.number()]), method: z.string(), params: z.unknown() }),
  z.object({ id: z.number(), error: z.object({ message: z.string() }) }),
  z.object({ id: z.number(), result: z.unknown() }),
  z.object({ method: z.literal("turn/completed"), params: z.object({ turn: turnSchema }) }),
  z.object({ method: z.literal("item/started"), params: z.object({ item: fileChangeItemSchema }) }),
]);

const threadResultSchema = z.object({ thread: z.object({ id: z.string() }) });
const turnResultSchema = z.object({ turn: turnSchema });

export function unwrapShell(command: string): string {
  const inner = shellWrapper.exec(command)?.[1];
  return inner === undefined ? command : inner.replaceAll('\\"', '"');
}

function isInside(folder: string, path: string): boolean {
  const inside = relative(folder, path);
  return !inside.startsWith("..") && !isAbsolute(inside);
}

export class CodexSession {
  private nextId = openId + 1;
  private threadId: string | null = null;
  private waitingInputs: CodexInput[][] = [];
  private unansweredTurns = 0;
  private readonly openTurns = new Set<string>();
  private readonly endedTurns = new Set<string>();
  private readonly fileChanges = new Map<string, readonly string[]>();
  private failureText: string | null = null;
  private endedValue = false;

  constructor(
    private readonly thread: CodexThreadRequest,
    private readonly firstInput: CodexInput[],
    private readonly send: (message: unknown) => void,
    private readonly finish: () => void,
    private readonly onThread: (threadId: string) => void,
    private readonly approve: (subject: ApprovalSubject) => Promise<Approval>,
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
    if ("method" in message && "id" in message) this.request(message.id, message.method, message.params);
    else if ("error" in message) this.fail(message.error.message);
    else if ("result" in message) this.answered(message.id, message.result);
    else if ("turn" in message.params) this.turnEnded(message.params.turn);
    else this.fileChanges.set(message.params.item.id, message.params.item.changes.map((change) => change.path));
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
    const access = this.thread.fullAccess ? fullAccess : askFirst;
    if (resumeThreadId) this.send({ id: openId, method: "thread/resume", params: { threadId: resumeThreadId, cwd, excludeTurns: true, ...access } });
    else this.send({ id: openId, method: "thread/start", params: { cwd, ...access } });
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

  private request(id: string | number, method: string, params: unknown): void {
    if (method === commandApproval) {
      const command = commandParamsSchema.safeParse(params).data?.command ?? "";
      this.decide(id, { kind: "command", command: unwrapShell(command) });
    } else if (method === fileChangeApproval) {
      this.decideEdit(id, fileChangeParamsSchema.safeParse(params).data?.itemId ?? "");
    } else {
      this.refuse(id, method);
    }
  }

  private decideEdit(id: string | number, itemId: string): void {
    const paths = this.fileChanges.get(itemId) ?? [];
    this.fileChanges.delete(itemId);
    if (paths.length > 0 && paths.every((path) => isInside(this.thread.cwd, path))) this.send({ id, result: { decision: "accept" } });
    else this.decide(id, { kind: "edit", paths });
  }

  private decide(id: string | number, subject: ApprovalSubject): void {
    const denied: Approval = { allowed: false, said: null };
    void this.approve(subject)
      .catch(() => denied)
      .then((approval) => {
        if (this.endedValue) return;
        this.send({ id, result: { decision: approval.allowed ? "accept" : "decline" } });
        if (!approval.allowed && approval.said) this.message(codexInput(denialMessage(approval.said), []));
      });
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
