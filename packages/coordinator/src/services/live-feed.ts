import type { LiveMessage, LiveUpdate } from "../domain/live.js";
import type { LiveSink } from "../domain/ports.js";

export type LiveListener = (message: LiveMessage) => void;

export class LiveFeed implements LiveSink {
  private readonly listeners = new Set<LiveListener>();
  private readonly states = new Map<string, LiveMessage>();

  subscribe(listener: LiveListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  snapshot(): LiveMessage[] {
    return [...this.states.values()];
  }

  update(taskId: string, update: LiveUpdate): void {
    const fresh = update.fresh ?? false;
    const known = fresh ? undefined : this.states.get(taskId);
    const delta = update.delta ?? "";
    const detail = update.detail ?? known?.detail ?? null;
    const tokens = update.tokens ?? null;
    const waitingOn = update.waitingOn ?? known?.waitingOn ?? [];
    this.states.set(taskId, { taskId, phase: update.phase, detail, delta: (known?.delta ?? "") + delta, fresh: true, tokens, waitingOn });
    this.publish({ taskId, phase: update.phase, detail, delta, fresh, tokens, waitingOn });
  }

  clear(taskId: string): void {
    this.states.delete(taskId);
    this.publish({ taskId, phase: null, detail: null, delta: "", fresh: true, tokens: null, waitingOn: [] });
  }

  private publish(message: LiveMessage): void {
    for (const listener of this.listeners) listener(message);
  }
}
