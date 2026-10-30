import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";
import type { TaskEvent } from "../domain/event.js";
import type { EventFeed } from "../services/event-feed.js";

const backlogPage = 500;
const heartbeatMs = 15_000;
const cursorSchema = z.coerce.number().int().min(0);

function cursorOf(request: IncomingMessage, url: URL): number | null {
  const raw = request.headers["last-event-id"] ?? url.searchParams.get("after");
  const parsed = cursorSchema.safeParse(raw ?? undefined);
  return parsed.success ? parsed.data : null;
}

function backlog(feed: EventFeed, cursor: number | null): TaskEvent[] {
  if (cursor === null) return feed.latest(backlogPage);
  const events: TaskEvent[] = [];
  for (let page = feed.after(cursor, backlogPage); page.length > 0; page = feed.after(page.at(-1)?.id ?? 0, backlogPage)) {
    events.push(...page);
    if (page.length < backlogPage) break;
  }
  return events;
}

export function streamEvents(request: IncomingMessage, response: ServerResponse, url: URL, feed: EventFeed): void {
  response.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive" });
  const send = (event: TaskEvent): void => {
    response.write(`id: ${event.id}\ndata: ${JSON.stringify(event)}\n\n`);
  };
  backlog(feed, cursorOf(request, url)).forEach(send);
  const unsubscribe = feed.subscribe(send);
  const heartbeat = setInterval(() => response.write(": ping\n\n"), heartbeatMs);
  request.on("close", () => {
    unsubscribe();
    clearInterval(heartbeat);
  });
}
