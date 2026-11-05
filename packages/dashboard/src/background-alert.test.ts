import { describe, expect, it } from "vitest";
import type { Task, TaskEvent } from "./api";
import { backgroundAlert } from "./background-alert";

const event = (kind: TaskEvent["kind"], text: string): TaskEvent => ({
  id: 1,
  taskId: "t",
  at: "2026-10-31T10:00:00.000Z",
  kind,
  title: null,
  text,
  ref: null,
  parent: null,
});

const task = { agent: "claude", parentId: null } as Task;
const delegated = { agent: "codex", parentId: "p", requestedBy: "claude", prompt: "Review the shop code\nin detail" } as Task;

describe("backgroundAlert", () => {
  it("passes on what an agent wants the user to see", () => {
    expect(backgroundAlert(event("alert", "The render finished"), task)).toEqual({ title: "claude", body: "The render finished" });
  });

  it("says when a session the user started finishes or fails", () => {
    expect(backgroundAlert(event("status", "Succeeded"), task)).toEqual({ title: "claude finished", body: "Open the session to see the result" });
    expect(backgroundAlert(event("status", "Failed: out of memory"), task)).toEqual({ title: "claude failed", body: "out of memory" });
  });

  it("says when a delegated task finishes or fails, and whose it was", () => {
    expect(backgroundAlert(event("status", "Succeeded"), delegated)).toEqual({ title: "codex finished claude's task", body: "Review the shop code" });
    expect(backgroundAlert(event("status", "Failed: timed out"), delegated)).toEqual({ title: "codex failed claude's task", body: "timed out" });
  });

  it("stays quiet about everything else", () => {
    expect(backgroundAlert(event("status", "Started codex"), delegated)).toBeNull();
    expect(backgroundAlert(event("status", "Started claude"), task)).toBeNull();
    expect(backgroundAlert(event("message", "Hello"), task)).toBeNull();
    expect(backgroundAlert(event("alert", "Hello"), undefined)).toBeNull();
  });
});
