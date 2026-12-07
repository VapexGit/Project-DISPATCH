import { describe, expect, it } from "vitest";
import { parseDiff } from "./diff";

describe("parseDiff", () => {
  it("numbers each side and marks the unchanged lines between hunks", () => {
    const diff = parseDiff("@@ -3,2 +3,2 @@\n a\n-b\n+B\n@@ -10,1 +10,2 @@\n c\n+d\n\\ No newline at end of file");

    expect(diff.rows).toEqual([
      { kind: "gap", hidden: 2 },
      { kind: "context", oldLine: 3, newLine: 3, text: "a" },
      { kind: "remove", oldLine: 4, newLine: null, text: "b" },
      { kind: "add", oldLine: null, newLine: 4, text: "B" },
      { kind: "gap", hidden: 5 },
      { kind: "context", oldLine: 10, newLine: 10, text: "c" },
      { kind: "add", oldLine: null, newLine: 11, text: "d" },
    ]);
    expect(diff.added).toBe(2);
    expect(diff.removed).toBe(1);
  });

  it("shows a new file from line 1 with no gap", () => {
    expect(parseDiff("@@ -0,0 +1,2 @@\n+hi\r\n+there").rows).toEqual([
      { kind: "add", oldLine: null, newLine: 1, text: "hi" },
      { kind: "add", oldLine: null, newLine: 2, text: "there" },
    ]);
  });

  it("points at the first changed line of the new file", () => {
    expect(parseDiff("@@ -3,3 +3,2 @@\n a\n-b\n c").firstChange).toBe(4);
    expect(parseDiff("@@ -10,1 +12,2 @@\n c\n+d").firstChange).toBe(13);
    expect(parseDiff("").firstChange).toBe(1);
  });
});
