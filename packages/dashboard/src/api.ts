import { z } from "zod";
import { type Attachment, promptAttachments } from "./attachments";
import type { EditorContext } from "./editor-selection";
import { setWindowProject, windowProject, windowProjectHeader } from "./window-project";

export const taskSchema = z.object({
  id: z.string(),
  agent: z.string(),
  prompt: z.string(),
  title: z.string().nullable(),
  requestedBy: z.string(),
  parentId: z.string().nullable(),
  continuesId: z.string().nullable(),
  sessionId: z.string().nullable(),
  projectDir: z.string().nullable(),
  model: z.string().nullable(),
  effort: z.string().nullable(),
  ranModel: z.string().nullable(),
  ranEffort: z.string().nullable(),
  usage: z
    .object({
      input: z.number(),
      output: z.number(),
      subagents: z.record(z.string(), z.number()).optional(),
      context: z.object({ used: z.number(), limit: z.number() }).optional(),
    })
    .nullable(),
  depth: z.number(),
  status: z.enum(["queued", "running", "succeeded", "failed"]),
  result: z.string().nullable(),
  error: z.string().nullable(),
  createdAt: z.string(),
  startedAt: z.string().nullable(),
  finishedAt: z.string().nullable(),
});

export type Task = z.infer<typeof taskSchema>;

export type TaskStatus = Task["status"];

export type TokenUsage = NonNullable<Task["usage"]>;

export const taskEventSchema = z.object({
  id: z.number(),
  taskId: z.string(),
  at: z.string(),
  kind: z.enum(["status", "message", "command", "tool", "file", "diff", "output", "agent", "image", "picture", "question", "answer", "prompt", "notice", "thinking", "alert", "error", "handle"]),
  title: z.string().nullable(),
  text: z.string(),
  ref: z.string().nullable(),
  parent: z.string().nullable(),
});

export type TaskEvent = z.infer<typeof taskEventSchema>;

export type EventKind = TaskEvent["kind"];

const projectSchema = z.object({
  path: z.string(),
  name: z.string(),
  lastOpenedAt: z.string(),
});

export type Project = z.infer<typeof projectSchema>;

const limitWindowSchema = z.object({ usedPercent: z.number(), resetsAt: z.string() });

const agentLimitsSchema = z.object({ session: limitWindowSchema.nullable(), weekly: limitWindowSchema.nullable() });

export type AgentLimits = z.infer<typeof agentLimitsSchema>;

const limitResetSchema = z.object({
  id: z.string(),
  title: z.string(),
  detail: z.string().nullable(),
  left: z.number(),
  expiresAt: z.string().nullable(),
  usableNow: z.boolean(),
});

export type LimitReset = z.infer<typeof limitResetSchema>;

const claudeAccountIdSchema = z.enum(["main", "second", "api"]);

export type ClaudeAccountId = z.infer<typeof claudeAccountIdSchema>;

const codexAccountSchema = z.enum(["main", "second", "api"]);
export type CodexAccount = z.infer<typeof codexAccountSchema>;

const codexAccountsSchema = z.object({
  active: codexAccountSchema,
  accounts: z.array(z.object({ id: codexAccountSchema, name: z.string(), email: z.string().nullable(), keyHint: z.string().nullable() })),
});
export type CodexAccounts = z.infer<typeof codexAccountsSchema>;

const claudeAccountsSchema = z.object({
  active: claudeAccountIdSchema,
  accounts: z.array(z.object({ id: claudeAccountIdSchema, name: z.string(), email: z.string().nullable(), keyHint: z.string().nullable() })),
});

export type ClaudeAccounts = z.infer<typeof claudeAccountsSchema>;

const statusSchema = z.object({
  project: projectSchema.nullable(),
  agents: z.array(z.string()).min(1),
  limits: z.record(z.string(), agentLimitsSchema),
  claudeAccount: claudeAccountsSchema,
  codexAccount: codexAccountsSchema.optional(),
  waitingFor: z.array(z.string()).default([]),
  fullAccess: z.boolean(),
});

const accessSchema = z.object({ fullAccess: z.boolean(), alwaysAllowed: z.array(z.string()) });

export type Access = z.infer<typeof accessSchema>;

const agentSkillSchema = z.object({ name: z.string(), description: z.string(), hint: z.string() });

export type AgentSkill = z.infer<typeof agentSkillSchema>;

const capabilityReportSchema = z.object({
  version: z.string().nullable(),
  latestVersion: z.string().nullable(),
  mcpServers: z.array(z.object({ name: z.string(), status: z.string() })),
  skills: z.array(agentSkillSchema),
  error: z.string().nullable(),
});

export type CapabilityReport = z.infer<typeof capabilityReportSchema>;

const capabilitySnapshotSchema = z.object({
  scannedAt: z.string().nullable(),
  scanning: z.boolean(),
  agents: z.record(z.string(), capabilityReportSchema),
});

export type CapabilitySnapshot = z.infer<typeof capabilitySnapshotSchema>;

export type CoordinatorStatus = z.infer<typeof statusSchema>;

const modelOptionSchema = z.object({ id: z.string(), label: z.string(), efforts: z.array(z.string()) });

export type ModelOption = z.infer<typeof modelOptionSchema>;

const agentModelsSchema = z.object({
  options: z.array(modelOptionSchema),
  defaultModel: z.object({ model: z.string(), label: z.string(), effort: z.string().nullable() }).nullable(),
  defaultEfforts: z.record(z.string(), z.string()),
  labels: z.record(z.string(), z.string()),
});

export type AgentModels = z.infer<typeof agentModelsSchema>;

export const modelChoiceSchema = z.object({ model: z.string().nullable(), effort: z.string().nullable() });

export type ModelChoice = z.infer<typeof modelChoiceSchema>;

export const defaultModelChoice: ModelChoice = { model: null, effort: null };

const fileEntrySchema = z.object({
  name: z.string(),
  path: z.string(),
  type: z.enum(["dir", "file"]),
});

export type FileEntry = z.infer<typeof fileEntrySchema>;

const fileContentSchema = z.object({
  path: z.string(),
  size: z.number(),
  content: z.string().nullable(),
  hash: z.string().nullable(),
  binary: z.boolean(),
  truncated: z.boolean(),
  lockedBy: z.string().nullable(),
});

export type FileContent = z.infer<typeof fileContentSchema>;

const savedFileSchema = z.object({ path: z.string(), size: z.number(), hash: z.string() });

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

const errorSchema = z.object({ error: z.string() });

async function request<T>(path: string, schema: z.ZodType<T>, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  const project = windowProject();
  if (project !== null) headers.set(windowProjectHeader, encodeURIComponent(project));
  const response = await fetch(path, { ...init, headers });
  const body: unknown = await response.json();
  if (!response.ok) {
    throw new ApiError(errorSchema.safeParse(body).data?.error ?? `Request failed (${response.status})`, response.status);
  }
  return schema.parse(body);
}

function send<T>(method: "POST" | "PUT", path: string, schema: z.ZodType<T>, body?: unknown): Promise<T> {
  return request(path, schema, {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body ?? {}),
  });
}

function post<T>(path: string, schema: z.ZodType<T>, body?: unknown): Promise<T> {
  return send("POST", path, schema, body);
}

const query = (path: string) => encodeURIComponent(path);

export const imageUrl = (path: string) => `/api/image?path=${query(path)}`;

function adoptProject(status: CoordinatorStatus): CoordinatorStatus {
  if (windowProject() === null) setWindowProject(status.project?.path ?? null);
  return status;
}

function rememberProject(project: Project): Project {
  setWindowProject(project.path);
  return project;
}

function leaveProject<T>(result: T): T {
  setWindowProject(null);
  return result;
}

export const api = {
  status: () => request("/api/status", statusSchema).then(adoptProject),
  usage: (agent: string) => request(`/api/usage?agent=${query(agent)}`, z.object({ report: z.string() })),
  limitResets: (agent: string) => request(`/api/limit-resets?agent=${query(agent)}`, z.object({ resets: z.array(limitResetSchema) })),
  useLimitReset: (agent: string, id: string) => post("/api/limit-resets/use", z.object({ used: z.boolean(), message: z.string() }), { agent, id }),
  tasks: () => request("/api/tasks", z.array(taskSchema)),
  taskEvents: (taskId: string) => request(`/api/tasks/${query(taskId)}/events`, z.array(taskEventSchema)),
  subagents: () => request("/api/subagents", z.array(taskEventSchema)),
  models: () => request("/api/models", z.record(z.string(), agentModelsSchema)),
  createTask: (agent: string, prompt: string, choice: ModelChoice, attachments: readonly Attachment[], editor: EditorContext | null = null) =>
    post("/api/tasks", taskSchema, { agent, prompt, ...choice, ...promptAttachments(attachments), editor }),
  cancelTask: (taskId: string) => post(`/api/tasks/${query(taskId)}/cancel`, taskSchema),
  stopSubagent: (taskId: string, ref: string) => post(`/api/tasks/${query(taskId)}/subagents/${query(ref)}/stop`, taskSchema),
  followUp: (taskId: string, prompt: string, choice: ModelChoice, attachments: readonly Attachment[], editor: EditorContext | null = null) =>
    post(`/api/tasks/${query(taskId)}/follow-up`, taskSchema, { prompt, ...choice, ...promptAttachments(attachments), editor }),
  answerQuestion: (questionId: string, answers: string[][]) =>
    post(`/api/questions/${query(questionId)}/answer`, z.array(z.object({ question: z.string(), answer: z.array(z.string()) })), {
      answers,
    }),
  saveFile: (path: string, content: string, baseHash: string | null, force = false) =>
    send("PUT", "/api/file", savedFileSchema, { path, content, baseHash, force }),
  files: (path: string) => request(`/api/files?path=${query(path)}`, z.array(fileEntrySchema)),
  file: (path: string) => request(`/api/file?path=${query(path)}`, fileContentSchema),
  projects: () => request("/api/projects", z.array(projectSchema)),
  openProject: (path: string) => post("/api/projects/open", projectSchema, { path }).then(rememberProject),
  createProject: (parent: string, name: string) => post("/api/projects/create", projectSchema, { parent, name }).then(rememberProject),
  closeProject: () => post("/api/projects/close", z.object({ project: z.null() })).then(leaveProject),
  forgetProject: (path: string) => post("/api/projects/forget", z.array(projectSchema), { path }),
  capabilities: () => request("/api/capabilities", capabilitySnapshotSchema),
  refreshCapabilities: () => post("/api/capabilities/refresh", capabilitySnapshotSchema),
  updateAgent: (agent: string) => post("/api/agents/update", capabilitySnapshotSchema, { agent }),
  briefing: () => request("/api/briefing", z.object({ text: z.string() })),
  access: () => request("/api/access", accessSchema),
  setFullAccess: (fullAccess: boolean) => send("PUT", "/api/access", accessSchema, { fullAccess }),
  forgetApproval: (entry: string) => post("/api/access/forget", accessSchema, { entry }),
  notes: () => request("/api/notes", z.object({ text: z.string() })),
  saveNotes: (text: string) => send("PUT", "/api/notes", z.object({ text: z.string() }), { text }),
  codexAccountIdentity: (account: CodexAccount) => request(`/api/codex-account/identity?account=${query(account)}`, z.object({ email: z.string().nullable() })),
  codexAccountUsage: (account: CodexAccount) => request(`/api/codex-account/usage?account=${query(account)}`, z.object({ report: z.string() })),
  saveCodexApiKey: (key: string) => post("/api/codex-account/api-key", codexAccountsSchema, { key }),
  removeCodexApiKey: () => post("/api/codex-account/api-key/remove", codexAccountsSchema),
  renameCodexAccount: (account: CodexAccount, name: string) => post("/api/codex-account/rename", codexAccountSchema, { account, name }),
  useCodexAccount: (account: CodexAccount) => post("/api/codex-account/use", codexAccountSchema, { account }),
  signInCodexAccount: (account: CodexAccount) => post("/api/codex-account/sign-in", codexAccountSchema, { account }),
  useClaudeAccount: (account: ClaudeAccountId) => post("/api/claude-account/use", claudeAccountsSchema, { account }),
  signInClaudeAccount: (account: ClaudeAccountId) => post("/api/claude-account/sign-in", claudeAccountsSchema, { account }),
  renameClaudeAccount: (account: ClaudeAccountId, name: string) => post("/api/claude-account/rename", claudeAccountsSchema, { account, name }),
  saveClaudeApiKey: (key: string) => post("/api/claude-account/api-key", claudeAccountsSchema, { key }),
  removeClaudeApiKey: () => post("/api/claude-account/api-key/remove", claudeAccountsSchema),
  claudeAccountUsage: (account: ClaudeAccountId) => request(`/api/claude-account/usage?account=${query(account)}`, z.object({ report: z.string() })),
};
