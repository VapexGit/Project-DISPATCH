import type { Task, TaskEvent } from "./api";
import { firstLine } from "./format";

export interface BackgroundAlert {
  readonly title: string;
  readonly body: string;
}

const failedPrefix = "Failed: ";

export function backgroundAlert(event: TaskEvent, task: Task | undefined): BackgroundAlert | null {
  if (!task) return null;
  if (event.kind === "alert") return { title: task.agent, body: firstLine(event.text) };
  if (event.kind !== "status" || task.parentId !== null) return null;
  if (event.text === "Succeeded") return { title: `${task.agent} finished`, body: "Open the session to see the result" };
  if (event.text.startsWith(failedPrefix)) return { title: `${task.agent} failed`, body: firstLine(event.text.slice(failedPrefix.length)) };
  return null;
}
