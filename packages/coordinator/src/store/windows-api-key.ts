import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { claudeApiKeySchema } from "../domain/claude-account.js";
import { InvalidRequestError } from "../domain/errors.js";

function transform(operation: "Protect" | "Unprotect", input: Buffer): Buffer {
  const root = process.env["SystemRoot"];
  if (process.platform !== "win32" || !root) throw new InvalidRequestError("Saved API keys require Windows.");
  const script = [
    "$ErrorActionPreference = 'Stop'",
    "Add-Type -AssemblyName System.Security",
    "$bytes = [Convert]::FromBase64String([Console]::In.ReadToEnd())",
    `$result = [Security.Cryptography.ProtectedData]::${operation}($bytes, $null, [Security.Cryptography.DataProtectionScope]::CurrentUser)`,
    "[Console]::Out.Write([Convert]::ToBase64String($result))",
  ].join("; ");
  const result = spawnSync(join(root, "System32/WindowsPowerShell/v1.0/powershell.exe"), ["-NoProfile", "-NonInteractive", "-Command", script], {
    input: input.toString("base64"),
    encoding: "utf8",
    windowsHide: true,
    timeout: 15000,
  });
  const output = z.base64().min(1).safeParse(result.stdout);
  if (result.status !== 0 || !output.success) throw new InvalidRequestError("Windows could not protect or unlock the API key. Check the Windows user profile.");
  return Buffer.from(output.data, "base64");
}

function unlock(path: string, schema: z.ZodType<string> = claudeApiKeySchema): string {
  return schema.parse(transform("Unprotect", readFileSync(path)).toString("utf8"));
}

export function saveApiKey(path: string, key: string, schema: z.ZodType<string> = claudeApiKeySchema): void {
  const target = path + ".dpapi";
  const temp = target + "." + randomUUID();
  try {
    writeFileSync(temp, transform("Protect", Buffer.from(schema.parse(key))), { flag: "wx" });
    if (unlock(temp, schema) !== key) throw new InvalidRequestError("Could not verify the saved API key.");
    renameSync(temp, target);
  } finally {
    rmSync(temp, { force: true });
  }
}

export function loadProtectedKey(path: string, schema: z.ZodType<string>): string | null {
  const target = path + ".dpapi";
  return existsSync(target) ? unlock(target, schema) : null;
}

export function loadApiKey(path: string): string | null {
  const target = path + ".dpapi";
  const saved = loadProtectedKey(path, claudeApiKeySchema);
  if (!existsSync(path)) return saved;
  const legacy = claudeApiKeySchema.safeParse(readFileSync(path, "utf8"));
  if (!legacy.success) return saved;
  if (saved === null) saveApiKey(path, legacy.data);
  if (unlock(target) === legacy.data) rmSync(path);
  return saved ?? legacy.data;
}

export function removeProtectedKey(path: string): void {
  rmSync(path + ".dpapi", { force: true });
}

export function removeApiKey(path: string): void {
  rmSync(path, { force: true });
  removeProtectedKey(path);
}
