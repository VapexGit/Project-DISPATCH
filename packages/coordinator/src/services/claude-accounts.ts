import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { copyFile, mkdir, readFile, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { agentEnvironment } from "../agents/process.js";
import {
  type ClaudeAccountId,
  type ClaudeAccountsSnapshot,
  claudeAccountIdSchema,
  claudeAccountNameSchema,
  defaultClaudeAccountNames,
} from "../domain/claude-account.js";
import { InvalidRequestError } from "../domain/errors.js";
import type { ClaudeAccountSource, ClaudeOAuth } from "../domain/ports.js";

export interface ClaudeAccountPaths {
  readonly mainDir: string;
  readonly mainGlobalConfig: string;
  readonly secondDir: string;
  readonly stateFile: string;
}

export type ClaudeUsageReader = (env: Readonly<Record<string, string>>, signal: AbortSignal) => Promise<string>;

const stateSchema = z.object({
  active: claudeAccountIdSchema.catch("main"),
  names: z.object({ main: claudeAccountNameSchema.optional(), second: claudeAccountNameSchema.optional() }).catch({}),
});
type State = z.infer<typeof stateSchema>;
const globalConfigSchema = z.looseObject({
  oauthAccount: z.looseObject({ emailAddress: z.string(), organizationUuid: z.string().optional() }).optional(),
  mcpServers: z.record(z.string(), z.unknown()).optional(),
});
const credentialsSchema = z.object({ claudeAiOauth: z.object({ accessToken: z.string().min(1), expiresAt: z.number() }) });
const tokenRefreshMarginMs = 5 * 60_000;
const sharedFolders = ["projects", "file-history", "todos", "skills", "agents", "commands", "plugins"];
const accountIds: readonly ClaudeAccountId[] = ["main", "second"];

function readState(stateFile: string): State {
  const text = existsSync(stateFile) ? readFileSync(stateFile, "utf8") : "{}";
  return stateSchema.safeParse(JSON.parse(text)).data ?? { active: "main", names: {} };
}

async function readToken(path: string): Promise<z.infer<typeof credentialsSchema>["claudeAiOauth"] | null> {
  const text = await readFile(path, "utf8").catch(() => "{}");
  return credentialsSchema.safeParse(JSON.parse(text)).data?.claudeAiOauth ?? null;
}

async function readGlobalConfig(path: string): Promise<z.infer<typeof globalConfigSchema>> {
  const text = await readFile(path, "utf8").catch(() => "{}");
  return globalConfigSchema.safeParse(JSON.parse(text)).data ?? {};
}

export class ClaudeAccounts implements ClaudeAccountSource {
  private state: State;

  constructor(
    private readonly paths: ClaudeAccountPaths,
    private readonly onSwitch: () => void,
    private readonly readUsage: ClaudeUsageReader,
  ) {
    this.state = readState(paths.stateFile);
  }

  env(): Readonly<Record<string, string>> {
    return this.envFor(this.state.active);
  }

  settingsPath(): string {
    return join(this.dirOf(this.state.active), "settings.json");
  }

  projectsDir(): string {
    return join(this.paths.mainDir, "projects");
  }

  async oauth(signal: AbortSignal): Promise<ClaudeOAuth> {
    const id = this.state.active;
    const organizationUuid = (await readGlobalConfig(this.globalConfigOf(id))).oauthAccount?.organizationUuid;
    if (!organizationUuid) throw new InvalidRequestError("This Claude account is not signed in yet.");
    const credentials = join(this.dirOf(id), ".credentials.json");
    let token = await readToken(credentials);
    if (!token || token.expiresAt - Date.now() < tokenRefreshMarginMs) {
      await this.readUsage(this.envFor(id), signal);
      token = await readToken(credentials);
    }
    if (!token || token.expiresAt <= Date.now()) throw new InvalidRequestError(`Claude's sign-in in ${credentials} is missing or expired. Sign in again.`);
    return { accessToken: token.accessToken, organizationUuid };
  }

  async snapshot(): Promise<ClaudeAccountsSnapshot> {
    const accounts = await Promise.all(
      accountIds.map(async (id) => ({
        id,
        name: this.state.names[id] ?? defaultClaudeAccountNames[id],
        email: (await readGlobalConfig(this.globalConfigOf(id))).oauthAccount?.emailAddress ?? null,
      })),
    );
    return { active: this.state.active, accounts };
  }

  async use(id: ClaudeAccountId): Promise<ClaudeAccountsSnapshot> {
    if (id === "second") await this.prepareSecond();
    const switched = id !== this.state.active;
    await this.save({ ...this.state, active: id });
    if (switched) this.onSwitch();
    return this.snapshot();
  }

  async rename(id: ClaudeAccountId, name: string): Promise<ClaudeAccountsSnapshot> {
    await this.save({ ...this.state, names: { ...this.state.names, [id]: name } });
    return this.snapshot();
  }

  async usage(id: ClaudeAccountId, signal: AbortSignal): Promise<string> {
    const { oauthAccount } = await readGlobalConfig(this.globalConfigOf(id));
    if (!oauthAccount) throw new InvalidRequestError("This account is not signed in yet.");
    return this.readUsage(this.envFor(id), signal);
  }

  async signIn(id: ClaudeAccountId): Promise<void> {
    if (process.platform !== "win32") throw new InvalidRequestError(`Run claude with CLAUDE_CONFIG_DIR=${this.dirOf(id)} and sign in there.`);
    if (id === "second") await this.prepareSecond();
    spawn("cmd.exe", ["/c", "start", "", "cmd", "/k", "claude"], {
      env: { ...agentEnvironment(), ...this.envFor(id) },
      detached: true,
      stdio: "ignore",
    }).unref();
  }

  private async save(state: State): Promise<void> {
    await writeFile(this.paths.stateFile, JSON.stringify(state));
    this.state = state;
  }

  private envFor(id: ClaudeAccountId): Readonly<Record<string, string>> {
    return id === "second" ? { CLAUDE_CONFIG_DIR: this.paths.secondDir } : {};
  }

  private dirOf(id: ClaudeAccountId): string {
    return id === "second" ? this.paths.secondDir : this.paths.mainDir;
  }

  private globalConfigOf(id: ClaudeAccountId): string {
    return id === "second" ? join(this.paths.secondDir, ".claude.json") : this.paths.mainGlobalConfig;
  }

  private async prepareSecond(): Promise<void> {
    const { mainDir, secondDir } = this.paths;
    await mkdir(secondDir, { recursive: true });
    for (const folder of sharedFolders) {
      const source = join(mainDir, folder);
      const target = join(secondDir, folder);
      if (!existsSync(source)) await mkdir(source, { recursive: true });
      if (!existsSync(target)) await symlink(source, target, "junction");
    }
    const settings = join(mainDir, "settings.json");
    if (existsSync(settings) && !existsSync(join(secondDir, "settings.json"))) await copyFile(settings, join(secondDir, "settings.json"));
    await this.shareMcpServers();
  }

  private async shareMcpServers(): Promise<void> {
    const { mcpServers } = await readGlobalConfig(this.paths.mainGlobalConfig);
    if (!mcpServers) return;
    const path = this.globalConfigOf("second");
    const second = await readGlobalConfig(path);
    await writeFile(path, JSON.stringify({ ...second, mcpServers }, null, 2));
  }
}
