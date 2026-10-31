import { type IncomingMessage, type Server, type ServerResponse, createServer } from "node:http";
import { ConflictError, DomainError, LockHeldError, NotFoundError } from "../domain/errors.js";
import type { Logger } from "../domain/ports.js";
import type { McpHandler } from "../mcp/handler.js";
import { type ApiDependencies, handleApi } from "./api.js";
import type { ImageHandler } from "./images.js";
import { streamEvents } from "./event-stream.js";
import type { LiveFeed } from "../services/live-feed.js";
import { sendJson } from "./respond.js";
import type { StaticHandler } from "./static.js";

export interface HttpDependencies {
  readonly api: ApiDependencies;
  readonly handleMcp: McpHandler;
  readonly serveStatic: StaticHandler;
  readonly serveImage: ImageHandler;
  readonly logger: Logger;
  readonly live: LiveFeed;
  readonly localHosts: ReadonlySet<string>;
}

const mcpPath = /^\/mcp\/([^/]+)$/;

function statusFor(error: DomainError): number {
  if (error instanceof NotFoundError) return 404;
  if (error instanceof ConflictError) return 409;
  if (error instanceof LockHeldError) return 423;
  return 400;
}

function hostnameOf(url: string): string | null {
  return URL.canParse(url) ? new URL(url).hostname : null;
}

export function isLocalRequest(host: string | undefined, origin: string | undefined, localHosts: ReadonlySet<string>): boolean {
  const hostname = host ? hostnameOf(`http://${host}`) : null;
  if (hostname === null || !localHosts.has(hostname)) return false;
  if (origin === undefined) return true;
  const originHost = hostnameOf(origin);
  return originHost !== null && localHosts.has(originHost);
}

async function route(request: IncomingMessage, response: ServerResponse, deps: HttpDependencies): Promise<void> {
  if (!isLocalRequest(request.headers.host, request.headers.origin, deps.localHosts)) {
    return sendJson(response, 403, { error: "Only local pages and agents can use this server" });
  }

  const url = new URL(request.url ?? "/", "http://localhost");

  if (url.pathname === "/health") return sendJson(response, 200, { ok: true });

  if (url.pathname === "/api/image" && request.method === "GET") {
    return deps.serveImage(url.searchParams.get("path"), response);
  }

  if (url.pathname === "/api/events/stream" && request.method === "GET") {
    return streamEvents(request, response, url, deps.api.feed, deps.live);
  }

  if (url.pathname.startsWith("/api/")) {
    return handleApi(request, response, url, deps.api);
  }

  const agent = mcpPath.exec(url.pathname)?.[1];
  if (agent) {
    if (request.method !== "POST") return sendJson(response, 405, { error: "Method not allowed" });
    const caller = deps.api.tasks.callerFor(agent, url.searchParams.get("task"));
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
