import { describe, expect, it } from "vitest";
import { maxSelectionChars, withEditorContext } from "./editor-context.js";

describe("editor context in a prompt", () => {
  it("leaves the prompt alone when no file is open", () => {
    expect(withEditorContext("fix it", null)).toBe("fix it");
  });

  it("names the open file when nothing is selected", () => {
    expect(withEditorContext("fix it", { path: "src/shop.luau", selection: null })).toBe(
      "fix it\n\nThe user has src/shop.luau open in the Dispatch editor.",
    );
  });

  it("adds the selected lines and their text", () => {
    const selection = { startLine: 10, endLine: 12, text: "local a = 1\nlocal b = 2\nreturn a + b" };
    expect(withEditorContext("explain this", { path: "src/shop.luau", selection })).toBe(
      "explain this\n\nThe user has src/shop.luau open in the Dispatch editor, with lines 10-12 selected:\n```\nlocal a = 1\nlocal b = 2\nreturn a + b\n```",
    );
  });

  it("says line, not lines, for a selection on one line", () => {
    const selection = { startLine: 4, endLine: 4, text: "shop" };
    expect(withEditorContext("rename", { path: "a.ts", selection })).toContain("with line 4 selected:\n```\nshop\n```");
  });

  it("gives only the range of a selection too long to include", () => {
    const selection = { startLine: 1, endLine: 9000, text: "x".repeat(maxSelectionChars + 1) };
    expect(withEditorContext("review", { path: "big.ts", selection })).toBe(
      "review\n\nThe user has big.ts open in the Dispatch editor, with lines 1-9000 selected. The selection is too long to include, so read those lines from the file.",
    );
  });

  it("fences a selection that itself contains a code fence with a longer fence", () => {
    const selection = { startLine: 1, endLine: 3, text: "```\ncode\n```" };
    expect(withEditorContext("look", { path: "README.md", selection })).toContain("selected:\n````\n```\ncode\n```\n````");
  });
});
