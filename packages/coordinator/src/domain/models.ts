import type { ModelOption } from "./capabilities.js";

export interface ModelRun {
  readonly model: string | null;
  readonly effort: string | null;
  readonly ranModel: string | null;
  readonly ranEffort: string | null;
}

export interface ResolvedModel {
  readonly model: string;
  readonly label: string;
  readonly effort: string | null;
}

export interface AgentModels {
  readonly options: readonly ModelOption[];
  readonly defaultModel: ResolvedModel | null;
  readonly defaultEfforts: Readonly<Record<string, string>>;
  readonly labels: Readonly<Record<string, string>>;
}

export function learnModels(
  options: readonly ModelOption[],
  newestFirst: readonly ModelRun[],
  labelOf: (id: string) => string,
  reportedDefault: string | null,
): AgentModels {
  const runs = newestFirst.filter((run) => run.ranModel !== null);
  const labelFor = (id: string): string => options.find((option) => option.id === id)?.label ?? labelOf(id);
  const ranAs = (model: string | null) => runs.find((run) => run.model === model)?.ranModel ?? null;
  const defaultEffortFor = (model: string | null) =>
    runs.find((run) => run.model === model && run.effort === null && run.ranEffort !== null)?.ranEffort ?? null;

  const resolvedDefault = reportedDefault ?? ranAs(null);
  const defaultEfforts = Object.fromEntries(
    options.flatMap((option) => {
      const effort = defaultEffortFor(option.id);
      return effort ? [[option.id, effort]] : [];
    }),
  );
  const labels = Object.fromEntries([
    ...runs.map((run) => [run.ranModel ?? "", labelFor(run.ranModel ?? "")]),
    ...(resolvedDefault ? [[resolvedDefault, labelFor(resolvedDefault)]] : []),
    ...options.map((option) => [option.id, option.label]),
  ]);

  return {
    options: options.map((option) => {
      const ran = ranAs(option.id);
      return ran && ran !== option.id ? { ...option, label: labelFor(ran) } : option;
    }),
    defaultModel: resolvedDefault ? { model: resolvedDefault, label: labelFor(resolvedDefault), effort: defaultEffortFor(null) } : null,
    defaultEfforts,
    labels,
  };
}
