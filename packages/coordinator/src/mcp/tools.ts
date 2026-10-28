import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import type { AgentRegistry } from "../domain/agent-registry.js";
import type { Caller } from "../domain/caller.js";
import { DomainError } from "../domain/errors.js";
import { resourceSchema } from "../domain/lock.js";
import { type Task, taskStatusSchema } from "../domain/task.js";
import type { LockService } from "../services/lock-service.js";
import type { TaskService } from "../services/task-service.js";

export interface ToolServices {
  readonly agents: AgentRegistry;
  readonly tasks: TaskService;
  readonly locks: LockService;
  readonly briefingFor: (caller: Caller) => string;
}

function respond(action: () => unknown): CallToolResult {
  try {
    return { content: [{ type: "text", text: JSON.stringify(action(), null, 2) }] };
  } catch (error) {
    if (error instanceof DomainError) return { isError: true, content: [{ type: "text", text: error.message }] };
    throw error;
  }
}

function summarize(task: Task) {
  return {
    taskId: task.id,
    agent: task.agent,
    requestedBy: task.requestedBy,
    status: task.status,
    createdAt: task.createdAt,
    finishedAt: task.finishedAt,
  };
}

export function registerTools(server: McpServer, services: ToolServices, caller: Caller): void {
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
        "Queue a task for another agent. Returns a taskId immediately; poll get_task_result for the outcome. The prompt must be self-contained because the other agent starts with no context.",
      inputSchema: { agent: z.enum(services.agents.ids()), prompt: z.string().min(1) },
    },
    ({ agent, prompt }) => respond(() => summarize(services.tasks.delegate(caller, agent, prompt))),
  );

  server.registerTool(
    "get_task_result",
    {
      description: "Get a delegated task's status, and its result or error once it has finished.",
      inputSchema: { taskId: z.string().min(1) },
    },
    ({ taskId }) => respond(() => services.tasks.get(taskId)),
  );

  server.registerTool(
    "list_tasks",
    {
      description: "List recent tasks, newest first.",
      inputSchema: {
        status: taskStatusSchema.optional(),
        limit: z.number().int().min(1).max(100).default(20),
      },
    },
    ({ status, limit }) =>
      respond(() => services.tasks.list(status ? { status, limit } : { limit }).map(summarize)),
  );

  server.registerTool(
    "acquire_lock",
    {
      description:
        "Lease a resource before writing to it. Resources: file:<repo-relative path>, studio:<studio_id>:<instance path>, browser:<profile>. Calling again while holding the lock renews it.",
      inputSchema: { resource: resourceSchema, ttlSeconds: z.number().int().min(1).max(3600).default(600) },
    },
    ({ resource, ttlSeconds }) => respond(() => services.locks.acquire(caller, resource, ttlSeconds)),
  );

  server.registerTool(
    "release_lock",
    {
      description: "Release a resource lock you hold.",
      inputSchema: { resource: resourceSchema },
    },
    ({ resource }) =>
      respond(() => {
        services.locks.release(caller, resource);
        return { released: resource };
      }),
  );
}
