import { z } from "zod";
import { eventKindSchema, taskEventSchema } from "./contracts.js";

export { eventKindSchema, taskEventSchema };

export type EventKind = z.infer<typeof eventKindSchema>;

export interface AgentEvent {
  readonly kind: EventKind;
  readonly text: string;
  readonly title?: string;
  readonly ref?: string;
  readonly parent?: string;
  readonly long?: boolean;
}

export type TaskEvent = z.infer<typeof taskEventSchema>;

export type NewTaskEvent = Omit<TaskEvent, "id">;

const maxEventText = 4000;
const maxLongText = 40000;
const longKinds: ReadonlySet<EventKind> = new Set(["diff", "message", "question", "prompt"]);

export function clipEventText(text: string, max = maxEventText): string {
  const trimmed = text.trim();
  return trimmed.length > max ? `${trimmed.slice(0, max)}…` : trimmed;
}

export function toNewTaskEvent(taskId: string, at: string, event: AgentEvent): NewTaskEvent {
  return {
    taskId,
    at,
    kind: event.kind,
    title: event.title ?? null,
    text: clipEventText(event.text, event.long || longKinds.has(event.kind) ? maxLongText : maxEventText),
    ref: event.ref ?? null,
    parent: event.parent ?? null,
  };
}
