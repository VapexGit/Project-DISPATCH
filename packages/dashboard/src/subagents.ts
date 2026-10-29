import type { Task, TaskEvent } from "./api";

export interface Subagent {
  readonly event: TaskEvent;
  readonly status: Task["status"];
}

export function subagentStatus(events: readonly TaskEvent[], ref: string | null, turnStatus: Task["status"]): Task["status"] {
  const finish = events.find((event) => event.ref === ref && (event.kind === "output" || event.kind === "error"));
  if (finish) return finish.kind === "error" ? "failed" : "succeeded";
  return turnStatus === "running" ? "running" : "failed";
}

export function subagentsOf(events: readonly TaskEvent[], turnStatus: Task["status"]): Subagent[] {
  return events
    .filter((event) => event.kind === "agent")
    .map((event) => ({ event, status: subagentStatus(events, event.ref, turnStatus) }));
}

export function subagentEvents(events: readonly TaskEvent[], ref: string): TaskEvent[] {
  return events.filter((event) => event.parent === ref);
}

export function subagentResult(events: readonly TaskEvent[], ref: string): TaskEvent | undefined {
  return events.find((event) => event.ref === ref && event.parent === null && (event.kind === "output" || event.kind === "error"));
}
