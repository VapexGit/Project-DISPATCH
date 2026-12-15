import type { AccessState, Approval, ApprovalSubject } from "./access.js";
import type { Caller } from "./caller.js";
import type { AgentCapabilities, ModelOption } from "./capabilities.js";
import type { AgentEvent, NewTaskEvent, TaskEvent } from "./event.js";
import type { LimitReset, LimitResetUse } from "./limit-resets.js";
import type { AgentLimits } from "./limits.js";
import type { LiveUpdate } from "./live.js";
import type { Lock } from "./lock.js";
import type { Project } from "./project.js";
import type { Task, TaskStatus, TokenUsage } from "./task.js";

export interface TaskFilter {
  readonly status?: TaskStatus;
  readonly projectDir?: string;
  readonly limit: number;
}

export interface ProjectRepository {
  save(project: Project): void;
  find(path: string): Project | undefined;
  withFolderId(folderId: string): Project[];
  recent(limit: number): Project[];
  forget(path: string): void;
  remove(path: string): void;
}

export interface ProjectContext {
  currentPath(): string | null;
  isTrusted(path: string): boolean;
}

export interface ProjectMoveListener {
  projectMoved(from: string, to: string): void | Promise<void>;
}

export interface BriefingSource {
  forProject(projectDir: string): string;
}

export interface TaskRepository {
  insert(task: Task): void;
  save(task: Task): void;
  find(id: string): Task | undefined;
  list(filter: TaskFilter): Task[];
  runnable(): Task[];
  continuationOf(id: string): Task | undefined;
  failRunning(error: string, finishedAt: string): number;
  rename(id: string, title: string): void;
}

export interface SessionTitler {
  title(prompt: string, signal: AbortSignal): Promise<string>;
}

export interface LockRepository {
  find(resource: string): Lock | undefined;
  activeAt(now: string): Lock[];
  save(lock: Lock): void;
  delete(resource: string): void;
  deleteHeldBy(holder: string): void;
}

export type NoticeDelivery = "delivered" | "new-turn" | "next-turn" | "unreachable";

export interface SessionNotifier {
  projectDirFor(caller: Caller): string | null;
  sameSession(caller: Caller, holder: string): boolean;
  notify(holder: string, text: string): NoticeDelivery;
}

export interface TaskEventRepository {
  append(event: NewTaskEvent): TaskEvent;
  forTask(taskId: string): TaskEvent[];
  after(id: number, limit: number): TaskEvent[];
  latest(limit: number): TaskEvent[];
  subagentsOf(taskIds: readonly string[]): TaskEvent[];
}

export interface LiveSink {
  update(taskId: string, update: LiveUpdate): void;
  clear(taskId: string): void;
}

export interface ClaudeAccountSource {
  env(): Readonly<Record<string, string>>;
  usesApiKey(): boolean;
  settingsPath(): string;
  projectsDir(): string;
}

export interface LimitSink {
  update(agent: string, limits: AgentLimits): void;
}

export interface Inbox {
  listen(onMessage: (text: string, images: readonly string[]) => void): void;
  listenForStops(onStop: (subagentId: string) => void): void;
  close(): void;
}

export interface AgentRunRequest {
  readonly prompt: string;
  readonly images: readonly string[];
  readonly cwd: string;
  readonly coordinatorToken: string;
  readonly coordinatorUrl: string;
  readonly signal: AbortSignal;
  readonly resumeSessionId: string | null;
  readonly fullAccess: boolean;
  readonly approve: (subject: ApprovalSubject) => Promise<Approval>;
  readonly model: string | null;
  readonly effort: string | null;
  readonly inbox: Inbox;
  readonly onEvent: (event: AgentEvent) => void;
  readonly onSession: (sessionId: string) => void;
  readonly onRunInfo: (info: RunInfo) => void;
  readonly onUsage: (usage: TokenUsage) => void;
  readonly onLive: (update: LiveUpdate) => void;
  readonly onLimits: (limits: AgentLimits) => void;
}

export interface RunInfo {
  readonly model: string;
  readonly effort: string | null;
}

export interface AgentAdapter {
  limitResets?(signal: AbortSignal): Promise<readonly LimitReset[]>;
  useLimitReset?(id: string, signal: AbortSignal): Promise<LimitResetUse>;
  readonly id: string;
  run(request: AgentRunRequest): Promise<string>;
  describe(signal: AbortSignal): Promise<AgentCapabilities>;
  models(): Promise<readonly ModelOption[]>;
  modelLabel(id: string): string;
  usageReport(signal: AbortSignal): Promise<string | null>;
  update(signal: AbortSignal): Promise<void>;
  projectMoved(from: string, to: string): Promise<void>;
}

export interface StoredImage {
  readonly base64: string;
  readonly mediaType: string;
}

export interface NotesStore {
  read(): string;
  write(text: string): void;
}

export interface AccessStore {
  read(): AccessState;
  write(state: AccessState): void;
}

export interface Approvals {
  fullAccess(): boolean;
  decide(caller: Caller, subject: ApprovalSubject, signal: AbortSignal): Promise<Approval>;
}

export interface ImageStore {
  save(base64: string, mediaType: string): string | null;
  read(path: string): StoredImage;
}

export interface AttachmentStore {
  save(name: string, base64: string): string;
}

export interface SpeechToText {
  transcribe(wav: Uint8Array): Promise<string>;
}

export interface Logger {
  info(message: string, fields?: Record<string, unknown>): void;
  error(message: string, fields?: Record<string, unknown>): void;
}

export type Clock = () => Date;
