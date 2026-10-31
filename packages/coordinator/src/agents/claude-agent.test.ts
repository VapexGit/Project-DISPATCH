import { describe, expect, it } from "vitest";
import { claudeMcpConfig, claudeUserLine } from "./claude-agent.js";

describe("claudeMcpConfig", () => {
  it("lets the coordinator's tools outlast the tool limit, so ask_user can wait for an answer", () => {
    expect(JSON.parse(claudeMcpConfig("http://127.0.0.1:4100/mcp/claude?task=1"))).toEqual({
      mcpServers: { coordinator: { type: "http", url: "http://127.0.0.1:4100/mcp/claude?task=1", timeout: 86_400_000 } },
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
