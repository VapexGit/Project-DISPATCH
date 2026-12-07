import type { ServerResponse } from "node:http";
import { InvalidRequestError } from "../domain/errors.js";

export function decodePath(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    throw new InvalidRequestError("Request path must be URI-encoded");
  }
}

export function sendJson(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
}
