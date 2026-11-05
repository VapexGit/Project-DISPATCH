import { describe, expect, it } from "vitest";
import { type MenuContext, matchCommands, menuItems, slashQuery } from "./commands";

const context: MenuContext = {
  inSession: true,
  running: false,
  canStartNew: true,
  skillSigil: "/",
  skills: [
    { name: "simplify", description: "Clean up the change", hint: "[<target>]" },
    { name: "frontend-design:frontend-design", description: "Build a UI", hint: "" },
    { name: "usage", description: "Claude's own usage", hint: "" },
  ],
};

describe("slashQuery", () => {
  it("opens the menu only while the box holds a single /word", () => {
    expect(slashQuery("/")).toBe("");
    expect(slashQuery("/Sim")).toBe("sim");
    expect(slashQuery("/simplify ")).toBeNull();
    expect(slashQuery("/src/shop.lua is broken")).toBeNull();
    expect(slashQuery("fix /src")).toBeNull();
    expect(slashQuery("")).toBeNull();
  });
});

describe("menuItems", () => {
  it("lists Dispatch's commands for where you are, then the agent's skills", () => {
    const names = menuItems(context).map((item) => item.name);
    expect(names).toEqual(["new", "compact", "usage", "model", "attach", "dictate", "simplify", "frontend-design:frontend-design"]);
    expect(menuItems({ ...context, inSession: false, canStartNew: false, running: true }).map((item) => item.name)).toEqual([
      "stop",
      "usage",
      "model",
      "attach",
      "dictate",
      "simplify",
      "frontend-design:frontend-design",
    ]);
  });

  it("fills a skill in with the agent's own sigil", () => {
    const codex = menuItems({ ...context, skillSigil: "$", skills: [{ name: "imagegen", description: "", hint: "" }] });
    expect(codex.at(-1)).toEqual({ name: "imagegen", description: "", hint: "", action: null, insert: "$imagegen " });
  });
});

describe("matchCommands", () => {
  it("puts names that start with the query before names that contain it", () => {
    const items = menuItems(context);
    expect(matchCommands("", items)).toHaveLength(items.length);
    expect(matchCommands("s", items).map((item) => item.name)).toEqual(["simplify", "usage", "frontend-design:frontend-design"]);
    expect(matchCommands("zzz", items)).toEqual([]);
  });
});
