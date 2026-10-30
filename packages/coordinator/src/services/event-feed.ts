import type { NewTaskEvent, TaskEvent } from "../domain/event.js";
import type { TaskEventRepository } from "../domain/ports.js";

export type EventListener = (event: TaskEvent) => void;

export class EventFeed implements TaskEventRepository {
  private readonly listeners = new Set<EventListener>();

  constructor(private readonly inner: TaskEventRepository) {}

  subscribe(listener: EventListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  append(event: NewTaskEvent): TaskEvent {
    const saved = this.inner.append(event);
    for (const listener of this.listeners) listener(saved);
    return saved;
  }

  forTask(taskId: string): TaskEvent[] {
    return this.inner.forTask(taskId);
  }

  after(id: number, limit: number): TaskEvent[] {
    return this.inner.after(id, limit);
  }

  latest(limit: number): TaskEvent[] {
    return this.inner.latest(limit);
  }

  subagentsOf(taskIds: readonly string[]): TaskEvent[] {
    return this.inner.subagentsOf(taskIds);
  }
}
