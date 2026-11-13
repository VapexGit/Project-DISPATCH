import { copyFile, readFile } from "node:fs/promises";
import { basename, join } from "node:path";
import type { Writable } from "node:stream";
import { z } from "zod";
import type { AgentCapabilities, McpServerInfo, ModelOption } from "../domain/capabilities.js";
import { AgentRunError } from "../domain/errors.js";
import type { LimitReset, LimitResetUse } from "../domain/limit-resets.js";
import type { AgentAdapter, AgentRunRequest, ImageStore } from "../domain/ports.js";
import { compactInstructions, isCompactPrompt } from "../domain/task.js";
import { collectLines, installLatest, latestVersionOf, skillsIn, versionOf } from "./capability-scan.js";
import { CodexCompaction } from "./codex-compaction.js";
import { codexLimitResets, useCodexLimitReset } from "./codex-limit-resets.js";
import { CodexRolloutParser } from "./codex-rollout.js";
import { CodexStreamParser } from "./codex-stream.js";
import { parseJsonLine, runProcess, tail } from "./process.js";
import { RolloutFollower, rolloutSize } from "./rollout-follower.js";
import { withTempDir } from "./temp-dir.js";

const npmPackage = "@openai/codex";
const statusWord =/\b(enabled|disabled)\b/;
const questionWaitSeconds = 86_400;

export function parseCodexMcpList(lines: readonly string[]): McpServerInfo[] {
  return lines
    .filter((line) => line.trim() && !/^Name\s/.test(line))
    .map((line) => ({ name: line.trim().split(/\s+/)[0] ?? "", status: statusWord.exec(line)?.[1] ?? "unknown" }))
    .filter((server) => server.name.length > 0);
}

const modelCacheSchema = z.object({
  models: z.array(
    z.object({
      slug: z.string(),
      display_name: z.string().optional(),
      visibility: z.string(),
      supported_reasoning_levels: z.array(z.object({ effort: z.string() })).default([]),
    }),
  ),
});

export function parseCodexModels(json: string): ModelOption[] {
  const parsed = modelCacheSchema.safeParse(parseJsonLine(json));
  if (!parsed.success) return [];
  return parsed.data.models
    .filter((model) => model.visibility === "list")
    .map((model) => ({
      id: model.slug,
      label: model.display_name ?? model.slug,
      efforts: model.supported_reasoning_levels.map((level) => level.effort),
    }));
}

export class CodexAgent implements AgentAdapter {
  readonly id = "codex";

  constructor(
    private readonly codexHome: string,
    private readonly images: ImageStore,
    private readonly command = "codex",
  ) {}

  async describe(signal: AbortSignal): Promise<AgentCapabilities> {
    const [version, latestVersion, lines, userSkills, systemSkills] = await Promise.all([
      versionOf(this.command, signal),
      latestVersionOf(npmPackage, signal),
      collectLines(this.command, ["mcp", "list"], signal),
      skillsIn(".codex", "skills"),
      skillsIn(".codex", "skills", ".system"),
    ]);
    const skills = new Map([...systemSkills, ...userSkills].map((skill) => [skill.name, skill]));
    return {
      version,
      latestVersion,
      mcpServers: parseCodexMcpList(lines),
      skills: [...skills.values()].sort((a, b) => a.name.localeCompare(b.name)),
    };
  }

  async models(): Promise<readonly ModelOption[]> {
    const json = await readFile(join(this.codexHome, "models_cache.json"), "utf8").catch(() => null);
    return json === null ? [] : parseCodexModels(json);
  }

  modelLabel(id: string): string {
    return id;
  }

  async usageReport(): Promise<null> {
    return null;
  }

  limitResets(signal: AbortSignal): Promise<readonly LimitReset[]> {
    return codexLimitResets(this.command, signal);
  }

  useLimitReset(id: string, signal: AbortSignal): Promise<LimitResetUse> {
    return useCodexLimitReset(this.command, id, signal);
  }

  update(signal: AbortSignal): Promise<void> {
    return installLatest(npmPackage, signal);
  }

  run(request: AgentRunRequest): Promise<string> {
    if (request.resumeSessionId && isCompactPrompt(request.prompt)) return this.compact(request, request.resumeSessionId);
    return withTempDir("coordinator-codex-", async (dir) => {
      const imageFlags = await Promise.all(
        request.images.map(async (image) => {
          const copy = join(dir, basename(image));
          await copyFile(image, copy);
          return `--image=${copy}`;
        }),
      );
      return this.runWith(request, imageFlags);
    });
  }

  private async compact(request: AgentRunRequest, threadId: string): Promise<string> {
    request.onSession(threadId);
    request.onLive({ phase: "compacting", fresh: true });
    let input: Writable | null = null;
    const compaction = new CodexCompaction(
      threadId,
      (message) => input?.write(`${JSON.stringify(message)}\n`),
      () => input?.end(),
      request.onUsage,
    );
    const output = await runProcess(this.command, ["app-server"], {
      cwd: request.cwd,
      stdin: (stream) => {
        input = stream;
        compaction.start();
      },
      signal: request.signal,
      onLine: (line) => compaction.push(line),
    });

    if (compaction.failure) throw new AgentRunError(`Codex failed to compact: ${compaction.failure}`);
    if (output.exitCode !== 0) throw new AgentRunError(`Codex exited with code ${output.exitCode}: ${tail(output.stderr)}`);
    const ignored = compactInstructions(request.prompt) ? " Codex takes no compact instructions, so yours were ignored." : "";
    request.onEvent({ kind: "status", text: `Compacted the conversation.${ignored}` });
    return "";
  }

  private async runWith(request: AgentRunRequest, imageFlags: readonly string[]): Promise<string> {
    const rollout = new CodexRolloutParser(request.cwd, new Date(), this.images, request.onEvent, request.onRunInfo, request.onUsage, request.onLimits);
    const sessionsDir = join(this.codexHome, "sessions");
    const resumedFrom = request.resumeSessionId ? await rolloutSize(sessionsDir, request.resumeSessionId) : 0;
    const followers: RolloutFollower[] = [];
    let finished = false;
    const parser = new CodexStreamParser(request.cwd, request.onEvent, (sessionId) => {
      request.onSession(sessionId);
      if (finished) return;
      const startAt = sessionId === request.resumeSessionId ? resumedFrom : 0;
      const follower = new RolloutFollower(sessionsDir, sessionId, (line) => rollout.push(line), startAt);
      follower.start();
      followers.push(follower);
    }, request.onLive);
    let delivered = Promise.resolve();
    const deliverAfterRollout = (line: string): void => {
      delivered = delivered.then(async () => {
        await Promise.all(followers.map((follower) => follower.catchUp()));
        parser.push(line);
      });
    };
    const resume = request.resumeSessionId ? ["resume"] : [];
    const session = request.resumeSessionId ? [request.resumeSessionId] : [];
    const model = request.model ? ["-m", request.model] : [];
    const effort = request.effort ? ["-c", `model_reasoning_effort='${request.effort}'`] : [];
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
        "-c",
        `mcp_servers.coordinator.tool_timeout_sec=${questionWaitSeconds}`,
        ...model,
        ...effort,
        ...imageFlags,
        ...session,
        "-",
      ],
      { cwd: request.cwd, stdin: request.prompt, signal: request.signal, onLine: deliverAfterRollout },
    ).finally(async () => {
      await delivered;
      finished = true;
      await Promise.all(followers.map((follower) => follower.stop()));
    });

    if (parser.failure) throw new AgentRunError(`Codex failed: ${parser.failure}`);
    if (output.exitCode !== 0) throw new AgentRunError(`Codex exited with code ${output.exitCode}: ${tail(output.stderr)}`);
    if (parser.lastMessage === null) throw new AgentRunError(`Codex finished without a final message: ${tail(output.stderr)}`);
    return parser.lastMessage;
  }
}
