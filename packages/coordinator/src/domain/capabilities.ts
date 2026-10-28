export interface McpServerInfo {
  readonly name: string;
  readonly status: string;
}

export interface ModelOption {
  readonly id: string;
  readonly efforts: readonly string[];
}

export interface AgentCapabilities {
  readonly mcpServers: readonly McpServerInfo[];
  readonly skills: readonly string[];
}

export interface AgentCapabilityReport extends AgentCapabilities {
  readonly error: string | null;
}

export interface CapabilitySnapshot {
  readonly scannedAt: string | null;
  readonly scanning: boolean;
  readonly agents: Readonly<Record<string, AgentCapabilityReport>>;
}

export const emptySnapshot: CapabilitySnapshot = { scannedAt: null, scanning: false, agents: {} };
