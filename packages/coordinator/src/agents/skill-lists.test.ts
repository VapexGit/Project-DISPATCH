import { describe, expect, it } from "vitest";
import { skillDescription } from "./capability-scan.js";
import { parseClaudeInitialize } from "./claude-commands.js";

describe("skillDescription", () => {
  it("reads a plain or quoted description from the frontmatter", () => {
    expect(skillDescription("---\nname: review\ndescription: Review a change.\n---\nBody")).toBe("Review a change.");
    expect(skillDescription('---\r\nname: imagegen\r\ndescription: "Generate images: bitmaps."\r\n---\r\n')).toBe("Generate images: bitmaps.");
  });

  it("joins a folded description and gives nothing when there is none", () => {
    expect(skillDescription("---\nname: a\ndescription: >\n  First line\n  second line\nmetadata: x\n---\n")).toBe("First line second line");
    expect(skillDescription("---\nname: a\n---\ndescription: not frontmatter")).toBe("");
    expect(skillDescription("No frontmatter")).toBe("");
  });
});

describe("parseClaudeInitialize", () => {
  const response = (commands: unknown[], models: unknown[] = []) =>
    JSON.stringify({ type: "control_response", response: { subtype: "success", request_id: "initialize", response: { commands, models } } });

  it("keeps the commands that work in Dispatch, with their descriptions and argument hints", () => {
    const lines = [
      "not json",
      response([
        { name: "simplify", description: "Clean up the change", argumentHint: "[<target>]", builtin: true },
        { name: "roblox-ui", description: "Build Roblox UI (user)", argumentHint: "" },
        { name: "model", description: "Set the AI model", argumentHint: "<model>", builtin: true },
        { name: "__remote-workflow", description: "Internal", argumentHint: "" },
        { name: "roblox-ui", description: "Duplicate", argumentHint: "" },
      ]),
    ];

    expect(parseClaudeInitialize(lines).skills).toEqual([
      { name: "roblox-ui", description: "Duplicate", hint: "" },
      { name: "simplify", description: "Clean up the change", hint: "[<target>]" },
    ]);
  });

  it("reports the model Claude's Default resolves to", () => {
    const models = [
      { value: "default", resolvedModel: "claude-opus-5-5", displayName: "Default (recommended)" },
      { value: "fable", resolvedModel: "claude-fable-5-2", displayName: "Fable 5.2" },
    ];

    expect(parseClaudeInitialize([response([], models)]).defaultModel).toBe("claude-opus-5-5");
    expect(parseClaudeInitialize([response([])]).defaultModel).toBeNull();
    expect(parseClaudeInitialize([response([], [{ unexpected: true }])])).toEqual({ skills: [], defaultModel: null });
  });

  it("fails when Claude sends no command list", () => {
    expect(() => parseClaudeInitialize(["{}"])).toThrow("Claude did not list its commands");
  });
});
