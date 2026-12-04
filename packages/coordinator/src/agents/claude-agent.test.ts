import { tmpdir } from "node:os";
import { describe, expect, it } from "vitest";
import { FileImageStore } from "../store/file-image-store.js";
import { ClaudeAgent, claudeAccessFlags, claudeMcpConfig, claudeStopTaskLine, claudeUserLine, parseClaudeUsage } from "./claude-agent.js";

describe("claudeMcpConfig", () => {
  it("lets the coordinator's tools outlast the tool limit, so ask_user can wait for an answer", () => {
    expect(JSON.parse(claudeMcpConfig("http://127.0.0.1:4100/mcp/claude?task=1"))).toEqual({
      mcpServers: { coordinator: { type: "http", url: "http://127.0.0.1:4100/mcp/claude?task=1", timeout: 86_400_000 } },
    });
  });
});

describe("claudeAccessFlags", () => {
  it("skips permission checks with full access, and otherwise accepts edits and asks Dispatch about the rest", () => {
    expect(claudeAccessFlags(true)).toEqual(["--dangerously-skip-permissions"]);
    expect(claudeAccessFlags(false)).toEqual(["--permission-mode", "acceptEdits", "--permission-prompt-tool", "mcp__coordinator__permission_prompt"]);
  });
});

describe("parseClaudeUsage", () => {
  it("returns the report Claude Code printed", () => {
    const line = JSON.stringify({ is_error: false, result: "Current week (all models): 66% used", total_cost_usd: 0 });
    expect(parseClaudeUsage([line])).toBe("Current week (all models): 66% used");
  });

  it("refuses output that is an error or isn't the report", () => {
    expect(() => parseClaudeUsage([JSON.stringify({ is_error: true, result: "Not logged in" })])).toThrow("usage report");
    expect(() => parseClaudeUsage(["not json"])).toThrow("usage report");
    expect(() => parseClaudeUsage([])).toThrow("usage report");
  });
});

describe("claudeStopTaskLine", () => {
  it("asks Claude Code to stop one subagent by its task id", () => {
    expect(JSON.parse(claudeStopTaskLine("a734f7eb"))).toEqual({
      type: "control_request",
      request_id: "stop-a734f7eb",
      request: { subtype: "stop_task", task_id: "a734f7eb" },
    });
  });
});

describe("claudeUserLine", () => {
  it("sends plain text when there are no images", () => {
    expect(JSON.parse(claudeUserLine("hello", []))).toEqual({ type: "user", message: { role: "user", content: "hello" } });
  });

  it("puts images before the text as base64 blocks", () => {
    const line = claudeUserLine("what is this?", [{ base64: "cG5n", mediaType: "image/png" }]);

    expect(line.endsWith("\n")).toBe(true);
    expect(JSON.parse(line).message.content).toEqual([
      { type: "image", source: { type: "base64", media_type: "image/png", data: "cG5n" } },
      { type: "text", text: "what is this?" },
    ]);
  });
});

describe("ClaudeAgent.usageReport", () => {
  it("doesn't run /usage on an API key, where it is a paid prompt", async () => {
    const account = {
      env: () => ({ ANTHROPIC_API_KEY: "sk-ant-api03-key" }),
      usesApiKey: () => true,
      settingsPath: () => "",
      projectsDir: () => "",
      oauth: () => Promise.reject(new Error("no subscription")),
    };
    const agent = new ClaudeAgent(new FileImageStore(tmpdir()), account, 60_000, "claude-that-must-not-run");

    expect(await agent.usageReport(AbortSignal.timeout(5000))).toContain("API key");
  });
});
