import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { DesktopControl, KeyboardRequest, MouseRequest } from "../domain/desktop.js";
import { DesktopError } from "../domain/errors.js";
import { type Coordinator, FakeAgent, createCoordinator, createTestServer, untilAborted } from "../testing/fixtures.js";

const capture = { originX: 0, originY: 0, width: 3200, height: 1800, imageWidth: 1600, imageHeight: 900 };
const window = { title: "Roblox Studio", x: 0, y: 0, width: 800, height: 600, minimized: false, focused: true };

class FakeDesktop implements DesktopControl {
  readonly mouseCalls: MouseRequest[] = [];
  readonly keyboardCalls: KeyboardRequest[] = [];

  async screenshot(windowTitle: string | undefined) {
    if (windowTitle === "missing") throw new DesktopError("No window title contains 'missing'");
    return { base64: "cG5n", capture };
  }

  async windows() {
    return [window];
  }

  async focusWindow() {
    return window;
  }

  async mouse(request: MouseRequest) {
    this.mouseCalls.push(request);
  }

  async keyboard(request: KeyboardRequest) {
    this.keyboardCalls.push(request);
  }
}

interface ToolContent {
  type: string;
  text?: string;
  data?: string;
  mimeType?: string;
}

let server: Server;
let client: Client;
let claudeClient: Client;
let coordinator: Coordinator;
const desktop = new FakeDesktop();

async function call(name: string, args: Record<string, unknown> = {}, as = client) {
  return (await as.callTool({ name, arguments: args })) as { isError?: boolean; content: ToolContent[] };
}

async function connect(agent: FakeAgent, taskId: string): Promise<Client> {
  const connected = new Client({ name: "test", version: "0.0.0" });
  const url = new URL(`http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp/${agent.id}?task=${taskId}`);
  const headers = { Authorization: `Bearer ${agent.requests[0]?.coordinatorToken}` };
  await connected.connect(new StreamableHTTPClientTransport(url, { requestInit: { headers } }));
  return connected;
}

beforeAll(async () => {
  const codex = new FakeAgent("codex", untilAborted);
  const claude = new FakeAgent("claude", untilAborted);
  coordinator = await createCoordinator([claude, codex], { taskIdleMs: 60_000 });
  coordinator.approvals.setFullAccess(true);
  const codexTask = coordinator.tasks.delegate({ agent: "claude", taskId: null }, "codex", "desktop");
  const claudeTask = coordinator.tasks.delegate({ agent: "codex", taskId: null }, "claude", "desktop");
  vi.spyOn(coordinator.questions, "ask");
  server = createTestServer(coordinator, "missing-dashboard", "missing-images", desktop, "Basic test");
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  client = await connect(codex, codexTask.id);
  claudeClient = await connect(claude, claudeTask.id);
});

afterAll(async () => {
  await client.close();
  await claudeClient.close();
  coordinator.tasks.stopAll();
  await coordinator.tasks.drain();
  await new Promise((resolve) => server.close(resolve));
});

describe("desktop tools", () => {
  it("runs desktop actions without asking when full access is on", async () => {
    const ask = vi.mocked(coordinator.questions.ask);
    ask.mockClear();
    expect((await call("list_windows")).isError).toBeFalsy();
    expect(ask).not.toHaveBeenCalled();
  });

  it("asks before each desktop action when full access is off and blocks denied actions", async () => {
    const ask = vi.mocked(coordinator.questions.ask);
    ask.mockClear();
    coordinator.approvals.setFullAccess(false);
    try {
      ask.mockResolvedValueOnce([{ question: "Allow?", answer: ["Deny"] }]);
      expect((await call("keyboard", { keys: "enter" }, claudeClient)).isError).toBe(true);
      expect(desktop.keyboardCalls).toHaveLength(0);
      ask.mockResolvedValueOnce([{ question: "Allow?", answer: ["Allow once"] }]);
      expect((await call("list_windows", {}, claudeClient)).isError).toBeFalsy();
      expect(ask).toHaveBeenCalledTimes(2);
    } finally {
      coordinator.approvals.setFullAccess(true);
    }
  });

  it("shows a screenshot as an image, with the way back to screen pixels", async () => {
    const { content } = await call("screenshot");
    expect(content[0]).toEqual({ type: "image", data: "cG5n", mimeType: "image/png" });
    expect(content[1]?.text).toContain("screenX = 0 + imageX * 3200 / 1600");
  });

  it("reports a missing window as a tool error", async () => {
    const result = await call("screenshot", { window: "missing" });
    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toContain("missing");
  });

  it("lists and focuses windows", async () => {
    expect(JSON.parse((await call("list_windows")).content[0]?.text ?? "")).toEqual([window]);
    expect(JSON.parse((await call("focus_window", { title: "roblox" })).content[0]?.text ?? "")).toEqual(window);
  });

  it("passes mouse and keyboard requests on", async () => {
    await call("mouse", { action: "click", x: 10, y: 20 });
    await call("keyboard", { keys: "ctrl+s" });
    expect(desktop.mouseCalls).toEqual([{ action: "click", x: 10, y: 20 }]);
    expect(desktop.keyboardCalls).toEqual([{ keys: "ctrl+s" }]);
  });

  it("hides desktop tools from Codex when full access is off", async () => {
    coordinator.approvals.setFullAccess(false);
    try {
      const { tools } = await client.listTools();
      expect(tools.map(({ name }) => name)).not.toContain("mouse");
      expect((await call("keyboard", { keys: "enter" })).isError).toBe(true);
    } finally {
      coordinator.approvals.setFullAccess(true);
    }
  });

  it("refuses text and keys together", async () => {
    const result = await call("keyboard", { text: "hi", keys: "enter" });
    expect(result.isError).toBe(true);
  });
});
