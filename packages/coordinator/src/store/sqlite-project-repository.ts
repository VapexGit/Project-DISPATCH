import type { DatabaseSync, StatementSync } from "node:sqlite";
import type { ProjectRepository } from "../domain/ports.js";
import { type Project, projectSchema } from "../domain/project.js";

function toProject(row: Record<string, unknown>): Project {
  return projectSchema.parse({ path: row["path"], name: row["name"], lastOpenedAt: row["last_opened_at"] });
}

export class SqliteProjectRepository implements ProjectRepository {
  private readonly saveStatement: StatementSync;
  private readonly findStatement: StatementSync;
  private readonly recentStatement: StatementSync;
  private readonly removeStatement: StatementSync;

  constructor(database: DatabaseSync) {
    this.saveStatement = database.prepare(`
      INSERT INTO projects (path, name, last_opened_at) VALUES (:path, :name, :last_opened_at)
      ON CONFLICT (path) DO UPDATE SET name = excluded.name, last_opened_at = excluded.last_opened_at
    `);
    this.findStatement = database.prepare("SELECT * FROM projects WHERE path = ?");
    this.recentStatement = database.prepare("SELECT * FROM projects ORDER BY last_opened_at DESC LIMIT ?");
    this.removeStatement = database.prepare("DELETE FROM projects WHERE path = ?");
  }

  save(project: Project): void {
    this.saveStatement.run({ path: project.path, name: project.name, last_opened_at: project.lastOpenedAt });
  }

  find(path: string): Project | undefined {
    const row = this.findStatement.get(path);
    return row ? toProject(row) : undefined;
  }

  recent(limit: number): Project[] {
    return this.recentStatement.all(limit).map(toProject);
  }

  remove(path: string): void {
    this.removeStatement.run(path);
  }
}
