import type { Logger } from "./domain/ports.js";

export function createLogger(scope: string): Logger {
  const write = (level: string, message: string, fields: Record<string, unknown> = {}): void => {
    const safe = Object.fromEntries(Object.entries(fields).filter(([key]) => ["agent", "taskId", "count", "dashboard"].includes(key)));
    process.stderr.write(`${JSON.stringify({ time: new Date().toISOString(), level, scope, message, ...safe })}\n`);
  };
  return {
    info: (message, fields) => write("info", message, fields),
    error: (message, fields) => write("error", message, fields),
  };
}
