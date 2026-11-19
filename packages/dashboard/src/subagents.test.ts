import { describe, expect, it } from "vitest";
import type { TaskEvent } from "./api";
import {
  continueSubagentPrompt,
  earlierRuns,
  runningSubagents,
  subagentEvents,
  subagentHandle,
  subagentRecords,
  subagentResult,
  subagentsOf,
} from "./subagents";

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

  it("finds the result of an agent nested under a workflow", () => {
    const nested = [
      event({ kind: "agent", title: "workflow", text: "Probe", ref: "w1" }),
      event({ kind: "agent", title: "pinger", text: "Reply pong", ref: "p1", parent: "w1" }),
      event({ kind: "output", text: "pong", ref: "p1", parent: "w1" }),
    ];
    expect(subagentResult(nested, "p1")?.text).toBe("pong");
    expect(subagentEvents(nested, "w1").map((item) => item.ref)).toEqual(["p1", "p1"]);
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

describe("continuing a subagent", () => {
  it("finds the id Claude Code gave the subagent, and keeps it with the subagent's records", () => {
    const handle = event({ kind: "handle", text: "ag1", ref: "a1" });
    expect(subagentHandle([...events, handle], "a1")).toBe("ag1");
    expect(subagentHandle(events, "a1")).toBeNull();
    expect(subagentRecords([handle], events)).toEqual([handle]);
  });

  it("finds the earlier runs of a subagent that was messaged again, across turns and oldest first", () => {
    const log = [
      event({ kind: "handle", text: "ag1", ref: "a1", taskId: "turn1" }),
      event({ kind: "handle", text: "other", ref: "b1", taskId: "turn1" }),
      event({ kind: "handle", text: "ag1", ref: "s1", taskId: "turn1" }),
      event({ kind: "handle", text: "ag1", ref: "s2", taskId: "turn2" }),
    ];
    expect(earlierRuns(log, "turn2", "s2")).toEqual([
      { taskId: "turn1", ref: "a1" },
      { taskId: "turn1", ref: "s1" },
    ]);
    expect(earlierRuns(log, "turn1", "a1")).toEqual([]);
    expect(earlierRuns(log, "turn1", "missing")).toEqual([]);
  });

  it("asks the main session to pass the message on word for word with SendMessage", () => {
    const prompt = continueSubagentPrompt("ag1", "find shop", "Also check the prices");
    expect(prompt).toContain('SendMessage (to: "ag1")');
    expect(prompt).toContain('"find shop"');
    expect(prompt.endsWith("\n\nAlso check the prices")).toBe(true);
  });
});
