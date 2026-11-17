import { z } from "zod";
import type { TaskEvent } from "./api";

const questionSchema = z.object({
  question: z.string(),
  header: z.string().optional(),
  options: z.array(z.object({ label: z.string(), description: z.string().optional() })),
  multiSelect: z.boolean(),
});

export type Question = z.infer<typeof questionSchema>;

export type Answers = string[][];

function parseText<T>(schema: z.ZodType<T>, text: string, fallback: T): T {
  try {
    return schema.safeParse(JSON.parse(text)).data ?? fallback;
  } catch {
    return fallback;
  }
}

export function questionsOf(event: TaskEvent): Question[] {
  return parseText(z.array(questionSchema), event.text, []);
}

export function answersOf(event: TaskEvent): Answers {
  return parseText(z.array(z.array(z.string())), event.text, []);
}

export function waitingQuestions(events: readonly TaskEvent[], runningTasks: ReadonlySet<string>): TaskEvent[] {
  const closed = new Set(events.filter((event) => event.kind === "answer" || event.kind === "error").map((event) => event.ref));
  return events.filter(
    (event) => event.kind === "question" && event.title === null && runningTasks.has(event.taskId) && !closed.has(event.ref),
  );
}

export function questionSummary(event: TaskEvent): string {
  if (event.kind === "question") return questionsOf(event).map((item) => item.question).join(" · ");
  if (event.kind === "answer") return answersOf(event).map((answer) => answer.join(", ")).join(" · ");
  return event.text;
}
