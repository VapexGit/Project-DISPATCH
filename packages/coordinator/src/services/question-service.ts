import { randomUUID } from "node:crypto";
import type { Caller } from "../domain/caller.js";
import { InvalidRequestError, NotFoundError } from "../domain/errors.js";
import { type AgentEvent, toNewTaskEvent } from "../domain/event.js";
import type { Clock, TaskEventRepository } from "../domain/ports.js";
import { type AnsweredQuestion, type Answers, type Question, agentQuestionMessage, pairAnswers } from "../domain/question.js";

interface WaitingQuestion {
  readonly taskId: string;
  readonly target: { readonly agent: string; readonly taskId: string } | null;
  readonly questions: readonly Question[];
  readonly resolve: (answers: AnsweredQuestion[]) => void;
}

export interface AgentQuestion {
  readonly questionId: string;
  readonly askedOf: string;
  readonly questions: readonly Question[];
}

export class QuestionService {
  private readonly waiting = new Map<string, WaitingQuestion>();

  constructor(
    private readonly events: TaskEventRepository,
    private readonly now: Clock = () => new Date(),
  ) {}

  ask(caller: Caller, questions: readonly Question[], signal: AbortSignal): Promise<AnsweredQuestion[]> {
    if (!caller.taskId) {
      throw new InvalidRequestError("ask_user only works in sessions Dispatch runs. Ask the user in your own chat instead.");
    }
    return this.wait(randomUUID(), caller.taskId, null, questions, signal);
  }

  askAgent(
    caller: Caller,
    target: NonNullable<WaitingQuestion["target"]>,
    questions: readonly Question[],
    signal: AbortSignal,
    send: (message: string) => void,
  ): Promise<AnsweredQuestion[]> {
    if (!caller.taskId) throw new InvalidRequestError("ask_agent only works in sessions Dispatch runs. Use message_session instead.");
    const id = randomUUID();
    send(agentQuestionMessage(caller.agent, caller.taskId, id, questions));
    return this.wait(id, caller.taskId, target, questions, signal);
  }

  private wait(
    id: string,
    taskId: string,
    target: WaitingQuestion["target"],
    questions: readonly Question[],
    signal: AbortSignal,
  ): Promise<AnsweredQuestion[]> {
    if (signal.aborted) throw new InvalidRequestError("The question was withdrawn before it was answered");
    this.record(taskId, { kind: "question", text: JSON.stringify(questions), ref: id, ...(target ? { title: target.agent } : {}) });

    return new Promise((resolve, reject) => {
      const withdraw = (): void => {
        this.waiting.delete(id);
        this.record(taskId, { kind: "error", text: "The agent stopped waiting for an answer", ref: id });
        reject(new InvalidRequestError("The question was withdrawn before it was answered"));
      };
      signal.addEventListener("abort", withdraw, { once: true });
      this.waiting.set(id, {
        taskId,
        target,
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
    return [...this.waiting.values()].filter((question) => question.target === null).map((question) => question.taskId);
  }

  waitingOnAgentTaskIds(): string[] {
    return [...this.waiting.values()].flatMap(({ taskId, target }) => target ? [taskId] : []);
  }

  agentQuestionsFrom(taskId: string): AgentQuestion[] {
    return [...this.waiting.entries()].flatMap(([questionId, { taskId: asker, target, questions }]) =>
      asker === taskId && target ? [{ questionId, askedOf: target.agent, questions }] : [],
    );
  }

  answer(id: string, answers: Answers): AnsweredQuestion[] {
    return this.settle(this.waitingFor(id), id, answers, null);
  }

  answerAsAgent(caller: Caller, id: string, answers: Answers, isOwnSession: (taskId: string) => boolean): AnsweredQuestion[] {
    const waiting = this.waitingFor(id);
    if (!waiting.target) throw new InvalidRequestError("That question is for the user, so only the user can answer it");
    if (!isOwnSession(waiting.target.taskId)) throw new InvalidRequestError("That question is for another session");
    return this.settle(waiting, id, answers, caller.agent);
  }

  private waitingFor(id: string): WaitingQuestion {
    const waiting = this.waiting.get(id);
    if (!waiting) throw new NotFoundError(`Question ${id} is not waiting for an answer`);
    return waiting;
  }

  private settle(waiting: WaitingQuestion, id: string, answers: Answers, answeredBy: string | null): AnsweredQuestion[] {
    const answered = pairAnswers(waiting.questions, answers);
    this.waiting.delete(id);
    this.record(waiting.taskId, { kind: "answer", text: JSON.stringify(answers), ref: id, ...(answeredBy ? { title: answeredBy } : {}) });
    waiting.resolve(answered);
    return answered;
  }

  private record(taskId: string, event: AgentEvent): void {
    this.events.append(toNewTaskEvent(taskId, this.now().toISOString(), event));
  }
}
