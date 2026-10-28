import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { AgentRunError } from "../domain/errors.js";
import type { AgentAdapter, AgentRunRequest } from "../domain/ports.js";
import { runProcess, tail } from "./process.js";
import { withTempDir } from "./temp-dir.js";

export class CodexAgent implements AgentAdapter {
  readonly id = "codex";

  constructor(private readonly command = "codex") {}

  run(request: AgentRunRequest): Promise<string> {
    return withTempDir("coordinator-codex-", async (dir) => {
      const lastMessagePath = join(dir, "last-message.txt");

      const output = await runProcess(
        this.command,
        [
          "exec",
          "--dangerously-bypass-approvals-and-sandbox",
          "--skip-git-repo-check",
          "--color",
          "never",
          "-o",
          lastMessagePath,
          "-c",
          `mcp_servers.coordinator.url='${request.coordinatorUrl}'`,
          "-c",
          "mcp_servers.coordinator.default_tools_approval_mode='approve'",
          "-",
        ],
        { cwd: request.cwd, stdin: request.prompt, signal: request.signal },
      );

      if (output.exitCode !== 0) {
        throw new AgentRunError(`Codex exited with code ${output.exitCode}: ${tail(output.stderr)}`);
      }

      return readFile(lastMessagePath, "utf8").catch(() => {
        throw new AgentRunError(`Codex finished without a final message: ${tail(output.stderr)}`);
      });
    });
  }
}
