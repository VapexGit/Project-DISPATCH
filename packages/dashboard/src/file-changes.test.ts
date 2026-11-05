import { describe, expect, it } from "vitest";
import type { TaskEvent } from "./api";
import { changedFiles } from "./file-changes";

let nextId = 1;

function event(kind: TaskEvent["kind"], title: string | null, text: string): TaskEvent {
  return { id: nextId++, taskId: "t", at: "2026-11-05T10:00:00.000Z", kind, title, text, ref: null, parent: null };
}

describe("changedFiles", () => {
  it("lists each file a session touched once, sorted, with its overall change", () => {
    const events = [
      event("file", "Edit", "src/shop.lua"),
      event("message", null, "Done"),
      event("file", "Add", "src/cart.lua"),
      event("file", "Update", "src/cart.lua"),
      event("file", "Write", "docs/shop.md"),
      event("file", "Delete", "src/old.lua"),
      event("file", "Edit", ""),
    ];

    expect(changedFiles(events)).toEqual([
      { path: "docs/shop.md", mark: "M" },
      { path: "src/cart.lua", mark: "A" },
      { path: "src/old.lua", mark: "D" },
      { path: "src/shop.lua", mark: "M" },
    ]);
  });
});
