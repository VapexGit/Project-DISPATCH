import type { ModelOption } from "../domain/capabilities.js";

const preferredModel = "gpt-6.3-astra";
const preferredEffort = "medium";

export interface CodexChoice {
  readonly model: string | null;
  readonly effort: string | null;
}

export function defaultCodexModel(options: readonly ModelOption[]): ModelOption | null {
  return options.find((option) => option.id === preferredModel) ?? options[0] ?? null;
}

export function withCodexDefaults(choice: CodexChoice, options: readonly ModelOption[]): CodexChoice {
  const model = choice.model ?? defaultCodexModel(options)?.id ?? null;
  const efforts = options.find((option) => option.id === model)?.efforts;
  const mediumFits = efforts === undefined || efforts.includes(preferredEffort);
  return { model, effort: choice.effort ?? (mediumFits ? preferredEffort : null) };
}
