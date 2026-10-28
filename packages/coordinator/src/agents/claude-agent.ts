import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { AgentRunError } from "../domain/errors.js";
import type { AgentAdapter, AgentRunRequest } from "../domain/ports.js";
import { runProcess, tail } from "./process.js";
import { withTempDir } from "./temp-dir.js";

const claudeResultSchema = z.object({
  subtype: z.string(),
  is_error: z.boolean(),
  result: z.string().optional(),
});

function parseResult(stdout: string): z.infer<typeof claudeResultSchema> {
  try {
    return claudeResultSchema.parse(JSON.parse(stdout));
  } catch {
    throw new AgentRunError(`Claude returned unreadable output: ${tail(stdout)}`);
  }
}

function childEnvironment(): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(process.env).filter(([key]) => key !== "CLAUDECODE"));
}

export class ClaudeAgent implements AgentAdapter {
  readonly id = "claude";

  constructor(private readonly command = "claude") {}

  run(request: AgentRunRequest): Promise<string> {
    return withTempDir("coordinator-claude-", async (dir) => {
      const mcpConfigPath = join(dir, "mcp.json");
      await writeFile(
        mcpConfigPath,
        JSON.stringify({ mcpServers: { coordinator: { type: "http", url: request.coordinatorUrl } } }),
      );

      const output = await runProcess(
        this.command,
        [
          "-p",
          "--output-format",
          "json",
          "--permission-mode",
          "acceptEdits",
          "--allowedTools",
          "mcp__coordinator",
          "--mcp-config",
          mcpConfigPath,
        ],
        { cwd: request.cwd, stdin: request.prompt, signal: request.signal, env: childEnvironment() },
      );

      if (!output.stdout.trim()) {
        throw new AgentRunError(`Claude exited with code ${output.exitCode}: ${tail(output.stderr)}`);
      }

      const result = parseResult(output.stdout);
      if (result.is_error) throw new AgentRunError(`Claude failed (${result.subtype}): ${result.result ?? ""}`);
      return result.result ?? "";
    });
  }
}
