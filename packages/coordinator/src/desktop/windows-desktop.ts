import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { parseJsonLine, runProcess, tail } from "../agents/process.js";
import { withTempDir } from "../agents/temp-dir.js";
import {
  type DesktopControl,
  type DesktopWindow,
  type KeyboardRequest,
  type MouseRequest,
  desktopWindowSchema,
  keyCodes,
  screenshotResultSchema,
} from "../domain/desktop.js";
import { DesktopError, InvalidRequestError } from "../domain/errors.js";
import { desktopScript, requestVariable } from "./desktop-script.js";

const maxImageEdge = 1600;
const doneSchema = z.object({ done: z.literal(true) });

export class WindowsDesktop implements DesktopControl {
  screenshot(windowTitle: string | undefined, signal: AbortSignal) {
    return withTempDir("coordinator-screen-", async (dir) => {
      const path = join(dir, "screen.png");
      const request = { action: "screenshot", path, maxEdge: maxImageEdge, ...(windowTitle ? { window: windowTitle } : {}) };
      const { path: saved, ...capture } = await this.run(request, screenshotResultSchema, signal);
      return { base64: (await readFile(saved)).toString("base64"), capture };
    });
  }

  windows(signal: AbortSignal): Promise<DesktopWindow[]> {
    return this.run({ action: "windows" }, z.array(desktopWindowSchema), signal);
  }

  focusWindow(title: string, signal: AbortSignal): Promise<DesktopWindow> {
    return this.run({ action: "focus", title }, desktopWindowSchema, signal);
  }

  async mouse(request: MouseRequest, signal: AbortSignal): Promise<void> {
    if (request.action === "drag" && (request.toX === undefined || request.toY === undefined)) {
      throw new InvalidRequestError("A drag needs toX and toY");
    }
    if (request.action === "scroll" && request.scroll === undefined) throw new InvalidRequestError("A scroll needs scroll");
    const { action, ...details } = request;
    await this.run({ action: "mouse", mouse: action, ...details }, doneSchema, signal);
  }

  async keyboard(request: KeyboardRequest, signal: AbortSignal): Promise<void> {
    const input = request.keys === undefined ? { text: request.text } : { keys: keyCodes(request.keys) };
    await this.run({ action: "keyboard", ...input }, doneSchema, signal);
  }

  private run<T>(request: object, schema: z.ZodType<T>, signal: AbortSignal): Promise<T> {
    return withTempDir("coordinator-desktop-", async (dir) => {
      const scriptPath = join(dir, "desktop.ps1");
      await writeFile(scriptPath, desktopScript);
      const lines: string[] = [];
      const output = await runProcess(
        "powershell.exe",
        ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", scriptPath],
        {
          cwd: dir,
          stdin: "",
          signal,
          env: { [requestVariable]: JSON.stringify(request) },
          onLine: (line) => lines.push(line),
        },
      );
      if (output.exitCode !== 0) throw new DesktopError(tail(output.stderr, 600).trim() || `PowerShell exited with code ${output.exitCode}`);
      const parsed = schema.safeParse(parseJsonLine(lines.at(-1) ?? ""));
      if (!parsed.success) throw new DesktopError(`Unexpected desktop result: ${tail(lines.join("\n"), 300)}`);
      return parsed.data;
    });
  }
}
