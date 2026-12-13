import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ConflictError, DelegationRejectedError, InvalidRequestError, NotFoundError } from "../domain/errors.js";
import { FakeAgent, createCoordinator, testProjectDir, untilAborted } from "../testing/fixtures.js";

const claude = { agent: "claude", taskId: null };
const never = (): Promise<string> => new Promise(() => {});

describe("TaskService", () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  it("runs a delegated task in the project folder with the workflow briefing", async () => {
    const codex = new FakeAgent("codex", async () => "review complete");
    const { tasks, capabilities } = await createCoordinator([new FakeAgent("claude"), codex]);
    await capabilities.refresh();

    const queued = tasks.delegate(claude, "codex", "review inventory");
    await tasks.drain();

    expect(tasks.get(queued.id)).toMatchObject({ status: "succeeded", result: "review complete", projectDir: testProjectDir });
    const request = codex.requests[0];
    expect(request?.cwd).toBe(testProjectDir);
    expect(request?.coordinatorUrl).toBe(`http://coordinator.test/mcp/codex?task=${queued.id}`);
    expect(request?.prompt).toContain("# Dispatch workflow");
    expect(request?.prompt).toContain("claude-tools (Connected)");
    expect(request?.prompt).toContain("review inventory");
  });

  it("releases the locks a run still holds when its turn ends", async () => {
    const coordinator = await createCoordinator([
      new FakeAgent("claude"),
      new FakeAgent("codex", async (request) => {
        const taskId = new URL(request.coordinatorUrl).searchParams.get("task");
        coordinator.locks.acquire({ agent: "codex", taskId }, "file:CLAUDE.md", 600);
        return "edited";
      }),
    ]);
    coordinator.locks.acquire(claude, "desktop:main", 600);

    coordinator.tasks.delegate(claude, "codex", "edit the rules");
    await coordinator.tasks.drain();

    expect(coordinator.locks.active(claude, true).map((lock) => lock.holder)).toEqual(["claude"]);
  });

  it("resumes the agent session for follow-up turns", async () => {
    const codex = new FakeAgent("codex", async (request) => {
      request.onSession("thread-1");
      return request.resumeSessionId ? "second answer" : "first answer";
    });
    const { tasks } = await createCoordinator([new FakeAgent("claude"), codex]);

    const first = tasks.delegate(claude, "codex", "build the shop");
    const second = tasks.followUp(first.id, "now add a discount");
    await tasks.drain();

    expect(tasks.get(first.id)).toMatchObject({ sessionId: "thread-1", result: "first answer" });
    expect(tasks.get(second.id)).toMatchObject({
      continuesId: first.id,
      requestedBy: "user",
      agent: "codex",
      projectDir: testProjectDir,
      result: "second answer",
    });
    expect(codex.requests[1]?.resumeSessionId).toBe("thread-1");
    expect(codex.requests[1]?.prompt).toBe("now add a discount");
    expect(() => tasks.followUp(first.id, "branch")).toThrow(/latest turn/);
  });

  it("passes the chosen model and effort to the agent and keeps them for follow-ups unless changed", async () => {
    const codex = new FakeAgent("codex", async (request) => {
      request.onSession("thread-1");
      return "ok";
    });
    const { tasks } = await createCoordinator([new FakeAgent("claude"), codex]);

    const first = tasks.delegate(claude, "codex", "build", { model: "gpt-6-sol", effort: "high" });
    await tasks.drain();
    const second = tasks.followUp(first.id, "more");
    await tasks.drain();
    tasks.followUp(second.id, "again", { effort: null });
    await tasks.drain();

    expect(codex.requests.map(({ model, effort }) => ({ model, effort }))).toEqual([
      { model: "gpt-6-sol", effort: "high" },
      { model: "gpt-6-sol", effort: "high" },
      { model: "gpt-6-sol", effort: null },
    ]);
  });

  it("resumes the newest turn with a session, so a removed queued reply doesn't break the conversation", async () => {
    const codex = new FakeAgent("codex", async (request) => {
      request.onSession("thread-1");
      return "ok";
    });
    const { tasks } = await createCoordinator([new FakeAgent("claude"), codex]);
    const first = tasks.delegate(claude, "codex", "work");
    const removed = tasks.followUp(first.id, "never mind");
    tasks.withdraw(removed.id);
    await tasks.drain();
    tasks.followUp(removed.id, "more");
    await tasks.drain();

    expect(codex.requests.map((request) => request.resumeSessionId)).toEqual([null, "thread-1"]);
    expect(codex.requests[1]?.prompt).toBe("more");
  });

  it("starts the agent afresh, with the briefing, when no earlier turn has a session", async () => {
    const codex = new FakeAgent("codex");
    const { tasks } = await createCoordinator([new FakeAgent("claude"), codex]);
    const first = tasks.delegate(claude, "codex", "work");
    const second = tasks.followUp(first.id, "more");
    await tasks.drain();

    expect(tasks.get(second.id).status).toBe("succeeded");
    expect(codex.requests[1]).toMatchObject({ resumeSessionId: null });
    expect(codex.requests[1]?.prompt).toContain("## Task\n\nmore");
  });

  it("refuses to delegate when no project is open", async () => {
    const { tasks } = await createCoordinator([new FakeAgent("claude"), new FakeAgent("codex")], { projectDir: null });
    expect(() => tasks.delegate(claude, "codex", "work")).toThrow(/Open a project/);
  });

  it("records agent failures", async () => {
    const codex = new FakeAgent("codex", async () => {
      throw new Error("rate limited");
    });
    const { tasks } = await createCoordinator([new FakeAgent("claude"), codex]);

    const queued = tasks.delegate(claude, "codex", "work");
    await tasks.drain();

    expect(tasks.get(queued.id)).toMatchObject({ status: "failed", error: "rate limited" });
  });

  it("runs separate sessions of one agent at once and each session's turns in order", async () => {
    let active = 0;
    let maxActive = 0;
    const order: string[] = [];
    const codex = new FakeAgent("codex", async (request) => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      request.onSession(`thread-${request.prompt.split("\n").at(-1)}`);
      await new Promise((resolve) => setTimeout(resolve, 10));
      order.push(request.prompt.split("\n").at(-1) ?? "");
      active -= 1;
      return "ok";
    });
    const { tasks } = await createCoordinator([new FakeAgent("claude"), codex]);

    const first = tasks.delegate(claude, "codex", "first");
    tasks.delegate(claude, "codex", "second");
    tasks.followUp(first.id, "first again");
    await tasks.drain();

    expect(maxActive).toBe(2);
    expect(order).toEqual(["first", "second", "first again"]);
    expect(codex.requests[2]?.resumeSessionId).toBe("thread-first");
  });

  it("rejects delegation back up the chain", async () => {
    const { tasks } = await createCoordinator([new FakeAgent("claude"), new FakeAgent("codex", never)]);
    const parent = tasks.delegate(claude, "codex", "work");

    expect(() => tasks.delegate(tasks.callerFor("codex", parent.id), "claude", "help")).toThrow(DelegationRejectedError);
  });

  it("rejects unknown agents and tasks that belong to another agent", async () => {
    const { tasks } = await createCoordinator([new FakeAgent("claude"), new FakeAgent("codex", never)]);
    const parent = tasks.delegate(claude, "codex", "work");

    expect(() => tasks.delegate(claude, "gemini", "work")).toThrow(NotFoundError);
    expect(() => tasks.callerFor("claude", parent.id)).toThrow(NotFoundError);
  });

  it("refuses MCP calls for a task that has finished, such as from a process left over after a crash", async () => {
    const { tasks } = await createCoordinator([new FakeAgent("claude"), new FakeAgent("codex")]);
    const finished = tasks.delegate(claude, "codex", "work");
    await tasks.drain();

    expect(() => tasks.callerFor("codex", finished.id)).toThrow("is no longer running");
    expect(tasks.callerFor("codex", null)).toEqual({ agent: "codex", taskId: null });
  });

  it("records a timeline of status and agent events", async () => {
    const codex = new FakeAgent("codex", async (request) => {
      request.onEvent({ kind: "command", title: "Shell", text: "node --version", ref: "1" });
      request.onEvent({ kind: "message", text: "  done  " });
      return "ok";
    });
    const { tasks } = await createCoordinator([new FakeAgent("claude"), codex]);

    const queued = tasks.delegate(claude, "codex", "work");
    await tasks.drain();

    expect(tasks.eventsFor(queued.id).map(({ kind, title, text, ref }) => [kind, title, text, ref])).toEqual([
      ["status", null, "Queued by claude", null],
      ["status", null, "Started codex", null],
      ["command", "Shell", "node --version", "1"],
      ["message", null, "done", null],
      ["status", null, "Succeeded", null],
    ]);
    expect(tasks.eventsAfter(2, 10).map((event) => event.id)).toEqual([3, 4, 5]);
  });

  it("keeps the model and effort a run reports, and starts follow-ups without them", async () => {
    const codex = new FakeAgent("codex", async (request) => {
      request.onRunInfo({ model: "gpt-6.1-sol", effort: "high" });
      return "ok";
    });
    const { tasks } = await createCoordinator([new FakeAgent("claude"), codex]);

    const first = tasks.delegate(claude, "codex", "work");
    await tasks.drain();
    expect(tasks.get(first.id)).toMatchObject({ status: "succeeded", model: null, ranModel: "gpt-6.1-sol", ranEffort: "high" });
    expect(tasks.followUp(first.id, "more")).toMatchObject({ ranModel: null, ranEffort: null });
    await tasks.drain();
  });

  it("lists only subagent launches and the results that finish them", async () => {
    const claudeAgent = new FakeAgent("claude", async (request) => {
      request.onEvent({ kind: "agent", title: "Explore", text: "find shop", ref: "a1" });
      request.onEvent({ kind: "tool", title: "Read", text: "Shop.luau", ref: "t1", parent: "a1" });
      request.onEvent({ kind: "output", text: "local Shop", ref: "t1", parent: "a1" });
      request.onEvent({ kind: "command", title: "Bash", text: "ls", ref: "c1" });
      request.onEvent({ kind: "output", text: "a b", ref: "c1" });
      request.onEvent({ kind: "output", text: "Shop is in Shop.luau", ref: "a1" });
      return "ok";
    });
    const { tasks } = await createCoordinator([claudeAgent, new FakeAgent("codex")]);

    tasks.delegate({ agent: "user", taskId: null }, "claude", "find it");
    await tasks.drain();

    expect(tasks.subagentEvents(testProjectDir, 10).map(({ kind, text, ref }) => [kind, text, ref])).toEqual([
      ["agent", "find shop", "a1"],
      ["output", "Shop is in Shop.luau", "a1"],
    ]);
    expect(tasks.subagentEvents("C:/elsewhere", 10)).toEqual([]);
  });

  it("delivers a notice to a running turn that is listening", async () => {
    const heard: string[] = [];
    let finish = (_result: string): void => {};
    const claudeAgent = new FakeAgent("claude", (request) => {
      request.inbox.listen((text) => heard.push(text));
      return new Promise((resolve) => (finish = resolve));
    });
    const { tasks } = await createCoordinator([claudeAgent, new FakeAgent("codex")]);
    const running = tasks.delegate({ agent: "user", taskId: null }, "claude", "build the shop");
    await vi.waitFor(() => expect(tasks.get(running.id).status).toBe("running"));

    expect(tasks.notify(`claude:${running.id}`, "your lock was released")).toBe("delivered");

    expect(heard).toEqual(["your lock was released"]);
    expect(tasks.eventsFor(running.id).at(-1)).toMatchObject({ kind: "prompt", text: "your lock was released" });
    finish("done");
    await tasks.drain();
  });

  it("lets one Claude session message another, signed so it can answer", async () => {
    const heard: string[] = [];
    const finishers: ((result: string) => void)[] = [];
    const claudeAgent = new FakeAgent("claude", (request) => {
      request.inbox.listen((text) => heard.push(text));
      return new Promise((resolve) => finishers.push(resolve));
    });
    const { tasks } = await createCoordinator([claudeAgent, new FakeAgent("codex")]);
    const builder = tasks.delegate({ agent: "user", taskId: null }, "claude", "build the shop UI");
    const wirer = tasks.delegate({ agent: "user", taskId: null }, "claude", "wire up the shop");
    await vi.waitFor(() => expect(tasks.get(wirer.id).status).toBe("running"));

    expect(tasks.message({ agent: "claude", taskId: builder.id }, wirer.id, "The shop UI is done")).toBe("delivered");
    expect(heard).toEqual([
      `Dispatch message from claude (task ${builder.id}):\nThe shop UI is done\nIf it needs an answer, call message_session("${builder.id}", ...). A message wakes a finished session, so don't send one only to acknowledge this.`,
    ]);
    expect(() => tasks.message({ agent: "claude", taskId: builder.id }, builder.id, "hi me")).toThrow(/your own session/);
    for (const finish of finishers) finish("done");
    await tasks.drain();
  });

  it("wakes a finished session with a new turn that reads the message", async () => {
    const codex = new FakeAgent("codex", async (request) => {
      request.onSession("thread-1");
      return "ok";
    });
    const { tasks } = await createCoordinator([new FakeAgent("claude"), codex]);
    const first = tasks.delegate(claude, "codex", "build");
    await tasks.drain();

    expect(tasks.message(claude, first.id, "prices changed")).toBe("new-turn");
    await tasks.drain();

    expect(codex.requests).toHaveLength(2);
    expect(codex.requests[1]).toMatchObject({ resumeSessionId: "thread-1" });
    expect(codex.requests[1]?.prompt).toContain("prices changed");
    const woken = tasks.list({ limit: 10 }).find((task) => task.continuesId === first.id);
    expect(woken).toMatchObject({ requestedBy: "claude", status: "succeeded" });
  });

  it("queues one turn behind a running turn that can't take messages, and folds later messages into it", async () => {
    const finishers: ((result: string) => void)[] = [];
    const codex = new FakeAgent("codex", (request) => {
      request.onSession("thread-1");
      return new Promise((resolve) => finishers.push(resolve));
    });
    const { tasks } = await createCoordinator([new FakeAgent("claude"), codex]);
    const first = tasks.delegate(claude, "codex", "build");
    await vi.waitFor(() => expect(tasks.get(first.id).status).toBe("running"));

    expect(tasks.message(claude, first.id, "one")).toBe("new-turn");
    expect(tasks.message(claude, first.id, "two")).toBe("next-turn");
    finishers.shift()?.("done");
    await vi.waitFor(() => expect(codex.requests).toHaveLength(2));
    finishers.shift()?.("done");
    await tasks.drain();

    expect(codex.requests[1]?.prompt).toMatch(/two[\s\S]*one/);
  });

  it("doesn't wake a session the user stopped", async () => {
    const codex = new FakeAgent("codex", untilAborted);
    const { tasks } = await createCoordinator([new FakeAgent("claude"), codex]);
    const first = tasks.delegate(claude, "codex", "build");
    await vi.waitFor(() => expect(tasks.get(first.id).status).toBe("running"));
    tasks.cancel(first.id);
    await tasks.drain();

    expect(tasks.message(claude, first.id, "are you there?")).toBe("next-turn");
    await tasks.drain();
    expect(codex.requests).toHaveLength(1);
  });

  it("keeps a notice for a stopped session's next turn without waking it, and sends it once", async () => {
    const codex = new FakeAgent("codex", async (request) => {
      request.onSession("thread-1");
      return "ok";
    });
    const { tasks } = await createCoordinator([new FakeAgent("claude"), codex]);
    const first = tasks.delegate(claude, "codex", "build");
    await tasks.drain();

    expect(tasks.notify(`codex:${first.id}`, "your lock was released")).toBe("next-turn");
    await tasks.drain();
    expect(codex.requests).toHaveLength(1);
    expect(tasks.eventsFor(first.id).at(-1)).toMatchObject({ kind: "notice", text: "your lock was released" });

    const second = tasks.followUp(first.id, "carry on");
    await tasks.drain();
    tasks.followUp(second.id, "and again");
    await tasks.drain();

    expect(codex.requests[1]?.prompt).toBe("your lock was released\n\ncarry on");
    expect(codex.requests[2]?.prompt).toBe("and again");
  });

  it("queues /compact behind a running turn instead of sending it in as a message", async () => {
    const heard: string[] = [];
    let finish = (_result: string): void => {};
    const agent = new FakeAgent("claude", (request) => {
      request.inbox.listen((text) => heard.push(text));
      return new Promise((resolve) => (finish = resolve));
    });
    const { tasks } = await createCoordinator([agent]);
    const running = tasks.delegate({ agent: "user", taskId: null }, "claude", "work");
    await vi.waitFor(() => expect(agent.requests).toHaveLength(1));

    const compact = tasks.followUp(running.id, "/compact");

    expect(compact.id).not.toBe(running.id);
    expect(heard).toEqual([]);
    finish("done");
    await vi.waitFor(() => expect(agent.requests).toHaveLength(2));
    finish("compacted");
    await tasks.drain();
  });

  it("sends /compact on its own, and holds a notice for the turn after it", async () => {
    const agent = new FakeAgent("claude", async (request) => {
      request.onSession("session");
      return "done";
    });
    const { tasks } = await createCoordinator([agent]);
    const first = tasks.delegate({ agent: "user", taskId: null }, "claude", "work");
    await tasks.drain();
    tasks.notify(`claude:${first.id}`, "your lock was released");

    const compact = tasks.followUp(first.id, "/compact keep the shop");
    await tasks.drain();
    tasks.followUp(compact.id, "carry on");
    await tasks.drain();

    expect(agent.requests.map((request) => request.prompt).slice(1)).toEqual(["/compact keep the shop", "your lock was released\n\ncarry on"]);
  });

  it("sends a notice to the session's latest turn, not the turn that took the lock", async () => {
    const codex = new FakeAgent("codex", async (request) => {
      request.onSession("thread-1");
      return "ok";
    });
    const { tasks } = await createCoordinator([new FakeAgent("claude"), codex]);
    const first = tasks.delegate(claude, "codex", "build");
    await tasks.drain();
    const second = tasks.followUp(first.id, "carry on");
    await tasks.drain();

    tasks.notify(`codex:${first.id}`, "your lock was released");
    tasks.followUp(second.id, "and again");
    await tasks.drain();

    expect(codex.requests[2]?.prompt).toBe("your lock was released\n\nand again");
  });

  it("can't reach a session Dispatch doesn't run", async () => {
    const { tasks } = await createCoordinator([new FakeAgent("claude"), new FakeAgent("codex")]);
    expect(tasks.notify("claude", "your lock was released")).toBe("unreachable");
  });

  it("recognises every turn of a session as the same session", async () => {
    const codex = new FakeAgent("codex", async (request) => {
      request.onSession("thread-1");
      return "ok";
    });
    const { tasks } = await createCoordinator([new FakeAgent("claude"), codex]);
    const first = tasks.delegate(claude, "codex", "build");
    await tasks.drain();
    const second = tasks.followUp(first.id, "carry on");
    const other = tasks.delegate(claude, "codex", "something else");
    await tasks.drain();

    expect(tasks.sameSession({ agent: "codex", taskId: second.id }, `codex:${first.id}`)).toBe(true);
    expect(tasks.sameSession({ agent: "codex", taskId: other.id }, `codex:${first.id}`)).toBe(false);
    expect(tasks.sameSession({ agent: "codex", taskId: null }, `codex:${first.id}`)).toBe(false);
    expect(tasks.sameSession({ agent: "codex", taskId: first.id }, "codex")).toBe(false);
  });

  it("hands a reply to a running turn that is listening, and queues it when the turn isn't", async () => {
    const heard: string[] = [];
    const heardImages: (readonly string[])[] = [];
    let finish = (_result: string): void => {};
    const claudeAgent = new FakeAgent("claude", (request) => {
      request.onSession("claude-session");
      if (request.resumeSessionId) return Promise.resolve("next turn");
      request.inbox.listen((text, images) => {
        heard.push(text);
        heardImages.push(images);
      });
      return new Promise((resolve) => (finish = resolve));
    });
    const { tasks } = await createCoordinator([claudeAgent, new FakeAgent("codex")]);
    const running = tasks.delegate({ agent: "user", taskId: null }, "claude", "build the shop");
    await vi.waitFor(() => expect(tasks.get(running.id).status).toBe("running"));

    expect(tasks.followUp(running.id, "also add a sell button").id).toBe(running.id);
    expect(heard).toEqual(["also add a sell button"]);
    expect(tasks.eventsFor(running.id).at(-1)).toMatchObject({ kind: "prompt", text: "also add a sell button" });

    expect(tasks.followUp(running.id, "and match this", {}, ["C:\\images\\shop.png"]).id).toBe(running.id);
    expect(heardImages).toEqual([[], ["C:\\images\\shop.png"]]);
    expect(tasks.eventsFor(running.id).slice(-2).map(({ kind, text }) => [kind, text])).toEqual([
      ["prompt", "and match this"],
      ["picture", "C:\\images\\shop.png"],
    ]);

    const queued = tasks.followUp(running.id, "switch model", { model: "opus" });
    expect(queued.id).not.toBe(running.id);
    expect(heard).toHaveLength(2);

    finish("shop built");
    await tasks.drain();
    expect(tasks.get(queued.id)).toMatchObject({ status: "succeeded", continuesId: running.id });
  });

  it("stops one subagent of a running turn by the id Claude Code gave it", async () => {
    const stopped: string[] = [];
    let finish = (_result: string): void => {};
    const claudeAgent = new FakeAgent("claude", (request) => {
      request.onEvent({ kind: "agent", title: "general-purpose", text: "sleeper", ref: "toolu_1" });
      request.onEvent({ kind: "handle", text: "a734f7eb", ref: "toolu_1" });
      request.inbox.listenForStops((subagentId) => stopped.push(subagentId));
      return new Promise((resolve) => (finish = resolve));
    });
    const { tasks } = await createCoordinator([claudeAgent, new FakeAgent("codex")]);
    const running = tasks.delegate({ agent: "user", taskId: null }, "claude", "build the shop");
    await vi.waitFor(() => expect(tasks.get(running.id).status).toBe("running"));

    tasks.stopSubagent(running.id, "toolu_1");
    expect(stopped).toEqual(["a734f7eb"]);
    expect(() => tasks.stopSubagent(running.id, "toolu_unknown")).toThrow(NotFoundError);

    finish("done");
    await tasks.drain();
    expect(() => tasks.stopSubagent(running.id, "toolu_1")).toThrow(InvalidRequestError);
  });

  it("lists the earlier turns of a session even when they fall outside the recent limit", async () => {
    const codex = new FakeAgent("codex", async (request) => {
      request.onSession("thread");
      return "ok";
    });
    const { tasks } = await createCoordinator([new FakeAgent("claude"), codex]);
    const first = tasks.delegate(claude, "codex", "one");
    await tasks.drain();
    const second = tasks.followUp(first.id, "two");
    await tasks.drain();
    const third = tasks.followUp(second.id, "three");
    await tasks.drain();

    expect(tasks.listWithEarlierTurns({ limit: 1 }).map((task) => task.id)).toEqual([third.id, second.id, first.id]);
  });

  it("stops delegated turns and queued follow-ups and revokes their credentials", async () => {
    const codex = new FakeAgent("codex", untilAborted);
    const { tasks, locks } = await createCoordinator([new FakeAgent("claude"), codex]);
    const running = tasks.delegate(claude, "codex", "long");
    const queued = tasks.followUp(running.id, "next");
    locks.acquire({ agent: "codex", taskId: running.id }, "desktop:main", 600);
    const header = `Bearer ${codex.requests[0]?.coordinatorToken}`;
    expect(tasks.authenticates(running.id, header)).toBe(true);
    expect(tasks.authenticates(queued.id, header)).toBe(false);
    expect(tasks.stopAll()).toEqual({ stopped: 2, queuedCancelled: 1 });
    expect(tasks.authenticates(running.id, header)).toBe(false);
    await tasks.drain();
    expect(tasks.get(queued.id).status).toBe("failed");
    expect(locks.active(claude, true)).toEqual([]);
    expect(codex.requests).toHaveLength(1);
  });

  it("counts each cancellation request once across projects", async () => {
    const { tasks, projects } = await createCoordinator([new FakeAgent("claude"), new FakeAgent("codex", untilAborted)]);
    const first = tasks.delegate(claude, "codex", "first project");
    const queued = tasks.followUp(first.id, "next");
    const dir = mkdtempSync(join(tmpdir(), "coordinator-test-"));
    tempDirs.push(dir);
    await projects.open(dir);
    const second = tasks.delegate(claude, "codex", "second project");

    expect(second.projectDir).not.toBe(first.projectDir);
    expect(tasks.stopAll()).toEqual({ stopped: 3, queuedCancelled: 1 });
    expect(tasks.get(queued.id).status).toBe("failed");
    expect(tasks.stopAll()).toEqual({ stopped: 0, queuedCancelled: 0 });
    await tasks.drain();
    for (const task of [first, second]) expect(tasks.get(task.id).error).toBe("Cancelled by the user");
  });

  it("cancels running and queued tasks", async () => {
    const { tasks } = await createCoordinator([new FakeAgent("claude"), new FakeAgent("codex", untilAborted)]);
    const running = tasks.delegate(claude, "codex", "long");
    const queued = tasks.followUp(running.id, "next");

    expect(() => tasks.withdraw(running.id)).toThrow(ConflictError);
    expect(tasks.get(running.id).status).toBe("running");
    expect(tasks.cancel(queued.id).status).toBe("failed");
    tasks.cancel(running.id);
    await tasks.drain();

    expect(tasks.get(running.id)).toMatchObject({ status: "failed", error: "Cancelled by the user" });
    expect(tasks.get(queued.id)).toMatchObject({ status: "failed", error: "Cancelled by the user" });
    expect(() => tasks.cancel(running.id)).toThrow(InvalidRequestError);
  });

  it("ignores what a stopped run still reports after it ends, so it stays stopped", async () => {
    let lateReport = (): void => {};
    const codex = new FakeAgent("codex", (request) => {
      lateReport = () => {
        request.onUsage({ input: 10, output: 5 });
        request.onSession("late-session");
        request.onEvent({ kind: "tool", title: "execute_luau", text: "late call", ref: "late" });
        request.onLive({ phase: "tool", detail: "execute_luau" });
      };
      return untilAborted(request);
    });
    const { tasks } = await createCoordinator([new FakeAgent("claude"), codex]);
    const running = tasks.delegate(claude, "codex", "long");
    await vi.waitFor(() => expect(tasks.get(running.id).status).toBe("running"));

    tasks.cancel(running.id);
    await tasks.drain();
    lateReport();

    expect(tasks.get(running.id)).toMatchObject({ status: "failed", error: "Cancelled by the user", sessionId: null });
    expect(tasks.eventsFor(running.id).at(-1)).toMatchObject({ kind: "status", text: "Failed: Cancelled by the user" });
  });

  it("stops a run that goes silent for the idle limit and says why", async () => {
    const { tasks } = await createCoordinator([new FakeAgent("claude"), new FakeAgent("codex", untilAborted)], { taskIdleMs: 60 });

    const queued = tasks.delegate(claude, "codex", "work");
    await tasks.drain();

    expect(tasks.get(queued.id)).toMatchObject({ status: "failed", error: "Stopped after 0.001 min with no activity" });
  });

  it("lets a run go past the idle limit while it keeps working", async () => {
    const codex = new FakeAgent("codex", async (request) => {
      for (let step = 0; step < 8; step++) {
        await new Promise((resolve) => setTimeout(resolve, 25));
        request.signal.throwIfAborted();
        request.onEvent({ kind: "tool", text: `step ${step}` });
      }
      return "finished";
    });
    const { tasks } = await createCoordinator([new FakeAgent("claude"), codex], { taskIdleMs: 100 });

    const queued = tasks.delegate(claude, "codex", "work");
    await tasks.drain();

    expect(tasks.get(queued.id)).toMatchObject({ status: "succeeded", result: "finished" });
  });

  it("keeps a silent run alive while it waits for the user's answer", async () => {
    const question = { question: "Which?", options: [{ label: "A" }, { label: "B" }], multiSelect: false };
    const codex = new FakeAgent("codex", async (request) => {
      const taskId = new URL(request.coordinatorUrl).searchParams.get("task");
      const [answered] = await coordinator.questions.ask({ agent: "codex", taskId }, [question], request.signal);
      return answered?.answer.join() ?? "";
    });
    const coordinator = await createCoordinator([new FakeAgent("claude"), codex], { taskIdleMs: 60 });

    const queued = coordinator.tasks.delegate(claude, "codex", "work");
    await new Promise((resolve) => setTimeout(resolve, 200));
    const asked = coordinator.feed.forTask(queued.id).find((event) => event.kind === "question");
    coordinator.questions.answer(asked?.ref ?? "", [["B"]]);
    await coordinator.tasks.drain();

    expect(coordinator.tasks.get(queued.id)).toMatchObject({ status: "succeeded", result: "B" });
  });

  it("withdraws pending Codex approvals when the run succeeds", async () => {
    const codex = new FakeAgent("codex", async (request) => {
      void request.approve({ kind: "command", command: "node --version" }).catch(() => undefined);
      return "done";
    });
    const coordinator = await createCoordinator([new FakeAgent("claude"), codex]);
    coordinator.approvals.setFullAccess(false);
    const task = coordinator.tasks.delegate(claude, "codex", "work");
    await coordinator.tasks.drain();

    expect(coordinator.questions.waitingTaskIds()).not.toContain(task.id);
    expect(coordinator.tasks.get(task.id)).toMatchObject({ status: "succeeded", result: "done" });
  });

  it("names a new session from its first prompt and leaves follow-ups unnamed", async () => {
    const prompts: string[] = [];
    const titler = {
      title: async (prompt: string) => {
        prompts.push(prompt);
        return '"Build the shop."';
      },
    };
    const codex = new FakeAgent("codex", async (request) => {
      request.onSession("thread-1");
      request.onUsage({ input: 1, output: 1 });
      return "done";
    });
    const { tasks } = await createCoordinator([new FakeAgent("claude"), codex], { titler });

    const first = tasks.delegate(claude, "codex", "make a shop with three items");
    const second = tasks.followUp(first.id, "now add a discount");
    await tasks.drain();
    await vi.waitFor(() => expect(tasks.get(first.id).title).toBe("Build the shop"));

    expect(prompts).toEqual(["make a shop with three items"]);
    expect(tasks.get(second.id).title).toBeNull();
  });

  it("keeps the prompt as the name when titling fails", async () => {
    const titler = { title: () => Promise.reject(new Error("offline")) };
    const { tasks } = await createCoordinator([new FakeAgent("claude"), new FakeAgent("codex")], { titler });

    const queued = tasks.delegate(claude, "codex", "review the shop");
    await tasks.drain();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(tasks.get(queued.id)).toMatchObject({ status: "succeeded", title: null });
  });

  it("fails running tasks and holds queued ones until the project is trusted again after a restart", async () => {
    const dir = mkdtempSync(join(tmpdir(), "coordinator-test-"));
    tempDirs.push(dir);
    const databasePath = join(dir, "coordinator.db");

    const stuck = new FakeAgent("codex", (request) => {
      request.onSession("thread-1");
      return never();
    });
    const first = await createCoordinator([new FakeAgent("claude"), stuck], { databasePath });
    const interrupted = first.tasks.delegate(claude, "codex", "long job");
    const waiting = first.tasks.followUp(interrupted.id, "next job");
    first.locks.acquire({ agent: "codex", taskId: interrupted.id }, "file:shop.lua", 3600);
    first.database.close();

    const second = await createCoordinator([new FakeAgent("claude"), new FakeAgent("codex")], { databasePath, projectDir: null });
    expect(second.tasks.recoverInterrupted()).toBe(1);
    expect(second.locks.active(claude, true)).toEqual([]);
    second.tasks.resumeQueued();
    await second.tasks.drain();
    expect(second.projects.chosenPath(testProjectDir)).toBeNull();
    expect(second.tasks.get(waiting.id).status).toBe("queued");
    expect(() => second.tasks.followUp(waiting.id, "more")).toThrow("Trust this project");

    await second.projects.open(testProjectDir);
    second.tasks.resumeQueued();
    await second.tasks.drain();

    expect(second.tasks.get(interrupted.id).status).toBe("failed");
    expect(second.tasks.get(waiting.id)).toMatchObject({ status: "succeeded", result: "codex done" });
    second.database.close();
  });
});
