import type { IncomingMessage, ServerResponse } from "node:http";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import type { Caller } from "../domain/caller.js";
import { type ToolServices, registerTools } from "./tools.js";

export type McpHandler = (request: IncomingMessage, response: ServerResponse, caller: Caller) => Promise<void>;

export type InstructionsFor = (caller: Caller) => string;

export function createMcpHandler(services: ToolServices, instructionsFor: InstructionsFor): McpHandler {
  return async (request, response, caller) => {
    const server = new McpServer({ name: "coordinator", version: "1.0.4" }, { instructions: instructionsFor(caller) });
    const desktop = caller.agent === "codex" && !services.approvals.fullAccess() ? null : services.desktop;
    registerTools(server, { ...services, desktop }, caller);
    const transport = new StreamableHTTPServerTransport();
    response.on("close", () => {
      void transport.close();
      void server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(request, response);
  };
}
