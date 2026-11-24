import { describe, expect, it } from "vitest";
import type { ModelOption } from "./capabilities.js";
import { learnModels, type ModelRun } from "./models.js";

const options: ModelOption[] = [
  { id: "opus", label: "Opus", efforts: ["low", "high", "xhigh"] },
  { id: "sonnet", label: "Sonnet", efforts: ["low", "high"] },
];

const labelOf = (id: string) => id.replace(/^claude-(\w+)-(\d+)-(\d+)$/, (_, family: string, major: string, minor: string) => `${family} ${major}.${minor}`);

describe("learnModels", () => {
  it("labels options and the default from the newest runs that used them", () => {
    const runs: ModelRun[] = [
      { model: null, effort: null, ranModel: "claude-opus-5-5", ranEffort: "high" },
      { model: "opus", effort: "low", ranModel: "claude-opus-5-5", ranEffort: "low" },
      { model: "opus", effort: null, ranModel: "claude-opus-5-5", ranEffort: "high" },
      { model: null, effort: null, ranModel: "claude-opus-5", ranEffort: "xhigh" },
    ];

    expect(learnModels(options, runs, labelOf, null)).toEqual({
      options: [
        { id: "opus", label: "opus 5.5", efforts: ["low", "high", "xhigh"] },
        { id: "sonnet", label: "Sonnet", efforts: ["low", "high"] },
      ],
      defaultModel: { model: "claude-opus-5-5", label: "opus 5.5", effort: "high" },
      defaultEfforts: { opus: "high" },
      labels: { "claude-opus-5-5": "opus 5.5", "claude-opus-5": "claude-opus-5", opus: "Opus", sonnet: "Sonnet" },
    });
  });

  it("knows nothing about defaults before any run", () => {
    expect(learnModels(options, [], labelOf, null)).toMatchObject({ options, defaultModel: null, defaultEfforts: {} });
  });

  it("takes the default the CLI reports over the newest run that left the model to Default", () => {
    const runs: ModelRun[] = [
      { model: "opus", effort: "high", ranModel: "claude-opus-5-5", ranEffort: "high" },
      { model: null, effort: null, ranModel: "claude-opus-5", ranEffort: "xhigh" },
    ];

    expect(learnModels(options, [], labelOf, "claude-opus-5-5").defaultModel).toEqual({ model: "claude-opus-5-5", label: "opus 5.5", effort: null });
    expect(learnModels(options, runs, labelOf, "claude-opus-5-5").defaultModel?.model).toBe("claude-opus-5-5");
    expect(learnModels(options, [], labelOf, "claude-opus-5-5").labels).toMatchObject({ "claude-opus-5-5": "opus 5.5" });
  });

  it("uses an option's own label when a run reports that id", () => {
    const codex: ModelOption[] = [{ id: "gpt-6.1-sol", label: "GPT-6.1-Sol", efforts: ["low", "high"] }];
    const runs: ModelRun[] = [{ model: null, effort: null, ranModel: "gpt-6.1-sol", ranEffort: "high" }];
    expect(learnModels(codex, runs, (id) => id, null).defaultModel).toEqual({ model: "gpt-6.1-sol", label: "GPT-6.1-Sol", effort: "high" });
  });
});
