import { describe, expect, it } from "vitest";
import { delegatedPrompt, leadsWithCommand, sessionTitle, withNotices } from "./task.js";

describe("sessionTitle", () => {
  it("keeps the first line without quotes, markdown or an ending full stop", () => {
    expect(sessionTitle('  "Fix the shop discount."  \nExtra line')).toBe("Fix the shop discount");
    expect(sessionTitle("**Build a sword combo**")).toBe("Build a sword combo");
    expect(sessionTitle("# Review the UI")).toBe("Review the UI");
  });

  it("gives nothing for an empty reply and clips a long one", () => {
    expect(sessionTitle("  \n ")).toBeNull();
    expect(sessionTitle("word ".repeat(40))).toHaveLength(80);
  });
});

describe("prompts that start with a slash command", () => {
  it("knows a command from a path or plain text", () => {
    for (const prompt of ["/simplify", "/code-review high", "/frontend-design:frontend-design\nbuild it"]) expect(leadsWithCommand(prompt)).toBe(true);
    for (const prompt of ["fix /src", "/src/shop.lua is broken", "/", " /simplify"]) expect(leadsWithCommand(prompt)).toBe(false);
  });

  it("keeps the command first, ahead of the briefing, so the agent still runs it", () => {
    const task = { id: "t1", requestedBy: "user", prompt: "/simplify the shop" };
    expect(delegatedPrompt(task, "BRIEFING").startsWith("/simplify the shop\n\n---\n\nBRIEFING")).toBe(true);
    expect(delegatedPrompt({ ...task, prompt: "fix the shop" }, "BRIEFING")).toMatch(/^BRIEFING[\s\S]*## Task\n\nfix the shop$/);
  });

  it("keeps the command ahead of waiting notices", () => {
    expect(withNotices("/simplify", ["note"])).toBe("/simplify\n\nnote");
    expect(withNotices("fix it", ["note"])).toBe("note\n\nfix it");
  });
});
