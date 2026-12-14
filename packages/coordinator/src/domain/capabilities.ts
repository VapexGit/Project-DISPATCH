export interface McpServerInfo {
  readonly name: string;
  readonly status: string;
}

export interface ModelOption {
  readonly id: string;
  readonly label: string;
  readonly efforts: readonly string[];
}

export interface AgentSkill {
  readonly name: string;
  readonly description: string;
  readonly hint: string;
}

export interface AgentCapabilities {
  readonly version: string | null;
  readonly latestVersion: string | null;
  readonly mcpServers: readonly McpServerInfo[];
  readonly skills: readonly AgentSkill[];
  readonly defaultModel: string | null;
}

export interface AgentCapabilityReport extends AgentCapabilities {
  readonly installed: boolean;
  readonly error: string | null;
}

export interface CapabilitySnapshot {
  readonly scannedAt: string | null;
  readonly scanning: boolean;
  readonly agents: Readonly<Record<string, AgentCapabilityReport>>;
}

export const emptySnapshot: CapabilitySnapshot = { scannedAt: null, scanning: false, agents: {} };
