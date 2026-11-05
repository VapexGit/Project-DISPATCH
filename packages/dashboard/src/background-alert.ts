import type { Task, TaskEvent } from "./api";
import { firstLine } from "./format";

export interface BackgroundAlert {
  readonly title: string;
  readonly body: string;
}

const failedPrefix = "Failed: ";

function delegatedAlert(event: TaskEvent, task: Task): BackgroundAlert | null {
  const work = `${task.requestedBy}'s task`;
  if (event.text === "Succeeded") return { title: `${task.agent} finished ${work}`, body: firstLine(task.prompt) };
  if (event.text.startsWith(failedPrefix)) return { title: `${task.agent} failed ${work}`, body: firstLine(event.text.slice(failedPrefix.length)) };
  return null;
}

export function backgroundAlert(event: TaskEvent, task: Task | undefined): BackgroundAlert | null {
  if (!task) return null;
  if (event.kind === "alert") return { title: task.agent, body: firstLine(event.text) };
  if (event.kind !== "status") return null;
  if (task.parentId !== null) return delegatedAlert(event, task);
  if (event.text === "Succeeded") return { title: `${task.agent} finished`, body: "Open the session to see the result" };
  if (event.text.startsWith(failedPrefix)) return { title: `${task.agent} failed`, body: firstLine(event.text.slice(failedPrefix.length)) };
  return null;
}
