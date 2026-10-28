import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

const schema = `
  CREATE TABLE IF NOT EXISTS tasks (
    id TEXT PRIMARY KEY,
    agent TEXT NOT NULL,
    prompt TEXT NOT NULL,
    requested_by TEXT NOT NULL,
    parent_id TEXT REFERENCES tasks(id),
    depth INTEGER NOT NULL,
    status TEXT NOT NULL,
    result TEXT,
    error TEXT,
    created_at TEXT NOT NULL,
    started_at TEXT,
    finished_at TEXT
  );
  CREATE INDEX IF NOT EXISTS tasks_agent_status ON tasks (agent, status, created_at);
  CREATE TABLE IF NOT EXISTS locks (
    resource TEXT PRIMARY KEY,
    holder TEXT NOT NULL,
    expires_at TEXT NOT NULL
  );
`;

export const inMemoryDatabase = ":memory:";

export function openDatabase(path: string): DatabaseSync {
  if (path !== inMemoryDatabase) mkdirSync(dirname(path), { recursive: true });
  const database = new DatabaseSync(path);
  database.exec("PRAGMA journal_mode = WAL");
  database.exec(schema);
  return database;
}
