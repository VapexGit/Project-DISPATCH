import { describe, expect, it } from "vitest";
import { buildBriefing } from "./briefing.js";
import type { CapabilitySnapshot } from "./capabilities.js";

function snapshot(codexSkills: string[]): CapabilitySnapshot {
  const report = (names: string[]) => ({
    version: null,
    latestVersion: null,
    mcpServers: [],
    skills: names.map((name) => ({ name, description: "", hint: "" })),
    defaultModel: null,
    error: null,
  });
  return { scannedAt: null, scanning: false, agents: { claude: report([]), codex: report(codexSkills) } };
}

describe("buildBriefing", () => {
  it("sends image work to the agent with the image skill, not to a website", () => {
    const text = buildBriefing({ projectDir: "C:/game", agents: ["claude", "codex"], capabilities: snapshot(["imagegen"]), notes: "" });
    expect(text).toContain("## Images");
    expect(text).toContain("codex's `$imagegen` skill");
    expect(text).toContain("Never make images by driving a website");
  });

  it("leaves the images section out when no agent can make images", () => {
    const text = buildBriefing({ projectDir: "C:/game", agents: ["claude", "codex"], capabilities: snapshot([]), notes: "" });
    expect(text).not.toContain("## Images");
  });

  it("adds the user's notes for every agent, and leaves the section out when there are none", () => {
    const notes = "Approve Roblox upload folders in AssistantSettings yourself.";
    const withNotes = buildBriefing({ projectDir: "C:/game", agents: ["claude", "codex"], capabilities: snapshot([]), notes: `\n${notes}\n` });
    expect(withNotes).toContain(`## Notes from the user`);
    expect(withNotes).toContain(notes);
    expect(buildBriefing({ projectDir: "C:/game", agents: ["claude"], capabilities: snapshot([]), notes: "  " })).not.toContain("## Notes from the user");
  });
});
