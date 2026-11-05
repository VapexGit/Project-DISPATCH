import { open, readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { StringDecoder } from "node:string_decoder";

const pollMs = 500;

async function findRollout(sessionsDir: string, threadId: string): Promise<string | null> {
  const entries = await readdir(sessionsDir, { recursive: true }).catch(() => []);
  const match = entries.find((entry) => entry.endsWith(`-${threadId}.jsonl`));
  return match ? join(sessionsDir, match) : null;
}

export async function rolloutSize(sessionsDir: string, threadId: string): Promise<number> {
  const path = await findRollout(sessionsDir, threadId);
  return path ? (await stat(path).catch(() => ({ size: 0 }))).size : 0;
}

export class RolloutFollower {
  private path: string | null = null;
  private remainder = "";
  private readonly decoder = new StringDecoder("utf8");
  private timer: ReturnType<typeof setInterval> | undefined;
  private reading = Promise.resolve();

  constructor(
    private readonly sessionsDir: string,
    private readonly threadId: string,
    private readonly onLine: (line: string) => void,
    private offset = 0,
  ) {}

  start(): void {
    this.timer = setInterval(() => this.schedule(), pollMs);
  }

  async stop(): Promise<void> {
    clearInterval(this.timer);
    await this.catchUp();
  }

  async catchUp(): Promise<void> {
    this.schedule();
    await this.reading;
  }

  private schedule(): void {
    this.reading = this.reading.then(() => this.read()).catch(() => {});
  }

  private async read(): Promise<void> {
    this.path ??= await findRollout(this.sessionsDir, this.threadId);
    if (!this.path) return;
    const file = await open(this.path, "r");
    try {
      const { size } = await file.stat();
      if (size <= this.offset) return;
      const chunk = Buffer.alloc(size - this.offset);
      const { bytesRead } = await file.read(chunk, 0, chunk.length, this.offset);
      this.offset += bytesRead;
      const lines = (this.remainder + this.decoder.write(chunk.subarray(0, bytesRead))).split("\n");
      this.remainder = lines.pop() ?? "";
      for (const line of lines) this.onLine(line.replace(/\r$/, ""));
    } finally {
      await file.close();
    }
  }
}
