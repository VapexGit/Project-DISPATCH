import { createHash, randomBytes } from "node:crypto";
import { dirname, join } from "node:path";
import { ClaudeAgent, claudeUsageReport } from "./agents/claude-agent.js";
import { ClaudeTitler } from "./agents/claude-titler.js";
import { CodexAgent } from "./agents/codex-agent.js";
import { loadConfig } from "./config.js";
import { WindowsDesktop } from "./desktop/windows-desktop.js";
import { AgentRegistry } from "./domain/agent-registry.js";
import { buildBriefing } from "./domain/briefing.js";
import type { Caller } from "./domain/caller.js";
import { createImageHandler } from "./http/images.js";
import { authorizeRequest, createHttpServer } from "./http/server.js";
import { createStaticHandler } from "./http/static.js";
import { createLogger } from "./logger.js";
import { createMcpHandler } from "./mcp/handler.js";
import { ApprovalService } from "./services/approval-service.js";
import { CodexAccounts } from "./services/codex-accounts.js";
import { ClaudeAccounts } from "./services/claude-accounts.js";
import { CapabilityService } from "./services/capability-service.js";
import { EventFeed } from "./services/event-feed.js";
import { LimitTracker } from "./services/limit-tracker.js";
import { LiveFeed } from "./services/live-feed.js";
import { LockService } from "./services/lock-service.js";
import { ProjectService } from "./services/project-service.js";
import { QuestionService } from "./services/question-service.js";
import { TaskService } from "./services/task-service.js";
import { WaitService } from "./services/wait-service.js";
import { WhisperLocal } from "./services/whisper-local.js";
import { openDatabase } from "./store/database.js";
import { FileAccessStore } from "./store/file-access-store.js";
import { FileAttachmentStore } from "./store/file-attachment-store.js";
import { FileImageStore } from "./store/file-image-store.js";
import { FileNotesStore } from "./store/file-notes-store.js";
import { SqliteLockRepository } from "./store/sqlite-lock-repository.js";
import { SqliteProjectRepository } from "./store/sqlite-project-repository.js";
import { SqliteTaskEventRepository } from "./store/sqlite-task-event-repository.js";
import { SqliteTaskRepository } from "./store/sqlite-task-repository.js";

const config = loadConfig(process.env);
delete process.env["DISPATCH_DASHBOARD_TOKEN"];
if (!config.dashboardToken && !process.stdout.isTTY) throw new Error("Set DISPATCH_DASHBOARD_TOKEN when starting without an interactive terminal.");
const password = config.dashboardToken ?? randomBytes(32).toString("hex");
if (!config.dashboardToken && process.stdout.isTTY) process.stdout.write(`Local dashboard login: dispatch / ${password}\n`);
const dashboardAuth = `Basic ${Buffer.from(`dispatch:${password}`).toString("base64")}`;
const logger = createLogger("coordinator");
const database = openDatabase(config.databasePath);
const images = new FileImageStore(config.imagesDir);
const attachments = new FileAttachmentStore(config.attachmentsDir);
const limits = new LimitTracker();
const claudeAccounts = new ClaudeAccounts(config.claudeAccounts, () => limits.clear("claude"), (env, signal) => claudeUsageReport("claude", env, signal));
const codexAccounts = new CodexAccounts(config.codexHome, () => limits.clear("codex"), join(dirname(config.databasePath), "openai-api-key"));
const agents = new AgentRegistry([
  new ClaudeAgent(images, claudeAccounts, config.toolTimeoutMs),
  new CodexAgent(config.codexHome, images, "codex", () => codexAccounts.env()),
]);
const taskRepository = new SqliteTaskRepository(database);
const projects = new ProjectService(new SqliteProjectRepository(database), [taskRepository, ...agents.all()], logger);
const capabilities = new CapabilityService(agents, logger);
const notes = new FileNotesStore(config.notesFile);
const briefing = (projectDir: string | null): string =>
  buildBriefing({ projectDir, agents: agents.ids(), capabilities: capabilities.current(), notes: notes.read() });

const taskEvents = new EventFeed(new SqliteTaskEventRepository(database));
const live = new LiveFeed();
const desktop = config.desktopTools && process.platform === "win32" ? new WindowsDesktop() : null;
const questions = new QuestionService(taskEvents);
const approvals = new ApprovalService(new FileAccessStore(config.accessFile), questions);
const lockRepository = new SqliteLockRepository(database);
const tasks = new TaskService(
  taskRepository,
  taskEvents,
  agents,
  projects,
  { forProject: briefing },
  {
    coordinatorUrl: `http://${config.host}:${config.port}`,
    maxDepth: config.maxDepth,
    taskIdleMs: config.taskIdleMs,
    isWaitingForUser: (taskId) => questions.isWaiting(taskId) || waits.isWaiting(taskId),
    releaseLocks: (holder) => lockRepository.deleteHeldBy(holder),
    live,
    limits,
    titler: new ClaudeTitler(claudeAccounts),
    approvals,
  },
  logger,
);
const locks = new LockService(lockRepository, tasks);
const waits = new WaitService(tasks, locks, taskEvents);
const briefingFor = (caller: Caller): string => briefing(tasks.projectDirFor(caller));

const interrupted = tasks.recoverInterrupted();
if (interrupted > 0) logger.info("marked interrupted tasks as failed", { count: interrupted });

const uploadSweepMs = 6 * 3_600_000;
const sweepUploads = (): void => {
  const cutoff = new Date(Date.now() - config.imageRetentionMs);
  for (const [kind, store] of [["images", images], ["attachments", attachments]] as const) {
    store.removeOlderThan(cutoff).then(
      (count) => count > 0 && logger.info(`removed old ${kind}`, { count }),
      (error: unknown) => logger.error(`${kind} cleanup failed`, { error: error instanceof Error ? error.message : String(error) }),
    );
  }
};
sweepUploads();
setInterval(sweepUploads, uploadSweepMs).unref();
if (config.initialProjectDir) await projects.open(config.initialProjectDir);

const server = createHttpServer({
  startupProof: createHash("sha256").update(password).digest("hex"),
  authorize: authorizeRequest(dashboardAuth, tasks),
  api: { agents, tasks, projects, capabilities, locks, questions, feed: taskEvents, images, attachments, notes, briefing, limits, claudeAccounts, codexAccounts, approvals, waits, speech: new WhisperLocal(config.whisperLocalUrl) },
  live,
  localHosts: new Set(["127.0.0.1", "localhost", config.host]),
  devOrigin: config.devOrigin,
  handleMcp: createMcpHandler({ agents, tasks, locks, questions, waits, approvals, briefingFor, desktop }, briefingFor),
  serveStatic: createStaticHandler(config.dashboardDir),
  serveImage: createImageHandler([join(config.codexHome, "generated_images"), config.imagesDir]),
  logger,
});

server.listen(config.port, config.host, () => {
  logger.info("listening", { dashboard: `http://${config.host}:${config.port}`, project: projects.currentPath() });
  tasks.resumeQueued();
  void capabilities.refresh();
});

const shutdown = (): void => {
  server.close();
  database.close();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
