import { resolve } from "node:path";
import { z } from "zod";

const environmentSchema = z.object({
  COORDINATOR_PROJECT_DIR: z.string().min(1, "COORDINATOR_PROJECT_DIR must point at the project the agents work on"),
  COORDINATOR_HOST: z.string().default("127.0.0.1"),
  COORDINATOR_PORT: z.coerce.number().int().min(1).max(65535).default(4100),
  COORDINATOR_DB: z.string().default("data/coordinator.db"),
  COORDINATOR_MAX_DEPTH: z.coerce.number().int().positive().default(2),
  COORDINATOR_TASK_TIMEOUT_MINUTES: z.coerce.number().positive().default(30),
});

export interface Config {
  readonly projectDir: string;
  readonly host: string;
  readonly port: number;
  readonly databasePath: string;
  readonly maxDepth: number;
  readonly taskTimeoutMs: number;
}

export function loadConfig(environment: NodeJS.ProcessEnv): Config {
  const parsed = environmentSchema.parse(environment);
  return {
    projectDir: resolve(parsed.COORDINATOR_PROJECT_DIR),
    host: parsed.COORDINATOR_HOST,
    port: parsed.COORDINATOR_PORT,
    databasePath: resolve(parsed.COORDINATOR_DB),
    maxDepth: parsed.COORDINATOR_MAX_DEPTH,
    taskTimeoutMs: parsed.COORDINATOR_TASK_TIMEOUT_MINUTES * 60_000,
  };
}
