import { describe, expect, it } from "vitest";
import { buildBriefing } from "./briefing.js";
import type { CapabilitySnapshot } from "./capabilities.js";

function snapshot(codexSkills: string[]): CapabilitySnapshot {
  const report = (names: string[]) => ({
    version: null,
    latestVersion: null,
    mcpServers: [],
    skills: names.map((name) => ({ name, description: "", hint: "" })),
    error: null,
  });
  return { scannedAt: null, scanning: false, agents: { claude: report([]), codex: report(codexSkills) } };
}

describe("buildBriefing", () => {
  it("sends image work to the agent with the image skill, not to a website", () => {
    const text = buildBriefing({ projectDir: "C:/game", agents: ["claude", "codex"], capabilities: snapshot(["imagegen"]) });
    expect(text).toContain("## Images");
    expect(text).toContain("codex's `$imagegen` skill");
    expect(text).toContain("Never make images by driving a website");
  });

  it("leaves the images section out when no agent can make images", () => {
    const text = buildBriefing({ projectDir: "C:/game", agents: ["claude", "codex"], capabilities: snapshot([]) });
    expect(text).not.toContain("## Images");
  });
});
