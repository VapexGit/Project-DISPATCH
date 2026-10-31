const checksPerLimit = 10;

export class StallTimer {
  private lastActivity = Date.now();
  private readonly checks: NodeJS.Timeout;

  constructor(
    private readonly limitMs: number,
    private readonly isPaused: () => boolean,
    private readonly onStall: () => void,
  ) {
    this.checks = setInterval(() => this.check(), limitMs / checksPerLimit);
  }

  touch(): void {
    this.lastActivity = Date.now();
  }

  stop(): void {
    clearInterval(this.checks);
  }

  private check(): void {
    if (this.isPaused()) {
      this.touch();
    } else if (Date.now() - this.lastActivity >= this.limitMs) {
      this.stop();
      this.onStall();
    }
  }
}
