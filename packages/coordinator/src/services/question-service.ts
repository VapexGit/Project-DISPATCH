import { randomUUID } from "node:crypto";
import type { Caller } from "../domain/caller.js";
import { InvalidRequestError, NotFoundError } from "../domain/errors.js";
import { type AgentEvent, toNewTaskEvent } from "../domain/event.js";
import type { Clock, TaskEventRepository } from "../domain/ports.js";
import { type AnsweredQuestion, type Answers, type Question, pairAnswers } from "../domain/question.js";

interface WaitingQuestion {
  readonly taskId: string;
  readonly questions: readonly Question[];
  readonly resolve: (answers: AnsweredQuestion[]) => void;
}

export class QuestionService {
  private readonly waiting = new Map<string, WaitingQuestion>();

  constructor(
    private readonly events: TaskEventRepository,
    private readonly now: Clock = () => new Date(),
  ) {}

  ask(caller: Caller, questions: readonly Question[], signal: AbortSignal): Promise<AnsweredQuestion[]> {
    const taskId = caller.taskId;
    if (!taskId) {
      throw new InvalidRequestError("ask_user only works in sessions Dispatch runs. Ask the user in your own chat instead.");
    }
    const id = randomUUID();
    this.record(taskId, { kind: "question", text: JSON.stringify(questions), ref: id });

    return new Promise((resolve, reject) => {
      const withdraw = (): void => {
        this.waiting.delete(id);
        this.record(taskId, { kind: "error", text: "The agent stopped waiting for an answer", ref: id });
        reject(new InvalidRequestError("The question was withdrawn before the user answered"));
      };
      signal.addEventListener("abort", withdraw, { once: true });
      this.waiting.set(id, {
        taskId,
        questions,
        resolve: (answers) => {
          signal.removeEventListener("abort", withdraw);
          resolve(answers);
        },
      });
    });
  }

  alert(caller: Caller, message: string): { readonly shown: true } {
    if (!caller.taskId) throw new InvalidRequestError("notify_user only works in sessions Dispatch runs. Tell the user in your own chat instead.");
    this.record(caller.taskId, { kind: "alert", text: message });
    return { shown: true };
  }

  isWaiting(taskId: string): boolean {
    return [...this.waiting.values()].some((question) => question.taskId === taskId);
  }

  waitingTaskIds(): string[] {
    return [...this.waiting.values()].map((question) => question.taskId);
  }

  answer(id: string, answers: Answers): AnsweredQuestion[] {
    const waiting = this.waiting.get(id);
    if (!waiting) throw new NotFoundError(`Question ${id} is not waiting for an answer`);
    const answered = pairAnswers(waiting.questions, answers);
    this.waiting.delete(id);
    this.record(waiting.taskId, { kind: "answer", text: JSON.stringify(answers), ref: id });
    waiting.resolve(answered);
    return answered;
  }

  private record(taskId: string, event: AgentEvent): void {
    this.events.append(toNewTaskEvent(taskId, this.now().toISOString(), event));
  }
}
