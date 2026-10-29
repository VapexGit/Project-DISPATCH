import { z } from "zod";

export const eventKindSchema = z.enum(["status", "message", "command", "tool", "file", "diff", "output", "agent", "image", "picture", "error"]);

export type EventKind = z.infer<typeof eventKindSchema>;

export interface AgentEvent {
  readonly kind: EventKind;
  readonly text: string;
  readonly title?: string;
  readonly ref?: string;
  readonly parent?: string;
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
const maxDiffText = 40000;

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
    text: clipEventText(event.text, event.kind === "diff" ? maxDiffText : maxEventText),
    ref: event.ref ?? null,
    parent: event.parent ?? null,
  };
}
