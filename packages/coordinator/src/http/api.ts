import { useLimitResetBody } from "../domain/limit-resets.js";
import { type CodexAccounts, codexAccountIdSchema, codexApiKeySchema, codexNameSchema, codexProfileSchema } from "../services/codex-accounts.js";
import type { IncomingMessage, ServerResponse } from "node:http";
import { isAbsolute } from "node:path";
import { z } from "zod";
import type { AgentRegistry } from "../domain/agent-registry.js";
import type { Caller } from "../domain/caller.js";
import { claudeAccountIdSchema, claudeAccountNameSchema, claudeApiKeySchema, claudeSubscriptionIdSchema } from "../domain/claude-account.js";
import { type EditorContext, editorContextSchema, withEditorContext } from "../domain/editor-context.js";
import { ConflictError, InvalidRequestError, LockHeldError, NotFoundError, UnsupportedMediaTypeError } from "../domain/errors.js";
import { describeLimits } from "../domain/limits.js";
import { learnModels } from "../domain/models.js";
import { answersSchema } from "../domain/question.js";
import type { AttachmentStore, ImageStore, NotesStore, SpeechToText } from "../domain/ports.js";
import { type PromptFiles, type PromptImages, modelSettingSchema, promptFilesSchema, promptImagesSchema, withAttachedFiles } from "../domain/task.js";
import type { ClaudeAccounts } from "../services/claude-accounts.js";
import type { CapabilityService } from "../services/capability-service.js";
import type { EventFeed } from "../services/event-feed.js";
import type { LimitTracker } from "../services/limit-tracker.js";
import type { LockService } from "../services/lock-service.js";
import type { ProjectService } from "../services/project-service.js";
import type { ApprovalService } from "../services/approval-service.js";
import type { QuestionService } from "../services/question-service.js";
import type { TaskService } from "../services/task-service.js";
import type { WaitService } from "../services/wait-service.js";
import { decodePath, sendJson } from "./respond.js";

export interface ApiDependencies {
  readonly agents: AgentRegistry;
  readonly tasks: TaskService;
  readonly projects: ProjectService;
  readonly capabilities: CapabilityService;
  readonly locks: LockService;
  readonly questions: QuestionService;
  readonly waits: WaitService;
  readonly feed: EventFeed;
  readonly images: ImageStore;
  readonly attachments: AttachmentStore;
  readonly notes: NotesStore;
  readonly briefing: (projectDir: string | null) => string;
  readonly limits: LimitTracker;
  readonly codexAccounts?: CodexAccounts;
  readonly claudeAccounts: ClaudeAccounts;
  readonly approvals: ApprovalService;
  readonly speech: SpeechToText;
}

const saveFileBody = z.object({
  path: z.string().min(1),
  content: z.string(),
  baseHash: z.string().min(1),
  overrideLock: z.boolean().default(false),
  overwrite: z.boolean().default(false),
});

const userCaller: Caller = { agent: "user", taskId: null };
const maxBodyBytes = 1_000_000;
const maxPromptBodyBytes = 100_000_000;
const taskListLimit = 100;
const recentProjectLimit = 8;
const eventPageLimit = 500;
const modelRunLimit = 500;
const usageTimeoutMs = 60_000;
const taskPath = /^\/tasks\/([^/]+)(\/events|\/cancel|\/withdraw)?$/;
const afterSchema = z.coerce.number().int().min(0);
const projectFolder = z.string().refine(isAbsolute, "Choose an absolute folder path");
const pathBody = z.object({ path: z.string().min(1) });
const accountBody = z.object({ account: claudeAccountIdSchema });
const subscriptionBody = z.object({ account: claudeSubscriptionIdSchema });
const apiKeyBody = z.object({ key: claudeApiKeySchema });
const renameAccountBody = z.object({ account: claudeAccountIdSchema, name: claudeAccountNameSchema });
const imageOnlyPrompt = "[Image]";
const notesBody = z.object({ text: z.string().max(20_000) });
const fullAccessBody = z.object({ fullAccess: z.boolean() });
const forgetBody = z.object({ entry: z.string().min(1) });
const transcribeBody = z.object({ audio: z.base64().min(1) });
const promptFields = { prompt: z.string().trim().default(""), images: promptImagesSchema.default([]), files: promptFilesSchema.default([]), editor: editorContextSchema.default(null) };
const projectHeader = "x-dispatch-project";

function decodeHeader(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    throw new InvalidRequestError(`The ${projectHeader} header must be URI-encoded`);
  }
}

function projectOf(request: IncomingMessage, deps: ApiDependencies): string | null {
  const header = request.headers[projectHeader];
  return deps.projects.chosenPath(typeof header === "string" ? decodeHeader(header) : undefined);
}

async function readJson(request: IncomingMessage, maxBytes = maxBodyBytes): Promise<unknown> {
  const mediaType = request.headers["content-type"]?.split(";", 1)[0]?.trim().toLowerCase();
  if (mediaType !== "application/json") throw new UnsupportedMediaTypeError("Content-Type must be application/json");
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > maxBytes) throw new InvalidRequestError("Request body is too large");
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new InvalidRequestError("Request body must be JSON");
  }
}

function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) throw new InvalidRequestError(z.prettifyError(result.error));
  return result.data;
}

interface PromptBody {
  readonly prompt: string;
  readonly images: PromptImages;
  readonly files: PromptFiles;
  readonly editor: EditorContext;
}

function promptText({ prompt, images, files }: PromptBody): string {
  if (prompt || files.length > 0) return prompt;
  if (images.length === 0) throw new InvalidRequestError("A message needs text, an image or a file");
  return imageOnlyPrompt;
}

function promptWithFiles(body: PromptBody, deps: ApiDependencies): string {
  const text = withEditorContext(promptText(body), body.editor);
  return withAttachedFiles(text, body.files.map((file) => deps.attachments.save(file.name, file.data)));
}

function saveImages(images: PromptImages, deps: ApiDependencies): string[] {
  return images.flatMap((image) => deps.images.save(image.data, image.mediaType) ?? []);
}

type Route = (request: IncomingMessage, url: URL, deps: ApiDependencies) => Promise<unknown> | unknown;

const codexAccountBody = z.object({ account: codexAccountIdSchema });

function codexAccounts(deps: ApiDependencies): CodexAccounts {
  if (!deps.codexAccounts) throw new InvalidRequestError("Codex accounts are unavailable.");
  return deps.codexAccounts;
}

const routes: Readonly<Record<string, Route>> = {
  "GET /status": async (request, _url, deps) => {
    const projectDir = projectOf(request, deps);
    const claudeAccount = await deps.claudeAccounts.snapshot();
    const inProject = (id: string) => deps.tasks.get(id).projectDir === projectDir;
    const waitingOnAgent = new Set([...deps.waits.waitingOnAgentTaskIds(), ...deps.questions.waitingOnAgentTaskIds()]);
    return {
      project: deps.projects.project(projectDir),
      agents: deps.agents.ids(),
      limits: deps.limits.all(),
      codexAccount: deps.codexAccounts?.snapshot(),
      claudeAccount,
      waitingFor: deps.questions.waitingTaskIds().filter(inProject),
      waitingOnAgent: [...waitingOnAgent].filter(inProject),
      fullAccess: deps.approvals.fullAccess(),
    };
  },
  "GET /codex-account/identity": async (_request, url, deps) => ({
    email: await codexAccounts(deps).identity(parse(codexProfileSchema, url.searchParams.get("account")), AbortSignal.timeout(usageTimeoutMs)),
  }),
  "GET /codex-account/usage": async (_request, url, deps) => ({
    report: await codexAccounts(deps).usage(parse(codexProfileSchema, url.searchParams.get("account")), AbortSignal.timeout(usageTimeoutMs)),
  }),
  "POST /codex-account/api-key": async (request, _url, deps) => {
    const accounts = codexAccounts(deps);
    accounts.saveApiKey(parse(z.object({ key: codexApiKeySchema }), await readJson(request)).key);
    return accounts.snapshot();
  },
  "POST /codex-account/api-key/remove": async (_request, _url, deps) => {
    const accounts = codexAccounts(deps);
    accounts.removeApiKey();
    return accounts.snapshot();
  },
  "POST /codex-account/use": async (request, _url, deps) => {
    const accounts = codexAccounts(deps);
    const { account } = parse(codexAccountBody, await readJson(request));
    if (account !== "api" && !(await accounts.identity(account, AbortSignal.timeout(usageTimeoutMs)))) throw new InvalidRequestError("Sign in to this account first.");
    return accounts.use(account);
  },
  "POST /codex-account/sign-in": async (request, _url, deps) => {
    const accounts = codexAccounts(deps);
    await accounts.signIn(parse(z.object({ account: codexProfileSchema }), await readJson(request)).account);
    return accounts.snapshot().active;
  },
  "POST /codex-account/rename": async (request, _url, deps) => {
    const { account, name } = parse(codexAccountBody.extend({ name: codexNameSchema }), await readJson(request));
    codexAccounts(deps).rename(account, name);
    return account;
  },
  "POST /claude-account/use": async (request, _url, deps) =>
    deps.claudeAccounts.use(parse(accountBody, await readJson(request)).account),
  "POST /claude-account/sign-in": async (request, _url, deps) => {
    await deps.claudeAccounts.signIn(parse(subscriptionBody, await readJson(request)).account);
    return deps.claudeAccounts.snapshot();
  },
  "POST /claude-account/rename": async (request, _url, deps) => {
    const { account, name } = parse(renameAccountBody, await readJson(request));
    return deps.claudeAccounts.rename(account, name);
  },
  "POST /claude-account/api-key": async (request, _url, deps) => deps.claudeAccounts.saveApiKey(parse(apiKeyBody, await readJson(request)).key),
  "POST /claude-account/api-key/remove": async (_request, _url, deps) => deps.claudeAccounts.removeApiKey(),
  "GET /claude-account/usage": async (_request, url, deps) => ({
    report: await deps.claudeAccounts.usage(parse(claudeSubscriptionIdSchema, url.searchParams.get("account")), AbortSignal.timeout(usageTimeoutMs)),
  }),
  "GET /usage": async (_request, url, deps) => {
    const agent = deps.agents.get(parse(z.string().min(1), url.searchParams.get("agent")));
    const report = await agent.usageReport(AbortSignal.timeout(usageTimeoutMs));
    return { report: report ?? describeLimits(agent.id, deps.limits.of(agent.id)) };
  },
  "GET /limit-resets": async (_request, url, deps) => {
    const agent = deps.agents.get(parse(z.string().min(1), url.searchParams.get("agent")));
    if (!agent.limitResets) throw new NotFoundError("Use the provider CLI for limit resets");
    return { resets: await agent.limitResets(AbortSignal.timeout(usageTimeoutMs)) };
  },
  "POST /limit-resets/use": async (request, _url, deps) => {
    const body = parse(useLimitResetBody, await readJson(request));
    const agent = deps.agents.get(body.agent);
    if (!agent.useLimitReset) throw new NotFoundError("Use the provider CLI for limit resets");
    const outcome = await agent.useLimitReset(body.id, AbortSignal.timeout(usageTimeoutMs));
    if (outcome.used) deps.limits.clear(body.agent);
    return outcome;
  },
  "GET /projects": (_request, _url, deps) => deps.projects.recent(recentProjectLimit),
  "POST /projects/open": async (request, _url, deps) => {
    const body = parse(z.object({ path: projectFolder, trusted: z.literal(true).optional() }), await readJson(request));
    const project = body.trusted ? await deps.projects.open(body.path) : await deps.projects.reopen(body.path);
    deps.tasks.resumeQueued();
    return project;
  },
  "POST /projects/create": async (request, _url, deps) => {
    const body = parse(z.object({ parent: projectFolder, name: z.string().min(1), trusted: z.literal(true) }), await readJson(request));
    const project = await deps.projects.create(body.parent, body.name);
    deps.tasks.resumeQueued();
    return project;
  },
  "POST /projects/close": (request, _url, deps) => {
    deps.projects.close(projectOf(request, deps));
    return { project: null };
  },
  "POST /projects/forget": async (request, _url, deps) => {
    deps.projects.forget(parse(pathBody, await readJson(request)).path);
    return deps.projects.recent(recentProjectLimit);
  },
  "GET /capabilities": (_request, _url, deps) => deps.capabilities.current(),
  "POST /capabilities/refresh": (_request, _url, deps) => deps.capabilities.refresh(),
  "POST /agents/update": async (request, _url, deps) => {
    const { agent } = parse(z.object({ agent: z.enum(deps.agents.ids()) }), await readJson(request));
    if (deps.tasks.hasRunningTask(agent)) throw new ConflictError(`${agent} is running a task. Update it once the task finishes.`);
    return deps.capabilities.update(agent);
  },
  "GET /briefing": (request, _url, deps) => ({ text: deps.briefing(projectOf(request, deps)) }),
  "GET /access": (_request, _url, deps) => deps.approvals.state(),
  "POST /stop-all": async (_request, _url, deps) => deps.tasks.stopAll(),
  "POST /speech/transcribe": async (request, _url, deps) => {
    const { audio } = parse(transcribeBody, await readJson(request, maxPromptBodyBytes));
    return { text: await deps.speech.transcribe(Buffer.from(audio, "base64")) };
  },
  "PUT /access": async (request, _url, deps) => deps.approvals.setFullAccess(parse(fullAccessBody, await readJson(request)).fullAccess),
  "POST /access/forget": async (request, _url, deps) => deps.approvals.forget(parse(forgetBody, await readJson(request)).entry),
  "GET /notes": (_request, _url, deps) => ({ text: deps.notes.read() }),
  "PUT /notes": async (request, _url, deps) => {
    const { text } = parse(notesBody, await readJson(request));
    deps.notes.write(text);
    return { text };
  },
  "GET /files": (request, url, deps) => deps.projects.files(projectOf(request, deps)).list(url.searchParams.get("path") ?? ""),
  "GET /file": async (request, url, deps) => {
    const path = parse(z.string().min(1), url.searchParams.get("path"));
    const projectDir = projectOf(request, deps);
    const file = await deps.projects.files(projectDir).read(path);
    return { ...file, lockedBy: deps.locks.heldByOther(userCaller, `file:${path}`, projectDir)?.holder ?? null };
  },
  "PUT /file": async (request, _url, deps) => {
    const body = parse(saveFileBody, await readJson(request));
    const projectDir = projectOf(request, deps);
    const files = deps.projects.files(projectDir);
    const lock = deps.locks.heldByOther(userCaller, `file:${body.path}`, projectDir);
    if (lock && !body.overrideLock) throw new LockHeldError(`${lock.holder} has locked ${body.path} until ${lock.expiresAt}`);
    return files.write(body.path, body.content, body.baseHash, body.overwrite);
  },
  "GET /events": (_request, url, deps) => {
    const after = url.searchParams.get("after");
    return deps.tasks.eventsAfter(after === null ? null : parse(afterSchema, after), eventPageLimit);
  },
  "GET /tasks": (request, url, deps) => {
    const projectDir = projectOf(request, deps);
    if (!projectDir) return [];
    const history = parse(z.literal("all").nullable(), url.searchParams.get("history"));
    if (history === "all") return deps.tasks.list({ projectDir, limit: -1 });
    return deps.tasks.listWithEarlierTurns({ limit: taskListLimit, projectDir }, [
      ...deps.tasks.list({ projectDir, status: "running", limit: -1 }),
      ...deps.tasks.list({ projectDir, status: "queued", limit: -1 }),
    ]);
  },
  "GET /subagents": (request, _url, deps) => {
    const projectDir = projectOf(request, deps);
    return projectDir ? deps.tasks.subagentEvents(projectDir, taskListLimit) : [];
  },
  "GET /models": async (_request, _url, deps) => {
    const runs = deps.tasks.list({ limit: modelRunLimit });
    return Object.fromEntries(
      await Promise.all(
        deps.agents.all().map(async (agent) => {
          const own = runs.filter((task) => task.agent === agent.id);
          const reportedDefault = deps.capabilities.current().agents[agent.id]?.defaultModel ?? null;
          return [agent.id, learnModels(await agent.models(), own, (id) => agent.modelLabel(id), reportedDefault)];
        }),
      ),
    );
  },
  "POST /tasks": async (request, _url, deps) => {
    const body = parse(
      z.object({
        agent: z.enum(deps.agents.ids()),
        ...promptFields,
        model: modelSettingSchema.default(null),
        effort: modelSettingSchema.default(null),
      }),
      await readJson(request, maxPromptBodyBytes),
    );
    const choice = { model: body.model, effort: body.effort };
    return deps.tasks.delegate(userCaller, body.agent, promptWithFiles(body, deps), choice, saveImages(body.images, deps), projectOf(request, deps));
  },
};

function taskRoute(request: IncomingMessage, path: string, deps: ApiDependencies): unknown {
  const [, encodedId, action] = taskPath.exec(path) ?? [];
  if (!encodedId) return undefined;
  const taskId = decodePath(encodedId);
  if (request.method === "GET" && !action) return deps.tasks.get(taskId);
  if (request.method === "GET" && action === "/events") return deps.tasks.eventsFor(taskId);
  if (request.method === "POST" && action === "/withdraw") return deps.tasks.withdraw(taskId);
  if (request.method === "POST" && action === "/cancel") return deps.tasks.cancel(taskId);
  return undefined;
}

async function followUpRoute(request: IncomingMessage, path: string, deps: ApiDependencies): Promise<unknown> {
  const taskId = /^\/tasks\/([^/]+)\/follow-up$/.exec(path)?.[1];
  if (request.method !== "POST" || !taskId) return undefined;
  const body = parse(
    z.object({ ...promptFields, model: modelSettingSchema.optional(), effort: modelSettingSchema.optional(), delivery: z.enum(["steer", "queue"]).optional() }),
    await readJson(request, maxPromptBodyBytes),
  );
  const id = decodePath(taskId);
  const latest = body.delivery === "queue" ? deps.tasks.latestTurn(id).id : id;
  return deps.tasks.followUp(latest, promptWithFiles(body, deps), { model: body.model, effort: body.effort }, saveImages(body.images, deps), userCaller.agent, body.delivery);
}

function stopSubagentRoute(request: IncomingMessage, path: string, deps: ApiDependencies): unknown {
  const [, taskId, ref] = /^\/tasks\/([^/]+)\/subagents\/([^/]+)\/stop$/.exec(path) ?? [];
  if (request.method !== "POST" || !taskId || !ref) return undefined;
  const id = decodePath(taskId);
  deps.tasks.stopSubagent(id, decodePath(ref));
  return deps.tasks.get(id);
}

async function answerRoute(request: IncomingMessage, path: string, deps: ApiDependencies): Promise<unknown> {
  const questionId = /^\/questions\/([^/]+)\/answer$/.exec(path)?.[1];
  if (request.method !== "POST" || !questionId) return undefined;
  const body = parse(z.object({ answers: answersSchema }), await readJson(request));
  return deps.questions.answer(decodePath(questionId), body.answers);
}

export async function handleApi(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  deps: ApiDependencies,
): Promise<void> {
  const path = url.pathname.slice("/api".length);
  const route = routes[`${request.method} ${path}`];
  const result = route
    ? await route(request, url, deps)
    : (taskRoute(request, path, deps) ??
      stopSubagentRoute(request, path, deps) ??
      (await followUpRoute(request, path, deps)) ??
      (await answerRoute(request, path, deps)));
  if (result === undefined) throw new NotFoundError(`No API route for ${request.method} /api${path}`);
  const created = request.method === "POST" && (path === "/tasks" || path.endsWith("/follow-up"));
  sendJson(response, created ? 201 : 200, result);
}
