import { join } from "node:path";
import { type AccessState, defaultAccess } from "../domain/access.js";
import { AgentRegistry } from "../domain/agent-registry.js";
import { buildBriefing } from "../domain/briefing.js";
import type { AgentCapabilities, ModelOption } from "../domain/capabilities.js";
import type { DesktopControl } from "../domain/desktop.js";
import type { LimitReset, LimitResetUse } from "../domain/limit-resets.js";
import type { AccessStore, AgentAdapter, AgentRunRequest, Logger, NotesStore, SessionTitler } from "../domain/ports.js";
import { createImageHandler } from "../http/images.js";
import { authorizeRequest, createHttpServer } from "../http/server.js";
import { createStaticHandler } from "../http/static.js";
import { createMcpHandler } from "../mcp/handler.js";
import { ApprovalService } from "../services/approval-service.js";
import { ClaudeAccounts } from "../services/claude-accounts.js";
import { CapabilityService } from "../services/capability-service.js";
import { EventFeed } from "../services/event-feed.js";
import { LimitTracker } from "../services/limit-tracker.js";
import { LiveFeed } from "../services/live-feed.js";
import { LockService } from "../services/lock-service.js";
import { ProjectService } from "../services/project-service.js";
import { QuestionService } from "../services/question-service.js";
import { TaskService } from "../services/task-service.js";
import { WaitService } from "../services/wait-service.js";
import { inMemoryDatabase, openDatabase } from "../store/database.js";
import { FileAttachmentStore } from "../store/file-attachment-store.js";
import { FileImageStore } from "../store/file-image-store.js";
import { SqliteLockRepository } from "../store/sqlite-lock-repository.js";
import { SqliteProjectRepository } from "../store/sqlite-project-repository.js";
import { SqliteTaskEventRepository } from "../store/sqlite-task-event-repository.js";
import { SqliteTaskRepository } from "../store/sqlite-task-repository.js";

export class FakeAgent implements AgentAdapter {
  readonly requests: AgentRunRequest[] = [];
  readonly projectMoves: [string, string][] = [];
  updates = 0;
  resets: readonly LimitReset[] = [];

  constructor(
    readonly id: string,
    private readonly respond: (request: AgentRunRequest) => Promise<string> = async () => `${id} done`,
    private readonly capabilities: AgentCapabilities = {
      version: "1.0.0",
      latestVersion: "1.0.0",
      mcpServers: [{ name: `${id}-tools`, status: "Connected" }],
      skills: [],
      defaultModel: `${id}-model`,
    },
    private readonly report: string | null = null,
  ) {}

  run(request: AgentRunRequest): Promise<string> {
    this.requests.push(request);
    return this.respond(request);
  }

  async describe(): Promise<AgentCapabilities> {
    return this.capabilities;
  }

  async models(): Promise<readonly ModelOption[]> {
    return [{ id: `${this.id}-model`, label: `${this.id} model`, efforts: ["low", "high"] }];
  }

  modelLabel(id: string): string {
    return id.toUpperCase();
  }

  async usageReport(): Promise<string | null> {
    return this.report;
  }

  async limitResets(): Promise<readonly LimitReset[]> {
    return this.resets;
  }

  async useLimitReset(id: string): Promise<LimitResetUse> {
    const used = this.resets.some((reset) => reset.id === id);
    this.resets = this.resets.filter((reset) => reset.id !== id);
    return { used, message: used ? `${this.id} reset` : "no such reset" };
  }

  async update(): Promise<void> {
    this.updates += 1;
  }

  async projectMoved(from: string, to: string): Promise<void> {
    this.projectMoves.push([from, to]);
  }
}

export function untilAborted(request: AgentRunRequest): Promise<string> {
  return new Promise((_, reject) => request.signal.addEventListener("abort", () => reject(request.signal.reason)));
}

export class MemoryNotesStore implements NotesStore {
  private text = "";

  read(): string {
    return this.text;
  }

  write(text: string): void {
    this.text = text;
  }
}

export class MemoryAccessStore implements AccessStore {
  constructor(private state: AccessState = defaultAccess) {}

  read(): AccessState {
    return this.state;
  }

  write(state: AccessState): void {
    this.state = state;
  }
}

export const silentLogger: Logger = { info: () => {}, error: () => {} };

export const testProjectDir = process.cwd();

const untitled: SessionTitler = { title: async () => "" };

export async function createCoordinator(
  agentList: readonly [AgentAdapter, ...AgentAdapter[]],
  options: { databasePath?: string; projectDir?: string | null; taskIdleMs?: number; titler?: SessionTitler } = {},
) {
  const database = openDatabase(options.databasePath ?? inMemoryDatabase);
  const agents = new AgentRegistry(agentList);
  const taskRepository = new SqliteTaskRepository(database);
  const projects = new ProjectService(new SqliteProjectRepository(database), [taskRepository, ...agents.all()], silentLogger);
  const capabilities = new CapabilityService(agents, silentLogger);
  const notes = new MemoryNotesStore();
  const briefing = (projectDir: string | null): string =>
    buildBriefing({ projectDir, agents: agents.ids(), capabilities: capabilities.current(), notes: notes.read() });
  const taskEvents = new EventFeed(new SqliteTaskEventRepository(database));
  const questions = new QuestionService(taskEvents);
  const approvals = new ApprovalService(new MemoryAccessStore(), questions);
  const live = new LiveFeed();
  const limits = new LimitTracker();
  const lockRepository = new SqliteLockRepository(database);
  const tasks = new TaskService(
    taskRepository,
    taskEvents,
    agents,
    projects,
    { forProject: briefing },
    {
      coordinatorUrl: "http://coordinator.test",
      maxDepth: 2,
      taskIdleMs: options.taskIdleMs ?? 5_000,
      isWaitingForUser: (taskId) => questions.isWaiting(taskId) || waits.isWaiting(taskId),
      releaseLocks: (holder) => lockRepository.deleteHeldBy(holder),
      live,
      limits,
      titler: options.titler ?? untitled,
      approvals,
    },
    silentLogger,
  );
  const locks = new LockService(lockRepository, tasks);
  const waits = new WaitService(tasks, locks, taskEvents);
  const projectDir = options.projectDir === undefined ? testProjectDir : options.projectDir;
  if (projectDir) await projects.open(projectDir);
  return { database, agents, tasks, locks, questions, waits, approvals, feed: taskEvents, live, limits, projects, capabilities, notes, briefing };
}

export type Coordinator = Awaited<ReturnType<typeof createCoordinator>>;

export function createTestServer(coordinator: Coordinator, dashboardDir: string, imagesDir = dashboardDir, desktop: DesktopControl | null = null, dashboardAuth: string | null = null) {
  const { agents, tasks, locks, questions, waits, approvals, feed, live, limits, projects, capabilities, notes, briefing } = coordinator;
  const briefingFor = (caller: { agent: string; taskId: string | null }): string => briefing(tasks.projectDirFor(caller));
  const claudeAccounts = new ClaudeAccounts(
    {
      mainDir: join(imagesDir, "claude-main"),
      mainGlobalConfig: join(imagesDir, "claude-main.json"),
      secondDir: join(imagesDir, "claude-second"),
      stateFile: join(imagesDir, "claude-account.json"),
      apiKeyFile: join(imagesDir, "claude-api-key.txt"),
    },
    () => limits.clear("claude"),
    async (env) => `usage for ${env["CLAUDE_CONFIG_DIR"] ?? "main"}`,
  );
  return createHttpServer({
    authorize: dashboardAuth ? authorizeRequest(dashboardAuth, tasks) : () => true,
    startupProof: "test",
    api: { agents, tasks, projects, capabilities, locks, questions, waits, feed, images: new FileImageStore(imagesDir), attachments: new FileAttachmentStore(join(imagesDir, "attachments")), notes, briefing, limits, claudeAccounts, approvals, speech: { transcribe: async (wav) => `heard ${wav.length} bytes` } },
    live,
    localHosts: new Set(["127.0.0.1", "localhost"]),
    handleMcp: createMcpHandler({ agents, tasks, locks, questions, waits, approvals, briefingFor, desktop }, briefingFor),
    serveStatic: createStaticHandler(dashboardDir),
    serveImage: createImageHandler([imagesDir]),
    logger: silentLogger,
  });
}
