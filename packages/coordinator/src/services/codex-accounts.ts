import { spawn } from "node:child_process";
import { constants, copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { codexAppServerRequest } from "../agents/codex-limit-resets.js";
import { describeLimits, limitWindow } from "../domain/limits.js";
import { agentEnvironment } from "../agents/process.js";
import { InvalidRequestError } from "../domain/errors.js";

export const codexAccountIdSchema = z.enum(["main", "second"]);
type CodexAccountId = z.infer<typeof codexAccountIdSchema>;

export const codexNameSchema = z.string().trim().min(1).max(40);
const namesSchema = z.object({ main: codexNameSchema, second: codexNameSchema });
const identitySchema = z.object({
  account: z.union([z.object({ email: z.string().min(1) }), z.object({ type: z.literal("apiKey") })]).nullable(),
});
const windowSchema = z.object({ usedPercent: z.number(), resetsAt: z.number().nullable() })
  .transform(({ usedPercent, resetsAt }) => resetsAt === null ? null : limitWindow(usedPercent, resetsAt))
  .nullable();
const usageSchema = z.object({ rateLimits: z.object({ primary: windowSchema, secondary: windowSchema }) });

export class CodexAccounts {
  private readonly secondDir: string;
  private readonly selectionFile: string;
  private readonly namesFile: string;
  private names: z.infer<typeof namesSchema>;
  private readonly identities = new Map<CodexAccountId, string | null>();
  private selected: CodexAccountId;

  constructor(private readonly mainDir: string, private readonly onSwitch: () => void) {
    this.namesFile = join(mainDir, "dispatch-account-names.json");
    this.names = existsSync(this.namesFile)
      ? namesSchema.parse(JSON.parse(readFileSync(this.namesFile, "utf8")))
      : { main: "Main", second: "Second" };
    this.secondDir = join(mainDir, "dispatch-second");
    this.selectionFile = join(mainDir, "dispatch-account");
    this.selected = existsSync(this.selectionFile)
      ? codexAccountIdSchema.catch("main").parse(readFileSync(this.selectionFile, "utf8"))
      : "main";
  }

  snapshot() {
    return {
      active: this.selected,
      accounts: codexAccountIdSchema.options.map((id) => ({ id, name: this.names[id], email: this.identities.get(id) ?? null })),
    };
  }

  rename(account: CodexAccountId, name: string): void {
    const names = { ...this.names, [account]: name };
    mkdirSync(this.mainDir, { recursive: true });
    writeFileSync(this.namesFile + ".tmp", JSON.stringify(names));
    renameSync(this.namesFile + ".tmp", this.namesFile);
    this.names = names;
  }

  async identity(account: CodexAccountId, signal: AbortSignal): Promise<string | null> {
    if (account === "second" && !existsSync(this.secondDir)) return null;
    const result = await codexAppServerRequest("codex", "account/read", { refreshToken: false }, signal, this.env(account));
    const info = identitySchema.parse(result).account;
    const email = info === null ? null : "email" in info ? info.email : "API key";
    this.identities.set(account, email);
    return email;
  }

  async usage(account: CodexAccountId, signal: AbortSignal): Promise<string> {
    const result = await codexAppServerRequest("codex", "account/rateLimits/read", {}, signal, this.env(account));
    const { primary, secondary } = usageSchema.parse(result).rateLimits;
    return describeLimits("Codex", { session: primary, weekly: secondary }) || "No usage data available.";
  }

  env(account = this.selected): Readonly<Record<string, string>> {
    return account === "second"
      ? { CODEX_HOME: this.secondDir, CODEX_ACCESS_TOKEN: "", CODEX_API_KEY: "", OPENAI_API_KEY: "" }
      : { CODEX_HOME: this.mainDir };
  }

  use(account: CodexAccountId): CodexAccountId {
    if (account === this.selected) return account;
    if (account === "second") this.prepareSecond();
    mkdirSync(this.mainDir, { recursive: true });
    const temporary = this.selectionFile + ".tmp";
    writeFileSync(temporary, account);
    renameSync(temporary, this.selectionFile);
    this.selected = account;
    this.onSwitch();
    return account;
  }

  async signIn(account: CodexAccountId): Promise<void> {
    if (account === "second") this.prepareSecond();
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

  private prepareSecond(): void {
    mkdirSync(this.secondDir, { recursive: true });
    for (const folder of ["sessions", "archived_sessions", "generated_images", "skills"]) {
      const source = join(this.mainDir, folder);
      const target = join(this.secondDir, folder);
      mkdirSync(source, { recursive: true });
      if (!existsSync(target)) symlinkSync(source, target, "junction");
    }
    const source = join(this.mainDir, "config.toml");
    const target = join(this.secondDir, "config.toml");
    if (existsSync(source) && !existsSync(target)) copyFileSync(source, target, constants.COPYFILE_EXCL);
  }
}
