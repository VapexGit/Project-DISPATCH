import type { AgentLimits } from "../domain/limits.js";
import type { LimitSink } from "../domain/ports.js";

export class LimitTracker implements LimitSink {
  private readonly latest = new Map<string, AgentLimits>();

  update(agent: string, limits: AgentLimits): void {
    this.latest.set(agent, limits);
  }

  clear(agent: string): void {
    this.latest.delete(agent);
  }

  of(agent: string): AgentLimits | undefined {
    return this.latest.get(agent);
  }

  all(): Readonly<Record<string, AgentLimits>> {
    return Object.fromEntries(this.latest);
  }
}
