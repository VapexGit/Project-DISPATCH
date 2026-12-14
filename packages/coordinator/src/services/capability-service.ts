import type { AgentRegistry } from "../domain/agent-registry.js";
import { type AgentCapabilityReport, type CapabilitySnapshot, emptySnapshot } from "../domain/capabilities.js";
import { CommandMissingError } from "../domain/errors.js";
import type { Clock, Logger } from "../domain/ports.js";

const scanTimeoutMs = 120_000;
const updateTimeoutMs = 600_000;

export class CapabilityService {
  private snapshot: CapabilitySnapshot = emptySnapshot;
  private pending: Promise<CapabilitySnapshot> | null = null;

  constructor(
    private readonly agents: AgentRegistry,
    private readonly logger: Logger,
    private readonly now: Clock = () => new Date(),
  ) {}

  current(): CapabilitySnapshot {
    return this.snapshot;
  }

  refresh(): Promise<CapabilitySnapshot> {
    this.pending ??= this.scan().finally(() => {
      this.pending = null;
    });
    return this.pending;
  }

  async update(agentId: string): Promise<CapabilitySnapshot> {
    const adapter = this.agents.get(agentId);
    await adapter.update(AbortSignal.timeout(updateTimeoutMs));
    this.logger.info("agent updated", { agent: adapter.id });
    await this.pending;
    return this.refresh();
  }

  private async scan(): Promise<CapabilitySnapshot> {
    this.snapshot = { ...this.snapshot, scanning: true };
    const reports = await Promise.all(
      this.agents.all().map(async (adapter): Promise<[string, AgentCapabilityReport]> => {
        try {
          const capabilities = await adapter.describe(AbortSignal.timeout(scanTimeoutMs));
          return [adapter.id, { ...capabilities, installed: true, error: null }];
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          this.logger.error("capability scan failed", { agent: adapter.id, error: message });
          const installed = !(error instanceof CommandMissingError);
          return [adapter.id, { version: null, latestVersion: null, mcpServers: [], skills: [], defaultModel: null, installed, error: message }];
        }
      }),
    );
    this.snapshot = { scannedAt: this.now().toISOString(), scanning: false, agents: Object.fromEntries(reports) };
    this.logger.info("capabilities scanned", {
      servers: Object.fromEntries(reports.map(([id, report]) => [id, report.mcpServers.length])),
    });
    return this.snapshot;
  }
}
