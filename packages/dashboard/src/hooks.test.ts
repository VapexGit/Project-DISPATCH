import { advanceWindow } from "./event-window";
import { describe, expect, it } from "vitest";
import type { Task, TaskEvent } from "./api";
import { TaskHistoryCache, appendEvents, mergeEvents, reconcileTasks } from "./hooks";

function event(id: number): TaskEvent {
  return { id, taskId: "task", at: "2026-10-30T00:00:00Z", kind: "message", title: null, text: `event ${id}`, ref: null, parent: null };
}

function task(id: string): Task {
  return {
    id, agent: "claude", prompt: "prompt", title: null, requestedBy: "user", parentId: null,
    continuesId: null, sessionId: null, projectDir: null, model: null, effort: null,
    ranModel: null, ranEffort: null, images: [], depth: 1, status: "running",
    result: null, error: null, createdAt: event(1).at, startedAt: null, finishedAt: null,
    usage: { input: 1, output: 2, subagents: { child: 1 } },
  };
}

describe("reconcileTasks", () => {
  it("keeps unchanged polls and reuses rows across reordering and nested changes", () => {
    const first = task("a");
    const current = [first, task("b")];
    expect(reconcileTasks(current, structuredClone(current))).toBe(current);
    const changed = { ...task("b"), usage: { input: 1, output: 2, subagents: { child: 3 } } };
    const next = reconcileTasks(current, [changed, task("a")]);
    expect(next[0]).toBe(changed);
    expect(next[1]).toBe(first);
  });
});

describe("advanceWindow", () => {
  const tasks = new Map([["task", task("task")], ["other", task("other")]]);
  const history = new Map<number, TaskEvent>();

  it("only replaces affected groups when the window slides", () => {
    const other = { ...event(2), taskId: "other" };
    const first = advanceWindow(null, [event(1), other], tasks, history);
    const next = advanceWindow(first, [other, event(3)], tasks, history);
    expect(next.eventsByTask.get("task")).toEqual([event(3)]);
    expect(next.eventsByTask.get("other")).toBe(first.eventsByTask.get("other"));
    expect(next.subagentEventsByTask.get("other")).toBe(first.subagentEventsByTask.get("other"));
    expect(next.files).toBe(first.files);
    expect(next.questions).toBe(first.questions);
  });

  it("includes early events when their task appears", () => {
    const first = advanceWindow(null, [event(1)], new Map(), history);
    expect(first.events).toEqual([]);
    expect(advanceWindow(first, [event(1)], tasks, history).events).toEqual([event(1)]);
  });

  it("deduplicates backfill and keeps launches and finishes past eviction", () => {
    const launch: TaskEvent = { ...event(1), kind: "agent", ref: "child" };
    const finish: TaskEvent = { ...event(2), kind: "output", ref: "child" };
    const first = advanceWindow(null, [launch], tasks, history);
    const loaded = new Map([[1, launch]]);
    const next = advanceWindow(first, [finish], tasks, loaded);
    const last = advanceWindow(next, [event(3)], tasks, loaded);
    expect(last.subagentEventsByTask.get("task")).toEqual([launch, finish, event(3)]);
  });
});

describe("mergeEvents", () => {
  it("orders late history before live events", () => {
    const live = mergeEvents(new Map(), [event(3)]);
    expect([...mergeEvents(live, [event(1), event(2), event(3)]).keys()]).toEqual([1, 2, 3]);
  });

  it("keeps events after the live window has dropped them", () => {
    const seen = mergeEvents(new Map(), [event(1), event(2)]);
    const later = mergeEvents(seen, [event(3)]);
    expect([...later.keys()]).toEqual([1, 2, 3]);
  });

  it("returns the same map when nothing is new, so the view doesn't re-render", () => {
    const seen = mergeEvents(new Map(), [event(1)]);
    expect(mergeEvents(seen, [event(1)])).toBe(seen);
  });
});

describe("appendEvents", () => {
  it("adds only events newer than the last one, in id order, within the cap", () => {
    const current = [event(1), event(2)];
    expect(appendEvents(current, [event(4), event(2), event(3)]).map((item) => item.id)).toEqual([1, 2, 3, 4]);
    expect(appendEvents(current, [event(3), event(4)], 3).map((item) => item.id)).toEqual([2, 3, 4]);
  });

  it("returns the same list when a reconnect replays known events", () => {
    const current = [event(1), event(2)];
    expect(appendEvents(current, [event(1), event(2)])).toBe(current);
  });
});

describe("TaskHistoryCache", () => {
  it("keeps the most recently used histories and drops the oldest", () => {
    const cache = new TaskHistoryCache();
    const history = new Map();
    for (let index = 0; index < 41; index++) cache.set(`task-${index}`, history);
    cache.set("task-1", history);
    cache.set("task-41", history);

    expect(cache.get("task-0").size).toBe(0);
    expect(cache.get("task-1")).toBe(history);
    expect(cache.get("task-2")).not.toBe(history);
    expect(cache.get("task-41")).toBe(history);
  });
});
