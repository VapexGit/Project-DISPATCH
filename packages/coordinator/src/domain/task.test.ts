import { describe, expect, it } from "vitest";
import { delegatedPrompt, leadsWithCommand, withNotices } from "./task.js";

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
