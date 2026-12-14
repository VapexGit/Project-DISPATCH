import type { Caller } from "../domain/caller.js";
import { InvalidRequestError } from "../domain/errors.js";
import { type Task, hasFinished } from "../domain/task.js";
import type { EventFeed } from "./event-feed.js";
import type { LockService } from "./lock-service.js";
import type { TaskService } from "./task-service.js";

export interface WaitTargets {
  readonly taskIds: readonly string[];
  readonly locks: readonly string[];
  readonly until: "any" | "all";
  readonly timeoutMs: number;
}

export interface LockState {
  readonly resource: string;
  readonly free: boolean;
  readonly holder: string | null;
  readonly expiresAt: string | null;
}

export interface WaitOutcome {
  readonly ended: "done" | "message" | "timeout";
  readonly tasks: Task[];
  readonly locks: LockState[];
}

type Snapshot = Omit<WaitOutcome, "ended">;

const ownWorkHint =
  "wait_for only sees Dispatch sessions from delegate_task, and locks. Subagents and background commands your own CLI started report back to you on their own: end your turn and Dispatch wakes you with their results. Don't poll their output files or run sleep.";

export class WaitService {
  private readonly waiting = new Map<string, Set<WaitTargets>>();

  constructor(
    private readonly tasks: TaskService,
    private readonly locks: LockService,
    private readonly feed: EventFeed,
    private readonly checkEveryMs = 1_000,
  ) {}

  isWaiting(taskId: string): boolean {
    return this.waiting.has(taskId);
  }

  waitingOnAgentTaskIds(): string[] {
    return [...this.waiting].flatMap(([id, waits]) =>
      [...waits].some(({ taskIds }) => taskIds.some((target) => !hasFinished(this.tasks.latestTurn(target)))) ? [id] : [],
    );
  }

  waitFor(caller: Caller, targets: WaitTargets, signal: AbortSignal): Promise<WaitOutcome> {
    if (targets.taskIds.length === 0 && targets.locks.length === 0) {
      throw new InvalidRequestError(`Pass at least one taskId or lock to wait for. ${ownWorkHint}`);
    }
    for (const id of targets.taskIds) {
      if (this.tasks.isOwnSession(caller, id)) throw new InvalidRequestError(`Task ${id} is your own session. ${ownWorkHint}`);
    }

    const projectDir = this.tasks.projectDirFor(caller);
    const snapshot = (): Snapshot => ({
      tasks: targets.taskIds.map((id) => this.tasks.latestTurn(id)),
      locks: targets.locks.map((resource) => {
        const lock = this.locks.heldByOther(caller, resource, projectDir);
        return lock ? { ...lock, free: false } : { resource, free: true, holder: null, expiresAt: null };
      }),
    });
    const isDone = ({ tasks, locks }: Snapshot): boolean => {
      const states = [...tasks.map(hasFinished), ...locks.map((lock) => lock.free)];
      return targets.until === "all" ? states.every(Boolean) : states.some(Boolean);
    };

    const first = snapshot();
    if (isDone(first)) return Promise.resolve({ ended: "done", ...first });

    return new Promise((resolve, reject) => {
      const tracked = { ...targets };
      const stop = (): void => {
        clearInterval(checks);
        clearTimeout(deadline);
        unsubscribe();
        signal.removeEventListener("abort", abandon);
        this.untrack(caller.taskId, tracked);
      };
      const end = (ended: WaitOutcome["ended"], state = snapshot()): void => {
        stop();
        resolve({ ended, ...state });
      };
      const abandon = (): void => {
        stop();
        reject(new InvalidRequestError("Stopped waiting"));
      };
      const checks = setInterval(() => {
        const state = snapshot();
        if (isDone(state)) end("done", state);
      }, this.checkEveryMs);
      const deadline = setTimeout(() => end("timeout"), targets.timeoutMs);
      const unsubscribe = this.feed.subscribe((event) => {
        if (caller.taskId && event.taskId === caller.taskId && event.kind === "prompt") end("message");
      });
      signal.addEventListener("abort", abandon, { once: true });
      this.track(caller.taskId, tracked);
    });
  }

  private track(taskId: string | null, targets: WaitTargets): void {
    if (!taskId) return;
    const waits = this.waiting.get(taskId) ?? new Set<WaitTargets>();
    waits.add(targets);
    this.waiting.set(taskId, waits);
  }

  private untrack(taskId: string | null, targets: WaitTargets): void {
    if (!taskId) return;
    const waits = this.waiting.get(taskId);
    waits?.delete(targets);
    if (waits?.size === 0) this.waiting.delete(taskId);
  }
}
