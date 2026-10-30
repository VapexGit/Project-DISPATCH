import type { Inbox } from "../domain/ports.js";

export class TaskInbox implements Inbox {
  private listener: ((text: string) => void) | null = null;

  listen(onMessage: (text: string) => void): void {
    this.listener = onMessage;
  }

  close(): void {
    this.listener = null;
  }

  deliver(text: string): boolean {
    if (!this.listener) return false;
    this.listener(text);
    return true;
  }
}
