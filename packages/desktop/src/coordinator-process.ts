import { createHash, randomBytes } from "node:crypto";
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { type WriteStream, createWriteStream } from "node:fs";

export interface CoordinatorProcessOptions {
  readonly script: string;
  readonly dashboardDir: string;
  readonly dataDir: string;
  readonly port: number;
  readonly logFile: string;
  readonly onUnexpectedExit: (logTail: string) => void;
}

const startupTimeoutMs = 20_000;
const logTailLength = 3000;

export class CoordinatorProcess {
  private password = "";
  private child: ChildProcess | null = null;
  private log: WriteStream | null = null;
  private recentOutput = "";
  private stopping = false;

  constructor(private readonly options: CoordinatorProcessOptions) {}

  get url(): string {
    return `http://127.0.0.1:${this.options.port}`;
  }

  get authorization(): string {
    return `Basic ${Buffer.from(`dispatch:${this.password}`).toString("base64")}`;
  }

  get running(): boolean {
    return this.child !== null;
  }

  async start(): Promise<void> {
    if (await this.healthy()) {
      throw new Error(
        `Something is already serving ${this.url}. Stop the other coordinator (for example a terminal running npm run serve) and open Dispatch again.`,
      );
    }

    this.password = randomBytes(32).toString("hex");
    this.recentOutput = "";
    this.stopping = false;
    this.log = createWriteStream(this.options.logFile, { flags: "a" });
    const child = spawn(process.execPath, [this.options.script], {
      cwd: this.options.dataDir,
      env: {
        ...process.env,
        DISPATCH_DASHBOARD_TOKEN: this.password,
        COORDINATOR_DEV_ORIGIN: undefined,
        COORDINATOR_HOST: "127.0.0.1",
        COORDINATOR_PROJECT_DIR: undefined,
        ELECTRON_RUN_AS_NODE: "1",
        COORDINATOR_PORT: String(this.options.port),
        COORDINATOR_DB: `${this.options.dataDir}/coordinator.db`,
        COORDINATOR_DASHBOARD_DIR: this.options.dashboardDir,
      },
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    this.child = child;

    const capture = (chunk: Buffer): void => {
      this.log?.write(chunk);
      this.recentOutput = (this.recentOutput + chunk.toString("utf8")).slice(-logTailLength);
    };
    child.stdout?.on("data", capture);
    child.stderr?.on("data", capture);
    child.on("exit", () => {
      this.child = null;
      this.log?.end();
      this.log = null;
      if (!this.stopping) this.options.onUnexpectedExit(this.recentOutput);
    });

    await this.waitUntilHealthy(child);
  }

  async stop(): Promise<void> {
    const child = this.child;
    if (!child || child.pid === undefined) return;
    this.stopping = true;
    const exited = new Promise<void>((resolve) => child.once("exit", () => resolve()));
    if (process.platform === "win32") {
      spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true });
    } else {
      child.kill("SIGTERM");
    }
    await exited;
  }

  private async waitUntilHealthy(child: ChildProcess): Promise<void> {
    const deadline = Date.now() + startupTimeoutMs;
    while (Date.now() < deadline) {
      if (child.exitCode !== null) throw new Error(`The coordinator exited during startup.\n\n${this.recentOutput}`);
      if (await this.healthy(true)) return;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    await this.stop();
    throw new Error(`The coordinator did not become healthy within ${startupTimeoutMs / 1000}s.\n\n${this.recentOutput}`);
  }

  private async healthy(checkInstance = false): Promise<boolean> {
    try {
      const response = await fetch(`${this.url}/health`, { signal: AbortSignal.timeout(800) });
      return response.ok && (!checkInstance || response.headers.get("x-dispatch-instance") === createHash("sha256").update(this.password).digest("hex"));
    } catch {
      return false;
    }
  }
}
