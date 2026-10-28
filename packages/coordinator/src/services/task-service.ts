import { randomUUID } from "node:crypto";
import type { AgentRegistry } from "../domain/agent-registry.js";
import type { Caller } from "../domain/caller.js";
import { planDelegation } from "../domain/delegation.js";
import { NotFoundError } from "../domain/errors.js";
import type { Clock, Logger, TaskFilter, TaskRepository } from "../domain/ports.js";
import { type Task, completeTask, delegatedPrompt, failTask, startTask } from "../domain/task.js";

export interface TaskServiceOptions {
  readonly projectDir: string;
  readonly coordinatorUrl: string;
  readonly maxDepth: number;
  readonly taskTimeoutMs: number;
}

export class TaskService {
  private readonly running = new Map<string, Promise<void>>();

  constructor(
    private readonly tasks: TaskRepository,
    private readonly agents: AgentRegistry,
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

  delegate(caller: Caller, target: string, prompt: string): Task {
    this.agents.get(target);
    const plan = planDelegation(caller, target, this.lineageOf(caller), this.options.maxDepth);
    const task: Task = {
      id: randomUUID(),
      agent: target,
      prompt,
      requestedBy: caller.agent,
      parentId: plan.parentId,
      depth: plan.depth,
      status: "queued",
      result: null,
      error: null,
      createdAt: this.now().toISOString(),
      startedAt: null,
      finishedAt: null,
    };
    this.tasks.insert(task);
    this.logger.info("task queued", { taskId: task.id, agent: target, requestedBy: caller.agent, depth: task.depth });
    this.dispatch(target);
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

  recoverInterrupted(): number {
    return this.tasks.failRunning("The coordinator restarted while this task was running", this.now().toISOString());
  }

  resumeQueued(): void {
    for (const agent of this.agents.ids()) this.dispatch(agent);
  }

  async drain(): Promise<void> {
    while (this.running.size > 0) await Promise.all(this.running.values());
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
    this.tasks.save(task);
    this.logger.info("task started", { taskId: task.id, agent: task.agent });

    try {
      const result = await this.agents.get(task.agent).run({
        prompt: delegatedPrompt(task),
        cwd: this.options.projectDir,
        coordinatorUrl: `${this.options.coordinatorUrl}/mcp/${task.agent}?task=${task.id}`,
        signal: AbortSignal.timeout(this.options.taskTimeoutMs),
      });
      this.tasks.save(completeTask(task, result, this.now()));
      this.logger.info("task succeeded", { taskId: task.id, agent: task.agent });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.tasks.save(failTask(task, message, this.now()));
      this.logger.error("task failed", { taskId: task.id, agent: task.agent, error: message });
    }
  }
}
