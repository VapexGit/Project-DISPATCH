import type { AgentModels, ModelChoice, ModelOption } from "../api";
import styles from "./PromptBar.module.css";

export interface ModelSettings {
  readonly options: Readonly<Record<string, AgentModels>>;
  readonly choices: Readonly<Record<string, ModelChoice>>;
  readonly onChange: (agent: string, choice: ModelChoice) => void;
}

interface ModelPickerProps {
  readonly models: AgentModels | undefined;
  readonly choice: ModelChoice;
  readonly onChange: (choice: ModelChoice) => void;
}

function effortsFor(options: readonly ModelOption[], model: string | null): readonly string[] {
  if (model === null) return [...new Set(options.flatMap((option) => option.efforts))];
  return options.find((option) => option.id === model)?.efforts ?? [];
}

export function defaultEffortOf(models: AgentModels | undefined, model: string | null): string | null {
  if (!models) return null;
  return model === null ? (models.defaultModel?.effort ?? null) : (models.defaultEfforts[model] ?? null);
}

export function ModelPicker({ models, choice, onChange }: ModelPickerProps) {
  const options = models?.options ?? [];
  const efforts = effortsFor(options, choice.model);
  const listed = options.some((option) => option.id === choice.model);
  const defaultModel = models?.defaultModel;
  const defaultEffort = defaultEffortOf(models, choice.model);

  const pickModel = (value: string): void => {
    const model = value || null;
    const effort = choice.effort !== null && effortsFor(options, model).includes(choice.effort) ? choice.effort : null;
    onChange({ model, effort });
  };

  return (
    <div className={styles.picker}>
      <select className={styles.select} aria-label="Model" value={choice.model ?? ""} onChange={(event) => pickModel(event.target.value)}>
        <option value="">{defaultModel ? `Default (${defaultModel.label})` : "Default model"}</option>
        {options.map((option) => (
          <option key={option.id} value={option.id}>
            {option.label}
          </option>
        ))}
        {choice.model !== null && !listed && <option value={choice.model}>{models?.labels[choice.model] ?? choice.model}</option>}
      </select>
      {efforts.length > 0 && (
        <select
          className={styles.select}
          aria-label="Effort"
          value={choice.effort ?? ""}
          onChange={(event) => onChange({ ...choice, effort: event.target.value || null })}
        >
          <option value="">{defaultEffort ? `Default (${defaultEffort})` : "Default effort"}</option>
          {efforts.map((effort) => (
            <option key={effort} value={effort}>
              {effort} effort
            </option>
          ))}
        </select>
      )}
    </div>
  );
}
