import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { type DesktopControl, keyboardRequestSchema, mouseRequestSchema, screenPointHint, windowTitleSchema } from "../domain/desktop.js";
import { DomainError } from "../domain/errors.js";
import { respond } from "./tools.js";

const desktopTimeoutMs = 30_000;

function withTimeout(signal: AbortSignal): AbortSignal {
  return AbortSignal.any([signal, AbortSignal.timeout(desktopTimeoutMs)]);
}

async function screenshotResult(desktop: DesktopControl, windowTitle: string | undefined, signal: AbortSignal): Promise<CallToolResult> {
  try {
    const { base64, capture } = await desktop.screenshot(windowTitle, withTimeout(signal));
    const details = JSON.stringify({ ...capture, screenToImage: screenPointHint(capture) });
    return { content: [{ type: "image", data: base64, mimeType: "image/png" }, { type: "text", text: details }] };
  } catch (error) {
    if (error instanceof DomainError) return { isError: true, content: [{ type: "text", text: error.message }] };
    throw error;
  }
}

export function registerDesktopTools(server: McpServer, desktop: DesktopControl): void {
  server.registerTool(
    "screenshot",
    {
      description:
        "See the whole desktop, or one window with its title on top of the others. The result gives the formula from image pixels to the screen pixels that mouse takes.",
      inputSchema: { window: windowTitleSchema.optional().describe("Part of a window title. Leave it out for every monitor.") },
    },
    ({ window }, extra) => screenshotResult(desktop, window, extra.signal),
  );

  server.registerTool(
    "list_windows",
    { description: "List every visible window on the desktop, with its title, position, size and whether it is focused or minimized." },
    (extra) => respond(() => desktop.windows(withTimeout(extra.signal))),
  );

  server.registerTool(
    "focus_window",
    {
      description: "Bring a window to the front, restoring it if it is minimized. Hold the desktop:main lock while you use it.",
      inputSchema: { title: windowTitleSchema.describe("Part of the window title.") },
    },
    ({ title }, extra) => respond(() => desktop.focusWindow(title, withTimeout(extra.signal))),
  );

  server.registerTool(
    "mouse",
    {
      description:
        "Move the pointer, click, double-click, right-click, middle-click, drag or scroll at a screen position. Hold the desktop:main lock while you use it. It can't reach a window running as administrator.",
      inputSchema: mouseRequestSchema.shape,
    },
    (request, extra) =>
      respond(async () => {
        await desktop.mouse(request, withTimeout(extra.signal));
        return { done: true };
      }),
  );

  server.registerTool(
    "keyboard",
    {
      description:
        "Type text, or press one key or combination, in the focused window. Give either text or keys. Hold the desktop:main lock while you use it. It can't reach a window running as administrator.",
      inputSchema: { text: z.string().min(1).max(4000).optional(), keys: z.string().trim().min(1).max(60).optional() },
    },
    (request, extra) =>
      respond(async () => {
        await desktop.keyboard(keyboardRequestSchema.parse(request), withTimeout(extra.signal));
        return { done: true };
      }),
  );
}
