import { spawn } from "node:child_process";
import { constants, copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { agentEnvironment } from "../agents/process.js";
import { InvalidRequestError } from "../domain/errors.js";

export const codexAccountIdSchema = z.enum(["main", "second"]);
type CodexAccountId = z.infer<typeof codexAccountIdSchema>;

export class CodexAccounts {
  private readonly secondDir: string;
  private readonly selectionFile: string;
  private selected: CodexAccountId;

  constructor(private readonly mainDir: string, private readonly onSwitch: () => void) {
    this.secondDir = join(mainDir, "dispatch-second");
    this.selectionFile = join(mainDir, "dispatch-account");
    this.selected = existsSync(this.selectionFile)
      ? codexAccountIdSchema.catch("main").parse(readFileSync(this.selectionFile, "utf8"))
      : "main";
  }

  active(): CodexAccountId {
    return this.selected;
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
