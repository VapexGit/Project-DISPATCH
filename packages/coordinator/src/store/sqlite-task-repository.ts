import type { DatabaseSync, StatementSync } from "node:sqlite";
import type { TaskFilter, TaskRepository } from "../domain/ports.js";
import { type Task, taskSchema } from "../domain/task.js";

type Row = Record<string, unknown>;

function toRow(task: Task): Record<string, string | number | null> {
  return {
    id: task.id,
    agent: task.agent,
    prompt: task.prompt,
    title: task.title,
    requested_by: task.requestedBy,
    parent_id: task.parentId,
    continues_id: task.continuesId,
    session_id: task.sessionId,
    project_dir: task.projectDir,
    model: task.model,
    effort: task.effort,
    ran_model: task.ranModel,
    ran_effort: task.ranEffort,
    usage: task.usage ? JSON.stringify(task.usage) : null,
    images: JSON.stringify(task.images),
    depth: task.depth,
    status: task.status,
    result: task.result,
    error: task.error,
    created_at: task.createdAt,
    started_at: task.startedAt,
    finished_at: task.finishedAt,
  };
}

function toTask(row: Row): Task {
  return taskSchema.parse({
    id: row["id"],
    agent: row["agent"],
    prompt: row["prompt"],
    title: row["title"] ?? null,
    requestedBy: row["requested_by"],
    parentId: row["parent_id"],
    continuesId: row["continues_id"] ?? null,
    sessionId: row["session_id"] ?? null,
    projectDir: row["project_dir"] ?? null,
    model: row["model"] ?? null,
    effort: row["effort"] ?? null,
    ranModel: row["ran_model"] ?? null,
    ranEffort: row["ran_effort"] ?? null,
    usage: typeof row["usage"] === "string" ? JSON.parse(row["usage"]) : null,
    images: typeof row["images"] === "string" ? JSON.parse(row["images"]) : [],
    depth: row["depth"],
    status: row["status"],
    result: row["result"],
    error: row["error"],
    createdAt: row["created_at"],
    startedAt: row["started_at"],
    finishedAt: row["finished_at"],
  });
}

export class SqliteTaskRepository implements TaskRepository {
  private readonly insertStatement: StatementSync;
  private readonly saveStatement: StatementSync;
  private readonly findStatement: StatementSync;
  private readonly listStatement: StatementSync;
  private readonly runnableStatement: StatementSync;
  private readonly continuationStatement: StatementSync;
  private readonly failRunningStatement: StatementSync;
  private readonly renameStatement: StatementSync;
  private readonly moveProjectStatement: StatementSync;

  constructor(database: DatabaseSync) {
    this.insertStatement = database.prepare(`
      INSERT INTO tasks (id, agent, prompt, title, requested_by, parent_id, continues_id, session_id, project_dir, model, effort, ran_model, ran_effort, usage, images, depth, status, result, error, created_at, started_at, finished_at)
      VALUES (:id, :agent, :prompt, :title, :requested_by, :parent_id, :continues_id, :session_id, :project_dir, :model, :effort, :ran_model, :ran_effort, :usage, :images, :depth, :status, :result, :error, :created_at, :started_at, :finished_at)
    `);
    this.saveStatement = database.prepare(`
      UPDATE tasks SET status = :status, result = :result, error = :error, session_id = :session_id,
        ran_model = :ran_model, ran_effort = :ran_effort, usage = :usage, started_at = :started_at, finished_at = :finished_at
      WHERE id = :id
    `);
    this.findStatement = database.prepare("SELECT * FROM tasks WHERE id = ?");
    this.listStatement = database.prepare(`
      SELECT * FROM tasks
      WHERE (:status IS NULL OR status = :status) AND (:project_dir IS NULL OR project_dir = :project_dir)
      ORDER BY created_at DESC, rowid DESC LIMIT :limit
    `);
    this.runnableStatement = database.prepare(`
      SELECT task.* FROM tasks task LEFT JOIN tasks previous ON previous.id = task.continues_id
      WHERE task.status = 'queued' AND (previous.id IS NULL OR previous.status NOT IN ('queued', 'running'))
      ORDER BY task.created_at, task.rowid
    `);
    this.continuationStatement = database.prepare("SELECT * FROM tasks WHERE continues_id = ? LIMIT 1");
    this.failRunningStatement = database.prepare(`
      UPDATE tasks SET status = 'failed', error = ?, finished_at = ? WHERE status = 'running'
    `);
    this.renameStatement = database.prepare("UPDATE tasks SET title = ? WHERE id = ?");
    this.moveProjectStatement = database.prepare("UPDATE tasks SET project_dir = ? WHERE project_dir = ?");
  }

  insert(task: Task): void {
    this.insertStatement.run(toRow(task));
  }

  save(task: Task): void {
    this.saveStatement.run({
      id: task.id,
      status: task.status,
      result: task.result,
      error: task.error,
      session_id: task.sessionId,
      ran_model: task.ranModel,
      ran_effort: task.ranEffort,
      usage: task.usage ? JSON.stringify(task.usage) : null,
      started_at: task.startedAt,
      finished_at: task.finishedAt,
    });
  }

  find(id: string): Task | undefined {
    const row = this.findStatement.get(id);
    return row ? toTask(row) : undefined;
  }

  list(filter: TaskFilter): Task[] {
    return this.listStatement
      .all({ status: filter.status ?? null, project_dir: filter.projectDir ?? null, limit: filter.limit })
      .map(toTask);
  }

  runnable(): Task[] {
    return this.runnableStatement.all().map(toTask);
  }

  continuationOf(id: string): Task | undefined {
    const row = this.continuationStatement.get(id);
    return row ? toTask(row) : undefined;
  }

  failRunning(error: string, finishedAt: string): number {
    return Number(this.failRunningStatement.run(error, finishedAt).changes);
  }

  rename(id: string, title: string): void {
    this.renameStatement.run(title, id);
  }

  projectMoved(from: string, to: string): void {
    this.moveProjectStatement.run(to, from);
  }
}
