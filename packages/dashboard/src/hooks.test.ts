import { describe, expect, it } from "vitest";
import type { TaskEvent } from "./api";
import { mergeEvents } from "./hooks";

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
