import { describe, expect, it } from "vitest";
import { approvalFrom, approvalKey, approvalQuestion, denialMessage } from "./access.js";

describe("approvalQuestion", () => {
  it("asks about the exact command, with Allow, Always allow and Deny", () => {
    const question = approvalQuestion("codex", { kind: "command", command: "npm test" });
    expect(question.question).toBe("Allow codex to run `npm test`?");
    expect(question.options.map((option) => option.label)).toEqual(["Allow", "Always allow", "Deny"]);
    expect(question.multiSelect).toBe(false);
  });

  it("names the files of an edit and the tool of anything else", () => {
    expect(approvalQuestion("claude", { kind: "edit", paths: ["C:/a.txt", "C:/b.txt"] }).question).toBe("Allow claude to edit C:/a.txt, C:/b.txt?");
    expect(approvalQuestion("claude", { kind: "tool", tool: "mcp__studio__run", detail: '{"code":"print(1)"}' }).question).toBe(
      'Allow claude to use mcp__studio__run with {"code":"print(1)"}?',
    );
  });
});

describe("approvalKey", () => {
  it("remembers a command or an edit exactly, and a tool by name", () => {
    expect(approvalKey({ kind: "command", command: "npm test" })).toBe("command:npm test");
    expect(approvalKey({ kind: "edit", paths: ["C:/a.txt", "C:/b.txt"] })).toBe("edit:C:/a.txt|C:/b.txt");
    expect(approvalKey({ kind: "tool", tool: "mcp__studio__run", detail: "anything" })).toBe("tool:mcp__studio__run");
  });
});

describe("approvalFrom", () => {
  it("allows once or always", () => {
    expect(approvalFrom(["Allow"])).toEqual({ approval: { allowed: true }, always: false });
    expect(approvalFrom(["Always allow"])).toEqual({ approval: { allowed: true }, always: true });
  });

  it("denies with the user's own words when they wrote some", () => {
    expect(approvalFrom(["Deny"])).toEqual({ approval: { allowed: false, said: null }, always: false });
    expect(approvalFrom(["use pnpm instead"])).toEqual({ approval: { allowed: false, said: "use pnpm instead" }, always: false });
  });
});

describe("denialMessage", () => {
  it("tells the agent to carry on without it, passing on what the user said", () => {
    expect(denialMessage(null)).toBe("The user said no to this. Carry on without it.");
    expect(denialMessage("use pnpm instead")).toBe("The user said no to this. Carry on without it. They said: use pnpm instead");
  });
});
