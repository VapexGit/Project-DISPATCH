import { randomUUID } from "node:crypto";
import type { AgentRegistry } from "../domain/agent-registry.js";
import type { Caller } from "../domain/caller.js";
import { planDelegation } from "../domain/delegation.js";
import { InvalidRequestError, NotFoundError } from "../domain/errors.js";
import { type AgentEvent, type TaskEvent, toNewTaskEvent } from "../domain/event.js";
import type {
  BriefingSource,
  Clock,
  Logger,
  ProjectContext,
  TaskEventRepository,
  TaskFilter,
  TaskRepository,
} from "../domain/ports.js";
import { type Task, completeTask, delegatedPrompt, failTask, startTask } from "../domain/task.js";

export interface TaskServiceOptions {
  readonly coordinatorUrl: string;
  readonly maxDepth: number;
  readonly taskTimeoutMs: number;
}

const cancelledMessage = "Cancelled by the user";

export class TaskService {
  private readonly running = new Map<string, Promise<void>>();
  private readonly controllers = new Map<string, AbortController>();

  constructor(
    private readonly tasks: TaskRepository,
    private readonly events: TaskEventRepository,
    private readonly agents: AgentRegistry,
    private readonly project: ProjectContext,
    private readonly briefing: BriefingSource,
    private readonly options: TaskServiceOptions,
    private readonly logger: Logger,
    private readonly now: Clock = () => new Date(),
  ) {}

  callerFor(agent: string, taskId: string | null): Caller {
    this.agents.get(agent);
    if (taskId && this.get(taskId).agent !== agent) {
      throw new NotFoundError(`Task ${taskId} does not belong to ${agent}`);
    }
    return { agent, taskId };
  }

  projectDirFor(caller: Caller): string | null {
    return (caller.taskId ? this.get(caller.taskId).projectDir : null) ?? this.project.currentPath();
  }

  delegate(caller: Caller, target: string, prompt: string): Task {
    this.agents.get(target);
    const lineage = this.lineageOf(caller);
    const plan = planDelegation(caller, target, lineage, this.options.maxDepth);
    const projectDir = lineage[0]?.projectDir ?? this.project.currentPath();
    if (!projectDir) throw new InvalidRequestError("Open a project in Dispatch before delegating tasks");

    const task: Task = {
      id: randomUUID(),
      agent: target,
      prompt,
      requestedBy: caller.agent,
      parentId: plan.parentId,
      projectDir,
      depth: plan.depth,
      status: "queued",
      result: null,
      error: null,
      createdAt: this.now().toISOString(),
      startedAt: null,
      finishedAt: null,
    };
    this.tasks.insert(task);
    this.record(task.id, { kind: "status", text: `Queued by ${caller.agent}` });
    this.logger.info("task queued", { taskId: task.id, agent: target, requestedBy: caller.agent, depth: task.depth });
    this.dispatch(target);
    return task;
  }

  cancel(id: string): Task {
    const task = this.get(id);
    if (task.status === "queued") {
      const cancelled = failTask(task, cancelledMessage, this.now());
      this.tasks.save(cancelled);
      this.record(id, { kind: "status", text: cancelledMessage });
      return cancelled;
    }
    const controller = this.controllers.get(id);
    if (task.status !== "running" || !controller) {
      throw new InvalidRequestError(`Task ${id} has already finished`);
    }
    controller.abort(new Error(cancelledMessage));
    return task;
  }

  get(id: string): Task {
    const task = this.tasks.find(id);
    if (!task) throw new NotFoundError(`Task ${id} not found`);
    return task;
  }

  list(filter: TaskFilter): Task[] {
    return this.tasks.list(filter);
  }

  eventsFor(taskId: string): TaskEvent[] {
    this.get(taskId);
    return this.events.forTask(taskId);
  }

  eventsAfter(afterId: number | null, limit: number): TaskEvent[] {
    return afterId === null ? this.events.latest(limit) : this.events.after(afterId, limit);
  }

  recoverInterrupted(): number {
    return this.tasks.failRunning("The coordinator restarted while this task was running", this.now().toISOString());
  }

  resumeQueued(): void {
    for (const agent of this.agents.ids()) this.dispatch(agent);
  }

  async drain(): Promise<void> {
    while (this.running.size > 0) await Promise.all(this.running.values());
  }

  private record(taskId: string, event: AgentEvent): void {
    this.events.append(toNewTaskEvent(taskId, this.now().toISOString(), event));
  }

  private lineageOf(caller: Caller): Task[] {
    const lineage: Task[] = [];
    for (let id = caller.taskId; id; id = lineage.at(-1)?.parentId ?? null) {
      lineage.push(this.get(id));
    }
    return lineage;
  }

  private dispatch(agent: string): void {
    if (this.running.has(agent)) return;
    const next = this.tasks.nextQueued(agent);
    if (!next) return;
    const run = this.execute(next).finally(() => {
      this.running.delete(agent);
      this.dispatch(agent);
    });
    this.running.set(agent, run);
  }

  private async execute(queued: Task): Promise<void> {
    const task = startTask(queued, this.now());
    const controller = new AbortController();
    this.controllers.set(task.id, controller);
    this.tasks.save(task);
    this.record(task.id, { kind: "status", text: `Started ${task.agent}` });
    this.logger.info("task started", { taskId: task.id, agent: task.agent });

    try {
      if (!task.projectDir) throw new InvalidRequestError("This task has no project folder");
      const result = await this.agents.get(task.agent).run({
        prompt: delegatedPrompt(task, this.briefing.forProject(task.projectDir)),
        cwd: task.projectDir,
        coordinatorUrl: `${this.options.coordinatorUrl}/mcp/${task.agent}?task=${task.id}`,
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(this.options.taskTimeoutMs)]),
        onEvent: (event) => this.record(task.id, event),
      });
      this.tasks.save(completeTask(task, result, this.now()));
      this.record(task.id, { kind: "status", text: "Succeeded" });
      this.logger.info("task succeeded", { taskId: task.id, agent: task.agent });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.tasks.save(failTask(task, message, this.now()));
      this.record(task.id, { kind: "status", text: `Failed: ${message}` });
      this.logger.error("task failed", { taskId: task.id, agent: task.agent, error: message });
    } finally {
      this.controllers.delete(task.id);
    }
  }
}
