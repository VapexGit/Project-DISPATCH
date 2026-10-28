import { NotFoundError } from "./errors.js";
import type { AgentAdapter } from "./ports.js";

export type AgentIds = [string, ...string[]];

export class AgentRegistry {
  private readonly adapters: ReadonlyMap<string, AgentAdapter>;

  constructor(adapters: readonly [AgentAdapter, ...AgentAdapter[]]) {
    this.adapters = new Map(adapters.map((adapter) => [adapter.id, adapter]));
  }

  get(id: string): AgentAdapter {
    const adapter = this.adapters.get(id);
    if (!adapter) throw new NotFoundError(`Unknown agent ${id}. Known agents: ${this.ids().join(", ")}`);
    return adapter;
  }

  ids(): AgentIds {
    return [...this.adapters.keys()] as AgentIds;
  }

  all(): AgentAdapter[] {
    return [...this.adapters.values()];
  }
}
