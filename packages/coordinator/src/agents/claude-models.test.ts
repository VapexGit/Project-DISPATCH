import { describe, expect, it } from "vitest";
import { claudeModelLabel, effortFromSettings } from "./claude-models.js";

describe("claudeModelLabel", () => {
  it("names full model ids by family and version, and capitalizes aliases", () => {
    expect(claudeModelLabel("claude-opus-5-5")).toBe("Opus 5.5");
    expect(claudeModelLabel("claude-fable-5-1")).toBe("Fable 5.1");
    expect(claudeModelLabel("claude-opus-5")).toBe("Opus 5");
    expect(claudeModelLabel("claude-haiku-4-5-20251001")).toBe("Haiku 4.5");
    expect(claudeModelLabel("sonnet")).toBe("Sonnet");
  });
});

describe("effortFromSettings", () => {
  const settings = JSON.stringify({
    effortLevel: "xhigh",
    modelSettings: { "claude-opus-5-5": { effortLevel: "high", autoCompactWindow: 500000 } },
  });

  it("prefers the model's own effort, then the global one", () => {
    expect(effortFromSettings(settings, "claude-opus-5-5")).toBe("high");
    expect(effortFromSettings(settings, "claude-sonnet-5-5")).toBe("xhigh");
  });

  it("knows nothing without readable settings", () => {
    expect(effortFromSettings(null, "claude-opus-5-5")).toBeNull();
    expect(effortFromSettings("{", "claude-opus-5-5")).toBeNull();
  });
});
