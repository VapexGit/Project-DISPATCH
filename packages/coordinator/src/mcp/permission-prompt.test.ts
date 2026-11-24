import { describe, expect, it } from "vitest";
import { claudePermissionReply, claudePermissionSubject } from "./permission-prompt.js";

describe("claudePermissionSubject", () => {
  it("asks about shell commands by their exact text", () => {
    expect(claudePermissionSubject("Bash", { command: "npm test", description: "Run tests" })).toEqual({ kind: "command", command: "npm test" });
    expect(claudePermissionSubject("PowerShell", { command: "Remove-Item x" })).toEqual({ kind: "command", command: "Remove-Item x" });
  });

  it("asks about edits by their file", () => {
    expect(claudePermissionSubject("Write", { file_path: "C:/elsewhere/a.txt", content: "hi" })).toEqual({ kind: "edit", paths: ["C:/elsewhere/a.txt"] });
  });

  it("lets Dispatch's own tools through, except the ones that drive the mouse, keyboard and windows", () => {
    expect(claudePermissionSubject("mcp__coordinator__acquire_lock", { resource: "file:a.txt" })).toBeNull();
    expect(claudePermissionSubject("mcp__coordinator__mouse", { action: "click" })).toEqual({
      kind: "tool",
      tool: "mcp__coordinator__mouse",
      detail: '{"action":"click"}',
    });
  });

  it("asks about any other tool with a short look at its input", () => {
    const subject = claudePermissionSubject("mcp__Roblox_Studio__execute_luau", { code: "x".repeat(500) });
    expect(subject).toMatchObject({ kind: "tool", tool: "mcp__Roblox_Studio__execute_luau" });
    expect(subject?.kind === "tool" && subject.detail.length).toBe(201);
  });
});

describe("claudePermissionReply", () => {
  it("answers in Claude Code's permission prompt format", () => {
    expect(claudePermissionReply({ allowed: true }, { command: "npm test" })).toEqual({ behavior: "allow", updatedInput: { command: "npm test" } });
    expect(claudePermissionReply({ allowed: false, said: "use pnpm" }, { command: "npm test" })).toEqual({
      behavior: "deny",
      message: "The user said no to this. Carry on without it. They said: use pnpm",
    });
  });
});
