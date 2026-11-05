import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { type Coordinator, FakeAgent, createCoordinator, createTestServer, untilAborted } from "../testing/fixtures.js";

interface ToolText {
  isError?: boolean;
  content: { type: string; text: string }[];
}

let server: Server;
let baseUrl: string;
let coordinator: Coordinator;

async function connect(path: string): Promise<Client> {
  const client = new Client({ name: "test", version: "0.0.0" });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${baseUrl}${path}`)));
  return client;
}

async function call(client: Client, name: string, args: Record<string, unknown> = {}): Promise<ToolText> {
  return (await client.callTool({ name, arguments: args })) as ToolText;
}

function json(result: ToolText): unknown {
  return JSON.parse(result.content[0]?.text ?? "null");
}

const holdUntilCancelled = "[hold until cancelled]";

async function runningClaudeTask(prompt: string) {
  const task = coordinator.tasks.delegate({ agent: "user", taskId: null }, "claude", `${prompt} ${holdUntilCancelled}`);
  await vi.waitFor(() => expect(coordinator.tasks.get(task.id).status).toBe("running"));
  return task;
}

beforeAll(async () => {
  const claude = new FakeAgent("claude", (request) => (request.prompt.includes(holdUntilCancelled) ? untilAborted(request) : Promise.resolve("claude done")));
  coordinator = await createCoordinator([claude, new FakeAgent("codex", async () => "codex says hi")]);
  await coordinator.capabilities.refresh();
  server = createTestServer(coordinator, "missing-dashboard");
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await coordinator.tasks.drain();
  await new Promise((resolve) => server.close(resolve));
});

describe("coordinator over MCP", () => {
  it("exposes the coordinator's tools and the workflow briefing as server instructions", async () => {
    const client = await connect("/mcp/claude");
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name).sort()).toEqual([
      "acquire_lock",
      "ask_user",
      "cancel_task",
      "delegate_task",
      "follow_up_task",
      "get_task_result",
      "get_workflow",
      "list_locks",
      "list_tasks",
      "message_session",
      "notify_user",
      "release_lock",
    ]);
    expect(client.getInstructions()).toContain("# Dispatch workflow");
    expect(client.getInstructions()).toContain("codex-tools (Connected)");
    expect((await call(client, "get_workflow")).content[0]?.text).toContain("acquire_lock");
    await client.close();
  });

  it("delegates from Claude to Codex and returns the result", async () => {
    const client = await connect("/mcp/claude");
    const queued = json(await call(client, "delegate_task", { agent: "codex", prompt: "say hi" })) as { taskId: string };
    await coordinator.tasks.drain();

    const result = json(await call(client, "get_task_result", { taskId: queued.taskId }));
    expect(result).toMatchObject({ status: "succeeded", result: "codex says hi", requestedBy: "claude" });
    await client.close();
  });

  it("delegates with a chosen model, then continues the same session", async () => {
    const client = await connect("/mcp/claude");
    const first = json(
      await call(client, "delegate_task", { agent: "codex", prompt: "draw a cat", model: "codex-model", effort: "high" }),
    ) as { taskId: string };
    await coordinator.tasks.drain();
    expect(coordinator.tasks.get(first.taskId)).toMatchObject({ model: "codex-model", effort: "high" });

    const next = json(await call(client, "follow_up_task", { taskId: first.taskId, prompt: "make it orange" })) as { taskId: string };
    expect(coordinator.tasks.get(next.taskId)).toMatchObject({ continuesId: first.taskId, requestedBy: "claude", model: "codex-model" });
    await coordinator.tasks.drain();

    const finished = await call(client, "cancel_task", { taskId: next.taskId });
    expect(finished.content[0]?.text).toMatch(/already finished/);
    await client.close();
  });

  it("refuses to continue or cancel a task the caller did not start", async () => {
    const task = coordinator.tasks.delegate({ agent: "user", taskId: null }, "codex", "the user's task");
    await coordinator.tasks.drain();
    const client = await connect("/mcp/claude");
    for (const [name, args] of [
      ["follow_up_task", { taskId: task.id, prompt: "hijack" }],
      ["cancel_task", { taskId: task.id }],
    ] as const) {
      const refused = await call(client, name, args);
      expect(refused.isError).toBe(true);
      expect(refused.content[0]?.text).toMatch(/started by user/);
    }
    await client.close();
  });

  it("leaves a message for a finished session's next turn", async () => {
    const task = coordinator.tasks.delegate({ agent: "user", taskId: null }, "codex", "build the shop");
    await coordinator.tasks.drain();
    const client = await connect("/mcp/claude");
    expect(json(await call(client, "message_session", { taskId: task.id, message: "prices changed" }))).toEqual({
      taskId: task.id,
      delivery: "next-turn",
    });
    expect(coordinator.tasks.eventsFor(task.id).at(-1)).toMatchObject({ kind: "notice" });
    expect(coordinator.tasks.eventsFor(task.id).at(-1)?.text).toContain("from claude, a session outside Dispatch");
    await client.close();
  });

  it("lists the locks held right now", async () => {
    const client = await connect("/mcp/codex");
    await call(client, "acquire_lock", { resource: "studio:1:Workspace.Listed", ttlSeconds: 60 });
    const listed = json(await call(client, "list_locks")) as { resource: string; holder: string }[];
    expect(listed).toContainEqual(expect.objectContaining({ resource: "studio:1:Workspace.Listed", holder: "codex" }));
    await call(client, "release_lock", { resource: "studio:1:Workspace.Listed" });
    await client.close();
  });

  it("lets exactly one agent win a lock race", async () => {
    const claude = await connect("/mcp/claude");
    const codex = await connect("/mcp/codex");

    const results = await Promise.all([
      call(claude, "acquire_lock", { resource: "file:src/Shop.luau", ttlSeconds: 60 }),
      call(codex, "acquire_lock", { resource: "file:src/Shop.luau", ttlSeconds: 60 }),
    ]);

    expect(results.filter((result) => !result.isError)).toHaveLength(1);
    expect(results.filter((result) => result.isError)[0]?.content[0]?.text).toMatch(/is held by/);
    await Promise.all([claude.close(), codex.close()]);
  });

  it("lets one agent take over another session's lock and leaves it a notice", async () => {
    const task = await runningClaudeTask("edit the shop");
    const holder = await connect(`/mcp/claude?task=${task.id}`);
    const other = await connect("/mcp/codex");
    await call(holder, "acquire_lock", { resource: "file:src/Cart.luau", ttlSeconds: 60 });

    const refused = await call(other, "release_lock", { resource: "file:src/Cart.luau" });
    expect(refused.isError).toBe(true);
    expect(refused.content[0]?.text).toMatch(/Pass a reason/);

    const released = await call(other, "release_lock", { resource: "file:src/Cart.luau", reason: "fixing the total" });
    expect(json(released)).toEqual({ released: "file:src/Cart.luau", holderNotice: "next-turn" });
    expect(coordinator.tasks.eventsFor(task.id).at(-1)).toMatchObject({ kind: "notice" });
    expect(coordinator.tasks.eventsFor(task.id).at(-1)?.text).toContain("fixing the total");
    expect(json(await call(other, "acquire_lock", { resource: "file:src/Cart.luau", ttlSeconds: 60 }))).toMatchObject({ holder: "codex" });
    await Promise.all([holder.close(), other.close()]);
    coordinator.tasks.cancel(task.id);
  });

  it("returns domain errors as tool errors", async () => {
    const client = await connect("/mcp/claude");
    const result = await call(client, "delegate_task", { agent: "claude", prompt: "loop" });
    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toMatch(/already part of this delegation chain/);
    await client.close();
  });

  it("waits for the user's answers in the Dispatch app and returns them to the agent", async () => {
    const task = await runningClaudeTask("pick a theme");
    const client = await connect(`/mcp/claude?task=${task.id}`);
    const questions = [
      { question: "Which theme?", header: "Theme", options: [{ label: "Dark" }, { label: "Light" }] },
      { question: "Which pages?", options: [{ label: "Shop" }, { label: "Inventory" }], multiSelect: true },
    ];

    const asking = call(client, "ask_user", { questions });
    await vi.waitFor(() => expect(coordinator.tasks.eventsFor(task.id).some((event) => event.kind === "question")).toBe(true));
    const question = coordinator.tasks.eventsFor(task.id).find((event) => event.kind === "question");
    const answer = (answers: string[][]) =>
      fetch(`${baseUrl}/api/questions/${question?.ref}/answer`, { method: "POST", body: JSON.stringify({ answers }) });

    const waitingFor = async (): Promise<unknown> => ((await (await fetch(`${baseUrl}/api/status`)).json()) as { waitingFor: unknown }).waitingFor;
    expect(await waitingFor()).toEqual([task.id]);
    expect((await answer([["Dark", "Light"], ["Shop"]])).status).toBe(400);
    expect((await answer([["Dark"], ["Shop", "Make a settings page"]])).status).toBe(200);
    expect(json(await asking)).toEqual([
      { question: "Which theme?", answer: ["Dark"] },
      { question: "Which pages?", answer: ["Shop", "Make a settings page"] },
    ]);
    expect(coordinator.tasks.eventsFor(task.id).find((event) => event.kind === "answer")).toMatchObject({
      ref: question?.ref,
      text: JSON.stringify([["Dark"], ["Shop", "Make a settings page"]]),
    });
    expect((await answer([["Dark"], ["Shop"]])).status).toBe(404);
    expect(await waitingFor()).toEqual([]);
    await client.close();
    coordinator.tasks.cancel(task.id);
  });

  it("withdraws a question when the agent stops waiting, and refuses sessions Dispatch does not run", async () => {
    const task = await runningClaudeTask("ask then quit");
    const client = await connect(`/mcp/claude?task=${task.id}`);
    const options = [{ label: "Yes" }, { label: "No" }];

    const asking = client.callTool({ name: "ask_user", arguments: { questions: [{ question: "Ship it?", options }] } });
    await vi.waitFor(() => expect(coordinator.tasks.eventsFor(task.id).some((event) => event.kind === "question")).toBe(true));
    await client.close();
    await asking.catch(() => undefined);
    await vi.waitFor(() =>
      expect(coordinator.tasks.eventsFor(task.id).at(-1)).toMatchObject({ kind: "error", text: "The agent stopped waiting for an answer" }),
    );

    const topLevel = await connect("/mcp/claude");
    const refused = await call(topLevel, "ask_user", { questions: [{ question: "Ship it?", options }] });
    expect(refused.isError).toBe(true);
    expect(refused.content[0]?.text).toMatch(/only works in sessions Dispatch runs/);
    await topLevel.close();
    coordinator.tasks.cancel(task.id);
  });

  it("rejects endpoints for unknown agents or foreign tasks", async () => {
    const unknownAgent = await fetch(`${baseUrl}/mcp/gemini`, { method: "POST" });
    const unknownTask = await fetch(`${baseUrl}/mcp/codex?task=missing`, { method: "POST" });
    expect(unknownAgent.status).toBe(404);
    expect(unknownTask.status).toBe(404);
  });
});
