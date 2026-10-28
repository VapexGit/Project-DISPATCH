import { readdir } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { AgentRunError } from "../domain/errors.js";
import { runProcess, tail } from "./process.js";

export async function collectLines(
  command: string,
  args: readonly string[],
  signal: AbortSignal,
  env?: NodeJS.ProcessEnv,
): Promise<string[]> {
  const lines: string[] = [];
  const output = await runProcess(command, args, {
    cwd: tmpdir(),
    stdin: "",
    signal,
    onLine: (line) => lines.push(line),
    ...(env ? { env } : {}),
  });
  if (output.exitCode !== 0) throw new AgentRunError(`${command} ${args.join(" ")} failed: ${tail(output.stderr, 500)}`);
  return lines;
}

export async function skillsIn(...segments: string[]): Promise<string[]> {
  const entries = await readdir(join(homedir(), ...segments), { withFileTypes: true }).catch(() => []);
  return entries.filter((entry) => entry.isDirectory() && !entry.name.startsWith(".")).map((entry) => entry.name).sort();
}
