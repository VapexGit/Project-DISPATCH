import type { Lock } from "./lock.js";
import type { Task, TaskStatus } from "./task.js";

export interface TaskFilter {
  readonly status?: TaskStatus;
  readonly limit: number;
}

export interface TaskRepository {
  insert(task: Task): void;
  save(task: Task): void;
  find(id: string): Task | undefined;
  list(filter: TaskFilter): Task[];
  nextQueued(agent: string): Task | undefined;
  failRunning(error: string, finishedAt: string): number;
}

export interface LockRepository {
  find(resource: string): Lock | undefined;
  save(lock: Lock): void;
  delete(resource: string): void;
}

export interface AgentRunRequest {
  readonly prompt: string;
  readonly cwd: string;
  readonly coordinatorUrl: string;
  readonly signal: AbortSignal;
}

export interface AgentAdapter {
  readonly id: string;
  run(request: AgentRunRequest): Promise<string>;
}

export interface Logger {
  info(message: string, fields?: Record<string, unknown>): void;
  error(message: string, fields?: Record<string, unknown>): void;
}

export type Clock = () => Date;
