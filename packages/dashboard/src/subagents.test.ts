import { describe, expect, it } from "vitest";
import type { TaskEvent } from "./api";
import { runningSubagents, subagentEvents, subagentRecords, subagentResult, subagentsOf } from "./subagents";

let nextId = 0;

function event(fields: Partial<TaskEvent>): TaskEvent {
  nextId += 1;
  return { id: nextId, taskId: "task", at: "2026-10-30T00:00:00Z", kind: "message", title: null, text: "", ref: null, parent: null, ...fields };
}

const events = [
  event({ kind: "agent", title: "Explore", text: "find shop", ref: "a1" }),
  event({ kind: "agent", title: "general-purpose", text: "audit", ref: "a2" }),
  event({ kind: "tool", title: "Read", text: "Shop.luau", ref: "t1", parent: "a1" }),
  event({ kind: "output", text: "local Shop", ref: "t1", parent: "a1" }),
  event({ kind: "message", text: "Found it", parent: "a1" }),
  event({ kind: "output", text: "Shop is in Shop.luau", ref: "a1" }),
  event({ kind: "agent", title: "general-purpose", text: "broken", ref: "a3" }),
  event({ kind: "error", text: "Agent failed", ref: "a3" }),
];

describe("subagentsOf", () => {
  it("keeps an agent running until its own result arrives", () => {
    expect(subagentsOf(events, "running").map(({ event, status }) => [event.ref, status])).toEqual([
      ["a1", "succeeded"],
      ["a2", "running"],
      ["a3", "failed"],
    ]);
  });

  it("marks an unfinished agent failed once its turn has stopped", () => {
    expect(subagentsOf(events, "succeeded").find(({ event }) => event.ref === "a2")?.status).toBe("failed");
  });
});

describe("runningSubagents", () => {
  it("drops agents that finished or failed", () => {
    expect(runningSubagents(events, "running").map(({ event }) => event.ref)).toEqual(["a2"]);
  });

  it("drops everything once the turn has stopped", () => {
    expect(runningSubagents(events, "succeeded")).toEqual([]);
  });
});

describe("subagent transcript", () => {
  it("picks the agent's own events and final result", () => {
    expect(subagentEvents(events, "a1").map((item) => item.text)).toEqual(["Shop.luau", "local Shop", "Found it"]);
    expect(subagentResult(events, "a1")?.text).toBe("Shop is in Shop.luau");
    expect(subagentResult(events, "a2")).toBeUndefined();
  });
});

describe("subagentRecords", () => {
  it("keeps launches and the results that finish them, including launches seen earlier", () => {
    const earlier = [event({ kind: "agent", title: "Explore", text: "old", ref: "a0" })];
    const live = [
      event({ kind: "tool", title: "Read", text: "x", ref: "t1", parent: "a0" }),
      event({ kind: "output", text: "x body", ref: "t1", parent: "a0" }),
      event({ kind: "output", text: "old report", ref: "a0" }),
      event({ kind: "agent", title: "Explore", text: "new", ref: "a9" }),
    ];
    expect(subagentRecords(live, earlier).map((item) => item.text)).toEqual(["old report", "new"]);
  });
});
