import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { type DesktopControl, keyboardRequestSchema, mouseRequestSchema, screenPointHint, windowTitleSchema } from "../domain/desktop.js";
import { DomainError } from "../domain/errors.js";
import { respond } from "./tools.js";

const desktopTimeoutMs = 30_000;

export function withDesktopConsent(desktop: DesktopControl, consent: (action: string, signal: AbortSignal) => Promise<AbortSignal>): DesktopControl {
  return {
    screenshot: async (title, signal) => desktop.screenshot(title, withTimeout(await consent(title ? `capture the window matching "${title}"` : "capture all monitors", signal))),
    windows: async (signal) => desktop.windows(withTimeout(await consent("list visible windows and their titles", signal))),
    focusWindow: async (title, signal) => desktop.focusWindow(title, withTimeout(await consent(`focus the window matching "${title}"`, signal))),
    mouse: async (input, signal) => desktop.mouse(input, withTimeout(await consent(`use the mouse with ${JSON.stringify(input)}`, signal))),
    keyboard: async (input, signal) => desktop.keyboard(input, withTimeout(await consent(input.keys ? `press ${input.keys}` : `type ${input.text?.length ?? 0} characters in the focused window`, signal))),
  };
}

function withTimeout(signal: AbortSignal): AbortSignal {
  return AbortSignal.any([signal, AbortSignal.timeout(desktopTimeoutMs)]);
}

async function screenshotResult(desktop: DesktopControl, windowTitle: string | undefined, signal: AbortSignal): Promise<CallToolResult> {
  try {
    const { base64, capture } = await desktop.screenshot(windowTitle, signal);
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
    (extra) => respond(() => desktop.windows(extra.signal)),
  );

  server.registerTool(
    "focus_window",
    {
      description: "Bring a window to the front, restoring it if it is minimized. Hold the desktop:main lock while you use it.",
      inputSchema: { title: windowTitleSchema.describe("Part of the window title.") },
    },
    ({ title }, extra) => respond(() => desktop.focusWindow(title, extra.signal)),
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
        await desktop.mouse(request, extra.signal);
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
        await desktop.keyboard(keyboardRequestSchema.parse(request), extra.signal);
        return { done: true };
      }),
  );
}
