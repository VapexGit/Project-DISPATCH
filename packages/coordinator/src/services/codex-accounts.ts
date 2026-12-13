import { spawn } from "node:child_process";
import { constants, copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { codexAppServerRequest } from "../agents/codex-limit-resets.js";
import { describeLimits, limitWindow } from "../domain/limits.js";
import { agentEnvironment } from "../agents/process.js";
import { InvalidRequestError } from "../domain/errors.js";
import { loadProtectedKey, removeProtectedKey, saveApiKey } from "../store/windows-api-key.js";

export const codexProfileSchema = z.enum(["main", "second"]);
type CodexProfile = z.infer<typeof codexProfileSchema>;
export const codexApiKeySchema = z.string().trim().regex(/^sk-(?!ant-)[\w-]{20,}$/, "Enter an OpenAI API key starting with sk-.");
export const codexAccountIdSchema = z.enum([...codexProfileSchema.options, "api"]);
type CodexAccountId = z.infer<typeof codexAccountIdSchema>;

export const codexNameSchema = z.string().trim().min(1).max(40);
const namesSchema = z.object({ main: codexNameSchema, second: codexNameSchema, api: codexNameSchema.default("API key") });
const identitySchema = z.object({
  account: z.union([z.object({ email: z.string().min(1) }), z.object({ type: z.literal("apiKey") })]).nullable(),
});
const windowSchema = z.object({ usedPercent: z.number(), resetsAt: z.number().nullable() })
  .transform(({ usedPercent, resetsAt }) => resetsAt === null ? null : limitWindow(usedPercent, resetsAt))
  .nullable();
const usageSchema = z.object({ rateLimits: z.object({ primary: windowSchema, secondary: windowSchema }) });

export class CodexAccounts {
  private readonly secondDir: string;
  private readonly apiDir: string;
  private apiKey: string | null;
  private readonly selectionFile: string;
  private readonly namesFile: string;
  private names: z.infer<typeof namesSchema>;
  private readonly identities = new Map<CodexAccountId, string | null>();
  private selected: CodexAccountId;

  constructor(private readonly mainDir: string, private readonly onSwitch: () => void, private readonly keyFile: string) {
    this.apiKey = loadProtectedKey(keyFile, codexApiKeySchema);
    this.apiDir = join(mainDir, "dispatch-api");
    this.namesFile = join(mainDir, "dispatch-account-names.json");
    this.names = existsSync(this.namesFile)
      ? namesSchema.parse(JSON.parse(readFileSync(this.namesFile, "utf8")))
      : { main: "Main", second: "Second", api: "API key" };
    this.secondDir = join(mainDir, "dispatch-second");
    this.selectionFile = join(mainDir, "dispatch-account");
    this.selected = existsSync(this.selectionFile)
      ? codexAccountIdSchema.catch("main").parse(readFileSync(this.selectionFile, "utf8"))
      : "main";
    if (this.selected === "api") {
      if (this.apiKey) this.prepareProfile(this.apiDir);
      else this.use("main");
    }
  }

  snapshot() {
    return {
      active: this.selected,
      accounts: codexAccountIdSchema.options.map((id) => ({
        id, name: this.names[id], email: this.identities.get(id) ?? null,
        keyHint: id === "api" && this.apiKey ? `…${this.apiKey.slice(-4)}` : null,
      })),
    };
  }

  saveApiKey(key: string): void {
    saveApiKey(this.keyFile, key, codexApiKeySchema);
    this.apiKey = key;
  }

  removeApiKey(): void {
    if (this.selected === "api") this.use("main");
    removeProtectedKey(this.keyFile);
    this.apiKey = null;
  }

  rename(account: CodexAccountId, name: string): void {
    const names = { ...this.names, [account]: name };
    mkdirSync(this.mainDir, { recursive: true });
    writeFileSync(this.namesFile + ".tmp", JSON.stringify(names));
    renameSync(this.namesFile + ".tmp", this.namesFile);
    this.names = names;
  }

  async identity(account: CodexProfile, signal: AbortSignal): Promise<string | null> {
    if (account === "second" && !existsSync(this.secondDir)) return null;
    const result = await codexAppServerRequest("codex", "account/read", { refreshToken: false }, signal, this.env(account));
    const info = identitySchema.parse(result).account;
    const email = info === null ? null : "email" in info ? info.email : "API key";
    this.identities.set(account, email);
    return email;
  }

  async usage(account: CodexProfile, signal: AbortSignal): Promise<string> {
    const result = await codexAppServerRequest("codex", "account/rateLimits/read", {}, signal, this.env(account));
    const { primary, secondary } = usageSchema.parse(result).rateLimits;
    return describeLimits("Codex", { session: primary, weekly: secondary }) || "No usage data available.";
  }

  env(account = this.selected): Readonly<Record<string, string>> {
    if (account === "api") {
      if (!this.apiKey) throw new InvalidRequestError("Save an OpenAI API key first.");
      return { CODEX_HOME: this.apiDir, CODEX_ACCESS_TOKEN: "", CODEX_API_KEY: "", OPENAI_API_KEY: "", DISPATCH_OPENAI_API_KEY: this.apiKey };
    }
    return account === "second"
      ? { CODEX_HOME: this.secondDir, CODEX_ACCESS_TOKEN: "", CODEX_API_KEY: "", OPENAI_API_KEY: "" }
      : { CODEX_HOME: this.mainDir };
  }

  use(account: CodexAccountId): CodexAccountId {
    if (account === this.selected) return account;
    if (account === "api") {
      if (!this.apiKey) throw new InvalidRequestError("Save an OpenAI API key first.");
      this.prepareProfile(this.apiDir);
    }
    if (account === "second") this.prepareProfile(this.secondDir);
    mkdirSync(this.mainDir, { recursive: true });
    const temporary = this.selectionFile + ".tmp";
    writeFileSync(temporary, account);
    renameSync(temporary, this.selectionFile);
    this.selected = account;
    this.onSwitch();
    return account;
  }

  async signIn(account: CodexProfile): Promise<void> {
    if (account === "second") this.prepareProfile(this.secondDir);
    if (process.platform !== "win32") {
      throw new InvalidRequestError(`Set CODEX_HOME to ${this.env(account).CODEX_HOME} and run codex login.`);
    }
    await new Promise<void>((resolve, reject) => {
      const child = spawn("cmd.exe", ["/d", "/c", "start", "", "cmd", "/k", "codex", "login"], {
        env: { ...agentEnvironment(), ...this.env(account) },
        detached: true,
        stdio: "ignore",
        windowsHide: true,
      });
      child.once("error", reject);
      child.once("exit", (code) => {
        if (code === 0) resolve();
        else reject(new InvalidRequestError("Could not open the Codex sign-in terminal."));
      });
    });
  }

  private prepareProfile(dir: string): void {
    mkdirSync(dir, { recursive: true });
    for (const folder of ["sessions", "archived_sessions", "generated_images", "skills"]) {
      const source = join(this.mainDir, folder);
      const target = join(dir, folder);
      mkdirSync(source, { recursive: true });
      if (!existsSync(target)) symlinkSync(source, target, "junction");
    }
    const source = join(this.mainDir, "config.toml");
    const target = join(dir, "config.toml");
    if (existsSync(source) && !existsSync(target)) copyFileSync(source, target, constants.COPYFILE_EXCL);
  }
}
