import { describe, expect, it } from "vitest";
import type { ModelChoice } from "./api";
import type { ModelSettings } from "./components/ModelPicker";
import { sessionModels } from "./session-models";

const latest = { id: "turn-2", model: "opus", effort: "high" };
const remembered: ModelSettings = {
  options: {},
  choices: { claude: { model: "fable", effort: "max" }, codex: { model: null, effort: "low" } },
  onChange: () => {},
};

describe("sessionModels", () => {
  it("shows the model and effort the session's latest turn asked for, not the one remembered for new chats", () => {
    const models = sessionModels(remembered, "claude", latest, null, () => {});
    expect(models.choices["claude"]).toEqual({ model: "opus", effort: "high" });
    expect(models.choices["codex"]).toEqual({ model: null, effort: "low" });
  });

  it("shows a pick made in this session until a newer turn carries it", () => {
    const fable: ModelChoice = { model: "fable", effort: null };
    expect(sessionModels(remembered, "claude", latest, { turnId: "turn-2", choice: fable }, () => {}).choices["claude"]).toEqual(fable);

    const next = { id: "turn-3", model: "sonnet", effort: null };
    expect(sessionModels(remembered, "claude", next, { turnId: "turn-2", choice: fable }, () => {}).choices["claude"]).toEqual({
      model: "sonnet",
      effort: null,
    });
  });

  it("keeps a pick to the session instead of the choice for new chats", () => {
    const picks: unknown[] = [];
    const models = sessionModels(remembered, "claude", latest, null, (pick) => picks.push(pick));
    models.onChange("claude", { model: "haiku", effort: null });
    expect(picks).toEqual([{ turnId: "turn-2", choice: { model: "haiku", effort: null } }]);
  });
});
