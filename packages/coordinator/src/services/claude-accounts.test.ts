import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type ClaudeAccountPaths, ClaudeAccounts } from "./claude-accounts.js";

const key = "sk-ant-api03-abcdefghijklmnopqrstuvwxyz-WXYZ";
let root: string;
let paths: ClaudeAccountPaths;
let switches: number;

function accounts(): ClaudeAccounts {
  return new ClaudeAccounts(paths, () => (switches += 1), async () => "usage");
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "claude-accounts-"));
  paths = {
    mainDir: join(root, "main"),
    mainGlobalConfig: join(root, "main.json"),
    secondDir: join(root, "second"),
    stateFile: join(root, "claude-account.json"),
    apiKeyFile: join(root, "claude-api-key.txt"),
  };
  switches = 0;
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("ClaudeAccounts with an API key", () => {
  it("starts on the main account if the saved selection is corrupt", async () => {
    writeFileSync(paths.stateFile, '{"active":');
    expect((await accounts().snapshot()).active).toBe("main");
  });

  it("shows no email if Claude's global config is incomplete", async () => {
    writeFileSync(paths.mainGlobalConfig, '{"oauthAccount":');
    await expect(accounts().snapshot()).resolves.toMatchObject({
      accounts: expect.arrayContaining([{ id: "main", name: expect.any(String), email: null, keyHint: null }]),
    });
  });

  it("gives Claude the key only while the API key account is in use, and keeps it after a restart", async () => {
    const first = accounts();
    await first.saveApiKey(key);
    expect(first.env()).toEqual({});
    expect(first.usesApiKey()).toBe(false);

    await first.use("api");

    expect(first.env()).toEqual({ ANTHROPIC_API_KEY: key });
    expect(first.usesApiKey()).toBe(true);
    expect(accounts().env()).toEqual({ ANTHROPIC_API_KEY: key });
  });

  it("has no limit resets to offer", async () => {
    const instance = accounts();
    await instance.saveApiKey(key);
    await instance.use("api");

    await expect(instance.oauth(AbortSignal.timeout(1000))).rejects.toThrow("Claude subscription");
  });

  it("goes back to the main account when the key in use is removed", async () => {
    const instance = accounts();
    await instance.saveApiKey(key);
    await instance.use("api");
    switches = 0;

    const snapshot = await instance.removeApiKey();

    expect(snapshot.active).toBe("main");
    expect(instance.env()).toEqual({});
    expect(switches).toBe(1);
  });

  it("starts on the main account when the API key account was in use but its key file is gone", () => {
    writeFileSync(paths.stateFile, JSON.stringify({ active: "api", names: {} }));

    const instance = accounts();

    expect(instance.usesApiKey()).toBe(false);
    expect(instance.env()).toEqual({});
  });
});
