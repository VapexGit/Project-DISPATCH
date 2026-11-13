import { describe, expect, it } from "vitest";
import { codexResetOutcome, nextCodexReset, parseCodexLimitResets } from "./codex-limit-resets.js";

describe("parseCodexLimitResets", () => {
  const credit = {
    id: "RateLimitResetCredit_b",
    resetType: "codexRateLimits",
    status: "available",
    grantedAt: 1793566644,
    expiresAt: 1796158644,
    title: "Full reset (Weekly + 5 hr)",
    description: "Thanks for using Codex! You've been granted one free rate limit reset.",
  };

  it("lists the available credits, soonest expiry first", () => {
    const result = {
      rateLimits: {},
      rateLimitResetCredits: {
        availableCount: 2,
        credits: [credit, { ...credit, id: "RateLimitResetCredit_a", expiresAt: 1796065638 }, { ...credit, id: "used", status: "redeemed" }],
      },
    };

    expect(parseCodexLimitResets(result).map((reset) => [reset.id, reset.expiresAt])).toEqual([
      ["RateLimitResetCredit_a", "2026-11-30T19:07:18.000Z"],
      ["RateLimitResetCredit_b", "2026-12-01T20:57:24.000Z"],
    ]);
    expect(parseCodexLimitResets(result)[0]).toMatchObject({ title: "Full reset (Weekly + 5 hr)", detail: credit.description, left: 1, usableNow: true });
  });

  it("offers the next reset when only the count is known", () => {
    expect(parseCodexLimitResets({ rateLimitResetCredits: { availableCount: 3, credits: null } })).toEqual([
      { id: nextCodexReset, title: "Limit reset", detail: null, left: 3, expiresAt: null, usableNow: true },
    ]);
    expect(parseCodexLimitResets({ rateLimitResetCredits: null })).toEqual([]);
  });
});

describe("codexResetOutcome", () => {
  it("says whether the reset was used", () => {
    expect(codexResetOutcome({ outcome: "reset" })).toEqual({ used: true, message: "Codex's limits are reset." });
    expect(codexResetOutcome({ outcome: "alreadyRedeemed" }).used).toBe(false);
  });
});
