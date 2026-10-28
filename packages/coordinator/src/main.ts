import { ClaudeAgent } from "./agents/claude-agent.js";
import { CodexAgent } from "./agents/codex-agent.js";
import { loadConfig } from "./config.js";
import { AgentRegistry } from "./domain/agent-registry.js";
import { createHttpServer } from "./http/server.js";
import { createLogger } from "./logger.js";
import { createMcpHandler } from "./mcp/handler.js";
import { LockService } from "./services/lock-service.js";
import { TaskService } from "./services/task-service.js";
import { openDatabase } from "./store/database.js";
import { SqliteLockRepository } from "./store/sqlite-lock-repository.js";
import { SqliteTaskRepository } from "./store/sqlite-task-repository.js";

const config = loadConfig(process.env);
const logger = createLogger("coordinator");
const database = openDatabase(config.databasePath);
const agents = new AgentRegistry([new ClaudeAgent(), new CodexAgent()]);

const tasks = new TaskService(
  new SqliteTaskRepository(database),
  agents,
  {
    projectDir: config.projectDir,
    coordinatorUrl: `http://${config.host}:${config.port}`,
    maxDepth: config.maxDepth,
    taskTimeoutMs: config.taskTimeoutMs,
  },
  logger,
);
const locks = new LockService(new SqliteLockRepository(database));

const interrupted = tasks.recoverInterrupted();
if (interrupted > 0) logger.info("marked interrupted tasks as failed", { count: interrupted });

const server = createHttpServer({ tasks, handleMcp: createMcpHandler({ agents, tasks, locks }), logger });

server.listen(config.port, config.host, () => {
  logger.info("listening", { url: `http://${config.host}:${config.port}`, projectDir: config.projectDir });
  tasks.resumeQueued();
});

const shutdown = (): void => {
  server.close();
  database.close();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
