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

export function runningSubagents(events: readonly TaskEvent[], turnStatus: Task["status"]): Subagent[] {
  return subagentsOf(events, turnStatus).filter(({ status }) => status === "running");
}

export function subagentRecords(events: readonly TaskEvent[], known: Iterable<TaskEvent>): TaskEvent[] {
  const launches = new Set([...known, ...events].filter((event) => event.kind === "agent").map((event) => event.ref));
  return events.filter(
    (event) =>
      event.kind === "agent" || ((event.kind === "output" || event.kind === "error" || event.kind === "handle") && launches.has(event.ref)),
  );
}

export function subagentHandle(events: readonly TaskEvent[], ref: string): string | null {
  return events.find((event) => event.kind === "handle" && event.ref === ref)?.text ?? null;
}

export interface SubagentRun {
  readonly taskId: string;
  readonly ref: string;
}

export function earlierRuns(log: readonly TaskEvent[], taskId: string, ref: string): SubagentRun[] {
  const handle = log.find((event) => event.kind === "handle" && event.taskId === taskId && event.ref === ref);
  if (!handle) return [];
  return log
    .filter((event) => event.kind === "handle" && event.text === handle.text && event.id < handle.id)
    .sort((a, b) => a.id - b.id)
    .flatMap((event) => (event.ref ? [{ taskId: event.taskId, ref: event.ref }] : []));
}

export function continueSubagentPrompt(agentId: string, description: string, message: string): string {
  return [
    `Pass this message from me to your subagent "${description}" with SendMessage (to: "${agentId}"), word for word, so it continues with everything it already knows. Then wait for its reply and tell me what it said.`,
    "",
    message,
  ].join("\n");
}

export function subagentEvents(events: readonly TaskEvent[], ref: string): TaskEvent[] {
  return events.filter((event) => event.parent === ref);
}

export function subagentResult(events: readonly TaskEvent[], ref: string): TaskEvent | undefined {
  return events.find((event) => event.ref === ref && event.parent === null && (event.kind === "output" || event.kind === "error"));
}
