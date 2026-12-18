import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AgentRunError } from "../domain/errors.js";
import { type Coordinator, FakeAgent, createCoordinator, createTestServer, untilAborted } from "../testing/fixtures.js";
import { isLocalRequest } from "./server.js";

let server: Server;
let baseUrl: string;
let root: string;
let projectDir: string;
let otherProjectDir: string;
let imagesDir: string;
let coordinator: Coordinator;

async function post(path: string, body?: unknown): Promise<Response> {
  return fetch(`${baseUrl}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: body === undefined ? "" : JSON.stringify(body),
  });
}

async function get(path: string): Promise<unknown> {
  return (await fetch(`${baseUrl}${path}`)).json();
}

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), "dispatch-api-"));
  projectDir = join(root, "game");
  otherProjectDir = join(root, "other");
  mkdirSync(projectDir);
  mkdirSync(otherProjectDir);
  imagesDir = join(root, "generated_images");
  mkdirSync(join(imagesDir, "thread"), { recursive: true });
  writeFileSync(join(imagesDir, "thread", "picture.png"), "png bytes");
  writeFileSync(join(projectDir, "index.html"), "<h1>dashboard</h1>");
  writeFileSync(join(projectDir, "app.js"), "console.log(1)");

  coordinator = await createCoordinator(
    [
      new FakeAgent(
        "claude",
        async (request) => {
          request.onEvent({ kind: "message", text: "on it" });
          request.onLimits({ session: null, weekly: { usedPercent: 92, resetsAt: "2026-11-02T18:00:00.000Z" } });
          return "claude result";
        },
        undefined,
        "Current week (all models): 92% used",
      ),
      new FakeAgent("codex", untilAborted),
    ],
    { projectDir },
  );
  server = createTestServer(coordinator, projectDir, imagesDir);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
  rmSync(root, { recursive: true, force: true });
});

describe("REST API", () => {
  it("separates dashboard access from agent credentials", async () => {
    const authorization = "Basic ZGlzcGF0Y2g6dGVzdA==";
    const secured = createTestServer(coordinator, projectDir, imagesDir, null, authorization);
    await new Promise<void>((resolve) => secured.listen(0, "127.0.0.1", resolve));
    const url = `http://127.0.0.1:${(secured.address() as AddressInfo).port}`;
    try {
      for (const path of ["/api/status", "/api/events/stream", "/api/image", "/api/access", "/mcp/claude"]) {
        expect((await fetch(url + path)).status).toBe(401);
      }
      expect((await fetch(url + "/api/tasks", { method: "POST" })).status).toBe(401);
      expect((await fetch(url + "/api/status", { headers: { authorization } })).status).toBe(200);
      expect((await fetch(url + "/api/status", { headers: { authorization, origin: "https://example.org" } })).status).toBe(403);
      expect((await fetch(url + "/mcp/codex", { method: "POST", headers: { authorization } })).status).toBe(401);
    } finally {
      await new Promise<void>((resolve) => secured.close(() => resolve()));
    }
  });

  it("reports status with the current project", async () => {
    expect(await get("/api/status")).toMatchObject({ project: { path: projectDir, name: "game" }, agents: ["claude", "codex"] });
  });

  it("creates a task as the user and exposes its events", async () => {
    const created = await post("/api/tasks", { agent: "claude", prompt: "  fix the shop  " });
    expect(created.status).toBe(201);
    const task = (await created.json()) as { id: string };
    expect(task).toMatchObject({ requestedBy: "user", prompt: "fix the shop", projectDir });

    await coordinator.tasks.drain();
    expect(await get(`/api/tasks/${task.id}`)).toMatchObject({ status: "succeeded", result: "claude result" });

    const events = (await get(`/api/tasks/${task.id}/events`)) as { text: string }[];
    expect(events.map((event) => event.text)).toContain("on it");

    const feed = (await get("/api/events")) as { taskId: string }[];
    expect(feed.some((event) => event.taskId === task.id)).toBe(true);
  });

  it("shares the limits an agent's run reported", async () => {
    await post("/api/tasks", { agent: "claude", prompt: "anything" });
    await coordinator.tasks.drain();

    expect(await get("/api/status")).toMatchObject({
      limits: { claude: { session: null, weekly: { usedPercent: 92, resetsAt: "2026-11-02T18:00:00.000Z" } } },
    });
  });

  it("returns an agent's own usage report, or the limits it last reported if it has none", async () => {
    expect(await get("/api/usage?agent=claude")).toEqual({ report: "Current week (all models): 92% used" });
    expect(await get("/api/usage?agent=codex")).toEqual({ report: "codex hasn't reported its limits since Dispatch started. Run a turn, then try again." });

    coordinator.limits.update("codex", { session: null, weekly: { usedPercent: 5, resetsAt: "2026-11-02T18:00:00.000Z" } });

    const { report } = (await get("/api/usage?agent=codex")) as { report: string };
    expect(report).toMatch(/^Current week: 5% used · resets /);
    expect((await fetch(`${baseUrl}/api/usage?agent=gemini`)).status).toBe(404);
    expect((await fetch(`${baseUrl}/api/usage`)).status).toBe(400);
  });

  it("lists an agent's limit resets and uses one, clearing the limits it reported", async () => {
    const reset = { id: "full-reset", title: "Full reset", detail: null, left: 1, expiresAt: null, usableNow: true };
    const codex = coordinator.agents.get("codex") as FakeAgent;
    codex.resets = [reset];
    coordinator.limits.update("codex", { session: null, weekly: { usedPercent: 99, resetsAt: "2026-11-02T18:00:00.000Z" } });
    expect(await get("/api/limit-resets?agent=codex")).toEqual({ resets: [reset] });

    expect(await (await post("/api/limit-resets/use", { agent: "codex", id: "missing" })).json()).toEqual({ used: false, message: "no such reset" });
    expect(coordinator.limits.of("codex")).toBeDefined();

    expect(await (await post("/api/limit-resets/use", { agent: "codex", id: "full-reset" })).json()).toEqual({ used: true, message: "codex reset" });
    expect(coordinator.limits.of("codex")).toBeUndefined();
    expect(await get("/api/limit-resets?agent=codex")).toEqual({ resets: [] });
    expect((await post("/api/limit-resets/use", { agent: "codex" })).status).toBe(400);
    expect((await fetch(`${baseUrl}/api/limit-resets?agent=gemini`)).status).toBe(404);
  });

  it("withdraws queued replies but refuses late withdrawals without stopping the running turn", async () => {
    const task = (await (await post("/api/tasks", { agent: "codex", prompt: "long job" })).json()) as { id: string };
    const images = [{ mediaType: "image/png", data: "cG5n" }];
    const reply = await post(`/api/tasks/${task.id}/follow-up`, { prompt: "next", images });
    const { id } = (await reply.json()) as { id: string };
    expect(await get("/api/tasks")).toContainEqual(expect.objectContaining({ id, status: "queued", images: [expect.any(String)] }));
    expect((await post(`/api/tasks/${id}/withdraw`)).status).toBe(200);
    expect((await post(`/api/tasks/${id}/withdraw`)).status).toBe(409);
    expect((await post(`/api/tasks/${task.id}/withdraw`)).status).toBe(409);
    expect(await get(`/api/tasks/${task.id}`)).toMatchObject({ status: "running" });
    await post(`/api/tasks/${task.id}/cancel`);
    await coordinator.tasks.drain();
  });

  it("cancels a running task", async () => {
    const task = (await (await post("/api/tasks", { agent: "codex", prompt: "long job" })).json()) as { id: string };
    expect((await post(`/api/tasks/${task.id}/cancel`)).status).toBe(200);
    await coordinator.tasks.drain();
    expect(await get(`/api/tasks/${task.id}`)).toMatchObject({ status: "failed", error: "Cancelled by the user" });
  });

  it("rejects requests from a different localhost port", async () => {
    const otherOrigin = new URL(baseUrl);
    otherOrigin.port = otherOrigin.port === "5173" ? "5174" : "5173";
    const response = await fetch(`${baseUrl}/api/tasks`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: otherOrigin.origin },
      body: "{}",
    });
    expect(response.status).toBe(403);
  });

  it("accepts requests from the coordinator origin", async () => {
    const response = await fetch(`${baseUrl}/api/status`, { headers: { origin: baseUrl } });
    expect(response.status).toBe(200);
  });

  it("allows a configured Vite proxy origin with its forwarded host", () => {
    const allowedHosts = new Set(["localhost", "127.0.0.1"]);
    const devOrigin = "http://localhost:3000";
    expect(isLocalRequest("localhost:3000", devOrigin, 4100, allowedHosts)).toBe(false);
    expect(isLocalRequest("localhost:3000", devOrigin, 4100, allowedHosts, devOrigin)).toBe(true);
    expect(isLocalRequest("localhost:3001", "http://localhost:3001", 4100, allowedHosts, devOrigin)).toBe(false);
  });

  it("requires JSON media types on JSON routes", async () => {
    const response = await fetch(`${baseUrl}/api/tasks`, {
      method: "POST",
      headers: { "content-type": "text/plain; charset=utf-8" },
      body: "{}",
    });
    expect(response.status).toBe(415);
  });

  it.each(["/%E0", "/api/tasks/%E0"])("rejects malformed URL encodings in %s", async (path) => {
    expect((await fetch(`${baseUrl}${path}`)).status).toBe(400);
  });

  it.each(["/api/tasks/%E0/follow-up", "/api/tasks/missing/subagents/%E0/stop", "/api/questions/%E0/answer"])(
    "rejects malformed URL encodings in POST %s",
    async (path) => {
      expect((await post(path, { prompt: "continue", answers: [["yes"]] })).status).toBe(400);
    },
  );

  it("reports upstream agent failures as bad gateway", async () => {
    const agent = coordinator.agents.get("claude");
    const usageReport = agent.usageReport;
    agent.usageReport = async () => { throw new AgentRunError("Agent unavailable"); };
    try {
      const response = await fetch(`${baseUrl}/api/usage?agent=claude`);
      expect(response.status).toBe(502);
      expect(await response.json()).toEqual({ error: "Agent unavailable" });
    } finally {
      agent.usageReport = usageReport;
    }
  });

  it("rejects invalid requests", async () => {
    expect((await post("/api/tasks", { agent: "gemini", prompt: "x" })).status).toBe(400);
    expect((await post("/api/tasks", { agent: "claude", prompt: "   " })).status).toBe(400);
    expect((await fetch(`${baseUrl}/api/events?after=abc`)).status).toBe(400);
    expect((await fetch(`${baseUrl}/api/tasks/missing`)).status).toBe(404);
  });

  it("lists and reads project files without leaving the project", async () => {
    expect(await get("/api/files")).toEqual([
      { name: "app.js", path: "app.js", type: "file" },
      { name: "index.html", path: "index.html", type: "file" },
    ]);
    expect(await get("/api/file?path=app.js")).toMatchObject({ path: "app.js", content: "console.log(1)", binary: false });
    expect((await fetch(`${baseUrl}/api/file?path=..%2Fother`)).status).toBe(400);
    expect((await fetch(`${baseUrl}/api/file?path=missing.txt`)).status).toBe(404);
    expect((await fetch(`${baseUrl}/api/files?path=app.js`)).status).toBe(404);
  });

  it("keeps the user's notes for every agent and puts them in the briefing", async () => {
    const put = (body: unknown) =>
      fetch(`${baseUrl}/api/notes`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

    expect(await get("/api/notes")).toEqual({ text: "" });
    expect((await put({ text: "Approve upload folders yourself." })).status).toBe(200);
    expect(await get("/api/notes")).toEqual({ text: "Approve upload folders yourself." });
    expect(((await get("/api/briefing")) as { text: string }).text).toContain("Approve upload folders yourself.");
    expect((await put({ text: "x".repeat(20_001) })).status).toBe(400);
    expect((await put({ text: "" })).status).toBe(200);
  });

  it("saves files with conflict detection and lock checks", async () => {
    const put = (body: unknown) =>
      fetch(`${baseUrl}/api/file`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

    writeFileSync(join(projectDir, "notes.txt"), "");
    expect((await put({ path: "notes.txt", content: "unsafe", baseHash: null })).status).toBe(400);
    const original = (await get("/api/file?path=notes.txt")) as { hash: string };
    const saved = await put({ path: "notes.txt", content: "two", baseHash: original.hash });
    expect(saved.status).toBe(200);
    const { hash } = (await saved.json()) as { hash: string };
    expect(await get("/api/file?path=notes.txt")).toMatchObject({ content: "two", hash });

    expect((await put({ path: "notes.txt", content: "stale", baseHash: original.hash })).status).toBe(409);

    expect(await get("/api/file?path=notes.txt")).toMatchObject({ lockedBy: null });
    coordinator.locks.acquire({ agent: "codex", taskId: null }, "file:notes.txt", 60);
    expect(await get("/api/file?path=notes.txt")).toMatchObject({ lockedBy: "codex" });
    const locked = await put({ path: "notes.txt", content: "mine", baseHash: hash });
    expect(locked.status).toBe(423);
    expect(((await locked.json()) as { error: string }).error).toMatch(/codex has locked notes.txt/);
    const stale = { path: "notes.txt", content: "mine", baseHash: original.hash };
    expect((await put({ ...stale, overwrite: true })).status).toBe(423);
    expect((await put({ ...stale, overrideLock: true })).status).toBe(409);
    expect(await get("/api/file?path=notes.txt")).toMatchObject({ content: "two" });
    expect((await put({ ...stale, overrideLock: true, overwrite: true })).status).toBe(200);
    coordinator.locks.release({ agent: "codex", taskId: null }, "file:notes.txt");
  });

  it("lists each agent's models and validates the model a task asks for", async () => {
    expect(await get("/api/models")).toMatchObject({
      claude: { options: [{ id: "claude-model", label: "claude model", efforts: ["low", "high"] }], defaultModel: null },
      codex: { options: [{ id: "codex-model", label: "codex model", efforts: ["low", "high"] }], defaultModel: null },
    });
    const task = await post("/api/tasks", { agent: "claude", prompt: "start", model: "opus", effort: "max" });
    expect(await task.json()).toMatchObject({ model: "opus", effort: "max" });
    expect((await post("/api/tasks", { agent: "claude", prompt: "x", model: 'opus" --evil' })).status).toBe(400);
    await coordinator.tasks.drain();
  });

  it("serves the open project's subagent events", async () => {
    expect(await get("/api/subagents")).toEqual([]);
  });

  it("queues follow-up turns", async () => {
    const first = (await (await post("/api/tasks", { agent: "claude", prompt: "start" })).json()) as { id: string };
    await coordinator.tasks.drain();
    const reply = await post(`/api/tasks/${first.id}/follow-up`, { prompt: "continue" });
    expect(reply.status).toBe(201);
    expect(await reply.json()).toMatchObject({ continuesId: first.id, prompt: "continue", agent: "claude" });
    expect((await post(`/api/tasks/${first.id}/follow-up`, { prompt: "again" })).status).toBe(400);
    await coordinator.tasks.drain();
  });

  it("appends rapid explicit replies to the same session and rejects stale steering", async () => {
    const created = await post("/api/tasks", { agent: "codex", prompt: "hold this turn" });
    const first = (await created.json()) as { id: string };
    const path = "/api/tasks/" + first.id + "/follow-up";
    const second = (await (await post(path, { prompt: "second", delivery: "queue" })).json()) as { id: string };
    const third = (await (await post(path, { prompt: "third", delivery: "queue" })).json()) as { id: string };
    expect(coordinator.tasks.get(second.id)).toMatchObject({ status: "queued", continuesId: first.id });
    expect(coordinator.tasks.get(third.id)).toMatchObject({ status: "queued", continuesId: second.id });
    expect((await post(path, { prompt: "stale steering", delivery: "steer" })).status).toBe(409);
    expect(await get("/api/tasks?history=all")).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: first.id }),
      expect.objectContaining({ id: second.id }),
      expect.objectContaining({ id: third.id }),
    ]));
    await post("/api/tasks/" + third.id + "/withdraw");
    await post("/api/tasks/" + second.id + "/withdraw");
    await post("/api/tasks/" + first.id + "/cancel");
    await coordinator.tasks.drain();
  });

  it("saves a prompt's images, gives them to the agent and shows them in the transcript", async () => {
    const data = Buffer.from("png bytes").toString("base64");
    const images = [{ mediaType: "image/png", data }];
    const created = await post("/api/tasks", { agent: "claude", prompt: "what is this?", images });
    expect(created.status).toBe(201);
    const first = (await created.json()) as { id: string; images: string[] };
    await coordinator.tasks.drain();

    const [path] = first.images;
    expect(path && readFileSync(path, "utf8")).toBe("png bytes");
    expect((await fetch(`${baseUrl}/api/image?path=${encodeURIComponent(path ?? "")}`)).status).toBe(200);
    expect(coordinator.tasks.eventsFor(first.id).filter((event) => event.kind === "picture").map((event) => event.text)).toEqual([path]);

    const reply = (await (await post(`/api/tasks/${first.id}/follow-up`, { prompt: "and this?", images })).json()) as { id: string; images: string[] };
    expect(reply.images).toHaveLength(1);
    await coordinator.tasks.drain();
    const plain = (await (await post(`/api/tasks/${reply.id}/follow-up`, { prompt: "thanks" })).json()) as { images: string[] };
    expect(plain.images).toEqual([]);
    await coordinator.tasks.drain();
  });

  it("takes an image with no text, and rejects a message with neither", async () => {
    const images = [{ mediaType: "image/png", data: "cG5n" }];
    const created = await post("/api/tasks", { agent: "claude", images });
    expect(created.status).toBe(201);
    const first = (await created.json()) as { id: string; prompt: string; images: string[] };
    expect(first.prompt).toBe("[Image]");
    expect(first.images).toHaveLength(1);
    await coordinator.tasks.drain();

    const reply = await post(`/api/tasks/${first.id}/follow-up`, { prompt: "   ", images });
    expect(await reply.json()).toMatchObject({ prompt: "[Image]", continuesId: first.id });
    await coordinator.tasks.drain();

    expect((await post("/api/tasks", { agent: "claude", prompt: "   " })).status).toBe(400);
    expect((await post("/api/tasks", { agent: "claude" })).status).toBe(400);
    expect((await post(`/api/tasks/${first.id}/follow-up`, { prompt: "" })).status).toBe(400);
  });

  it("rejects image types and contents it can't use", async () => {
    const prompt = { agent: "claude", prompt: "look" };
    expect((await post("/api/tasks", { ...prompt, images: [{ mediaType: "image/gif", data: "R0lG" }] })).status).toBe(400);
    expect((await post("/api/tasks", { ...prompt, images: [{ mediaType: "image/png", data: "not base64!" }] })).status).toBe(400);
    expect((await post("/api/tasks", { ...prompt, images: Array(11).fill({ mediaType: "image/png", data: "cG5n" }) })).status).toBe(400);
  });

  it("tells the agent which file the user has open and the lines they selected", async () => {
    const editor = { path: "src/app.js", selection: { startLine: 2, endLine: 3, text: "a\nb" } };
    const created = (await (await post("/api/tasks", { agent: "claude", prompt: "explain", editor })).json()) as { id: string; prompt: string };
    expect(created.prompt).toBe("explain\n\nThe user has src/app.js open in the Dispatch editor, with lines 2-3 selected:\n```\na\nb\n```");
    await coordinator.tasks.drain();

    const reply = (await (await post(`/api/tasks/${created.id}/follow-up`, { prompt: "and now?", editor: { path: "src/app.js", selection: null } })).json()) as {
      prompt: string;
    };
    expect(reply.prompt).toBe("and now?\n\nThe user has src/app.js open in the Dispatch editor.");
    await coordinator.tasks.drain();

    const backwards = { path: "a.js", selection: { startLine: 5, endLine: 4, text: "" } };
    expect((await post("/api/tasks", { agent: "claude", prompt: "x", editor: backwards })).status).toBe(400);
  });

  it("saves attached files and lists their paths in the prompt, with or without text", async () => {
    const files = [{ name: "spec.pdf", data: Buffer.from("%PDF-1.7").toString("base64") }];
    const created = await post("/api/tasks", { agent: "claude", prompt: "summarise this", files });
    expect(created.status).toBe(201);
    const first = (await created.json()) as { id: string; prompt: string; images: string[] };
    await coordinator.tasks.drain();

    const [intro, list] = first.prompt.split("\n\n");
    expect(intro).toBe("summarise this");
    const path = list?.replace("Attached files:\n- ", "") ?? "";
    expect(path.endsWith("spec.pdf")).toBe(true);
    expect(readFileSync(path, "utf8")).toBe("%PDF-1.7");
    expect(first.images).toEqual([]);

    const reply = (await (await post(`/api/tasks/${first.id}/follow-up`, { files })).json()) as { prompt: string };
    expect(reply.prompt).toMatch(/^Attached files:\n- .*spec\.pdf$/);
    await coordinator.tasks.drain();

    expect((await post("/api/tasks", { agent: "claude", files: [{ name: "  ", data: "" }] })).status).toBe(400);
    expect((await post("/api/tasks", { agent: "claude", files: Array(11).fill(files[0]) })).status).toBe(400);
  });

  it("accepts a task carrying a large screenshot", async () => {
    const data = Buffer.alloc(12_000_000, 7).toString("base64");
    const response = await post("/api/tasks", { agent: "claude", prompt: "look", images: [{ mediaType: "image/png", data }] });
    expect(response.status).toBe(201);
    await coordinator.tasks.drain();
  });

  it("requires explicit project trust and an absolute folder before opening or creating", async () => {
    expect((await post("/api/projects/open", { path: otherProjectDir })).status).toBe(403);
    expect((await post("/api/projects/open", { path: otherProjectDir, trusted: false })).status).toBe(400);
    expect((await post("/api/projects/open", { path: ".", trusted: true })).status).toBe(400);
    expect((await post("/api/projects/create", { parent: root, name: "Untrusted" })).status).toBe(400);
    expect(existsSync(join(root, "Untrusted"))).toBe(false);
    expect(await get("/api/status")).toMatchObject({ project: { path: projectDir } });
  });

  it("opens, creates, lists, forgets and closes projects", async () => {
    expect((await post("/api/projects/open", { trusted: true, path: otherProjectDir })).status).toBe(200);
    expect(await get("/api/tasks")).toEqual([]);

    const created = await post("/api/projects/create", { trusted: true, parent: root, name: "Brand New" });
    expect(created.status).toBe(200);
    expect(existsSync(join(root, "Brand New"))).toBe(true);
    expect((await post("/api/projects/create", { trusted: true, parent: root, name: "Brand New" })).status).toBe(400);
    expect((await post("/api/projects/create", { trusted: true, parent: root, name: "bad/name" })).status).toBe(400);

    const recent = (await get("/api/projects")) as { name: string }[];
    expect(recent.map((project) => project.name)).toEqual(["Brand New", "other", "game"]);

    expect((await post("/api/projects/open", { path: otherProjectDir })).status).toBe(200);
    const afterForget = (await (await post("/api/projects/forget", { path: otherProjectDir })).json()) as { name: string }[];
    expect(afterForget.map((project) => project.name)).toEqual(["Brand New", "game"]);
    const headers = { "x-dispatch-project": encodeURIComponent(otherProjectDir) };
    expect(await (await fetch(`${baseUrl}/api/status`, { headers })).json()).toMatchObject({ project: { path: otherProjectDir } });
    expect((await fetch(`${baseUrl}/api/files`, { headers })).status).toBe(200);
    expect((await post("/api/projects/open", { path: otherProjectDir })).status).toBe(403);

    expect((await post("/api/projects/open", { trusted: true, path: join(root, "nope") })).status).toBe(404);

    await post("/api/projects/close");
    expect(await get("/api/status")).toMatchObject({ project: null });
    expect((await fetch(`${baseUrl}/api/files`)).status).toBe(400);
    expect((await post("/api/tasks", { agent: "claude", prompt: "x" })).status).toBe(400);

    await post("/api/projects/open", { trusted: true, path: projectDir });
    expect(((await get("/api/tasks")) as unknown[]).length).toBeGreaterThan(0);
  });

  it("gives each window the project it names, whatever was opened last", async () => {
    const inWindow = (project: string, path: string, init: RequestInit = {}) =>
      fetch(`${baseUrl}${path}`, { ...init, headers: { "content-type": "application/json", "x-dispatch-project": encodeURIComponent(project) } });
    await post("/api/projects/open", { trusted: true, path: otherProjectDir });

    expect(await (await inWindow(projectDir, "/api/status")).json()).toMatchObject({ project: { path: projectDir } });
    expect(((await (await inWindow(projectDir, "/api/tasks")).json()) as unknown[]).length).toBeGreaterThan(0);
    expect(await (await inWindow(projectDir, "/api/file?path=app.js")).json()).toMatchObject({ content: "console.log(1)" });
    const created = await inWindow(projectDir, "/api/tasks", { method: "POST", body: JSON.stringify({ agent: "claude", prompt: "here" }) });
    expect(await created.json()).toMatchObject({ projectDir });
    await coordinator.tasks.drain();

    expect(await get("/api/status")).toMatchObject({ project: { path: otherProjectDir } });
    expect(await get("/api/tasks")).toEqual([]);
    expect(await (await inWindow("", "/api/status")).json()).toMatchObject({ project: null });
    expect(await (await inWindow(join(root, "never-opened"), "/api/status")).json()).toMatchObject({ project: null });
    expect((await fetch(`${baseUrl}/api/status`, { headers: { "x-dispatch-project": "%E0" } })).status).toBe(400);

    await inWindow(projectDir, "/api/projects/close", { method: "POST" });
    expect(await get("/api/status")).toMatchObject({ project: { path: otherProjectDir } });
    await inWindow(otherProjectDir, "/api/projects/close", { method: "POST" });
    expect(await get("/api/status")).toMatchObject({ project: null });

    await post("/api/projects/open", { trusted: true, path: projectDir });
  });

  it("keeps a project's sessions when its folder is renamed", async () => {
    const before = join(root, "Old Name");
    const after = join(root, "New Name");
    mkdirSync(before);
    await post("/api/projects/open", { trusted: true, path: before });
    await post("/api/tasks", { agent: "claude", prompt: "remember me" });
    await coordinator.tasks.drain();

    renameSync(before, after);
    const recent = (await get("/api/projects")) as { name: string; path: string }[];

    expect(recent.map((project) => project.name)).not.toContain("Old Name");
    expect(recent[0]).toMatchObject({ name: "New Name", path: after });
    expect(await get("/api/status")).toMatchObject({ project: { path: after } });
    expect(await get("/api/tasks")).toEqual([expect.objectContaining({ prompt: "remember me", projectDir: after })]);
    const claude = coordinator.agents.get("claude") as FakeAgent;
    expect(claude.projectMoves).toEqual([[before, after]]);

    await post("/api/projects/open", { trusted: true, path: projectDir });
  });

  it("shows a waiting question only in the project its session belongs to", async () => {
    const waitingIn = async (project: string): Promise<unknown> =>
      ((await (await fetch(`${baseUrl}/api/status`, { headers: { "x-dispatch-project": encodeURIComponent(project) } })).json()) as { waitingFor: unknown })
        .waitingFor;
    const task = (await (await post("/api/tasks", { agent: "codex", prompt: "ask" })).json()) as { id: string };
    const stopAsking = new AbortController();
    const asking = coordinator.questions
      .ask({ agent: "codex", taskId: task.id }, [{ question: "Ship it?", options: [{ label: "Yes" }, { label: "No" }], multiSelect: false }], stopAsking.signal)
      .catch(() => null);

    expect(await waitingIn(projectDir)).toEqual([task.id]);
    expect(await waitingIn(otherProjectDir)).toEqual([]);
    expect(await waitingIn("")).toEqual([]);

    stopAsking.abort();
    await asking;
    coordinator.tasks.cancel(task.id);
    await coordinator.tasks.drain();
  });

  it("scans capabilities and builds the workflow briefing", async () => {
    const snapshot = (await (await post("/api/capabilities/refresh")).json()) as { agents: Record<string, unknown> };
    expect(Object.keys(snapshot.agents)).toEqual(["claude", "codex"]);
    const { text } = (await get("/api/briefing")) as { text: string };
    expect(text).toContain(`Project folder: ${projectDir}`);
    expect(text).toContain("claude-tools (Connected)");
    expect(await get("/api/models")).toMatchObject({ claude: { defaultModel: { model: "claude-model", label: "claude model" } } });
  });

  it("updates an agent's CLI and rescans, but not while the agent is running a task", async () => {
    const updated = await post("/api/agents/update", { agent: "claude" });
    expect(updated.status).toBe(200);
    expect(await updated.json()).toMatchObject({ scanning: false, agents: { claude: { version: "1.0.0" } } });
    expect((coordinator.agents.get("claude") as FakeAgent).updates).toBe(1);

    const task = (await (await post("/api/tasks", { agent: "codex", prompt: "long job" })).json()) as { id: string };
    expect((await post("/api/agents/update", { agent: "codex" })).status).toBe(409);
    await post(`/api/tasks/${task.id}/cancel`);
    await coordinator.tasks.drain();
    expect((coordinator.agents.get("codex") as FakeAgent).updates).toBe(0);

    expect((await post("/api/agents/update", { agent: "gemini" })).status).toBe(400);
  });

  it("transcribes base64 audio through the speech service and rejects anything else", async () => {
    const response = await post("/api/speech/transcribe", { audio: Buffer.from("RIFF1234").toString("base64") });
    expect(await response.json()).toEqual({ text: "heard 8 bytes" });

    expect((await post("/api/speech/transcribe", { audio: "not base64!" })).status).toBe(400);
  });

  it("serves the dashboard with an index fallback and no path traversal", async () => {
    expect(await (await fetch(`${baseUrl}/app.js`)).text()).toBe("console.log(1)");
    expect(await (await fetch(`${baseUrl}/settings`)).text()).toBe("<h1>dashboard</h1>");
    expect(await (await fetch(`${baseUrl}/..%2f..%2fpackage.json`)).text()).toBe("<h1>dashboard</h1>");
  });

  it("streams events after a cursor, then pushes new ones as they are recorded", async () => {
    const before = coordinator.feed.latest(1).at(-1)?.id ?? 0;
    const task = coordinator.tasks.delegate({ agent: "user", taskId: null }, "claude", "stream me");
    await coordinator.tasks.drain();
    const recorded = coordinator.tasks.eventsFor(task.id);

    const controller = new AbortController();
    const response = await fetch(`${baseUrl}/api/events/stream?after=${before}`, { signal: controller.signal });
    expect(response.headers.get("content-type")).toBe("text/event-stream");
    const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
    let text = "";
    const readUntil = async (needle: string): Promise<void> => {
      while (!text.includes(needle)) text += (await reader.read()).value ?? "";
    };

    await readUntil(`id: ${recorded.at(-1)?.id}\n`);
    const followUp = coordinator.tasks.followUp(task.id, "again");
    await coordinator.tasks.drain();
    const live = coordinator.tasks.eventsFor(followUp.id).at(-1);
    await readUntil(`id: ${live?.id}\n`);
    controller.abort();

    const ids = [...text.matchAll(/^id: (\d+)$/gm)].map((match) => Number(match[1]));
    expect(ids).toEqual([...recorded, ...coordinator.tasks.eventsFor(followUp.id)].map((event) => event.id));
  });

  it("streams live activity, starting with what is already happening", async () => {
    const { live } = coordinator;
    live.update("task-1", { phase: "writing", delta: "Hel", fresh: true });
    const controller = new AbortController();
    const response = await fetch(`${baseUrl}/api/events/stream?after=999999`, { signal: controller.signal });
    const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
    let received = "";
    const nextChunk = async (): Promise<void> => {
      received += (await reader.read()).value ?? "";
    };
    await nextChunk();
    expect(received).toContain(`event: live\ndata: ${JSON.stringify({ taskId: "task-1", phase: "writing", detail: null, delta: "Hel", fresh: true, tokens: null, waitingOn: [] })}`);
    received = "";
    live.clear("task-1");
    await nextChunk();
    expect(received).toContain('"phase":null');
    controller.abort();
  });

  it("refuses pages from other sites", async () => {
    const response = await fetch(`${baseUrl}/api/tasks`, {
      method: "POST",
      headers: { "content-type": "text/plain", origin: "https://evil.example" },
      body: JSON.stringify({ agent: "claude", prompt: "hello" }),
    });
    expect(response.status).toBe(403);
  });

  it("serves generated images and nothing outside their folder", async () => {
    const image = await fetch(`${baseUrl}/api/image?path=${encodeURIComponent(join(imagesDir, "thread", "picture.png"))}`);
    expect(image.headers.get("content-type")).toBe("image/png");
    expect(await image.text()).toBe("png bytes");
    const escape = encodeURIComponent(join(imagesDir, "..", "game", "index.html"));
    expect((await fetch(`${baseUrl}/api/image?path=${escape}`)).status).toBe(404);
    const missing = encodeURIComponent(join(imagesDir, "thread", "missing.png"));
    expect((await fetch(`${baseUrl}/api/image?path=${missing}`)).status).toBe(404);
  });

  it("serves images saved through another account's linked image folder, but not links that leave it", async () => {
    const accountImages = join(root, "dispatch-second", "generated_images");
    mkdirSync(join(root, "dispatch-second"));
    symlinkSync(imagesDir, accountImages, "junction");
    const linked = encodeURIComponent(join(accountImages, "thread", "picture.png"));
    expect(await (await fetch(`${baseUrl}/api/image?path=${linked}`)).text()).toBe("png bytes");
    mkdirSync(join(root, "outside"));
    writeFileSync(join(root, "outside", "secret.png"), "secret");
    symlinkSync(join(root, "outside"), join(imagesDir, "outside"), "junction");
    const leaving = encodeURIComponent(join(imagesDir, "outside", "secret.png"));
    expect((await fetch(`${baseUrl}/api/image?path=${leaving}`)).status).toBe(404);
  });
});

describe("Claude accounts", () => {
  it("switches Claude to the second account, sharing chats, settings and MCP servers, and forgets the old account's limits", async () => {
    mkdirSync(join(imagesDir, "claude-main", "projects"), { recursive: true });
    writeFileSync(join(imagesDir, "claude-main", "settings.json"), '{"effortLevel":"high"}');
    writeFileSync(join(imagesDir, "claude-main.json"), JSON.stringify({ oauthAccount: { emailAddress: "me@example.com" }, mcpServers: { studio: { command: "studio" } } }));
    await post("/api/tasks", { agent: "claude", prompt: "anything" });
    await coordinator.tasks.drain();

    const switched = await post("/api/claude-account/use", { account: "second" });

    expect(await switched.json()).toEqual({
      active: "second",
      accounts: [
        { id: "main", name: "Main", email: "me@example.com", keyHint: null },
        { id: "second", name: "Second", email: null, keyHint: null },
        { id: "api", name: "API key", email: null, keyHint: null },
      ],
    });
    const second = join(imagesDir, "claude-second");
    expect(existsSync(join(second, "projects"))).toBe(true);
    expect(readFileSync(join(second, "settings.json"), "utf8")).toBe('{"effortLevel":"high"}');
    expect(JSON.parse(readFileSync(join(second, ".claude.json"), "utf8"))).toEqual({ mcpServers: { studio: { command: "studio" } } });
    expect(await get("/api/status")).toMatchObject({ limits: {}, claudeAccount: { active: "second" } });

    await post("/api/claude-account/use", { account: "main" });
    expect(await get("/api/status")).toMatchObject({ claudeAccount: { active: "main" } });
  });

  it("names each account and keeps the names after a restart", async () => {
    const renamed = await post("/api/claude-account/rename", { account: "second", name: "  Work  " });

    expect(await renamed.json()).toMatchObject({ accounts: [{ id: "main", name: "Main" }, { id: "second", name: "Work" }, { id: "api", name: "API key" }] });
    expect(JSON.parse(readFileSync(join(imagesDir, "claude-account.json"), "utf8"))).toMatchObject({ names: { second: "Work" } });
    expect((await post("/api/claude-account/rename", { account: "main", name: " " })).status).toBe(400);
  });

  it("reads each signed-in account's usage with that account's login", async () => {
    mkdirSync(join(imagesDir, "claude-second"), { recursive: true });
    writeFileSync(join(imagesDir, "claude-main.json"), JSON.stringify({ oauthAccount: { emailAddress: "me@example.com" } }));
    writeFileSync(join(imagesDir, "claude-second", ".claude.json"), "{}");
    expect((await fetch(`${baseUrl}/api/claude-account/usage?account=second`)).status).toBe(400);

    writeFileSync(join(imagesDir, "claude-second", ".claude.json"), JSON.stringify({ oauthAccount: { emailAddress: "other@example.com" } }));

    expect(await get("/api/claude-account/usage?account=main")).toEqual({ report: "usage for main" });
    expect(await get("/api/claude-account/usage?account=second")).toEqual({ report: `usage for ${join(imagesDir, "claude-second")}` });
  });

  it("keeps an API key as a third account, never sends the key back, and forgets it on remove", async () => {
    const key = "sk-ant-api03-abcdefghijklmnopqrstuvwxyz-WXYZ";
    const keyFile = join(imagesDir, "claude-api-key.txt.dpapi");
    expect((await post("/api/claude-account/use", { account: "api" })).status).toBe(400);
    expect((await post("/api/claude-account/api-key", { key: "my-openai-key" })).status).toBe(400);

    const saved = await post("/api/claude-account/api-key", { key: `  ${key}
` });

    const snapshot = await saved.text();
    expect(snapshot).not.toContain(key);
    expect(JSON.parse(snapshot)).toMatchObject({ active: "main", accounts: [{ id: "main" }, { id: "second" }, { id: "api", email: null, keyHint: "…WXYZ" }] });
    expect(readFileSync(keyFile, "utf8")).not.toContain(key);
    expect(await (await post("/api/claude-account/use", { account: "api" })).json()).toMatchObject({ active: "api" });
    expect((await post("/api/claude-account/sign-in", { account: "api" })).status).toBe(400);
    expect((await fetch(`${baseUrl}/api/claude-account/usage?account=api`)).status).toBe(400);

    const removed = await post("/api/claude-account/api-key/remove");

    expect(await removed.json()).toMatchObject({ active: "main", accounts: [{ id: "main" }, { id: "second" }, { id: "api", keyHint: null }] });
    expect(existsSync(keyFile)).toBe(false);
  });

  it("rejects an unknown account", async () => {
    expect((await post("/api/claude-account/use", { account: "third" })).status).toBe(400);
  });
});
