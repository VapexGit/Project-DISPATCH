import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import type { ClaudeAccountPaths } from "./services/claude-accounts.js";

const bundledDashboard = fileURLToPath(new URL("../../dashboard/dist", import.meta.url));

const environmentSchema = z.object({
  COORDINATOR_PROJECT_DIR: z.string().min(1).optional(),
  COORDINATOR_HOST: z.literal("127.0.0.1").default("127.0.0.1"),
  DISPATCH_DASHBOARD_TOKEN: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  COORDINATOR_PORT: z.coerce.number().int().min(1).max(65535).default(4100),
  COORDINATOR_DEV_ORIGIN: z.url({ protocol: /^https?$/ }).refine((url) => URL.parse(url)?.origin === url, "Expected an HTTP origin without a path").optional(),
  COORDINATOR_DB: z.string().default("data/coordinator.db"),
  COORDINATOR_DASHBOARD_DIR: z.string().default(bundledDashboard),
  COORDINATOR_MAX_DEPTH: z.coerce.number().int().positive().default(2),
  COORDINATOR_TASK_IDLE_MINUTES: z.coerce.number().positive().default(30),
  COORDINATOR_TOOL_TIMEOUT_MINUTES: z.coerce.number().positive().default(10),
  COORDINATOR_DESKTOP_TOOLS: z.enum(["on", "off"]).default("on"),
  COORDINATOR_IMAGE_RETENTION_DAYS: z.coerce.number().positive().default(7),
  WHISPER_LOCAL_URL: z.url({ protocol: /^https?$/ }).default("http://127.0.0.1:7777"),
  CODEX_HOME: z.string().min(1).default(join(homedir(), ".codex")),
  CLAUDE_CONFIG_DIR: z.string().min(1).optional(),
  CLAUDE_SECOND_CONFIG_DIR: z.string().min(1).default(join(homedir(), ".claude-second")),
});

export interface Config {
  readonly initialProjectDir: string | null;
  readonly dashboardToken: string | undefined;
  readonly host: string;
  readonly port: number;
  readonly devOrigin: string | undefined;
  readonly databasePath: string;
  readonly imagesDir: string;
  readonly attachmentsDir: string;
  readonly notesFile: string;
  readonly accessFile: string;
  readonly imageRetentionMs: number;
  readonly dashboardDir: string;
  readonly maxDepth: number;
  readonly taskIdleMs: number;
  readonly toolTimeoutMs: number;
  readonly desktopTools: boolean;
  readonly codexHome: string;
  readonly whisperLocalUrl: string;
  readonly claudeAccounts: ClaudeAccountPaths;
}

export function loadConfig(environment: NodeJS.ProcessEnv): Config {
  const result = environmentSchema.safeParse(environment);
  if (!result.success) throw new Error(`Invalid configuration\n${z.prettifyError(result.error)}`);
  const parsed = result.data;
  return {
    initialProjectDir: parsed.COORDINATOR_PROJECT_DIR ? resolve(parsed.COORDINATOR_PROJECT_DIR) : null,
    dashboardToken: parsed.DISPATCH_DASHBOARD_TOKEN,
    host: parsed.COORDINATOR_HOST,
    port: parsed.COORDINATOR_PORT,
    devOrigin: parsed.COORDINATOR_DEV_ORIGIN,
    databasePath: resolve(parsed.COORDINATOR_DB),
    imagesDir: join(dirname(resolve(parsed.COORDINATOR_DB)), "images"),
    attachmentsDir: join(dirname(resolve(parsed.COORDINATOR_DB)), "attachments"),
    notesFile: join(dirname(resolve(parsed.COORDINATOR_DB)), "agent-notes.md"),
    accessFile: join(dirname(resolve(parsed.COORDINATOR_DB)), "access.json"),
    imageRetentionMs: parsed.COORDINATOR_IMAGE_RETENTION_DAYS * 86_400_000,
    dashboardDir: resolve(parsed.COORDINATOR_DASHBOARD_DIR),
    maxDepth: parsed.COORDINATOR_MAX_DEPTH,
    taskIdleMs: parsed.COORDINATOR_TASK_IDLE_MINUTES * 60_000,
    toolTimeoutMs: parsed.COORDINATOR_TOOL_TIMEOUT_MINUTES * 60_000,
    desktopTools: parsed.COORDINATOR_DESKTOP_TOOLS === "on",
    codexHome: resolve(parsed.CODEX_HOME),
    whisperLocalUrl: parsed.WHISPER_LOCAL_URL,
    claudeAccounts: {
      mainDir: parsed.CLAUDE_CONFIG_DIR ? resolve(parsed.CLAUDE_CONFIG_DIR) : join(homedir(), ".claude"),
      mainGlobalConfig: parsed.CLAUDE_CONFIG_DIR ? join(resolve(parsed.CLAUDE_CONFIG_DIR), ".claude.json") : join(homedir(), ".claude.json"),
      secondDir: resolve(parsed.CLAUDE_SECOND_CONFIG_DIR),
      stateFile: join(dirname(resolve(parsed.COORDINATOR_DB)), "claude-account.json"),
      apiKeyFile: join(dirname(resolve(parsed.COORDINATOR_DB)), "claude-api-key.txt"),
    },
  };
}
