import { type ChildProcess, spawn } from "node:child_process";

export interface ProcessOptions {
  readonly cwd: string;
  readonly stdin: string;
  readonly signal: AbortSignal;
  readonly env?: NodeJS.ProcessEnv;
}

export interface ProcessResult {
  readonly exitCode: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

const isWindows = process.platform === "win32";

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

export function runProcess(command: string, args: readonly string[], options: ProcessOptions): Promise<ProcessResult> {
  return new Promise((resolve, reject) => {
    if (options.signal.aborted) {
      reject(options.signal.reason);
      return;
    }

    const child = isWindows
      ? spawn([command, ...args].map(quoteForCmd).join(" "), { cwd: options.cwd, env: options.env, shell: true, windowsHide: true })
      : spawn(command, args, { cwd: options.cwd, env: options.env });

    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => (stdout += chunk));
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => (stderr += chunk));

    const onAbort = (): void => {
      terminate(child);
      reject(options.signal.reason);
    };
    options.signal.addEventListener("abort", onAbort, { once: true });

    child.on("error", reject);
    child.on("close", (exitCode) => {
      options.signal.removeEventListener("abort", onAbort);
      resolve({ exitCode, stdout, stderr });
    });

    child.stdin.end(options.stdin);
  });
}

export function tail(text: string, length = 2000): string {
  return text.length > length ? text.slice(-length) : text;
}
