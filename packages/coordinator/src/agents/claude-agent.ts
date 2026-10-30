import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Writable } from "node:stream";
import type { AgentCapabilities, McpServerInfo, ModelOption } from "../domain/capabilities.js";
import { AgentRunError } from "../domain/errors.js";
import type { AgentAdapter, AgentRunRequest, ImageStore } from "../domain/ports.js";
import { collectLines, skillsIn, versionOf } from "./capability-scan.js";
import { claudeModelLabel, claudeModels, effortFromSettings } from "./claude-models.js";
import { ClaudeStreamParser } from "./claude-stream.js";
import { runProcess, tail } from "./process.js";
import { withTempDir } from "./temp-dir.js";

const mcpListLine = /^(.+?): .+ - [^\w]*\s*(.+)$/;

function claudeUserLine(text: string): string {
  return `${JSON.stringify({ type: "user", message: { role: "user", content: text } })}\n`;
}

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
    private readonly settingsPath: string,
    private readonly command = "claude",
  ) {}

  async describe(signal: AbortSignal): Promise<AgentCapabilities> {
    const [version, lines, skills] = await Promise.all([
      versionOf(this.command, signal),
      collectLines(this.command, ["mcp", "list"], signal),
      skillsIn(".claude", "skills"),
    ]);
    return { version, mcpServers: parseClaudeMcpList(lines), skills };
  }

  async models(): Promise<readonly ModelOption[]> {
    return claudeModels;
  }

  modelLabel(id: string): string {
    return claudeModelLabel(id);
  }

  run(request: AgentRunRequest): Promise<string> {
    return withTempDir("coordinator-claude-", async (dir) => {
      const mcpConfigPath = join(dir, "mcp.json");
      await writeFile(
        mcpConfigPath,
        JSON.stringify({ mcpServers: { coordinator: { type: "http", url: request.coordinatorUrl } } }),
      );

      const settings = await readFile(this.settingsPath, "utf8").catch(() => null);
      const parser = new ClaudeStreamParser(
        request.cwd,
        this.images,
        request.onEvent,
        (sessionId, model) => {
          request.onSession(sessionId);
          if (model) request.onRunInfo({ model, effort: request.effort ?? effortFromSettings(settings, model) });
        },
        request.onUsage,
      );
      const resume = request.resumeSessionId ? ["--resume", request.resumeSessionId] : [];
      const model = request.model ? ["--model", request.model] : [];
      const effort = request.effort ? ["--effort", request.effort] : [];
      let input: Writable | null = null;
      const endInput = (): void => {
        request.inbox.close();
        input?.end();
        input = null;
      };
      const output = await runProcess(
        this.command,
        [
          "-p",
          ...resume,
          ...model,
          ...effort,
          "--input-format",
          "stream-json",
          "--output-format",
          "stream-json",
          "--verbose",
          "--include-partial-messages",
          "--dangerously-skip-permissions",
          "--disallowedTools",
          "AskUserQuestion",
          "--mcp-config",
          mcpConfigPath,
        ],
        {
          cwd: request.cwd,
          stdin: (stream) => {
            input = stream;
            stream.write(claudeUserLine(request.prompt));
            request.inbox.listen((text) => input?.write(claudeUserLine(text)));
          },
          signal: request.signal,
          env: { CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS: "0" },
          onLine: (line) => {
            parser.push(line);
            if (parser.outcome) endInput();
          },
        },
      ).finally(endInput);

      parser.finish();
      const outcome = parser.outcome;
      if (!outcome) throw new AgentRunError(`Claude exited with code ${output.exitCode}: ${tail(output.stderr)}`);
      if (outcome.isError) throw new AgentRunError(`Claude failed (${outcome.subtype}): ${outcome.result}`);
      return outcome.result;
    });
  }
}
