import type { DatabaseSync, StatementSync } from "node:sqlite";
import { type Lock, lockSchema } from "../domain/lock.js";
import type { LockRepository } from "../domain/ports.js";

function toLock(row: Record<string, unknown>): Lock {
  return lockSchema.parse({ resource: row["resource"], holder: row["holder"], expiresAt: row["expires_at"] });
}

export class SqliteLockRepository implements LockRepository {
  private readonly findStatement: StatementSync;
  private readonly activeStatement: StatementSync;
  private readonly saveStatement: StatementSync;
  private readonly deleteStatement: StatementSync;
  private readonly deleteHeldByStatement: StatementSync;

  constructor(database: DatabaseSync) {
    this.findStatement = database.prepare("SELECT * FROM locks WHERE resource = ?");
    this.activeStatement = database.prepare("SELECT * FROM locks WHERE expires_at > ? ORDER BY resource");
    this.saveStatement = database.prepare(`
      INSERT INTO locks (resource, holder, expires_at) VALUES (:resource, :holder, :expires_at)
      ON CONFLICT (resource) DO UPDATE SET holder = excluded.holder, expires_at = excluded.expires_at
    `);
    this.deleteStatement = database.prepare("DELETE FROM locks WHERE resource = ?");
    this.deleteHeldByStatement = database.prepare("DELETE FROM locks WHERE holder = ?");
  }

  find(resource: string): Lock | undefined {
    const row = this.findStatement.get(resource);
    return row ? toLock(row) : undefined;
  }

  activeAt(now: string): Lock[] {
    return this.activeStatement.all(now).map(toLock);
  }

  save(lock: Lock): void {
    this.saveStatement.run({ resource: lock.resource, holder: lock.holder, expires_at: lock.expiresAt });
  }

  delete(resource: string): void {
    this.deleteStatement.run(resource);
  }

  deleteHeldBy(holder: string): void {
    this.deleteHeldByStatement.run(holder);
  }
}
