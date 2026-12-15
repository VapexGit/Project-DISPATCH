import { type IncomingMessage, type Server, type ServerResponse, createServer } from "node:http";
import { AgentRunError, CommandMissingError, ConflictError, DomainError, LockHeldError, NotFoundError, SpeechServiceError, UnsupportedMediaTypeError, UntrustedProjectError } from "../domain/errors.js";
import type { Logger } from "../domain/ports.js";
import type { McpHandler } from "../mcp/handler.js";
import { type ApiDependencies, handleApi } from "./api.js";
import type { ImageHandler } from "./images.js";
import { streamEvents } from "./event-stream.js";
import type { LiveFeed } from "../services/live-feed.js";
import { sendJson } from "./respond.js";
import type { StaticHandler } from "./static.js";

export interface HttpDependencies {
  readonly authorize: (header: string | undefined, mcp: boolean, taskId: string | null) => boolean;
  readonly startupProof: string;
  readonly api: ApiDependencies;
  readonly handleMcp: McpHandler;
  readonly serveStatic: StaticHandler;
  readonly serveImage: ImageHandler;
  readonly logger: Logger;
  readonly live: LiveFeed;
  readonly localHosts: ReadonlySet<string>;
  readonly devOrigin?: string | undefined;
}

const mcpPath = /^\/mcp\/([^/]+)$/;

function statusFor(error: DomainError): number {
  if (error instanceof NotFoundError) return 404;
  if (error instanceof UntrustedProjectError) return 403;
  if (error instanceof ConflictError) return 409;
  if (error instanceof UnsupportedMediaTypeError) return 415;
  if (error instanceof LockHeldError) return 423;
  if (error instanceof AgentRunError || error instanceof CommandMissingError) return 502;
  if (error instanceof SpeechServiceError) return 503;
  return 400;
}

export function authorizeRequest(passwordHeader: string, tasks: ApiDependencies["tasks"]): HttpDependencies["authorize"] {
  return (header, mcp, taskId) => mcp ? !!taskId && tasks.authenticates(taskId, header) : header === passwordHeader;
}

export function isLocalRequest(
  host: string | undefined,
  origin: string | undefined,
  localPort: number | undefined,
  localHosts: ReadonlySet<string>,
  devOrigin?: string,
): boolean {
  const authority = host ? URL.parse(`http://${host}`) : null;
  if (!authority || !localHosts.has(authority.hostname)) return false;
  if (origin === undefined || origin === devOrigin) return true;
  return Number(authority.port || 80) === localPort && origin === authority.origin;
}

async function route(request: IncomingMessage, response: ServerResponse, deps: HttpDependencies): Promise<void> {
  if (!isLocalRequest(request.headers.host, request.headers.origin, request.socket.localPort, deps.localHosts, deps.devOrigin)) {
    return sendJson(response, 403, { error: "Only local pages and agents can use this server" });
  }

  const url = new URL(request.url ?? "/", "http://localhost");

  response.setHeader("X-Frame-Options", "DENY");
  response.setHeader("Cache-Control", "no-store");
  if (url.pathname === "/health") {
    response.setHeader("X-Dispatch-Instance", deps.startupProof);
    return sendJson(response, 200, { ok: true });
  }
  const agent = mcpPath.exec(url.pathname)?.[1];
  const taskId = url.searchParams.get("task");
  if (!deps.authorize(request.headers.authorization, !!agent, taskId)) {
    if (!agent) response.setHeader("WWW-Authenticate", 'Basic realm="Dispatch"');
    return sendJson(response, 401, { error: "Dispatch authentication required" });
  }

  if (url.pathname === "/api/image" && request.method === "GET") {
    return deps.serveImage(url.searchParams.get("path"), response);
  }

  if (url.pathname === "/api/events/stream" && request.method === "GET") {
    return streamEvents(request, response, url, deps.api.feed, deps.live);
  }

  if (url.pathname.startsWith("/api/")) {
    return handleApi(request, response, url, deps.api);
  }

  if (agent) {
    if (request.method !== "POST") return sendJson(response, 405, { error: "Method not allowed" });
    const caller = deps.api.tasks.callerFor(agent, taskId);
    return deps.handleMcp(request, response, caller);
  }

  if (request.method === "GET") return deps.serveStatic(url.pathname, response);

  sendJson(response, 404, { error: "Not found" });
}

export function createHttpServer(deps: HttpDependencies): Server {
  return createServer((request, response) => {
    route(request, response, deps).catch((error: unknown) => {
      if (response.headersSent) return;
      if (error instanceof DomainError) return sendJson(response, statusFor(error), { error: error.message });
      deps.logger.error("request failed", { error: error instanceof Error ? error.message : String(error) });
      sendJson(response, 500, { error: "Internal error" });
    });
  });
}
