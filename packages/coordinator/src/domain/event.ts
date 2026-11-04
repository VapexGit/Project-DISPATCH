import { z } from "zod";

export const eventKindSchema = z.enum(["status", "message", "command", "tool", "file", "diff", "output", "agent", "image", "picture", "question", "answer", "prompt", "notice", "thinking", "alert", "error", "handle"]);

export type EventKind = z.infer<typeof eventKindSchema>;

export interface AgentEvent {
  readonly kind: EventKind;
  readonly text: string;
  readonly title?: string;
  readonly ref?: string;
  readonly parent?: string;
  readonly long?: boolean;
}

export const taskEventSchema = z.object({
  id: z.number().int(),
  taskId: z.string(),
  at: z.string(),
  kind: eventKindSchema,
  title: z.string().nullable(),
  text: z.string(),
  ref: z.string().nullable(),
  parent: z.string().nullable(),
});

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
