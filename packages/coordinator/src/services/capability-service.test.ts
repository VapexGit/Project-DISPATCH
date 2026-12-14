import { describe, expect, it } from "vitest";
import { AgentRegistry } from "../domain/agent-registry.js";
import { AgentRunError, CommandMissingError } from "../domain/errors.js";
import { FakeAgent, silentLogger } from "../testing/fixtures.js";
import { CapabilityService } from "./capability-service.js";

function failingAgent(id: string, error: Error): FakeAgent {
  const agent = new FakeAgent(id);
  agent.describe = () => Promise.reject(error);
  return agent;
}

describe("CapabilityService", () => {
  it("marks an agent whose CLI is missing as not installed", async () => {
    const agents = new AgentRegistry([
      new FakeAgent("claude"),
      failingAgent("codex", new CommandMissingError("codex")),
      failingAgent("gemini", new AgentRunError("gemini mcp list failed")),
    ]);
    const { agents: reports } = await new CapabilityService(agents, silentLogger).refresh();

    expect(reports["claude"]).toMatchObject({ installed: true, error: null });
    expect(reports["codex"]).toMatchObject({ installed: false, error: "codex isn't installed, or Dispatch can't find it on PATH." });
    expect(reports["gemini"]).toMatchObject({ installed: true, error: "gemini mcp list failed" });
  });
});
