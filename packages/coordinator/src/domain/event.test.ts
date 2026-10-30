import { describe, expect, it } from "vitest";
import { toNewTaskEvent } from "./event.js";

describe("toNewTaskEvent", () => {
  it("keeps a long agent message whole", () => {
    const text = "x".repeat(12000);
    expect(toNewTaskEvent("task", "2026-10-30T00:00:00Z", { kind: "message", text }).text).toBe(text);
  });

  it("keeps a subagent report up to the long limit", () => {
    const text = "x".repeat(12000);
    expect(toNewTaskEvent("task", "2026-10-30T00:00:00Z", { kind: "output", text, long: true }).text).toBe(text);
  });

  it("clips long tool output", () => {
    const text = "x".repeat(12000);
    expect(toNewTaskEvent("task", "2026-10-30T00:00:00Z", { kind: "output", text }).text).toBe(`${"x".repeat(4000)}…`);
  });
});
