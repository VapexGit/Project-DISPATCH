import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { type Approval, allowed } from "../domain/access.js";
import type { AgentRegistry } from "../domain/agent-registry.js";
import type { DesktopControl } from "../domain/desktop.js";
import type { Caller } from "../domain/caller.js";
import type { Approvals } from "../domain/ports.js";
import { DesktopError, DomainError } from "../domain/errors.js";
import { resourceSchema } from "../domain/lock.js";
import { answersSchema, questionsSchema } from "../domain/question.js";
import { type Task, modelSettingSchema, taskStatusSchema } from "../domain/task.js";
import type { LockService } from "../services/lock-service.js";
import type { QuestionService } from "../services/question-service.js";
import type { TaskService } from "../services/task-service.js";
import type { WaitService } from "../services/wait-service.js";
import { registerDesktopTools, withDesktopConsent } from "./desktop-tools.js";
import { claudePermissionReply, claudePermissionSubject, permissionPromptInput } from "./permission-prompt.js";

export interface ToolServices {
  readonly agents: AgentRegistry;
  readonly tasks: TaskService;
  readonly locks: LockService;
  readonly questions: QuestionService;
  readonly waits: WaitService;
  readonly approvals: Approvals;
  readonly briefingFor: (caller: Caller) => string;
  readonly desktop: DesktopControl | null;
}

export async function respond(action: () => unknown): Promise<CallToolResult> {
  try {
    return { content: [{ type: "text", text: JSON.stringify(await action(), null, 2) }] };
  } catch (error) {
    if (error instanceof DomainError) return { isError: true, content: [{ type: "text", text: error.message }] };
    throw error;
  }
}

const promptPreviewLength = 200;

function summarize(task: Task) {
  return {
    taskId: task.id,
    agent: task.agent,
    requestedBy: task.requestedBy,
    prompt: task.prompt.slice(0, promptPreviewLength),
    projectDir: task.projectDir,
    status: task.status,
    createdAt: task.createdAt,
    finishedAt: task.finishedAt,
  };
}

export function registerTools(server: McpServer, services: ToolServices, caller: Caller): void {
  const withWaitingQuestions = (task: Task) => {
    const waitingQuestions = services.questions.agentQuestionsFrom(task.id);
    return waitingQuestions.length > 0 ? { ...task, waitingQuestions } : task;
  };

  server.registerTool(
    "get_workflow",
    {
      description:
        "Read the Dispatch workflow briefing: how the agents work together, the locking rules, and the MCP servers and skills each agent has.",
    },
    () => ({ content: [{ type: "text", text: services.briefingFor(caller) }] }),
  );

  server.registerTool(
    "delegate_task",
    {
      description:
        "Queue a task for another agent. Returns a taskId immediately; wait_for blocks until it finishes, and get_task_result reads the outcome. The prompt must be self-contained because the other agent starts with no context. model and effort are optional and take the names that agent's CLI accepts (Claude: fable, opus, sonnet, haiku with effort low to max); leave them out for the agent's default.",
      inputSchema: {
        agent: z.enum(services.agents.ids()),
        prompt: z.string().min(1),
        model: modelSettingSchema.optional(),
        effort: modelSettingSchema.optional(),
      },
    },
    ({ agent, prompt, model, effort }) =>
      respond(() => summarize(services.tasks.delegate(caller, agent, prompt, { model: model ?? null, effort: effort ?? null }))),
  );

  server.registerTool(
    "follow_up_task",
    {
      description:
        "Send another message to a task you delegated, in the same session, so the other agent keeps everything it already knows. Use it to ask for changes or a next step instead of delegating from scratch. If that turn is still running, the agent takes the message straight away; otherwise it becomes the next turn. Returns the turn that will handle it: poll get_task_result with that taskId.",
      inputSchema: { taskId: z.string().min(1), prompt: z.string().min(1) },
    },
    ({ taskId, prompt }) => respond(() => summarize(services.tasks.followUpBy(caller, taskId, prompt))),
  );

  server.registerTool(
    "message_session",
    {
      description:
        "Send a short message to another Dispatch session, of either agent, without handing it a task: for example that you finished something it is waiting on, or a question about its work. Find sessions with list_tasks. The message names you and your taskId so it can answer the same way. delivery in the result: delivered (the running turn has it now), new-turn (Dispatch starts a turn with it: right away for a finished session, or after a running turn that can't take messages, such as one changing model) or next-turn (it is read with the turn already queued, or when the user continues a session they stopped). Because a message wakes a finished session, don't send one only to acknowledge or thank.",
      inputSchema: { taskId: z.string().min(1), message: z.string().trim().min(1).max(4000) },
    },
    ({ taskId, message }) => respond(() => ({ taskId, delivery: services.tasks.message(caller, taskId, message) })),
  );

  server.registerTool(
    "cancel_task",
    {
      description: "Stop a task you delegated that is queued or running, for example when it went the wrong way or is no longer needed.",
      inputSchema: { taskId: z.string().min(1) },
    },
    ({ taskId }) => respond(() => summarize(services.tasks.cancelBy(caller, taskId))),
  );

  server.registerTool(
    "get_task_result",
    {
      description: "Get a delegated task's status, and its result or error once it has finished.",
      inputSchema: { taskId: z.string().min(1) },
    },
    ({ taskId }) => respond(() => withWaitingQuestions(services.tasks.get(taskId))),
  );

  server.registerTool(
    "wait_for",
    {
      description:
        "Wait for sessions to finish or locks to be free, instead of polling get_task_result or sleeping. Only Dispatch sessions and locks: your own CLI's subagents and background commands report back to you on their own when you end your turn. A session (pass any of its turns' taskIds) has finished when its latest turn, follow-ups included, has succeeded or failed. A lock is free when no other session holds it. until any (the default) returns as soon as one of them is done, all once every one is. The wait also ends early when a message reaches you, such as a question from the session you wait on or a reply from the user, and after timeoutSeconds. ended in the result says why: done, message or timeout; call again to keep waiting. tasks holds each session's latest turn with its result or error, and waitingQuestions if it is waiting on an answer; locks holds each lock's holder, or free: true.",
      inputSchema: {
        taskIds: z.array(z.string().min(1)).max(20).default([]),
        locks: z.array(resourceSchema).max(20).default([]),
        until: z.enum(["any", "all"]).default("any"),
        timeoutSeconds: z.number().int().min(1).max(3600).default(600),
      },
    },
    ({ taskIds, locks, until, timeoutSeconds }, extra) =>
      respond(async () => {
        const outcome = await services.waits.waitFor(caller, { taskIds, locks, until, timeoutMs: timeoutSeconds * 1000 }, extra.signal);
        return { ...outcome, tasks: outcome.tasks.map(withWaitingQuestions) };
      }),
  );

  server.registerTool(
    "list_tasks",
    {
      description: "List recent tasks in your project, newest first. Pass allProjects: true to list tasks from every project.",
      inputSchema: {
        status: taskStatusSchema.optional(),
        limit: z.number().int().min(1).max(100).default(20),
        allProjects: z.boolean().default(false),
      },
    },
    ({ status, limit, allProjects }) =>
      respond(() => {
        const projectDir = allProjects ? null : services.tasks.projectDirFor(caller);
        return services.tasks.list({ limit, ...(status ? { status } : {}), ...(projectDir ? { projectDir } : {}) }).map(summarize);
      }),
  );

  server.registerTool(
    "acquire_lock",
    {
      description:
        "Lease a resource before writing to it. Resources: file:<project-relative or absolute path>, studio:<studio_id>:<instance path>, browser:<profile>, desktop:main. A relative file path belongs to your project, so the same name in another project is a different lock. Calling again while holding the lock renews it. Your locks are released when your turn ends. If another session holds it, the call fails; release_lock can take it over.",
      inputSchema: { resource: resourceSchema, ttlSeconds: z.number().int().min(1).max(3600).default(600) },
    },
    ({ resource, ttlSeconds }) => respond(() => services.locks.acquire(caller, resource, ttlSeconds)),
  );

  server.registerTool(
    "list_locks",
    {
      description:
        "List the locks held right now in your project, with each holder (agent:taskId, or just the agent for a session Dispatch doesn't run) and when it expires. studio:, browser: and desktop: locks are shared by every project, so they are always listed. Pass allProjects: true to also list file locks in other projects.",
      inputSchema: { allProjects: z.boolean().default(false) },
    },
    ({ allProjects }) => respond(() => services.locks.active(caller, allProjects)),
  );

  server.registerTool(
    "release_lock",
    {
      description:
        "Release a resource lock. Any agent can release any lock. For a lock another session holds, reason is required: say what you are about to do, and that session is sent it. holderNotice in the result says what happened to the message: delivered (the session has it now), next-turn (it gets it when it next runs), unreachable (a session Dispatch doesn't run, which can't be messaged) or null (the lock was yours).",
      inputSchema: { resource: resourceSchema, reason: z.string().trim().min(1).optional() },
    },
    ({ resource, reason }) =>
      respond(() => ({ released: resource, holderNotice: services.locks.release(caller, resource, reason) })),
  );

  server.registerTool(
    "ask_user",
    {
      description:
        "Ask the user 1-4 questions in the Dispatch app and wait for the answers. Each question offers 2-4 options to pick from, or several to tick when multiSelect is true, and the user can always write their own answer instead. Leave options out for an open question the user answers in their own words. Use it when a decision is genuinely the user's to make.",
      inputSchema: { questions: questionsSchema },
    },
    ({ questions }, extra) => respond(() => services.questions.ask(caller, questions, extra.signal)),
  );

  server.registerTool(
    "ask_agent",
    {
      description:
        "Ask another Dispatch session 1-4 questions and wait for its answers, the way ask_user asks the user. Leave taskId out to ask the session that delegated your task, such as the planner that gave you this work; pass a taskId to ask another session. Each question offers 2-4 options, or none for an open question. The session gets the questions as a message, and a finished session starts a new turn to answer them with answer_question. The user can also answer in the Dispatch app.",
      inputSchema: { questions: questionsSchema, taskId: z.string().min(1).optional() },
    },
    ({ questions, taskId }, extra) =>
      respond(() => {
        const targetId = taskId ?? services.tasks.delegatorOf(caller);
        const target = services.tasks.get(targetId);
        return services.questions.askAgent(caller, { agent: target.agent, taskId: target.id }, questions, extra.signal, (message) => {
          services.tasks.deliver(caller, targetId, message);
        });
      }),
  );

  server.registerTool(
    "answer_question",
    {
      description:
        "Answer a question another session asked you with ask_agent. answers holds one list per question, in order: the option labels you pick (one unless the question lets you tick several) or your own words. The asking session gets the answers straight away.",
      inputSchema: { questionId: z.string().min(1), answers: answersSchema },
    },
    ({ questionId, answers }) => respond(() => services.questions.answerAsAgent(caller, questionId, answers, (target) => services.tasks.isOwnSession(caller, target))),
  );

  server.registerTool(
    "notify_user",
    {
      description:
        "Show the user a short message in your Dispatch transcript without waiting for a reply, with a desktop notification if the app is in the background. Use it for something they should see soon, such as a long job finishing or a step they need to do by hand.",
      inputSchema: { message: z.string().trim().min(1).max(500) },
    },
    ({ message }) => respond(() => services.questions.alert(caller, message)),
  );

  server.registerTool(
    "permission_prompt",
    {
      description: "Dispatch's own permission check. Claude Code calls it before a tool runs while the user has full access off. Never call it yourself.",
      inputSchema: permissionPromptInput,
    },
    async ({ tool_name, input }, extra) => {
      const subject = claudePermissionSubject(tool_name, input);
      const denied: Approval = { allowed: false, said: null };
      const approval = subject ? await services.approvals.decide(caller, subject, extra.signal).catch(() => denied) : allowed;
      return { content: [{ type: "text", text: JSON.stringify(claudePermissionReply(approval, input)) }] };
    },
  );

  if (services.desktop) {
    registerDesktopTools(server, withDesktopConsent(services.desktop, async (action, requestSignal) => {
      const signal = AbortSignal.any([requestSignal, services.tasks.signalFor(caller)]);
      if (services.approvals.fullAccess()) return signal;
      const [reply] = await services.questions.ask(caller, [{
        header: "Desktop permission",
        question: `Allow ${caller.agent} to ${action}? This applies once. Screen and window data may be sent to the provider.`,
        options: [{ label: "Deny" }, { label: "Allow once" }],
        multiSelect: false,
      }], signal);
      signal.throwIfAborted();
      if (reply?.answer.length !== 1 || reply.answer[0] !== "Allow once") throw new DesktopError("Desktop access denied");
      return signal;
    }));
  }
}
