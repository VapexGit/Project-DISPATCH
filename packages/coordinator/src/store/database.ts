import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

const schema = `
  CREATE TABLE IF NOT EXISTS tasks (
    id TEXT PRIMARY KEY,
    agent TEXT NOT NULL,
    prompt TEXT NOT NULL,
    title TEXT,
    requested_by TEXT NOT NULL,
    parent_id TEXT REFERENCES tasks(id),
    continues_id TEXT REFERENCES tasks(id),
    session_id TEXT,
    project_dir TEXT,
    model TEXT,
    effort TEXT,
    ran_model TEXT,
    ran_effort TEXT,
    usage TEXT,
    images TEXT,
    depth INTEGER NOT NULL,
    status TEXT NOT NULL,
    result TEXT,
    error TEXT,
    created_at TEXT NOT NULL,
    started_at TEXT,
    finished_at TEXT
  );
  CREATE INDEX IF NOT EXISTS tasks_agent_status ON tasks (agent, status, created_at);
  CREATE TABLE IF NOT EXISTS task_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    task_id TEXT NOT NULL REFERENCES tasks(id),
    at TEXT NOT NULL,
    kind TEXT NOT NULL,
    title TEXT,
    text TEXT NOT NULL,
    ref TEXT,
    parent TEXT
  );
  CREATE INDEX IF NOT EXISTS task_events_task ON task_events (task_id, id);
  CREATE TABLE IF NOT EXISTS locks (
    resource TEXT PRIMARY KEY,
    holder TEXT NOT NULL,
    expires_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS projects (
    path TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    folder_id TEXT,
    last_opened_at TEXT NOT NULL
  );
`;

const addedColumns: Readonly<Record<string, readonly string[]>> = {
  tasks: ["project_dir", "continues_id", "session_id", "model", "effort", "ran_model", "ran_effort", "usage", "images", "title"],
  task_events: ["title", "ref", "parent"],
  projects: ["folder_id", "hidden_at", "trusted_at"],
};

const indexesOnAddedColumns = `
  CREATE INDEX IF NOT EXISTS tasks_project ON tasks (project_dir, created_at);
  CREATE INDEX IF NOT EXISTS tasks_continues ON tasks (continues_id);
  CREATE INDEX IF NOT EXISTS task_events_kind ON task_events (task_id, kind, ref);
`;

export const inMemoryDatabase = ":memory:";

function addMissingColumns(database: DatabaseSync): void {
  for (const [table, columns] of Object.entries(addedColumns)) {
    const existing = new Set(database.prepare(`PRAGMA table_info(${table})`).all().map((row) => row["name"]));
    for (const column of columns) {
      if (!existing.has(column)) database.exec(`ALTER TABLE ${table} ADD COLUMN ${column} TEXT`);
    }
  }
  database.exec(indexesOnAddedColumns);
}

export function openDatabase(path: string): DatabaseSync {
  if (path !== inMemoryDatabase) mkdirSync(dirname(path), { recursive: true });
  const database = new DatabaseSync(path);
  database.exec("PRAGMA journal_mode = WAL");
  database.exec(schema);
  addMissingColumns(database);
  return database;
}
