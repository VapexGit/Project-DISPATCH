export interface SpeechJob {
  readonly final: boolean;
}

export interface QueueHandlers<Job extends SpeechJob> {
  readonly run: (job: Job) => Promise<void>;
  readonly drop: (job: Job) => void;
  readonly interrupt: () => void;
}

export class TranscriptionQueue<Job extends SpeechJob> {
  private readonly finals: Job[] = [];
  private preview: Job | null = null;
  private active: Job | null = null;

  constructor(private readonly handlers: QueueHandlers<Job>) {}

  add(job: Job): void {
    if (this.preview) this.handlers.drop(this.preview);
    this.preview = null;
    if (job.final) {
      this.finals.push(job);
      if (this.active && !this.active.final) this.handlers.interrupt();
    } else {
      this.preview = job;
    }
    void this.drain();
  }

  private next(): Job | null {
    const final = this.finals.shift();
    if (final) return final;
    const preview = this.preview;
    this.preview = null;
    return preview;
  }

  private async drain(): Promise<void> {
    if (this.active) return;
    for (let job = this.next(); job; job = this.next()) {
      this.active = job;
      await this.handlers.run(job);
    }
    this.active = null;
  }
}
