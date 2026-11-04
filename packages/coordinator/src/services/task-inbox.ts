import type { Inbox } from "../domain/ports.js";

export class TaskInbox implements Inbox {
  private listener: ((text: string, images: readonly string[]) => void) | null = null;
  private stopListener: ((subagentId: string) => void) | null = null;

  listen(onMessage: (text: string, images: readonly string[]) => void): void {
    this.listener = onMessage;
  }

  listenForStops(onStop: (subagentId: string) => void): void {
    this.stopListener = onStop;
  }

  close(): void {
    this.listener = null;
    this.stopListener = null;
  }

  deliver(text: string, images: readonly string[]): boolean {
    if (!this.listener) return false;
    this.listener(text, images);
    return true;
  }

  stopSubagent(subagentId: string): boolean {
    if (!this.stopListener) return false;
    this.stopListener(subagentId);
    return true;
  }
}
