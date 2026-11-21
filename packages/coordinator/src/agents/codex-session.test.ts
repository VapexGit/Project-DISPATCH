import { describe, expect, it } from "vitest";
import { CodexSession, type CodexThreadRequest, codexInput } from "./codex-session.js";

interface Sent {
  readonly id?: number | string;
  readonly method?: string;
  readonly params?: Record<string, unknown>;
  readonly error?: unknown;
}

const fresh: CodexThreadRequest = { resumeThreadId: null, cwd: "C:\\game", model: "gpt-6-luna", effort: "low" };

function session(thread = fresh) {
  const sent: Sent[] = [];
  const threads: string[] = [];
  let finished = 0;
  const codex = new CodexSession(
    thread,
    codexInput("Build it", ["C:\\images\\a.png"]),
    (message) => sent.push(message as Sent),
    () => finished++,
    (threadId) => threads.push(threadId),
  );
  const push = (line: unknown): void => codex.push(JSON.stringify(line));
  const turnStarts = () => sent.filter((message) => message.method === "turn/start");
  const open = (): void => {
    codex.start();
    push({ id: 1, result: { userAgent: "dispatch" } });
    push({ id: 2, result: { thread: { id: "t1" } } });
  };
  return { codex, sent, threads, push, open, turnStarts, finished: () => finished };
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
    const { sent, open } = session({ resumeThreadId: "t1", cwd: "C:\\game", model: null, effort: null });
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
});
