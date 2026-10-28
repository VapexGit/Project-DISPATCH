import { AgentRegistry } from "../domain/agent-registry.js";
import type { AgentAdapter, AgentRunRequest, Logger } from "../domain/ports.js";
import { LockService } from "../services/lock-service.js";
import { TaskService } from "../services/task-service.js";
import { inMemoryDatabase, openDatabase } from "../store/database.js";
import { SqliteLockRepository } from "../store/sqlite-lock-repository.js";
import { SqliteTaskRepository } from "../store/sqlite-task-repository.js";

export class FakeAgent implements AgentAdapter {
  readonly requests: AgentRunRequest[] = [];

  constructor(
    readonly id: string,
    private readonly respond: (request: AgentRunRequest) => Promise<string> = async () => `${id} done`,
  ) {}

  run(request: AgentRunRequest): Promise<string> {
    this.requests.push(request);
    return this.respond(request);
  }
}

export const silentLogger: Logger = { info: () => {}, error: () => {} };

export function createCoordinator(agents: readonly [AgentAdapter, ...AgentAdapter[]], databasePath = inMemoryDatabase) {
  const database = openDatabase(databasePath);
  const registry = new AgentRegistry(agents);
  const taskRepository = new SqliteTaskRepository(database);
  const tasks = new TaskService(
    taskRepository,
    registry,
    { projectDir: process.cwd(), coordinatorUrl: "http://coordinator.test", maxDepth: 2, taskTimeoutMs: 5_000 },
    silentLogger,
  );
  const locks = new LockService(new SqliteLockRepository(database));
  return { database, agents: registry, tasks, locks, taskRepository };
}
