import { describe, expect, it } from "vitest";
import { CodexCompaction } from "./codex-compaction.js";

function compaction() {
  const sent: { id?: number; method: string; params?: unknown }[] = [];
  const usages: unknown[] = [];
  let finished = 0;
  const session = new CodexCompaction(
    "thread",
    (message) => sent.push(message as (typeof sent)[number]),
    () => finished++,
    (usage) => usages.push(usage),
  );
  const push = (line: unknown): void => session.push(JSON.stringify(line));
  return { session, sent, usages, push, finished: () => finished };
}

describe("CodexCompaction", () => {
  it("resumes the thread, compacts it and finishes when the turn completes", () => {
    const { session, sent, usages, push, finished } = compaction();

    session.start();
    push({ id: 1, result: { userAgent: "dispatch" } });
    push({ method: "remoteControl/status/changed", params: {} });
    push({ id: 2, result: { thread: { id: "thread" } } });
    push({ id: 3, result: {} });
    push({ method: "thread/tokenUsage/updated", params: { tokenUsage: { last: { totalTokens: 0 }, modelContextWindow: 475000 } } });
    expect(finished()).toBe(0);
    push({ method: "turn/completed", params: { turn: { status: "completed", error: null } } });

    expect(sent.map((message) => message.method)).toEqual(["initialize", "initialized", "thread/resume", "thread/compact/start"]);
    expect(sent.at(-1)?.params).toEqual({ threadId: "thread" });
    expect(usages).toEqual([{ input: 0, output: 0, context: { used: 0, limit: 475000 } }]);
    expect(finished()).toBe(1);
    expect(session.failure).toBeNull();
  });

  it("stops at a refused request", () => {
    const { session, push, finished } = compaction();

    push({ id: 2, error: { code: -32600, message: "thread not found" } });

    expect(session.failure).toBe("thread not found");
    expect(finished()).toBe(1);
  });

  it("reports a turn that didn't complete", () => {
    const { session, push } = compaction();

    push({ method: "turn/completed", params: { turn: { status: "failed", error: { message: "usage limit reached" } } } });

    expect(session.failure).toBe("usage limit reached");
  });
});
