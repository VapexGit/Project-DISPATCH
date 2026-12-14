import { readdir, readFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import type { AgentSkill } from "../domain/capabilities.js";
import { AgentRunError, CommandMissingError } from "../domain/errors.js";
import { runProcess, tail } from "./process.js";

export async function collectLines(
  command: string,
  args: readonly string[],
  signal: AbortSignal,
  env: Readonly<Record<string, string>> = {},
  stdin = "",
): Promise<string[]> {
  const lines: string[] = [];
  const output = await runProcess(command, args, { cwd: tmpdir(), stdin, signal, env, onLine: (line) => lines.push(line) });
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

const nodeInstall = ["install", "--id", "OpenJS.NodeJS.LTS", "--exact", "--silent", "--accept-package-agreements", "--accept-source-agreements"];

export async function installLatest(npmPackage: string, signal: AbortSignal): Promise<void> {
  const install = (): Promise<string[]> => collectLines("npm", ["install", "--global", `${npmPackage}@latest`], signal);
  await install().catch(async (error: unknown) => {
    if (!(error instanceof CommandMissingError) || error.command !== "npm") throw error;
    await collectLines("winget", nodeInstall, signal);
    await install();
  });
}

const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---/;
const descriptionLine = /^description:[ \t]*(.*)$/m;
const blockScalar = /^[>|][+-]?$/;
const quoted = /^(["'])([\s\S]*)\1$/;

export function skillDescription(markdown: string): string {
  const header = frontmatter.exec(markdown)?.[1] ?? "";
  const match = descriptionLine.exec(header);
  if (!match) return "";
  const value = (match[1] ?? "").trim();
  if (value && !blockScalar.test(value)) return value.replace(quoted, "$2");
  const following = header.slice(match.index + match[0].length).split(/\r?\n/).slice(1);
  const end = following.findIndex((line) => !/^\s/.test(line));
  const block = end === -1 ? following : following.slice(0, end);
  return block.map((line) => line.trim()).join(" ").trim();
}

export async function skillsIn(...segments: string[]): Promise<AgentSkill[]> {
  const folder = join(homedir(), ...segments);
  const entries = await readdir(folder, { withFileTypes: true }).catch(() => []);
  const skills = await Promise.all(
    entries
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith("."))
      .map(async (entry) => {
        const markdown = await readFile(join(folder, entry.name, "SKILL.md"), "utf8").catch(() => null);
        return markdown === null ? [] : [{ name: entry.name, description: skillDescription(markdown), hint: "" }];
      }),
  );
  return skills.flat().sort((a, b) => a.name.localeCompare(b.name));
}
