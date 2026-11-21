import { describe, expect, it } from "vitest";
import type { Task } from "./api";
import { foldArgs, sessionName, tokenCount } from "./format";

describe("sessionName", () => {
  it("uses the AI title once it exists, and the first prompt line until then", () => {
    expect(sessionName({ title: "Fix the shop", prompt: "the shop is broken" } as Task, 80)).toBe("Fix the shop");
    expect(sessionName({ title: null, prompt: "the shop is broken\nsee the log" } as Task, 8)).toBe("the shop…");
  });
});

describe("tokenCount", () => {
  it("keeps counts under a thousand whole", () => {
    expect(tokenCount(0)).toBe("0");
    expect(tokenCount(999)).toBe("999");
  });

  it("shortens to k, m, b and t", () => {
    expect(tokenCount(1_000)).toBe("1.0k");
    expect(tokenCount(93_500)).toBe("93.5k");
    expect(tokenCount(4_250_000)).toBe("4.3m");
    expect(tokenCount(12_600_000_000)).toBe("12.6b");
    expect(tokenCount(3_000_000_000_000)).toBe("3.0t");
  });

  it("moves up a unit instead of showing 1000.0", () => {
    expect(tokenCount(999_960)).toBe("1.0m");
    expect(tokenCount(999_960_000)).toBe("1.0b");
    expect(tokenCount(999_960_000_000)).toBe("1.0t");
  });
});

describe("foldArgs", () => {
  it("leaves short arguments alone and cuts long ones to four lines or 400 characters", () => {
    expect(foldArgs("(npm test)")).toBeNull();
    expect(foldArgs("a\nb\nc\nd\ne\nf")).toBe("a\nb\nc\nd…");
    expect(foldArgs("x".repeat(500))).toBe(`${"x".repeat(400)}…`);
  });
});
