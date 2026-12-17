import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Writable } from "node:stream";
import { z } from "zod";
import type { AgentCapabilities, McpServerInfo, ModelOption } from "../domain/capabilities.js";
import { AgentRunError } from "../domain/errors.js";
import type { LimitReset, LimitResetUse } from "../domain/limit-resets.js";
import type { AgentAdapter, AgentRunRequest, ImageStore } from "../domain/ports.js";
import { compactInstructions, isCompactPrompt } from "../domain/task.js";
import { collectLines, installLatest, latestVersionOf, skillsIn, versionOf } from "./capability-scan.js";
import { CodexCompaction } from "./codex-compaction.js";
import { defaultCodexModel, withCodexDefaults } from "./codex-defaults.js";
import { codexLimitResets, useCodexLimitReset } from "./codex-limit-resets.js";
import { CodexRolloutParser } from "./codex-rollout.js";
import { CodexSession, codexInput } from "./codex-session.js";
import { CodexStreamParser } from "./codex-stream.js";
import { parseJsonLine, runProcess, tail } from "./process.js";
import { RolloutFollower, rolloutSize } from "./rollout-follower.js";

const npmPackage = "@openai/codex";
const statusWord =/\b(enabled|disabled)\b/;
const questionWaitSeconds = 86_400;

function redactKey(text: string, env: Readonly<Record<string, string>>): string {
  const key = env.DISPATCH_OPENAI_API_KEY;
  return key ? text.replaceAll(key, "[redacted]") : text;
}

function providerArgs(env: Readonly<Record<string, string>>): string[] {
  if (!env.DISPATCH_OPENAI_API_KEY) return [];
  return [
    "-c", "model_provider='dispatch_openai'",
    "-c", "model_providers.dispatch_openai.name='OpenAI'",
    "-c", "model_providers.dispatch_openai.base_url='https://api.openai.com/v1'",
    "-c", "model_providers.dispatch_openai.env_key='DISPATCH_OPENAI_API_KEY'",
    "-c", "model_providers.dispatch_openai.wire_api='responses'",
  ];
}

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
      priority: z.number().default(Number.MAX_SAFE_INTEGER),
      supported_reasoning_levels: z.array(z.object({ effort: z.string() })).default([]),
    }),
  ),
});

export function parseCodexModels(json: string): ModelOption[] {
  const parsed = modelCacheSchema.safeParse(parseJsonLine(json));
  if (!parsed.success) return [];
  return parsed.data.models
    .filter((model) => model.visibility === "list")
    .sort((a, b) => a.priority - b.priority)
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
    private readonly accountEnv: () => Readonly<Record<string, string>> = () => ({}),
  ) {}

  async describe(signal: AbortSignal): Promise<AgentCapabilities> {
    const scanEnv = { ...this.accountEnv() };
    delete scanEnv.DISPATCH_OPENAI_API_KEY;
    const [version, latestVersion, lines, userSkills, systemSkills, models] = await Promise.all([
      versionOf(this.command, signal),
      latestVersionOf(npmPackage, signal),
      collectLines(this.command, ["mcp", "list"], signal, scanEnv),
      skillsIn(".codex", "skills"),
      skillsIn(".codex", "skills", ".system"),
      this.models(),
    ]);
    const skills = new Map([...systemSkills, ...userSkills].map((skill) => [skill.name, skill]));
    return {
      version,
      latestVersion,
      mcpServers: parseCodexMcpList(lines),
      skills: [...skills.values()].sort((a, b) => a.name.localeCompare(b.name)),
      defaultModel: defaultCodexModel(models)?.id ?? null,
    };
  }

  async models(): Promise<readonly ModelOption[]> {
    const json = await readFile(join(this.accountEnv().CODEX_HOME ?? this.codexHome, "models_cache.json"), "utf8").catch(() => null);
    return json === null ? [] : parseCodexModels(json);
  }

  modelLabel(id: string): string {
    return id;
  }

  async usageReport(): Promise<null> {
    return null;
  }

  limitResets(signal: AbortSignal): Promise<readonly LimitReset[]> {
    const env = this.accountEnv();
    return env.DISPATCH_OPENAI_API_KEY ? Promise.resolve([]) : codexLimitResets(this.command, signal, env);
  }

  useLimitReset(id: string, signal: AbortSignal): Promise<LimitResetUse> {
    const env = this.accountEnv();
    if (env.DISPATCH_OPENAI_API_KEY) return Promise.resolve({ used: false, message: "API billing has no subscription resets." });
    return useCodexLimitReset(this.command, id, signal, env);
  }

  update(signal: AbortSignal): Promise<void> {
    return installLatest(npmPackage, signal);
  }

  async projectMoved(): Promise<void> {}

  run(request: AgentRunRequest): Promise<string> {
    if (request.resumeSessionId && isCompactPrompt(request.prompt)) return this.compact(request, request.resumeSessionId);
    return this.runTurns(request);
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
    const env = this.accountEnv();
    const output = await runProcess(this.command, ["app-server", ...providerArgs(env)], {
      cwd: request.cwd,
      env,
      stdin: (stream) => {
        input = stream;
        compaction.start();
      },
      signal: request.signal,
      onLine: (line) => compaction.push(redactKey(line, env)),
    });

    if (compaction.failure) throw new AgentRunError(`Codex failed to compact: ${compaction.failure}`);
    if (output.exitCode !== 0) throw new AgentRunError(`Codex exited with code ${output.exitCode}: ${tail(redactKey(output.stderr, env))}`);
    const ignored = compactInstructions(request.prompt) ? " Codex takes no compact instructions, so yours were ignored." : "";
    request.onEvent({ kind: "status", text: `Compacted the conversation.${ignored}` });
    return "";
  }

  private async runTurns(request: AgentRunRequest): Promise<string> {
    const env = this.accountEnv();
    const rollout = new CodexRolloutParser(request.cwd, new Date(), this.images, request.onEvent, request.onRunInfo, request.onUsage, (limits) => {
      if (!env.DISPATCH_OPENAI_API_KEY && this.accountEnv().CODEX_HOME === env.CODEX_HOME) request.onLimits(limits);
    });
    const sessionsDir = join(this.codexHome, "sessions");
    const resumedFrom = request.resumeSessionId ? await rolloutSize(sessionsDir, request.resumeSessionId) : 0;
    const followers: RolloutFollower[] = [];
    let finished = false;
    let input: Writable | null = null;
    const endInput = (): void => {
      request.inbox.close();
      input?.end();
      input = null;
    };
    const followRollout = (threadId: string): void => {
      request.onSession(threadId);
      if (finished) return;
      const startAt = threadId === request.resumeSessionId ? resumedFrom : 0;
      const follower = new RolloutFollower(sessionsDir, threadId, (line) => rollout.push(redactKey(line, env)), startAt);
      follower.start();
      followers.push(follower);
    };
    const parser = new CodexStreamParser(request.cwd, request.onEvent, request.onLive);
    const { model, effort } = request.resumeSessionId ? request : withCodexDefaults(request, await this.models());
    const session = new CodexSession(
      { resumeThreadId: request.resumeSessionId, cwd: request.cwd, model, effort, fullAccess: request.fullAccess },
      codexInput(request.prompt, request.images),
      (message) => input?.write(`${JSON.stringify(message)}\n`),
      endInput,
      followRollout,
      request.approve,
    );
    let delivered = Promise.resolve();
    const deliverAfterRollout = (line: string): void => {
      delivered = delivered.then(async () => {
        await Promise.all(followers.map((follower) => follower.catchUp()));
        parser.push(line);
        session.push(line);
      });
    };
    const output = await runProcess(
      this.command,
      [
        "app-server",
        ...providerArgs(env),
        "-c",
        "mcp_servers.coordinator.bearer_token_env_var='DISPATCH_TASK_TOKEN'",
        "-c",
        `mcp_servers.coordinator.url='${request.coordinatorUrl}'`,
        "-c",
        "mcp_servers.coordinator.default_tools_approval_mode='approve'",
        "-c",
        `mcp_servers.coordinator.tool_timeout_sec=${questionWaitSeconds}`,
      ],
      {
        cwd: request.cwd,
        env: { ...env, DISPATCH_TASK_TOKEN: request.coordinatorToken },
        stdin: (stream) => {
          input = stream;
          session.start();
          request.inbox.listen((text, images) => session.message(codexInput(text, images)));
        },
        signal: request.signal,
        onLine: (line) => deliverAfterRollout(redactKey(line, env)),
      },
    ).finally(async () => {
      endInput();
      await delivered;
      finished = true;
      await Promise.all(followers.map((follower) => follower.stop()));
    });

    if (session.failure) throw new AgentRunError(`Codex failed: ${session.failure}`);
    if (output.exitCode !== 0) throw new AgentRunError(`Codex exited with code ${output.exitCode}: ${tail(redactKey(output.stderr, env))}`);
    if (!session.ended) throw new AgentRunError(`Codex exited before its turn finished: ${tail(redactKey(output.stderr, env))}`);
    if (parser.lastMessage === null) throw new AgentRunError(`Codex finished without a final message: ${tail(redactKey(output.stderr, env))}`);
    return parser.lastMessage;
  }
}
