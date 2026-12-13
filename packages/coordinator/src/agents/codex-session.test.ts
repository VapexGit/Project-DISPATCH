import { describe, expect, it } from "vitest";
import type { Approval, ApprovalSubject } from "../domain/access.js";
import { CodexSession, type CodexThreadRequest, codexInput } from "./codex-session.js";

interface Sent {
  readonly id?: number | string;
  readonly method?: string;
  readonly params?: Record<string, unknown>;
  readonly error?: unknown;
}

const fresh: CodexThreadRequest = { resumeThreadId: null, cwd: "C:\\game", model: "gpt-6-luna", effort: "low", fullAccess: true };

function session(thread = fresh, answer: Approval = { allowed: true }) {
  const sent: Sent[] = [];
  const threads: string[] = [];
  const asked: ApprovalSubject[] = [];
  let finished = 0;
  const codex = new CodexSession(
    thread,
    codexInput("Build it", ["C:\\images\\a.png"]),
    (message) => sent.push(message as Sent),
    () => finished++,
    (threadId) => threads.push(threadId),
    async (subject) => {
      asked.push(subject);
      return answer;
    },
  );
  const push =(line: unknown): void => codex.push(JSON.stringify(line));
  const turnStarts = () => sent.filter((message) => message.method === "turn/start");
  const open = (): void => {
    codex.start();
    push({ id: 1, result: { userAgent: "dispatch" } });
    push({ id: 2, result: { thread: { id: "t1" } } });
  };
  return { codex, sent, threads, asked, push, open, turnStarts, finished: () => finished };
}

const turn = (id: string, status = "inProgress", error: unknown = null) => ({ id, status, error, items: [] });
const completed = (id: string, status = "completed", error: unknown = null) => ({
  method: "turn/completed",
  params: { threadId: "t1", turn: turn(id, status, error) },
});

describe("CodexSession", () => {
  it("starts a thread with full access, then the first turn with its model, effort and images", () => {
    const { sent, threads, open, turnStarts } = session();
    open();

    expect(sent.slice(0, 3)).toEqual([
      { id: 1, method: "initialize", params: { clientInfo: { name: "dispatch", version: "1" } } },
      { method: "initialized" },
      { id: 2, method: "thread/start", params: { cwd: "C:\\game", approvalPolicy: "never", sandbox: "danger-full-access" } },
    ]);
    expect(threads).toEqual(["t1"]);
    expect(turnStarts()).toEqual([
      {
        id: 3,
        method: "turn/start",
        params: {
          threadId: "t1",
          model: "gpt-6-luna",
          effort: "low",
          input: [
            { type: "localImage", path: "C:\\images\\a.png" },
            { type: "text", text: "Build it", text_elements: [] },
          ],
        },
      },
    ]);
  });

  it("resumes the session's thread", () => {
    const { sent, open } = session({ resumeThreadId: "t1", cwd: "C:\\game", model: null, effort: null, fullAccess: true });
    open();

    expect(sent[2]).toEqual({
      id: 2,
      method: "thread/resume",
      params: { threadId: "t1", cwd: "C:\\game", excludeTurns: true, approvalPolicy: "never", sandbox: "danger-full-access" },
    });
    expect(sent[3]?.params).not.toHaveProperty("model");
    expect(sent[3]?.params).not.toHaveProperty("effort");
  });

  it("sends a message mid-turn into the running turn and finishes once that turn completes", () => {
    const { codex, push, open, turnStarts, finished } = session();
    open();
    push({ id: 3, result: { turn: turn("u1") } });

    codex.message(codexInput("Also add a test", []));
    expect(turnStarts().at(-1)).toEqual({
      id: 4,
      method: "turn/start",
      params: { threadId: "t1", input: [{ type: "text", text: "Also add a test", text_elements: [] }] },
    });
    push({ id: 4, result: { turn: turn("u1") } });
    expect(finished()).toBe(0);

    push(completed("u1"));
    expect(finished()).toBe(1);
    expect(codex.ended).toBe(true);
    expect(codex.failure).toBeNull();
  });

  it("waits for the turn a message starts when it arrives as the last turn completes", () => {
    const { codex, push, open, finished } = session();
    open();
    push({ id: 3, result: { turn: turn("u1") } });
    codex.message(codexInput("One more thing", []));
    push(completed("u1"));
    expect(finished()).toBe(0);

    push({ id: 4, result: { turn: turn("u2") } });
    expect(finished()).toBe(0);
    push(completed("u2"));
    expect(finished()).toBe(1);
  });

  it("holds a message that arrives before the thread opens until the first turn has started", () => {
    const { codex, push, turnStarts } = session();
    codex.start();
    codex.message(codexInput("Early note", []));
    expect(turnStarts()).toEqual([]);
    push({ id: 1, result: {} });
    push({ id: 2, result: { thread: { id: "t1" } } });

    expect(turnStarts().map((message) => message.id)).toEqual([3, 4]);
  });

  it("fails on a failed turn or an error reply", () => {
    const failedTurn = session();
    failedTurn.open();
    failedTurn.push({ id: 3, result: { turn: turn("u1") } });
    failedTurn.push(completed("u1", "failed", { message: "model_not_found" }));
    expect(failedTurn.codex.failure).toBe("model_not_found");
    expect(failedTurn.finished()).toBe(1);

    const refused = session();
    refused.codex.start();
    refused.push({ id: 1, error: { code: -32600, message: "not logged in" } });
    expect(refused.codex.failure).toBe("not logged in");
    expect(refused.finished()).toBe(1);
  });

  it("refuses requests from Codex that Dispatch can't answer, so the turn doesn't hang", () => {
    const { sent, push, open } = session();
    open();
    push({ id: "r1", method: "item/tool/requestUserInput", params: {} });

    expect(sent.at(-1)).toEqual({ id: "r1", error: { code: -32601, message: "Dispatch doesn't answer item/tool/requestUserInput" } });
  });

  const askingThread: CodexThreadRequest = { ...fresh, fullAccess: false };
  const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

  it("opens a sandboxed thread that asks before commands while full access is off", () => {
    const { sent, open } = session(askingThread);
    open();
    expect(sent[2]).toEqual({ id: 2, method: "thread/start", params: { cwd: "C:\\game", approvalPolicy: "untrusted", sandbox: "workspace-write" } });
  });

  it("asks the user about a command, unwrapped from its shell, and answers Codex", async () => {
    const { sent, asked, push, open } = session(askingThread);
    open();
    const command = String.raw`"C:\Program Files\PowerShell\pwsh.exe" -Command "node -e \"run()\""`;
    push({ id: 7, method: "item/commandExecution/requestApproval", params: { itemId: "c1", command, cwd: "C:\\game" } });
    await settled();

    expect(asked).toEqual([{ kind: "command", command: 'node -e "run()"' }]);
    expect(sent.at(-1)).toEqual({ id: 7, result: { decision: "accept" } });
  });

  it("declines a denied command and passes on what the user said, so the turn carries on", async () => {
    const { sent, push, open } = session(askingThread, { allowed: false, said: "use pnpm" });
    open();
    push({ id: 3, result: { turn: turn("u1") } });
    push({ id: 7, method: "item/commandExecution/requestApproval", params: { itemId: "c1", command: "npm test" } });
    await settled();

    expect(sent.at(-2)).toEqual({ id: 7, result: { decision: "decline" } });
    expect(sent.at(-1)).toMatchObject({
      method: "turn/start",
      params: { threadId: "t1", input: [{ type: "text", text: "The user said no to this. Carry on without it. They said: use pnpm" }] },
    });
  });

  it("declines a denied edit outside the project", async () => {
    const { sent, push, open } = session(askingThread, { allowed: false, said: null });
    open();
    const changes = [{ path: "C:\\other\\file.txt", kind: { type: "update" }, diff: "" }];
    push({ method: "item/started", params: { item: { type: "fileChange", id: "f", status: "inProgress", changes } } });
    push({ id: 10, method: "item/fileChange/requestApproval", params: { itemId: "f" } });
    await settled();
    expect(sent).toContainEqual({ id: 10, result: { decision: "decline" } });
  });

  it("accepts edits inside the project without asking, and asks about edits outside it", async () => {
    const { sent, asked, push, open } = session(askingThread);
    open();
    const started = (id: string, paths: string[]) => ({
      method: "item/started",
      params: { item: { type: "fileChange", id, status: "inProgress", changes: paths.map((path) => ({ path, kind: { type: "update" }, diff: "" })) } },
    });
    push(started("f1", ["C:\\game\\src\\a.ts"]));
    push({ id: 8, method: "item/fileChange/requestApproval", params: { itemId: "f1" } });
    push(started("f2", ["C:\\game\\b.ts", "C:\\Windows\\hosts"]));
    push({ id: 9, method: "item/fileChange/requestApproval", params: { itemId: "f2" } });
    await settled();

    expect(sent).toContainEqual({ id: 8, result: { decision: "accept" } });
    expect(asked).toEqual([{ kind: "edit", paths: ["C:\\game\\b.ts", "C:\\Windows\\hosts"] }]);
    expect(sent).toContainEqual({ id: 9, result: { decision: "accept" } });
  });
});
