import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { AgentCapabilities, McpServerInfo, ModelOption } from "../domain/capabilities.js";
import { AgentRunError } from "../domain/errors.js";
import type { AgentAdapter, AgentRunRequest, ImageStore } from "../domain/ports.js";
import { collectLines, skillsIn } from "./capability-scan.js";
import { ClaudeStreamParser } from "./claude-stream.js";
import { runProcess, tail } from "./process.js";
import { withTempDir } from "./temp-dir.js";

const mcpListLine = /^(.+?): .+ - [^\w]*\s*(.+)$/;
const claudeEfforts = ["low", "medium", "high", "xhigh", "max"];
const claudeModels: readonly ModelOption[] = [
  { id: "fable", efforts: claudeEfforts },
  { id: "opus", efforts: claudeEfforts },
  { id: "sonnet", efforts: claudeEfforts },
  { id: "haiku", efforts: [] },
];

export function parseClaudeMcpList(lines: readonly string[]): McpServerInfo[] {
  return lines
    .map((line) => mcpListLine.exec(line.trim()))
    .filter((match): match is RegExpExecArray => match !== null)
    .map((match) => ({ name: match[1] ?? "", status: (match[2] ?? "").trim() }))
    .filter((server) => server.name.length > 0);
}

export class ClaudeAgent implements AgentAdapter {
  readonly id = "claude";

  constructor(
    private readonly images: ImageStore,
    private readonly command = "claude",
  ) {}

  async describe(signal: AbortSignal): Promise<AgentCapabilities> {
    const [lines, skills] = await Promise.all([
      collectLines(this.command, ["mcp", "list"], signal),
      skillsIn(".claude", "skills"),
    ]);
    return { mcpServers: parseClaudeMcpList(lines), skills };
  }

  async models(): Promise<readonly ModelOption[]> {
    return claudeModels;
  }

  run(request: AgentRunRequest): Promise<string> {
    return withTempDir("coordinator-claude-", async (dir) => {
      const mcpConfigPath = join(dir, "mcp.json");
      await writeFile(
        mcpConfigPath,
        JSON.stringify({ mcpServers: { coordinator: { type: "http", url: request.coordinatorUrl } } }),
      );

      const parser = new ClaudeStreamParser(request.cwd, this.images, request.onEvent, request.onSession);
      const resume = request.resumeSessionId ? ["--resume", request.resumeSessionId] : [];
      const model = request.model ? ["--model", request.model] : [];
      const effort = request.effort ? ["--effort", request.effort] : [];
      const output = await runProcess(
        this.command,
        [
          "-p",
          ...resume,
          ...model,
          ...effort,
          "--output-format",
          "stream-json",
          "--verbose",
          "--dangerously-skip-permissions",
          "--mcp-config",
          mcpConfigPath,
        ],
        {
          cwd: request.cwd,
          stdin: request.prompt,
          signal: request.signal,
          onLine: (line) => parser.push(line),
        },
      );

      const outcome = parser.outcome;
      if (!outcome) throw new AgentRunError(`Claude exited with code ${output.exitCode}: ${tail(output.stderr)}`);
      if (outcome.isError) throw new AgentRunError(`Claude failed (${outcome.subtype}): ${outcome.result}`);
      return outcome.result;
    });
  }
}
