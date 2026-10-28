import { join } from "node:path";
import type { AgentCapabilities, McpServerInfo } from "../domain/capabilities.js";
import { AgentRunError } from "../domain/errors.js";
import type { AgentAdapter, AgentRunRequest } from "../domain/ports.js";
import { collectLines, skillsIn } from "./capability-scan.js";
import { CodexRolloutParser } from "./codex-rollout.js";
import { CodexStreamParser } from "./codex-stream.js";
import { runProcess, tail } from "./process.js";
import { RolloutFollower } from "./rollout-follower.js";

const statusWord = /\b(enabled|disabled)\b/;

export function parseCodexMcpList(lines: readonly string[]): McpServerInfo[] {
  return lines
    .filter((line) => line.trim() && !/^Name\s/.test(line))
    .map((line) => ({ name: line.trim().split(/\s+/)[0] ?? "", status: statusWord.exec(line)?.[1] ?? "unknown" }))
    .filter((server) => server.name.length > 0);
}

export class CodexAgent implements AgentAdapter {
  readonly id = "codex";

  constructor(
    private readonly codexHome: string,
    private readonly command = "codex",
  ) {}

  async describe(signal: AbortSignal): Promise<AgentCapabilities> {
    const [lines, userSkills, systemSkills] = await Promise.all([
      collectLines(this.command, ["mcp", "list"], signal),
      skillsIn(".codex", "skills"),
      skillsIn(".codex", "skills", ".system"),
    ]);
    return { mcpServers: parseCodexMcpList(lines), skills: [...new Set([...userSkills, ...systemSkills])].sort() };
  }

  async run(request: AgentRunRequest): Promise<string> {
    const rollout = new CodexRolloutParser(request.cwd, new Date(), request.onEvent);
    const followers: RolloutFollower[] = [];
    const parser = new CodexStreamParser(request.cwd, request.onEvent, (sessionId) => {
      request.onSession(sessionId);
      const follower = new RolloutFollower(join(this.codexHome, "sessions"), sessionId, (line) => rollout.push(line));
      follower.start();
      followers.push(follower);
    });
    const resume = request.resumeSessionId ? ["resume"] : [];
    const session = request.resumeSessionId ? [request.resumeSessionId] : [];
    const output = await runProcess(
      this.command,
      [
        "exec",
        ...resume,
        "--json",
        "--dangerously-bypass-approvals-and-sandbox",
        "--skip-git-repo-check",
        "-c",
        `mcp_servers.coordinator.url='${request.coordinatorUrl}'`,
        "-c",
        "mcp_servers.coordinator.default_tools_approval_mode='approve'",
        ...session,
        "-",
      ],
      { cwd: request.cwd, stdin: request.prompt, signal: request.signal, onLine: (line) => parser.push(line) },
    ).finally(() => Promise.all(followers.map((follower) => follower.stop())));

    if (parser.failure) throw new AgentRunError(`Codex failed: ${parser.failure}`);
    if (output.exitCode !== 0) throw new AgentRunError(`Codex exited with code ${output.exitCode}: ${tail(output.stderr)}`);
    if (parser.lastMessage === null) throw new AgentRunError(`Codex finished without a final message: ${tail(output.stderr)}`);
    return parser.lastMessage;
  }
}
