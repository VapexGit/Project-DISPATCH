import { describe, expect, it, vi } from "vitest";
import { InvalidRequestError } from "../domain/errors.js";
import type { AgentRunRequest } from "../domain/ports.js";
import { FakeAgent, createCoordinator } from "../testing/fixtures.js";
import { type WaitTargets, WaitService } from "./wait-service.js";

const user = { agent: "user", taskId: null };
const finishers = new Map<string, (result: string) => void>();

function heldUntilFinished(request: AgentRunRequest): Promise<string> {
  request.inbox.listen(() => {});
  return new Promise((resolve, reject) => {
    finishers.set(request.prompt.split("\n").at(-1) ?? "", resolve);
    request.signal.addEventListener("abort", () => reject(request.signal.reason));
  });
}

function finish(prompt: string, result: string): void {
  finishers.get(prompt)?.(result);
}

async function setup() {
  const coordinator = await createCoordinator([new FakeAgent("claude", heldUntilFinished), new FakeAgent("codex", heldUntilFinished)]);
  const waits = new WaitService(coordinator.tasks, coordinator.locks, coordinator.feed, 5);
  const running = async (agent: string, prompt: string, from: { agent: string; taskId: string | null } = user) => {
    const task = coordinator.tasks.delegate(from, agent, prompt);
    await vi.waitFor(() => expect(coordinator.tasks.get(task.id).status).toBe("running"));
    return task;
  };
  return { coordinator, waits, running };
}

const targets = (overrides: Partial<WaitTargets>): WaitTargets => ({ taskIds: [], locks: [], until: "any", timeoutMs: 5_000, ...overrides });

describe("WaitService", () => {
  it("returns once a session finishes, with its result", async () => {
    const { coordinator, waits, running } = await setup();
    const task = await running("codex", "build the shop");

    const waiting = waits.waitFor(user, targets({ taskIds: [task.id] }), new AbortController().signal);
    finish("build the shop", "shop built");

    expect(await waiting).toMatchObject({ ended: "done", tasks: [{ id: task.id, status: "succeeded", result: "shop built" }] });
    await coordinator.tasks.drain();
  });

  it("waits for the session's latest turn, so a follow-up keeps it going", async () => {
    const { coordinator, waits, running } = await setup();
    const first = await running("codex", "draw a cat");
    finish("draw a cat", "cat drawn");
    await vi.waitFor(() => expect(coordinator.tasks.get(first.id).status).toBe("succeeded"));
    const next = coordinator.tasks.followUp(first.id, "make it orange");
    await vi.waitFor(() => expect(coordinator.tasks.get(next.id).status).toBe("running"));

    let settled = false;
    const waiting = waits.waitFor(user, targets({ taskIds: [first.id] }), new AbortController().signal).finally(() => (settled = true));
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(settled).toBe(false);
    finish("make it orange", "orange cat");

    expect(await waiting).toMatchObject({ ended: "done", tasks: [{ id: next.id, result: "orange cat" }] });
    await coordinator.tasks.drain();
  });

  it("returns once another session's lock is released", async () => {
    const { coordinator, waits } = await setup();
    coordinator.locks.acquire({ agent: "codex", taskId: null }, "file:src/Shop.luau", 600);

    const waiting = waits.waitFor(user, targets({ locks: ["file:src/Shop.luau"] }), new AbortController().signal);
    coordinator.locks.release({ agent: "codex", taskId: null }, "file:src/Shop.luau");

    expect(await waiting).toMatchObject({ ended: "done", locks: [{ resource: "file:src/Shop.luau", free: true }] });
  });

  it("with until all, waits for every session and lock", async () => {
    const { coordinator, waits, running } = await setup();
    const a = await running("codex", "task a");
    const b = await running("claude", "task b");

    let settled = false;
    const waiting = waits.waitFor(user, targets({ taskIds: [a.id, b.id], until: "all" }), new AbortController().signal).finally(() => (settled = true));
    finish("task a", "a done");
    await vi.waitFor(() => expect(coordinator.tasks.get(a.id).status).toBe("succeeded"));
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(settled).toBe(false);
    finish("task b", "b done");

    expect((await waiting).tasks.map((task) => task.result)).toEqual(["a done", "b done"]);
    await coordinator.tasks.drain();
  });

  it("ends early when a message reaches the waiting session, and pauses its idle timer meanwhile", async () => {
    const { coordinator, waits, running } = await setup();
    const planner = await running("claude", "plan the shop");
    const doer = await running("codex", "build it", { agent: "claude", taskId: planner.id });
    const caller = { agent: "claude", taskId: planner.id };

    const waiting = waits.waitFor(caller, targets({ taskIds: [doer.id] }), new AbortController().signal);
    expect(waits.isWaiting(planner.id)).toBe(true);
    coordinator.tasks.message({ agent: "codex", taskId: doer.id }, planner.id, "which colour?");

    expect(await waiting).toMatchObject({ ended: "message", tasks: [{ id: doer.id, status: "running" }] });
    expect(waits.isWaiting(planner.id)).toBe(false);
    coordinator.tasks.cancel(doer.id);
    coordinator.tasks.cancel(planner.id);
    await coordinator.tasks.drain();
  });

  it("returns after the timeout, and stops when the caller gives up", async () => {
    const { coordinator, waits, running } = await setup();
    const task = await running("codex", "slow work");

    expect(await waits.waitFor(user, targets({ taskIds: [task.id], timeoutMs: 20 }), new AbortController().signal)).toMatchObject({
      ended: "timeout",
      tasks: [{ status: "running" }],
    });
    const controller = new AbortController();
    const abandoned = waits.waitFor(user, targets({ taskIds: [task.id] }), controller.signal);
    controller.abort();
    await expect(abandoned).rejects.toThrow(InvalidRequestError);
    coordinator.tasks.cancel(task.id);
    await coordinator.tasks.drain();
  });

  it("refuses to wait on nothing or on the caller's own session", async () => {
    const { coordinator, waits, running } = await setup();
    const task = await running("claude", "own work");
    const signal = new AbortController().signal;

    expect(() => waits.waitFor(user, targets({}), signal)).toThrow(/at least one.*report back to you on their own/);
    expect(() => waits.waitFor({ agent: "claude", taskId: task.id }, targets({ taskIds: [task.id] }), signal)).toThrow(
      /your own session.*report back to you on their own/,
    );
    coordinator.tasks.cancel(task.id);
    await coordinator.tasks.drain();
  });
});
