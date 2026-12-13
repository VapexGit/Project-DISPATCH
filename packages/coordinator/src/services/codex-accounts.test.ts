import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CodexAccounts, codexApiKeySchema } from "./codex-accounts.js";

const key = "sk-proj-abcdefghijklmnopqrstuvwxyz-WXYZ";
let home: string;
let keyFile: string;

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "codex-accounts-"));
  keyFile = join(home, "openai-api-key");
});

afterEach(() => rmSync(home, { recursive: true, force: true }));

it("preserves existing account names and requires a saved OpenAI key", () => {
  writeFileSync(join(home, "dispatch-account-names.json"), JSON.stringify({ main: "Work", second: "Personal" }));
  writeFileSync(join(home, "dispatch-account"), "api");
  const accounts = new CodexAccounts(home, vi.fn(), keyFile);
  expect(accounts.snapshot().active).toBe("main");
  expect(accounts.snapshot().accounts.map(({ name }) => name)).toEqual(["Work", "Personal", "API key"]);
  expect(() => accounts.use("api")).toThrow("Save an OpenAI API key first");
  expect(codexApiKeySchema.safeParse(key.replace("proj", "ant")).success).toBe(false);
});

it.runIf(process.platform === "win32")("protects, switches, replaces and removes the OpenAI key independently", () => {
  const changed = vi.fn();
  const accounts = new CodexAccounts(home, changed, keyFile);
  accounts.saveApiKey(key);
  expect(readFileSync(keyFile + ".dpapi").includes(key)).toBe(false);
  expect(JSON.stringify(accounts.snapshot())).not.toContain(key);
  expect(accounts.snapshot().accounts.find(({ id }) => id === "api")?.keyHint).toBe("…WXYZ");
  expect(accounts.env().DISPATCH_OPENAI_API_KEY).toBeUndefined();
  accounts.use("api");
  expect(accounts.env()).toMatchObject({ CODEX_HOME: join(home, "dispatch-api"), DISPATCH_OPENAI_API_KEY: key });
  expect(accounts.env("second").DISPATCH_OPENAI_API_KEY).toBeUndefined();
  accounts.saveApiKey(key + "2");
  const restarted = new CodexAccounts(home, changed, keyFile);
  expect(restarted.env().DISPATCH_OPENAI_API_KEY).toBe(key + "2");
  restarted.removeApiKey();
  expect(existsSync(keyFile + ".dpapi")).toBe(false);
  expect(restarted.env()).toEqual({ CODEX_HOME: home });
  expect(changed).toHaveBeenCalledTimes(2);
});
