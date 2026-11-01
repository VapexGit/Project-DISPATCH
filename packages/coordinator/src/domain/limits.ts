export interface LimitWindow {
  readonly usedPercent: number;
  readonly resetsAt: string;
}

export interface AgentLimits {
  readonly session: LimitWindow | null;
  readonly weekly: LimitWindow | null;
}

export function limitWindow(usedPercent: number, resetsAtSeconds: number): LimitWindow {
  return { usedPercent, resetsAt: new Date(resetsAtSeconds * 1000).toISOString() };
}

function limitLine(label: string, window: LimitWindow | null): string[] {
  if (!window) return [];
  const resets = new Date(window.resetsAt).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
  return [`${label}: ${Math.round(window.usedPercent)}% used · resets ${resets}`];
}

export function describeLimits(agent: string, limits: AgentLimits | undefined): string {
  if (!limits) return `${agent} hasn't reported its limits since Dispatch started. Run a turn, then try again.`;
  return [...limitLine("Current session", limits.session), ...limitLine("Current week", limits.weekly)].join("\n");
}
