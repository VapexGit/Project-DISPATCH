import { describe, expect, it } from "vitest";
import { allowedLabel } from "./approvals";

describe("allowedLabel", () => {
  it("reads an always-allowed entry back as what the agent may do", () => {
    expect(allowedLabel("command:git status --short")).toBe("Run git status --short");
    expect(allowedLabel("edit:C:/a.txt|C:/b.txt")).toBe("Edit C:/a.txt, C:/b.txt");
    expect(allowedLabel("tool:mcp__Roblox_Studio__execute_luau")).toBe("Use mcp__Roblox_Studio__execute_luau");
  });
});
