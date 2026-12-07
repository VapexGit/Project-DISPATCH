import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Writable } from "node:stream";
import { z } from "zod";
import type { AgentCapabilities, McpServerInfo, ModelOption } from "../domain/capabilities.js";
import { AgentRunError } from "../domain/errors.js";
import type { LimitReset, LimitResetUse } from "../domain/limit-resets.js";
import type { AgentAdapter, AgentRunRequest, ClaudeAccountSource, ImageStore, StoredImage } from "../domain/ports.js";
import { collectLines, installLatest, latestVersionOf, skillsIn, versionOf } from "./capability-scan.js";
import { claudeInitialize } from "./claude-commands.js";
import { claimClaudeLimitReset, fetchClaudeLimitResets } from "./claude-limit-resets.js";
import { claudeModelLabel, claudeModels, effortFromSettings } from "./claude-models.js";
import { moveClaudeProject } from "./claude-projects.js";
import { ClaudeStreamParser } from "./claude-stream.js";
import { workflowAgentLine } from "./claude-workflow.js";
import { parseJsonLine, runProcess, tail } from "./process.js";
import { RolloutFollower } from "./rollout-follower.js";
import { withTempDir } from "./temp-dir.js";

const npmPackage = "@anthropic-ai/claude-code";
const mcpListLine =/^(.+?): .+ - [^\w]*\s*(.+)$/;
const questionWaitMs = 86_400_000;
const contextUsageLine = `${JSON.stringify({ type: "control_request", request_id: "context-usage", request: { subtype: "get_context_usage" } })}\n`;
const usageOutputSchema = z.object({ is_error: z.boolean(), result: z.string() });
const apiKeyUsageNote = "Claude is running on an API key. It is billed per token in the Claude Console and has no plan limits.";

export function claudeMcpConfig(coordinatorUrl: string): string {
  return JSON.stringify({ mcpServers: { coordinator: { type: "http", url: coordinatorUrl, timeout: questionWaitMs } } });
}

export function claudeAccessFlags(fullAccess: boolean): string[] {
  return fullAccess
    ? ["--dangerously-skip-permissions"]
    : ["--permission-mode", "acceptEdits", "--permission-prompt-tool", "mcp__coordinator__permission_prompt"];
}

export function claudeStopTaskLine(subagentId: string): string {
  return `${JSON.stringify({ type: "control_request", request_id: `stop-${subagentId}`, request: { subtype: "stop_task", task_id: subagentId } })}\n`;
}

export function claudeUserLine(text: string, images: readonly StoredImage[]): string {
  const blocks = images.map((image) => ({ type: "image", source: { type: "base64", media_type: image.mediaType, data: image.base64 } }));
  const content = blocks.length > 0 ? [...blocks, { type: "text", text }] : text;
  return `${JSON.stringify({ type: "user", message: { role: "user", content } })}\n`;
}

export function parseClaudeMcpList(lines: readonly string[]): McpServerInfo[] {
  return lines
    .map((line) => mcpListLine.exec(line.trim()))
    .filter((match): match is RegExpExecArray => match !== null)
    .map((match) => ({ name: match[1] ?? "", status: (match[2] ?? "").trim() }))
    .filter((server) => server.name.length > 0);
}

export function parseClaudeUsage(lines: readonly string[]): string {
  const parsed = usageOutputSchema.safeParse(parseJsonLine(lines.join("")));
  if (!parsed.success || parsed.data.is_error) throw new AgentRunError("Claude did not return a usage report");
  return parsed.data.result;
}

export async function claudeUsageReport(command: string, env: Readonly<Record<string, string>>, signal: AbortSignal): Promise<string> {
  return parseClaudeUsage(await collectLines(command, ["-p", "/usage", "--no-session-persistence", "--output-format", "json"], signal, env));
}

export class ClaudeAgent implements AgentAdapter {
  readonly id = "claude";

  constructor(
    private readonly images: ImageStore,
    private readonly account: ClaudeAccountSource,
    private readonly toolTimeoutMs: number,
    private readonly command = "claude",
  ) {}

  async describe(signal: AbortSignal): Promise<AgentCapabilities> {
    const [version, latestVersion, lines, session] = await Promise.all([
      versionOf(this.command, signal),
      latestVersionOf(npmPackage, signal),
      collectLines(this.command, ["mcp", "list"], signal, this.account.env()),
      claudeInitialize(this.command, this.account.env(), signal).catch(async () => ({ skills: await skillsIn(".claude", "skills"), defaultModel: null })),
    ]);
    return { version, latestVersion, mcpServers: parseClaudeMcpList(lines), ...session };
  }

  async models(): Promise<readonly ModelOption[]> {
    return claudeModels;
  }

  modelLabel(id: string): string {
    return claudeModelLabel(id);
  }

  async usageReport(signal: AbortSignal): Promise<string> {
    if (this.account.usesApiKey()) return apiKeyUsageNote;
    return claudeUsageReport(this.command, this.account.env(), signal);
  }

  async limitResets(signal: AbortSignal): Promise<readonly LimitReset[]> {
    const [oauth, version] = await Promise.all([this.account.oauth(signal), this.installedVersion(signal)]);
    return fetchClaudeLimitResets(oauth, version, signal);
  }

  async useLimitReset(id: string, signal: AbortSignal): Promise<LimitResetUse> {
    const [oauth, version] = await Promise.all([this.account.oauth(signal), this.installedVersion(signal)]);
    return claimClaudeLimitReset(oauth, version, id, signal);
  }

  update(signal: AbortSignal): Promise<void> {
    return installLatest(npmPackage, signal);
  }

  projectMoved(from: string, to: string): Promise<void> {
    return moveClaudeProject(this.account.projectsDir(), from, to);
  }

  private async installedVersion(signal: AbortSignal): Promise<string> {
    const version = await versionOf(this.command, signal);
    if (!version) throw new AgentRunError("Couldn't read the installed Claude Code version");
    return version;
  }

  run(request: AgentRunRequest): Promise<string> {
    return withTempDir("coordinator-claude-", async (dir) => {
      const mcpConfigPath = join(dir, "mcp.json");
      await writeFile(mcpConfigPath, claudeMcpConfig(request.coordinatorUrl));

      const settings = await readFile(this.account.settingsPath(), "utf8").catch(() => null);
      const followers: RolloutFollower[] = [];
      const followWorkflowAgent = (transcriptDir: string, agentId: string): void => {
        const agentParser = new ClaudeStreamParser(request.cwd, this.images, request.onEvent, () => {});
        const follower = new RolloutFollower(transcriptDir, agentId, (line) => agentParser.push(workflowAgentLine(line, agentId)));
        follower.start();
        followers.push(follower);
      };
      const parser = new ClaudeStreamParser(
        request.cwd,
        this.images,
        request.onEvent,
        (sessionId, model) => {
          request.onSession(sessionId);
          if (model) request.onRunInfo({ model, effort: request.effort ?? effortFromSettings(settings, model) });
        },
        request.onUsage,
        request.onLive,
        request.onLimits,
        undefined,
        undefined,
        followWorkflowAgent,
      );
      const resume = request.resumeSessionId ? ["--resume", request.resumeSessionId] : [];
      const model = request.model ? ["--model", request.model] : [];
      const effort = request.effort ? ["--effort", request.effort] : [];
      let input: Writable | null = null;
      const userLine = (text: string, images: readonly string[]): string =>
        claudeUserLine(text, images.map((path) => this.images.read(path)));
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
          "--replay-user-messages",
          ...claudeAccessFlags(request.fullAccess),
          "--chrome",
          "--disallowedTools",
          "AskUserQuestion",
          "--mcp-config",
          mcpConfigPath,
        ],
        {
          cwd: request.cwd,
          stdin: (stream) => {
            input = stream;
            parser.messageSent();
            stream.write(userLine(request.prompt, request.images));
            stream.write(contextUsageLine);
            request.inbox.listen((text, images) => {
              parser.messageSent();
              input?.write(userLine(text, images));
            });
            request.inbox.listenForStops((subagentId) => input?.write(claudeStopTaskLine(subagentId)));
          },
          signal: request.signal,
          env: { ...this.account.env(), CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS: "0", MCP_TOOL_TIMEOUT: String(this.toolTimeoutMs) },
          onLine: (line) => {
            parser.push(line);
            if (parser.done) endInput();
          },
        },
      ).finally(async () => {
        endInput();
        parser.reportUnfinishedUsage();
        await Promise.all(followers.map((follower) => follower.stop()));
      });

      parser.finish();
      const outcome = parser.outcome;
      if (!outcome) throw new AgentRunError(`Claude exited with code ${output.exitCode}: ${tail(output.stderr)}`);
      if (outcome.isError) throw new AgentRunError(`Claude failed (${outcome.subtype}): ${outcome.result}`);
      return outcome.result;
    });
  }
}
