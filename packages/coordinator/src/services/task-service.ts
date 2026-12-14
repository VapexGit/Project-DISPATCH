import { randomUUID } from "node:crypto";
import type { AgentRegistry } from "../domain/agent-registry.js";
import { type Caller, holderOf, taskIdOf } from "../domain/caller.js";
import { planDelegation } from "../domain/delegation.js";
import { AgentRunError, ConflictError, InvalidRequestError, NotFoundError } from "../domain/errors.js";
import { type AgentEvent, type TaskEvent, toNewTaskEvent } from "../domain/event.js";
import type {
  Approvals,
  BriefingSource,
  Clock,
  LimitSink,
  LiveSink,
  Logger,
  NoticeDelivery,
  ProjectContext,
  SessionTitler,
  TaskEventRepository,
  TaskFilter,
  TaskRepository,
} from "../domain/ports.js";
import {
  type ModelChoice,
  type ModelChoiceChange,
  type Task,
  completeTask,
  defaultModelChoice,
  delegatedPrompt,
  failTask,
  isCompactPrompt,
  sessionMessage,
  sessionTitle,
  startTask,
  withNotices,
} from "../domain/task.js";
import { StallTimer } from "./stall-timer.js";
import { TaskInbox } from "./task-inbox.js";

export interface TaskServiceOptions {
  readonly coordinatorUrl: string;
  readonly maxDepth: number;
  readonly taskIdleMs: number;
  readonly isWaitingForUser: (taskId: string) => boolean;
  readonly releaseLocks: (holder: string) => void;
  readonly live: LiveSink;
  readonly limits: LimitSink;
  readonly titler: SessionTitler;
  readonly approvals: Approvals;
}

const cancelledMessage = "Cancelled by the user";
const titleTimeoutMs = 60_000;

function idleMessage(idleMs: number): string {
  return `Stopped after ${idleMs / 60_000} min with no activity`;
}

export class TaskService {
  private readonly titles = new Set<AbortController>();
  private readonly tokens = new Map<string, string>();
  private readonly running = new Map<string, Promise<void>>();
  private readonly controllers = new Map<string, AbortController>();
  private readonly inboxes = new Map<string, TaskInbox>();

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

  authenticates(taskId: string, authorization: string | undefined): boolean {
    const token = this.tokens.get(taskId);
    return !!token && authorization === `Bearer ${token}` && this.controllers.get(taskId)?.signal.aborted === false;
  }

  signalFor(caller: Caller): AbortSignal {
    const signal = caller.taskId && this.controllers.get(caller.taskId)?.signal;
    if (!signal || signal.aborted) throw new InvalidRequestError("A running Dispatch task is required");
    return signal;
  }

  callerFor(agent: string, taskId: string | null): Caller {
    this.agents.get(agent);
    const task = taskId ? this.get(taskId) : null;
    if (task && task.agent !== agent) throw new NotFoundError(`Task ${task.id} does not belong to ${agent}`);
    if (task && task.status !== "running") throw new InvalidRequestError(`Task ${task.id} is no longer running`);
    return { agent, taskId };
  }

  projectDirFor(caller: Caller): string | null {
    return (caller.taskId ? this.get(caller.taskId).projectDir : null) ?? this.project.currentPath();
  }

  delegate(
    caller: Caller,
    target: string,
    prompt: string,
    choice: ModelChoice = defaultModelChoice,
    images: readonly string[] = [],
    chosenProject: string | null = this.project.currentPath(),
  ): Task {
    this.agents.get(target);
    const lineage = this.lineageOf(caller);
    const plan = planDelegation(caller, target, lineage, this.options.maxDepth);
    const projectDir = lineage[0]?.projectDir ?? chosenProject;
    if (!projectDir) throw new InvalidRequestError("Open a project in Dispatch before delegating tasks");

    return this.enqueue({
      id: randomUUID(),
      agent: target,
      prompt,
      title: null,
      requestedBy: caller.agent,
      parentId: plan.parentId,
      continuesId: null,
      sessionId: null,
      projectDir,
      model: choice.model,
      effort: choice.effort,
      ranModel: null,
      ranEffort: null,
      usage: null,
      images: [...images],
      depth: plan.depth,
      status: "queued",
      result: null,
      error: null,
      createdAt: this.now().toISOString(),
      startedAt: null,
      finishedAt: null,
    });
  }

  followUpBy(caller: Caller, previousId: string, prompt: string, choice: ModelChoiceChange = {}): Task {
    this.assertStartedBy(caller, this.get(previousId));
    return this.followUp(previousId, prompt, choice, [], caller.agent);
  }

  cancelBy(caller: Caller, id: string): Task {
    this.assertStartedBy(caller, this.get(id));
    return this.cancel(id);
  }

  private assertStartedBy(caller: Caller, task: Task): void {
    let first = task;
    while (first.continuesId) first = this.get(first.continuesId);
    if (first.requestedBy !== caller.agent) {
      throw new InvalidRequestError(`Task ${task.id} was started by ${first.requestedBy}, so ${caller.agent} can't change it`);
    }
  }

  followUp(
    previousId: string,
    prompt: string,
    choice: ModelChoiceChange = {},
    images: readonly string[] = [],
    requestedBy = "user",
    delivery: "auto" | "steer" | "queue" = "auto",
  ): Task {
    const previous = this.get(previousId);
    const next = this.tasks.continuationOf(previousId);
    if (next && delivery !== "steer") throw new InvalidRequestError("Reply to the latest turn of this conversation (" + next.id + ")");
    if (!next && delivery !== "queue" && !isCompactPrompt(prompt) && this.sendToRunningTurn(previous, prompt, choice, images)) return previous;
    if (delivery === "steer") throw new ConflictError("This turn can no longer receive steering. Choose Queue reply or send a reply after it finishes.");


    return this.enqueue({
      ...previous,
      model: choice.model === undefined ? previous.model : choice.model,
      effort: choice.effort === undefined ? previous.effort : choice.effort,
      ranModel: null,
      ranEffort: null,
      usage: null,
      images: [...images],
      id: randomUUID(),
      prompt,
      title: null,
      requestedBy,
      continuesId: previous.id,
      sessionId: null,
      status: "queued",
      result: null,
      error: null,
      createdAt: this.now().toISOString(),
      startedAt: null,
      finishedAt: null,
    });
  }

  private sendToRunningTurn(task: Task, prompt: string, choice: ModelChoiceChange, images: readonly string[]): boolean {
    const sameModel = (choice.model ?? task.model) === task.model && (choice.effort ?? task.effort) === task.effort;
    if (task.status !== "running" || !sameModel) return false;
    if (!this.inboxes.get(task.id)?.deliver(prompt, images)) return false;
    this.record(task.id, { kind: "prompt", text: prompt });
    this.recordImages(task.id, images);
    return true;
  }

  sameSession(caller: Caller, holder: string): boolean {
    const holderTaskId = taskIdOf(holder);
    return holderTaskId !== null && this.isOwnSession(caller, holderTaskId);
  }

  isOwnSession(caller: Caller, taskId: string): boolean {
    return caller.taskId !== null && this.latestStartedTurn(caller.taskId).id === this.latestStartedTurn(taskId).id;
  }

  latestTurn(id: string): Task {
    let turn = this.get(id);
    for (let next = this.tasks.continuationOf(turn.id); next; next = this.tasks.continuationOf(turn.id)) turn = next;
    return turn;
  }

  notify(holder: string, text: string): NoticeDelivery {
    const holderTaskId = taskIdOf(holder);
    return holderTaskId ? this.deliverNotice(holderTaskId, text) : "unreachable";
  }

  message(caller: Caller, taskId: string, text: string): NoticeDelivery {
    return this.deliver(caller, taskId, sessionMessage(caller, text));
  }

  deliver(caller: Caller, taskId: string, text: string): NoticeDelivery {
    const target = this.latestStartedTurn(taskId);
    if (target.status === "queued") throw new InvalidRequestError(`Task ${taskId} hasn't started yet. Message it once it is running.`);
    if (caller.taskId && this.latestStartedTurn(caller.taskId).id === target.id) {
      throw new InvalidRequestError("That is your own session");
    }
    if (!this.canWake(target)) return this.deliverNotice(target.id, text);
    return this.followUp(target.id, text, {}, [], caller.agent).id === target.id ? "delivered" : "new-turn";
  }

  private canWake(turn: Task): boolean {
    return turn.error !== cancelledMessage && !this.tasks.continuationOf(turn.id);
  }

  delegatorOf(caller: Caller): string {
    const parentId = caller.taskId ? this.get(caller.taskId).parentId : null;
    if (!parentId) throw new InvalidRequestError("No agent delegated this session. Pass the taskId of the session to ask, or use ask_user.");
    return parentId;
  }

  private deliverNotice(taskId: string, text: string): NoticeDelivery {
    const turn = this.latestStartedTurn(taskId);
    if (this.inboxes.get(turn.id)?.deliver(text, [])) {
      this.record(turn.id, { kind: "prompt", text });
      return "delivered";
    }
    this.record(turn.id, { kind: "notice", text });
    return "next-turn";
  }

  private latestStartedTurn(id: string): Task {
    let turn = this.get(id);
    for (let next = this.tasks.continuationOf(turn.id); next && next.status !== "queued"; next = this.tasks.continuationOf(turn.id)) {
      turn = next;
    }
    return turn;
  }

  private pendingNotices(task: Task): string[] {
    if (!task.continuesId) return [];
    const previous = this.get(task.continuesId);
    const carried = isCompactPrompt(previous.prompt) || !previous.sessionId ? this.pendingNotices(previous) : [];
    const own = this.events.forTask(previous.id).filter((event) => event.kind === "notice");
    return [...carried, ...own.map((event) => event.text)];
  }

  private resumePrompt(task: Task): string {
    return isCompactPrompt(task.prompt) ? task.prompt : withNotices(task.prompt, this.pendingNotices(task));
  }

  private enqueue(task: Task): Task {
    if (!task.projectDir || !this.project.isTrusted(task.projectDir)) throw new InvalidRequestError("Trust this project in Dispatch before starting tasks");
    this.tasks.insert(task);
    this.record(task.id, { kind: "status", text: task.continuesId ? "Follow-up queued" : `Queued by ${task.requestedBy}` });
    this.recordImages(task.id, task.images);
    this.logger.info("task queued", { taskId: task.id, agent: task.agent, requestedBy: task.requestedBy, depth: task.depth });
    if (!task.continuesId) this.nameSession(task);
    this.dispatch();
    return task;
  }

  private nameSession(task: Task): void {
    if (!task.prompt.trim()) return;
    const controller = new AbortController();
    this.titles.add(controller);
    this.options.titler
      .title(task.prompt, AbortSignal.any([controller.signal, AbortSignal.timeout(titleTimeoutMs)]))
      .then((reply) => {
        const title = sessionTitle(reply);
        if (title) this.tasks.rename(task.id, title);
      })
      .catch((error: unknown) => {
        this.logger.error("session title failed", { taskId: task.id, error: error instanceof Error ? error.message : String(error) });
      })
      .finally(() => this.titles.delete(controller));
  }

  stopAll(): { stopped: number; queuedCancelled: number } {
    for (const title of this.titles) title.abort();
    const queued = this.tasks.list({ status: "queued", limit: -1 });
    for (const task of queued) this.cancel(task.id);
    let stopped = queued.length;
    for (const [id, controller] of this.controllers) {
      if (controller.signal.aborted) continue;
      this.cancel(id);
      stopped++;
    }
    return { stopped, queuedCancelled: queued.length };
  }

  withdraw(id: string): Task {
    const task = this.get(id);
    if (task.status !== "queued") throw new ConflictError("This reply is no longer queued.");
    return this.cancelQueued(task);
  }

  private cancelQueued(task: Task): Task {
    const cancelled = failTask(task, cancelledMessage, this.now());
    this.tasks.save(cancelled);
    this.record(task.id, { kind: "status", text: cancelledMessage });
    return cancelled;
  }

  cancel(id: string): Task {
    const task = this.get(id);
    if (task.status === "queued") return this.cancelQueued(task);
    const controller = this.controllers.get(id);
    if (task.status !== "running" || !controller) {
      throw new InvalidRequestError(`Task ${id} has already finished`);
    }
    controller.abort(new Error(cancelledMessage));
    return task;
  }

  stopSubagent(taskId: string, ref: string): void {
    const handle = this.eventsFor(taskId).find((event) => event.kind === "handle" && event.ref === ref);
    if (!handle) throw new NotFoundError(`Task ${taskId} has no subagent ${ref}`);
    if (!this.inboxes.get(taskId)?.stopSubagent(handle.text)) {
      throw new InvalidRequestError("This subagent's session is no longer running");
    }
  }

  get(id: string): Task {
    const task = this.tasks.find(id);
    if (!task) throw new NotFoundError(`Task ${id} not found`);
    return task;
  }

  list(filter: TaskFilter): Task[] {
    return this.tasks.list(filter);
  }

  listWithEarlierTurns(filter: TaskFilter, additional: readonly Task[] = []): Task[] {
    const known = new Map([...this.tasks.list(filter), ...additional].map((task) => [task.id, task]));
    for (const task of [...known.values()]) {
      for (let id = task.continuesId; id && !known.has(id); ) {
        const earlier = this.get(id);
        known.set(id, earlier);
        id = earlier.continuesId;
      }
    }
    return [...known.values()];
  }

  eventsFor(taskId: string): TaskEvent[] {
    this.get(taskId);
    return this.events.forTask(taskId);
  }

  subagentEvents(projectDir: string, limit: number): TaskEvent[] {
    return this.events.subagentsOf(this.tasks.list({ projectDir, limit }).map((task) => task.id));
  }

  eventsAfter(afterId: number | null, limit: number): TaskEvent[] {
    return afterId === null ? this.events.latest(limit) : this.events.after(afterId, limit);
  }

  recoverInterrupted(): number {
    const interrupted = this.tasks.list({ status: "running", limit: Number.MAX_SAFE_INTEGER });
    for (const task of interrupted) this.options.releaseLocks(holderOf({ agent: task.agent, taskId: task.id }));
    return this.tasks.failRunning("The coordinator restarted while this task was running", this.now().toISOString());
  }

  resumeQueued(): void {
    this.dispatch();
  }

  hasRunningTask(agent: string): boolean {
    return [...this.running.keys()].some((id) => this.get(id).agent === agent);
  }

  async drain(): Promise<void> {
    while (this.running.size > 0) await Promise.all(this.running.values());
  }

  private record(taskId: string, event: AgentEvent): void {
    this.events.append(toNewTaskEvent(taskId, this.now().toISOString(), event));
  }

  private recordImages(taskId: string, images: readonly string[]): void {
    for (const path of images) this.record(taskId, { kind: "picture", text: path });
  }

  private lineageOf(caller: Caller): Task[] {
    const lineage: Task[] = [];
    for (let id = caller.taskId; id; id = lineage.at(-1)?.parentId ?? null) {
      lineage.push(this.get(id));
    }
    return lineage;
  }

  private dispatch(): void {
    for (const task of this.tasks.runnable()) {
      if (this.running.has(task.id) || !task.projectDir || !this.project.isTrusted(task.projectDir)) continue;
      const run = this.execute(task).finally(() => {
        this.running.delete(task.id);
        this.dispatch();
      });
      this.running.set(task.id, run);
    }
  }

  private resumeSessionFor(task: Task): string | null {
    for (let id = task.continuesId; id; ) {
      const earlier = this.get(id);
      if (earlier.sessionId) return earlier.sessionId;
      id = earlier.continuesId;
    }
    return null;
  }

  private async execute(queued: Task): Promise<void> {
    let task = startTask(queued, this.now());
    const controller = new AbortController();
    const inbox = new TaskInbox();
    const stall = new StallTimer(
      this.options.taskIdleMs,
      () => this.options.isWaitingForUser(task.id),
      () => controller.abort(new AgentRunError(idleMessage(this.options.taskIdleMs))),
    );
    let ended = false;
    const whileRunning =
      <A extends unknown[]>(handle: (...args: A) => void) =>
      (...args: A): void => {
        if (!ended) handle(...args);
      };
    this.controllers.set(task.id, controller);
    this.inboxes.set(task.id, inbox);
    this.tasks.save(task);
    this.record(task.id, { kind: "status", text: task.continuesId ? `Resumed ${task.agent}` : `Started ${task.agent}` });
    this.logger.info("task started", { taskId: task.id, agent: task.agent });

    try {
      if (!task.projectDir) throw new InvalidRequestError("This task has no project folder");
      const resumeSessionId = this.resumeSessionFor(task);
      const coordinatorToken = randomUUID();
      this.tokens.set(task.id, coordinatorToken);
      const result = await this.agents.get(task.agent).run({
        prompt: resumeSessionId ? this.resumePrompt(task) : delegatedPrompt(task, this.briefing.forProject(task.projectDir)),
        images: task.images,
        cwd: task.projectDir,
        coordinatorToken,
        coordinatorUrl: `${this.options.coordinatorUrl}/mcp/${task.agent}?task=${task.id}`,
        signal: controller.signal,
        resumeSessionId,
        fullAccess: this.options.approvals.fullAccess(),
        approve: (subject) => this.options.approvals.decide({ agent: task.agent, taskId: task.id }, subject, controller.signal),
        model: task.model,
        effort: task.effort,
        inbox,
        onEvent: whileRunning((event) => {
          stall.touch();
          this.record(task.id, event);
        }),
        onSession: whileRunning((sessionId) => {
          task = { ...task, sessionId };
          this.tasks.save(task);
        }),
        onRunInfo: whileRunning((info) => {
          task = { ...task, ranModel: info.model, ranEffort: info.effort };
          this.tasks.save(task);
        }),
        onUsage: whileRunning((usage) => {
          stall.touch();
          task = { ...task, usage };
          this.tasks.save(task);
        }),
        onLive: whileRunning((update) => {
          stall.touch();
          this.options.live.update(task.id, update);
        }),
        onLimits: whileRunning((limits) => this.options.limits.update(task.agent, limits)),
      });
      controller.signal.throwIfAborted();
      this.tasks.save(completeTask(task, result, this.now()));
      this.record(task.id, { kind: "status", text: "Succeeded" });
      this.logger.info("task succeeded", { taskId: task.id, agent: task.agent });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.tasks.save(failTask(task, message, this.now()));
      this.record(task.id, { kind: "status", text: `Failed: ${message}` });
      this.logger.error("task failed", { taskId: task.id, agent: task.agent, error: message });
    } finally {
      ended = true;
      stall.stop();
      controller.abort();
      inbox.close();
      this.options.releaseLocks(holderOf({ agent: task.agent, taskId: task.id }));
      this.options.live.clear(task.id);
      this.tokens.delete(task.id);
      this.controllers.delete(task.id);
      this.inboxes.delete(task.id);
    }
  }
}
