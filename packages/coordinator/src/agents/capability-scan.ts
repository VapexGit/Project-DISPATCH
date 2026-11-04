import { readdir } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { AgentRunError } from "../domain/errors.js";
import { runProcess, tail } from "./process.js";

export async function collectLines(
  command: string,
  args: readonly string[],
  signal: AbortSignal,
  env: Readonly<Record<string, string>> = {},
): Promise<string[]> {
  const lines: string[] = [];
  const output = await runProcess(command, args, { cwd: tmpdir(), stdin: "", signal, env, onLine: (line) => lines.push(line) });
  if (output.exitCode !== 0) throw new AgentRunError(`${command} ${args.join(" ")} failed: ${tail(output.stderr, 500)}`);
  return lines;
}

const semver = /\d+\.\d+\.\d+/;

export async function versionOf(command: string, signal: AbortSignal): Promise<string | null> {
  const lines = await collectLines(command, ["--version"], signal).catch(() => []);
  return lines.map((line) => semver.exec(line)?.[0]).find((version) => version !== undefined) ?? null;
}

export async function latestVersionOf(npmPackage: string, signal: AbortSignal): Promise<string | null> {
  const lines = await collectLines("npm", ["view", npmPackage, "version"], signal).catch(() => []);
  return lines.map((line) => semver.exec(line)?.[0]).find((version) => version !== undefined) ?? null;
}

export async function installLatest(npmPackage: string, signal: AbortSignal): Promise<void> {
  await collectLines("npm", ["install", "--global", `${npmPackage}@latest`], signal);
}

export async function skillsIn(...segments: string[]): Promise<string[]> {
  const entries = await readdir(join(homedir(), ...segments), { withFileTypes: true }).catch(() => []);
  return entries.filter((entry) => entry.isDirectory() && !entry.name.startsWith(".")).map((entry) => entry.name).sort();
}
