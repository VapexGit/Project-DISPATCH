import { describe, expect, it } from "vitest";
import { planDelegation } from "./delegation.js";
import { DelegationRejectedError } from "./errors.js";
import type { Task } from "./task.js";

function task(overrides: Partial<Task>): Task {
  return {
    id: "task",
    agent: "codex",
    prompt: "work",
    title: null,
    requestedBy: "claude",
    parentId: null,
    continuesId: null,
    sessionId: null,
    projectDir: "C:/game",
    model: null,
    effort: null,
    ranModel: null,
    ranEffort: null,
    usage: null,
    images: [],
    depth: 1,
    status: "running",
    result: null,
    error: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    startedAt: null,
    finishedAt: null,
    ...overrides,
  };
}

describe("planDelegation", () => {
  it("starts a top-level delegation at depth 1", () => {
    expect(planDelegation({ agent: "claude", taskId: null }, "codex", [], 2)).toEqual({ parentId: null, depth: 1 });
  });

  it("nests under the caller's task", () => {
    const parent = task({ id: "parent", agent: "codex", requestedBy: "claude" });
    expect(planDelegation({ agent: "codex", taskId: "parent" }, "gemini", [parent], 2)).toEqual({
      parentId: "parent",
      depth: 2,
    });
  });

  it("rejects delegating to yourself", () => {
    expect(() => planDelegation({ agent: "claude", taskId: null }, "claude", [], 2)).toThrow(DelegationRejectedError);
  });

  it("rejects delegating back to the agent that started the chain", () => {
    const parent = task({ id: "parent", agent: "codex", requestedBy: "claude" });
    expect(() => planDelegation({ agent: "codex", taskId: "parent" }, "claude", [parent], 2)).toThrow(
      /already part of this delegation chain/,
    );
  });

  it("rejects delegation beyond the depth limit", () => {
    const root = task({ id: "root", agent: "codex", requestedBy: "claude", depth: 1 });
    const child = task({ id: "child", agent: "gemini", requestedBy: "codex", parentId: "root", depth: 2 });
    expect(() => planDelegation({ agent: "gemini", taskId: "child" }, "grok", [child, root], 2)).toThrow(
      /exceeds the limit of 2/,
    );
  });
});
