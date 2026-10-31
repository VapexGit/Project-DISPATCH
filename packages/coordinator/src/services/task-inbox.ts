import type { Inbox } from "../domain/ports.js";

export class TaskInbox implements Inbox {
  private listener: ((text: string, images: readonly string[]) => void) | null = null;

  listen(onMessage: (text: string, images: readonly string[]) => void): void {
    this.listener = onMessage;
  }

  close(): void {
    this.listener = null;
  }

  deliver(text: string, images: readonly string[]): boolean {
    if (!this.listener) return false;
    this.listener(text, images);
    return true;
  }
}
