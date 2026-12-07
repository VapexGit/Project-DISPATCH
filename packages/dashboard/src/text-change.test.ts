import { describe, expect, it } from "vitest";
import { changedRange } from "./text-change";

describe("changedRange", () => {
  it("covers only the part that differs", () => {
    expect(changedRange("local a = 1\nreturn a\n", "local a = 2\nreturn a\n")).toEqual({ from: 10, to: 11, insert: "2" });
  });

  it("handles insertions, deletions and repeated characters", () => {
    expect(changedRange("aaa", "aaaa")).toEqual({ from: 3, to: 3, insert: "a" });
    expect(changedRange("abc", "ac")).toEqual({ from: 1, to: 2, insert: "" });
    expect(changedRange("", "hello")).toEqual({ from: 0, to: 0, insert: "hello" });
  });

  it("returns null when nothing changed", () => {
    expect(changedRange("same", "same")).toBeNull();
  });
});
