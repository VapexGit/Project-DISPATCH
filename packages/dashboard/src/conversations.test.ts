import { describe, expect, it } from "vitest";
import type { Task } from "./api";
import { buildConversations, delegatedFrom } from "./conversations";

function task(id: string, overrides: Partial<Task> = {}): Task {
  return {
    id,
    agent: "claude",
    prompt: id,
    title: null,
    requestedBy: "user",
    parentId: null,
    continuesId: null,
    sessionId: null,
    projectDir: null,
    model: null,
    effort: null,
    ranModel: null,
    ranEffort: null,
    images: [],
    usage: null,
    depth: 1,
    status: "succeeded",
    result: null,
    error: null,
    createdAt: "2026-11-23T09:00:00.000Z",
    startedAt: null,
    finishedAt: null,
    ...overrides,
  };
}

describe("delegatedFrom", () => {
  it("lists a delegated session once, however many turns it has", () => {
    const main = task("main", { status: "running" });
    const first = task("first", { agent: "codex", parentId: "main", status: "failed" });
    const retry = task("retry", { agent: "codex", parentId: "main", continuesId: "first", status: "running" });
    const { list } = buildConversations([main, first, retry]);

    const delegated = delegatedFrom(list, [main]);

    expect(delegated.map((conversation) => conversation.id)).toEqual(["first"]);
    expect(delegated[0]?.current.id).toBe("retry");
  });

  it("ignores sessions delegated by other conversations", () => {
    const main = task("main");
    const other = task("other");
    const child = task("child", { agent: "codex", parentId: "other" });
    const { list } = buildConversations([main, other, child]);

    expect(delegatedFrom(list, [main])).toEqual([]);
  });
});

describe("buildConversations", () => {
  it("hides a queued reply that was cancelled before it ran, but still replies after it", () => {
    const first = task("first", { status: "succeeded", startedAt: "2026-11-23T09:00:01.000Z", result: "done" });
    const dropped = task("dropped", { continuesId: "first", status: "failed", error: "Cancelled by the user" });
    const conversation = buildConversations([first, dropped]).byId.get("first");

    expect(conversation?.turns.map((turn) => turn.id)).toEqual(["first"]);
    expect(conversation?.current.id).toBe("first");
    expect(conversation?.latest.id).toBe("dropped");
  });

  it("keeps a reply that was stopped while it ran", () => {
    const first = task("first", { startedAt: "2026-11-23T09:00:01.000Z" });
    const stopped = task("stopped", { continuesId: "first", status: "failed", startedAt: "2026-11-23T09:01:00.000Z" });
    expect(buildConversations([first, stopped]).byId.get("first")?.turns).toHaveLength(2);
  });
});
