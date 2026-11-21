import { describe, expect, it } from "vitest";
import type { TaskEvent } from "./api";
import { liveTokens, lookFor } from "./cli";

function event(fields: Partial<TaskEvent>): TaskEvent {
  return { id: 1, taskId: "task", at: "2026-10-30T00:00:00Z", kind: "tool", title: null, text: "", ref: null, parent: null, ...fields };
}

const info = { version: "2.1.311", model: "claude-opus-5-5", modelLabel: "Opus 5.5", effort: "xhigh", cwd: "C:\\game" };

describe("Claude Code look", () => {
  const claude = lookFor("claude");

  it("shows the welcome banner, tool calls and working line the way Claude Code does", () => {
    expect(claude.banner(info)).toEqual(["✻ Claude Code v2.1.311", "Opus 5.5 · xhigh", "C:\\game"]);
    expect(claude.call(event({ kind: "file", title: "Edit", text: "src/Shop.luau" }))).toEqual({
      verb: "Updated",
      detail: "src/Shop.luau",
      wrapped: true,
    });
    expect(claude.call(event({ kind: "tool", title: "coordinator.acquire_lock", text: "{}" })).verb).toBe("coordinator - acquire_lock (MCP)");
    expect(claude.working("12s", 4, null)).toBe("✻ Working… (12s · esc to interrupt)");
    expect(claude.working("12s", 4, null, "Thinking")).toBe("✻ Thinking… (12s · esc to interrupt)");
    expect(claude.working("12s", 4, liveTokens(1234, null))).toBe("✻ Working… (12s · ↓ 1.2k tokens · esc to interrupt)");
    expect(claude.working("12s", 4, liveTokens(0, 34405))).toBe("✻ Working… (12s · 34.4k tokens · esc to interrupt)");
    expect(claude.working("12s", 4, liveTokens(0, null))).toBe("✻ Working… (12s · esc to interrupt)");
    expect(claude.turnUsage("1m 2s", { input: 93514, output: 171 })).toBe("✻ Worked for 1m 2s · ↑ 93.5k ↓ 171 tokens");
    expect(claude.call(event({ kind: "tool", title: "Grep", text: "Shop" }))).toEqual({ verb: "Search", detail: 'pattern: "Shop"', wrapped: true });
    expect(claude.call(event({ kind: "tool", title: "Roblox_Studio.execute_luau", text: '{"studio_id":"fd99","code":"print(1)\\nprint(2)","is_start":true}' })).detail).toBe(
      'studio_id: "fd99", code: "print(1)\\nprint(2)", is_start: true',
    );
    expect(claude.call(event({ kind: "tool", title: "Skill", text: '{"skill":"workflow-authoring","args":"x"}' }))).toEqual({ verb: "Skill", detail: "workflow-authoring", wrapped: true });
    expect(claude.call(event({ kind: "tool", title: "Glob", text: "{src,test}/**" })).detail).toBe('pattern: "{src,test}/**"');
    expect(claude.call(event({ kind: "tool", title: "Mcp", text: "{not json" })).detail).toBe("{not json");
    expect(claude.diffSummary(event({ kind: "file", title: "Edit", text: "a.luau" }), 2, 1)).toEqual([
      { text: "with " },
      { text: "2 additions", tone: "added" },
      { text: " and " },
      { text: "1 removal", tone: "removed" },
    ]);
    expect(claude.diffSummary(event({ kind: "file", title: "Write", text: "b.txt" }), 1, 0)).toEqual([{ text: "Wrote 1 line to b.txt" }]);
  });

  it("leaves out what it doesn't know yet", () => {
    expect(claude.banner({ version: null, model: null, modelLabel: null, effort: null, cwd: null })).toEqual(["✻ Claude Code"]);
  });
});

describe("Codex CLI look", () => {
  const codex = lookFor("codex");

  it("shows the banner and verbs the way Codex does", () => {
    expect(codex.banner({ ...info, version: "0.165.0", model: "gpt-6.1-sol", effort: "high" })).toEqual([
      ">_ OpenAI Codex (v0.165.0)",
      "",
      "model:     gpt-6.1-sol high",
      "directory: C:\\game",
    ]);
    expect(codex.call(event({ kind: "command", title: "Shell", text: "node --version" }))).toEqual({
      verb: "Ran",
      detail: "node --version",
      wrapped: false,
    });
    expect(codex.call(event({ kind: "file", title: "Update", text: "a.luau" })).verb).toBe("Edited");
    expect(codex.call(event({ kind: "tool", title: "coordinator.acquire_lock", text: "{}" })).detail).toBe("coordinator.acquire_lock({})");
    expect(codex.working("1m 2s", 0, null)).toBe("Working (1m 2s • esc to interrupt)");
    expect(codex.working("1m 2s", 0, null, "Thinking")).toBe("Thinking (1m 2s • esc to interrupt)");
    expect(codex.working("1m 2s", 0, liveTokens(1200, null))).toBe("Working (1m 2s • ↓ 1.2k tokens • esc to interrupt)");
    expect(codex.turnUsage(null, { input: 44387, output: 116 })).toBe("Token usage: total=44.5k input=44.4k output=116");
  });
});

describe("another agent", () => {
  it("gets a neutral look under its own name", () => {
    expect(lookFor("gemini").banner({ ...info, version: null })).toEqual(["gemini", "Opus 5.5 · xhigh", "C:\\game"]);
  });
});
