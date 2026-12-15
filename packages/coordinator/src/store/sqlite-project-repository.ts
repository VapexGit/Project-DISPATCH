import type { DatabaseSync, StatementSync } from "node:sqlite";
import type { ProjectRepository } from "../domain/ports.js";
import { type Project, projectSchema } from "../domain/project.js";

function toProject(row: Record<string, unknown>): Project {
  return projectSchema.parse({ path: row["path"], name: row["name"], folderId: row["folder_id"] ?? null, lastOpenedAt: row["last_opened_at"], trustedAt: row["trusted_at"] ?? null });
}

export class SqliteProjectRepository implements ProjectRepository {
  private readonly saveStatement: StatementSync;
  private readonly findStatement: StatementSync;
  private readonly withFolderIdStatement: StatementSync;
  private readonly recentStatement: StatementSync;
  private readonly forgetStatement: StatementSync;
  private readonly removeStatement: StatementSync;

  constructor(database: DatabaseSync) {
    this.saveStatement = database.prepare(`
      INSERT INTO projects (path, name, folder_id, last_opened_at, trusted_at) VALUES (:path, :name, :folder_id, :last_opened_at, :trusted_at)
      ON CONFLICT (path) DO UPDATE SET name = excluded.name, folder_id = excluded.folder_id, last_opened_at = excluded.last_opened_at, trusted_at = excluded.trusted_at, hidden_at = NULL
    `);
    this.findStatement = database.prepare("SELECT * FROM projects WHERE path = ?");
    this.withFolderIdStatement = database.prepare("SELECT * FROM projects WHERE folder_id = ?");
    this.recentStatement = database.prepare("SELECT * FROM projects WHERE hidden_at IS NULL ORDER BY last_opened_at DESC LIMIT ?");
    this.forgetStatement = database.prepare("UPDATE projects SET hidden_at = CURRENT_TIMESTAMP, trusted_at = NULL WHERE path = ?");
    this.removeStatement = database.prepare("DELETE FROM projects WHERE path = ?");
  }

  save(project: Project): void {
    this.saveStatement.run({ path: project.path, name: project.name, folder_id: project.folderId, last_opened_at: project.lastOpenedAt, trusted_at: project.trustedAt });
  }

  find(path: string): Project | undefined {
    const row = this.findStatement.get(path);
    return row ? toProject(row) : undefined;
  }

  withFolderId(folderId: string): Project[] {
    return this.withFolderIdStatement.all(folderId).map(toProject);
  }

  recent(limit: number): Project[] {
    return this.recentStatement.all(limit).map(toProject);
  }

  forget(path: string): void {
    this.forgetStatement.run(path);
  }

  remove(path: string): void {
    this.removeStatement.run(path);
  }
}
