import { describe, expect, it } from "vitest";
import type { Task } from "./api";
import { compactPrompt, contextNotice, isUsageCommand, weeklyNotice } from "./limits";

function turn(context?: { used: number; limit: number }): Task {
  return { usage: { input: 0, output: 0, ...(context ? { context } : {}) } } as Task;
}

const now = Date.parse("2026-11-01T00:00:00.000Z");
const resetsAt = "2026-11-02T18:00:00.000Z";

describe("isUsageCommand", () => {
  it("accepts the command typed or dictated", () => {
    for (const text of ["/usage", " /USAGE ", "Slash usage.", "slash usage"]) expect(isUsageCommand(text)).toBe(true);
  });

  it("leaves prompts that only mention it alone", () => {
    for (const text of ["/usage please", "what is my usage", "usage", "/usages"]) expect(isUsageCommand(text)).toBe(false);
  });
});

describe("compactPrompt", () => {
  it("accepts the command typed or dictated", () => {
    expect(compactPrompt("/compact")).toBe("/compact");
    expect(compactPrompt("Slash compact.")).toBe("/compact");
  });

  it("keeps instructions", () => {
    expect(compactPrompt("/compact keep the shop work")).toBe("/compact keep the shop work");
    expect(compactPrompt("slash compact keep the shop work")).toBe("/compact keep the shop work");
  });

  it("leaves prompts that only mention it alone", () => {
    for (const text of ["compact the shop code", "/compacting", "/compact-mode", "please /compact"]) expect(compactPrompt(text)).toBeNull();
  });
});

describe("contextNotice", () => {
  it("stays hidden below 40%", () => {
    expect(contextNotice([turn({ used: 394_000, limit: 1_000_000 })])).toBeNull();
    expect(contextNotice([])).toBeNull();
  });

  it("shows from 40%", () => {
    expect(contextNotice([turn({ used: 400_000, limit: 1_000_000 })])).toBe("40% of context used");
  });

  it("uses the newest turn that has a figure, so a queued reply doesn't hide it", () => {
    expect(contextNotice([turn({ used: 100, limit: 1000 }), turn({ used: 500, limit: 1000 }), turn()])).toBe("50% of context used");
  });

  it("follows the context down after a compaction", () => {
    expect(contextNotice([turn({ used: 900, limit: 1000 }), turn({ used: 100, limit: 1000 })])).toBeNull();
  });
});

describe("weeklyNotice", () => {
  it("stays hidden below 90%, or with no figure", () => {
    expect(weeklyNotice({ session: null, weekly: { usedPercent: 89, resetsAt } }, now)).toBeNull();
    expect(weeklyNotice({ session: { usedPercent: 99, resetsAt }, weekly: null }, now)).toBeNull();
    expect(weeklyNotice(undefined, now)).toBeNull();
  });

  it("shows what is left from 90%", () => {
    expect(weeklyNotice({ session: null, weekly: { usedPercent: 90, resetsAt } }, now)).toContain("10% of weekly limit left · resets ");
  });

  it("never goes below zero left", () => {
    expect(weeklyNotice({ session: null, weekly: { usedPercent: 104, resetsAt } }, now)).toContain("0% of weekly limit left");
  });

  it("drops a figure from a week that has already reset", () => {
    expect(weeklyNotice({ session: null, weekly: { usedPercent: 95, resetsAt } }, Date.parse(resetsAt))).toBeNull();
  });
});
