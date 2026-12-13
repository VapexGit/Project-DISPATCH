import { type ChildProcess, spawn } from "node:child_process";
import type { Writable } from "node:stream";

export interface ProcessOptions {
  readonly cwd: string;
  readonly stdin: string | ((input: Writable) => void);
  readonly signal: AbortSignal;
  readonly onLine: (line: string) => void;
  readonly env?: Readonly<Record<string, string>>;
}

export interface ProcessResult {
  readonly exitCode: number | null;
  readonly stderr: string;
}

const isWindows = process.platform === "win32";
const keptStderr = 4000;
const hostOnlyVariables = new Set(["CLAUDECODE", "ELECTRON_RUN_AS_NODE"]);

export function agentEnvironment(): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(process.env).filter(([key]) => !hostOnlyVariables.has(key)));
}

function quoteForCmd(argument: string): string {
  if (/["%]/.test(argument)) throw new Error(`Cannot pass ${argument} through cmd.exe`);
  return /^[\w\-.:/\\=@,+]+$/.test(argument) ? argument : `"${argument}"`;
}

function terminate(child: ChildProcess): void {
  if (child.pid === undefined || child.exitCode !== null) return;
  if (isWindows) {
    spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true });
  } else {
    child.kill("SIGTERM");
  }
}

function splitLines(onLine: (line: string) => void): { push(chunk: string): void; flush(): void } {
  let buffer = "";
  const emit = (line: string): void => {
    const trimmed = line.replace(/\r$/, "");
    if (trimmed) onLine(trimmed);
  };
  return {
    push(chunk) {
      buffer += chunk;
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      lines.forEach(emit);
    },
    flush() {
      emit(buffer);
      buffer = "";
    },
  };
}

export function runProcess(command: string, args: readonly string[], options: ProcessOptions): Promise<ProcessResult> {
  return new Promise((resolve, reject) => {
    if (options.signal.aborted) {
      reject(options.signal.reason);
      return;
    }

    const env = { ...agentEnvironment(), ...options.env };
    const child = isWindows
      ? spawn([command, ...args].map(quoteForCmd).join(" "), { cwd: options.cwd, env, shell: true, windowsHide: true })
      : spawn(command, args, { cwd: options.cwd, env });

    const lines = splitLines(options.onLine);
    let stderr = "";
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => lines.push(chunk));
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => (stderr = tail(stderr + chunk, keptStderr)));

    const onAbort = (): void => {
      terminate(child);
      if (!isWindows) reject(options.signal.reason);
    };
    options.signal.addEventListener("abort", onAbort, { once: true });

    child.on("error", reject);
    child.on("close", (exitCode) => {
      options.signal.removeEventListener("abort", onAbort);
      lines.flush();
      if (options.signal.aborted) reject(options.signal.reason);
      else resolve({ exitCode, stderr });
    });

    if (typeof options.stdin === "string") {
      child.stdin.end(options.stdin);
    } else {
      child.stdin.on("error", () => {});
      options.stdin(child.stdin);
    }
  });
}

export function tail(text: string, length = 2000): string {
  return text.length > length ? text.slice(-length) : text;
}

export function parseJsonLine(line: string): unknown {
  try {
    return JSON.parse(line);
  } catch {
    return undefined;
  }
}
