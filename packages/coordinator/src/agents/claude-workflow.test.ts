import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { AgentEvent } from "../domain/event.js";
import type { ImageStore } from "../domain/ports.js";
import { ClaudeStreamParser } from "./claude-stream.js";
import { workflowAgentLine } from "./claude-workflow.js";
import { RolloutFollower } from "./rollout-follower.js";

const images: ImageStore = { save: () => null, read: () => ({ base64: "", mediaType: "image/png" }) };

const transcript = [
  { type: "user", isSidechain: true, agentId: "a1", message: { role: "user", content: "[Workflow harness — computed task] Find games" } },
  { type: "attachment", agentId: "a1", attachment: { type: "skill_listing" } },
  { type: "api-request-blob", agentId: "a1", message: { role: "user", content: [{ type: "text", text: "system reminder" }] } },
  {
    type: "assistant",
    agentId: "a1",
    message: { content: [{ type: "tool_use", id: "t1", name: "WebSearch", input: { query: "roblox press game" } }] },
  },
  { type: "user", agentId: "a1", message: { content: [{ type: "tool_result", tool_use_id: "t1", content: "3 results" }] } },
  { type: "assistant", agentId: "a1", message: { content: [{ type: "text", text: "Nobody owns this theme." }] } },
].map((line) => JSON.stringify(line));

function agentEvents(lines: readonly string[]): AgentEvent[] {
  const events: AgentEvent[] = [];
  const parser = new ClaudeStreamParser("C:\\game", images, (event) => events.push(event), () => {});
  for (const line of lines) parser.push(workflowAgentLine(line, "a1"));
  return events;
}

const expected: AgentEvent[] = [
  { kind: "tool", title: "WebSearch", text: "roblox press game", ref: "t1", parent: "a1" },
  { kind: "output", text: "3 results", ref: "t1", parent: "a1" },
  { kind: "message", text: "Nobody owns this theme.", parent: "a1" },
];

describe("workflowAgentLine", () => {
  it("turns a workflow agent's transcript into its own events, skipping its prompt and Claude Code's bookkeeping", () => {
    expect(agentEvents(transcript)).toEqual(expected);
  });

  it("keeps a tool's structured result so an agent's edits still get a diff", () => {
    const line = JSON.stringify({ type: "user", message: { content: [] }, toolUseResult: { type: "create", content: "x" } });
    expect(JSON.parse(workflowAgentLine(line, "a1"))).toEqual({
      type: "user",
      message: { content: [] },
      parent_tool_use_id: "a1",
      tool_use_result: { type: "create", content: "x" },
    });
  });
});

describe("following a workflow agent's transcript", () => {
  let dir: string;

  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("reads the agent's file as Claude Code writes it", async () => {
    dir = mkdtempSync(join(tmpdir(), "dispatch-workflow-"));
    const file = join(dir, "agent-a1.jsonl");
    writeFileSync(join(dir, "agent-a2.jsonl"), `${transcript[3]}\n`);
    writeFileSync(file, `${transcript.slice(0, 4).join("\n")}\n`);
    const lines: string[] = [];
    const follower = new RolloutFollower(dir, "a1", (line) => lines.push(line));
    follower.start();
    await follower.catchUp();
    appendFileSync(file, `${transcript.slice(4).join("\n")}\n`);
    await follower.stop();

    expect(agentEvents(lines)).toEqual(expected);
  });
});
