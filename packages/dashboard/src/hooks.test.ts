import { describe, expect, it } from "vitest";
import type { TaskEvent } from "./api";
import { appendEvents, mergeEvents } from "./hooks";

function event(id: number): TaskEvent {
  return { id, taskId: "task", at: "2026-10-30T00:00:00Z", kind: "message", title: null, text: `event ${id}`, ref: null, parent: null };
}

describe("mergeEvents", () => {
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
