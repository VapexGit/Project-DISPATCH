import { useState } from "react";
import type { ModelChoice, Task } from "./api";
import type { ModelSettings } from "./components/ModelPicker";

export interface SessionPick {
  readonly turnId: string;
  readonly choice: ModelChoice;
}

type LatestTurn = Pick<Task, "id" | "model" | "effort">;

export function sessionModels(
  models: ModelSettings,
  agent: string,
  latest: LatestTurn,
  pick: SessionPick | null,
  onPick: (pick: SessionPick) => void,
): ModelSettings {
  const choice = pick?.turnId === latest.id ? pick.choice : { model: latest.model, effort: latest.effort };
  return {
    options: models.options,
    choices: { ...models.choices, [agent]: choice },
    onChange: (_agent, next) => onPick({ turnId: latest.id, choice: next }),
  };
}

export function useSessionModels(models: ModelSettings, agent: string, latest: LatestTurn): ModelSettings {
  const [pick, setPick] = useState<SessionPick | null>(null);
  return sessionModels(models, agent, latest, pick, setPick);
}
