import type { DatabaseSync, StatementSync } from "node:sqlite";
import { type NewTaskEvent, type TaskEvent, taskEventSchema } from "../domain/event.js";
import type { TaskEventRepository } from "../domain/ports.js";

function toEvent(row: Record<string, unknown>): TaskEvent {
  return taskEventSchema.parse({
    id: row["id"],
    taskId: row["task_id"],
    at: row["at"],
    kind: row["kind"],
    title: row["title"],
    text: row["text"],
    ref: row["ref"],
    parent: row["parent"],
  });
}

export class SqliteTaskEventRepository implements TaskEventRepository {
  private readonly appendStatement: StatementSync;
  private readonly forTaskStatement: StatementSync;
  private readonly afterStatement: StatementSync;
  private readonly latestStatement: StatementSync;

  constructor(database: DatabaseSync) {
    this.appendStatement = database.prepare(`
      INSERT INTO task_events (task_id, at, kind, title, text, ref, parent)
      VALUES (:task_id, :at, :kind, :title, :text, :ref, :parent)
    `);
    this.forTaskStatement = database.prepare("SELECT * FROM task_events WHERE task_id = ? ORDER BY id");
    this.afterStatement = database.prepare("SELECT * FROM task_events WHERE id > ? ORDER BY id LIMIT ?");
    this.latestStatement = database.prepare(
      "SELECT * FROM (SELECT * FROM task_events ORDER BY id DESC LIMIT ?) ORDER BY id",
    );
  }

  append(event: NewTaskEvent): TaskEvent {
    const { lastInsertRowid } = this.appendStatement.run({
      task_id: event.taskId,
      at: event.at,
      kind: event.kind,
      title: event.title,
      text: event.text,
      ref: event.ref,
      parent: event.parent,
    });
    return { ...event, id: Number(lastInsertRowid) };
  }

  forTask(taskId: string): TaskEvent[] {
    return this.forTaskStatement.all(taskId).map(toEvent);
  }

  after(id: number, limit: number): TaskEvent[] {
    return this.afterStatement.all(id, limit).map(toEvent);
  }

  latest(limit: number): TaskEvent[] {
    return this.latestStatement.all(limit).map(toEvent);
  }
}
