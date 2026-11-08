import { describe, expect, it } from "vitest";
import { AgentRunError } from "../domain/errors.js";
import { claudeTitleArgs, parseClaudeTitle } from "./claude-titler.js";

describe("ClaudeTitler", () => {
  it("asks Haiku with no tools, MCP servers or saved session", () => {
    expect(claudeTitleArgs).toEqual(expect.arrayContaining(["haiku", "--no-session-persistence", "--strict-mcp-config"]));
    expect(claudeTitleArgs[claudeTitleArgs.indexOf("--tools") + 1]).toBe("");
  });

  it("reads the title from Claude's JSON result", () => {
    const line = JSON.stringify({ type: "result", is_error: false, result: "Suggesting AI-generated chat session titles" });
    expect(parseClaudeTitle([line])).toBe("Suggesting AI-generated chat session titles");
  });

  it("rejects an error or unreadable output", () => {
    expect(() => parseClaudeTitle([JSON.stringify({ is_error: true, result: "Not logged in" })])).toThrow(AgentRunError);
    expect(() => parseClaudeTitle(["not json"])).toThrow(AgentRunError);
  });
});
