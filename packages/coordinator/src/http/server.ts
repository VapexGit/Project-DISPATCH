import { type IncomingMessage, type Server, type ServerResponse, createServer } from "node:http";
import { DomainError, NotFoundError } from "../domain/errors.js";
import type { Logger } from "../domain/ports.js";
import type { McpHandler } from "../mcp/handler.js";
import type { TaskService } from "../services/task-service.js";

export interface HttpDependencies {
  readonly tasks: TaskService;
  readonly handleMcp: McpHandler;
  readonly logger: Logger;
}

const mcpPath = /^\/mcp\/([^/]+)$/;

function sendJson(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
}

async function route(request: IncomingMessage, response: ServerResponse, deps: HttpDependencies): Promise<void> {
  const url = new URL(request.url ?? "/", "http://localhost");

  if (url.pathname === "/health") return sendJson(response, 200, { ok: true });

  const agent = mcpPath.exec(url.pathname)?.[1];
  if (!agent) return sendJson(response, 404, { error: "Not found" });
  if (request.method !== "POST") return sendJson(response, 405, { error: "Method not allowed" });

  const caller = deps.tasks.callerFor(agent, url.searchParams.get("task"));
  await deps.handleMcp(request, response, caller);
}

export function createHttpServer(deps: HttpDependencies): Server {
  return createServer((request, response) => {
    route(request, response, deps).catch((error: unknown) => {
      if (response.headersSent) return;
      if (error instanceof DomainError) {
        return sendJson(response, error instanceof NotFoundError ? 404 : 400, { error: error.message });
      }
      deps.logger.error("request failed", { error: error instanceof Error ? error.message : String(error) });
      sendJson(response, 500, { error: "Internal error" });
    });
  });
}
