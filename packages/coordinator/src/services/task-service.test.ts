import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { DelegationRejectedError, NotFoundError } from "../domain/errors.js";
import { FakeAgent, createCoordinator } from "../testing/fixtures.js";

const claude = { agent: "claude", taskId: null };

describe("TaskService", () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  it("runs a delegated task and stores the result", async () => {
    const codex = new FakeAgent("codex", async () => "review complete");
    const { tasks } = createCoordinator([new FakeAgent("claude"), codex]);

    const queued = tasks.delegate(claude, "codex", "review inventory");
    await tasks.drain();

    expect(tasks.get(queued.id)).toMatchObject({ status: "succeeded", result: "review complete", requestedBy: "claude" });
    expect(codex.requests[0]?.coordinatorUrl).toBe(`http://coordinator.test/mcp/codex?task=${queued.id}`);
    expect(codex.requests[0]?.prompt).toContain("review inventory");
  });

  it("records agent failures", async () => {
    const codex = new FakeAgent("codex", async () => {
      throw new Error("rate limited");
    });
    const { tasks } = createCoordinator([new FakeAgent("claude"), codex]);

    const queued = tasks.delegate(claude, "codex", "work");
    await tasks.drain();

    expect(tasks.get(queued.id)).toMatchObject({ status: "failed", error: "rate limited" });
  });

  it("runs one task per agent at a time, in order", async () => {
    let active = 0;
    let maxActive = 0;
    const order: string[] = [];
    const codex = new FakeAgent("codex", async (request) => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      await new Promise((resolve) => setTimeout(resolve, 10));
      order.push(request.prompt.split("\n").at(-1) ?? "");
      active -= 1;
      return "ok";
    });
    const { tasks } = createCoordinator([new FakeAgent("claude"), codex]);

    tasks.delegate(claude, "codex", "first");
    tasks.delegate(claude, "codex", "second");
    await tasks.drain();

    expect(maxActive).toBe(1);
    expect(order).toEqual(["first", "second"]);
  });

  it("rejects delegation back up the chain", async () => {
    const { tasks } = createCoordinator([new FakeAgent("claude"), new FakeAgent("codex", () => new Promise(() => {}))]);
    const parent = tasks.delegate(claude, "codex", "work");

    expect(() => tasks.delegate(tasks.callerFor("codex", parent.id), "claude", "help")).toThrow(DelegationRejectedError);
  });

  it("rejects unknown agents and tasks that belong to another agent", () => {
    const { tasks } = createCoordinator([new FakeAgent("claude"), new FakeAgent("codex", () => new Promise(() => {}))]);
    const parent = tasks.delegate(claude, "codex", "work");

    expect(() => tasks.delegate(claude, "gemini", "work")).toThrow(NotFoundError);
    expect(() => tasks.callerFor("claude", parent.id)).toThrow(NotFoundError);
  });

  it("fails running tasks and resumes queued ones after a restart", async () => {
    const dir = mkdtempSync(join(tmpdir(), "coordinator-test-"));
    tempDirs.push(dir);
    const databasePath = join(dir, "coordinator.db");

    const first = createCoordinator([new FakeAgent("claude"), new FakeAgent("codex", () => new Promise(() => {}))], databasePath);
    const interrupted = first.tasks.delegate(claude, "codex", "long job");
    const waiting = first.tasks.delegate(claude, "codex", "next job");
    first.database.close();

    const second = createCoordinator([new FakeAgent("claude"), new FakeAgent("codex")], databasePath);
    expect(second.tasks.recoverInterrupted()).toBe(1);
    second.tasks.resumeQueued();
    await second.tasks.drain();

    expect(second.tasks.get(interrupted.id).status).toBe("failed");
    expect(second.tasks.get(waiting.id)).toMatchObject({ status: "succeeded", result: "codex done" });
    second.database.close();
  });
});
