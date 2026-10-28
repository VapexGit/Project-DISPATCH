import type { ModelChoice, ModelOption } from "../api";
import styles from "./PromptBar.module.css";

export interface ModelSettings {
  readonly options: Readonly<Record<string, readonly ModelOption[]>>;
  readonly choices: Readonly<Record<string, ModelChoice>>;
  readonly onChange: (agent: string, choice: ModelChoice) => void;
}

interface ModelPickerProps {
  readonly options: readonly ModelOption[];
  readonly choice: ModelChoice;
  readonly onChange: (choice: ModelChoice) => void;
}

function effortsFor(options: readonly ModelOption[], model: string | null): readonly string[] {
  if (model === null) return [...new Set(options.flatMap((option) => option.efforts))];
  return options.find((option) => option.id === model)?.efforts ?? [];
}

export function ModelPicker({ options, choice, onChange }: ModelPickerProps) {
  const efforts = effortsFor(options, choice.model);
  const listed = options.some((option) => option.id === choice.model);

  const pickModel = (value: string): void => {
    const model = value || null;
    const effort = choice.effort !== null && effortsFor(options, model).includes(choice.effort) ? choice.effort : null;
    onChange({ model, effort });
  };

  return (
    <div className={styles.picker}>
      <select className={styles.select} aria-label="Model" value={choice.model ?? ""} onChange={(event) => pickModel(event.target.value)}>
        <option value="">Default model</option>
        {options.map((option) => (
          <option key={option.id} value={option.id}>
            {option.id}
          </option>
        ))}
        {choice.model !== null && !listed && <option value={choice.model}>{choice.model}</option>}
      </select>
      {efforts.length > 0 && (
        <select
          className={styles.select}
          aria-label="Effort"
          value={choice.effort ?? ""}
          onChange={(event) => onChange({ ...choice, effort: event.target.value || null })}
        >
          <option value="">Default effort</option>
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
