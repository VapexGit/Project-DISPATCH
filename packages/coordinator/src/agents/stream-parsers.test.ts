import { describe, expect, it } from "vitest";
import type { AgentEvent } from "../domain/event.js";
import type { ImageStore } from "../domain/ports.js";
import { ClaudeStreamParser } from "./claude-stream.js";
import { CodexRolloutParser } from "./codex-rollout.js";
import { CodexStreamParser, unwrapShell } from "./codex-stream.js";

const cwd = "C:\\game";

const images: ImageStore = { save: (data, mediaType) => (mediaType === "image/gif" ? null : `C:\\images\\${data}.${mediaType}`) };

function collect(): { events: AgentEvent[]; onEvent: (event: AgentEvent) => void } {
  const events: AgentEvent[] = [];
  return { events, onEvent: (event) => events.push(event) };
}

function assistant(content: unknown[], parent: string | null = null) {
  return { type: "assistant", parent_tool_use_id: parent, message: { content } };
}

function user(content: unknown[], parent: string | null = null) {
  return { type: "user", parent_tool_use_id: parent, message: { content } };
}

describe("ClaudeStreamParser", () => {
  it("turns stream-json lines into linked events and an outcome", () => {
    const { events, onEvent } = collect();
    const sessions: string[] = [];
    const parser = new ClaudeStreamParser(cwd, images, onEvent, (id) => sessions.push(id));
    const lines = [
      { type: "system", subtype: "init", session_id: "claude-session", tools: ["Bash"] },
      assistant([{ type: "tool_use", id: "t1", name: "PowerShell", input: { command: "node --version" } }]),
      user([{ type: "tool_result", tool_use_id: "t1", content: "v22.20.0", is_error: false }]),
      assistant([{ type: "tool_use", id: "t2", name: "Task", input: { subagent_type: "Explore", description: "Find shop files" } }]),
      assistant([{ type: "tool_use", id: "t3", name: "Read", input: { file_path: "C:\\game\\src\\Shop.luau" } }], "t2"),
      user([{ type: "tool_result", tool_use_id: "t3", content: [{ type: "text", text: "local Shop" }] }], "t2"),
      user([{ type: "tool_result", tool_use_id: "t2", content: [{ type: "text", text: "Found Shop.luau" }] }]),
      assistant([{ type: "tool_use", id: "t4", name: "Edit", input: { file_path: "C:\\game\\src\\Shop.luau" } }]),
      {
        ...user([{ type: "tool_result", tool_use_id: "t4", content: "The file has been updated successfully." }]),
        tool_use_result: {
          filePath: "C:\\game\\src\\Shop.luau",
          structuredPatch: [{ oldStart: 3, oldLines: 3, newStart: 3, newLines: 3, lines: [" a", "-b", "+B", " c"] }],
        },
      },
      assistant([{ type: "tool_use", id: "t6", name: "Write", input: { file_path: "C:\\game\\note.txt" } }]),
      {
        ...user([{ type: "tool_result", tool_use_id: "t6", content: "File created successfully." }]),
        tool_use_result: { type: "create", filePath: "C:\\game\\note.txt", content: "hi\nthere\n", structuredPatch: [] },
      },
      assistant([{ type: "tool_use", id: "t5", name: "mcp__coordinator__acquire_lock", input: { resource: "file:x" } }]),
      user([{ type: "tool_result", tool_use_id: "t5", content: "held", is_error: true }]),
      assistant([{ type: "text", text: "All done." }]),
      { type: "result", subtype: "success", is_error: false, result: "All done." },
    ];

    lines.forEach((line) => parser.push(JSON.stringify(line)));
    parser.push("not json");

    expect(events).toEqual([
      { kind: "command", title: "PowerShell", text: "node --version", ref: "t1" },
      { kind: "output", text: "v22.20.0", ref: "t1" },
      { kind: "agent", title: "Explore", text: "Find shop files", ref: "t2" },
      { kind: "tool", title: "Read", text: "src/Shop.luau", ref: "t3", parent: "t2" },
      { kind: "output", text: "local Shop", ref: "t3", parent: "t2" },
      { kind: "output", text: "Found Shop.luau", ref: "t2" },
      { kind: "file", title: "Edit", text: "src/Shop.luau", ref: "t4" },
      { kind: "diff", text: "@@ -3,3 +3,3 @@\n a\n-b\n+B\n c", ref: "t4" },
      { kind: "file", title: "Write", text: "note.txt", ref: "t6" },
      { kind: "diff", text: "@@ -0,0 +1,2 @@\n+hi\n+there", ref: "t6" },
      { kind: "tool", title: "coordinator.acquire_lock", text: '{"resource":"file:x"}', ref: "t5" },
      { kind: "error", text: "held", ref: "t5" },
      { kind: "message", text: "All done." },
    ]);
    expect(parser.outcome).toEqual({ isError: false, subtype: "success", result: "All done." });
    expect(sessions).toEqual(["claude-session"]);
  });

  it("saves images in tool results as pictures in place of Claude's source note", () => {
    const { events, onEvent } = collect();
    const parser = new ClaudeStreamParser(cwd, images, onEvent, () => {});
    const image = (data: string, mediaType: string) => ({ type: "image", source: { type: "base64", media_type: mediaType, data } });
    const lines = [
      assistant([{ type: "tool_use", id: "s1", name: "mcp__Roblox_Studio__screen_capture", input: { capture_id: "Shop" } }]),
      user([
        {
          type: "tool_result",
          tool_use_id: "s1",
          content: [image("abc", "image/jpeg"), { type: "text", text: "[Image: source: C:\\Users\\me\\.claude\\blob.jpg]" }],
        },
      ]),
      assistant([{ type: "tool_use", id: "s2", name: "mcp__blender__get_screenshot_of_window_as_image", input: {} }]),
      user([{ type: "tool_result", tool_use_id: "s2", content: [image("def", "image/png"), { type: "text", text: "1920x1080" }] }]),
      assistant([{ type: "tool_use", id: "s3", name: "mcp__blender__get_screenshot_of_window_as_image", input: {} }]),
      user([{ type: "tool_result", tool_use_id: "s3", content: [image("ghi", "image/gif")] }]),
    ];

    lines.forEach((line) => parser.push(JSON.stringify(line)));

    expect(events.filter((event) => event.kind !== "tool")).toEqual([
      { kind: "picture", text: "C:\\images\\abc.image/jpeg", ref: "s1" },
      { kind: "picture", text: "C:\\images\\def.image/png", ref: "s2" },
      { kind: "output", text: "1920x1080", ref: "s2" },
      { kind: "output", text: "", ref: "s3" },
    ]);
  });
});

describe("CodexStreamParser", () => {
  it("turns exec --json lines into linked events and a final message", () => {
    const { events, onEvent } = collect();
    const sessions: string[] = [];
    const parser = new CodexStreamParser(cwd, onEvent, (id) => sessions.push(id));
    const lines = [
      { type: "thread.started", thread_id: "codex-thread" },
      { type: "item.completed", item: { id: "0", type: "agent_message", text: "Checking." } },
      {
        type: "item.started",
        item: { id: "1", type: "command_execution", command: "\"C:\\pwsh.exe\" -Command 'node --version'", aggregated_output: "", exit_code: null },
      },
      { type: "item.completed", item: { id: "1", type: "command_execution", command: "x", aggregated_output: "v22.20.0\r\n", exit_code: 0 } },
      { type: "item.started", item: { id: "2", type: "command_execution", command: "bad", exit_code: null } },
      { type: "item.completed", item: { id: "2", type: "command_execution", command: "bad", aggregated_output: "boom", exit_code: 1 } },
      { type: "item.completed", item: { id: "3", type: "file_change", changes: [{ path: "C:\\game\\note.txt", kind: "add" }] } },
      { type: "item.started", item: { id: "4", type: "mcp_tool_call", server: "blender", tool: "get_objects_summary", arguments: {} } },
      { type: "item.completed", item: { id: "4", type: "mcp_tool_call", server: "blender", tool: "get_objects_summary", result: { ok: true } } },
      { type: "error", message: "Reconnecting... 1/5" },
      { type: "item.completed", item: { id: "5", type: "agent_message", text: "Done." } },
      { type: "turn.completed", usage: {} },
    ];

    lines.forEach((line) => parser.push(JSON.stringify(line)));

    expect(events).toEqual([
      { kind: "message", text: "Checking." },
      { kind: "command", title: "Shell", text: "node --version", ref: "1" },
      { kind: "output", text: "v22.20.0\r\n", ref: "1" },
      { kind: "command", title: "Shell", text: "bad", ref: "2" },
      { kind: "error", text: "exit 1\nboom", ref: "2" },
      { kind: "tool", title: "blender.get_objects_summary", text: "", ref: "4" },
      { kind: "output", text: '{"ok":true}', ref: "4" },
      { kind: "error", text: "Reconnecting... 1/5" },
      { kind: "message", text: "Done." },
    ]);
    expect(parser.lastMessage).toBe("Done.");
    expect(parser.failure).toBeNull();
    expect(sessions).toEqual(["codex-thread"]);
  });

  it("unwraps PowerShell commands in either quote style", () => {
    expect(unwrapShell(`"C:\\pwsh.exe" -Command 'Get-Content ''a b'''`)).toBe("Get-Content 'a b'");
    expect(unwrapShell(`"C:\\pwsh.exe" -Command "Get-ChildItem -Force; echo \\"hi\\""`)).toBe('Get-ChildItem -Force; echo "hi"');
    expect(unwrapShell("ls -la")).toBe("ls -la");
  });

  it("reports a failed turn", () => {
    const parser = new CodexStreamParser(cwd, () => {});
    parser.push(JSON.stringify({ type: "turn.failed", error: { message: "model_not_found" } }));
    expect(parser.failure).toBe("model_not_found");
  });
});

describe("CodexRolloutParser", () => {
  const since = new Date("2026-10-28T12:09:00.000Z");

  function toolCall(timestamp: string, callId: string, input: string) {
    return { timestamp, type: "response_item", payload: { type: "custom_tool_call", call_id: callId, name: "exec", input } };
  }

  function generated(timestamp: string, id: string, fields: Record<string, unknown>) {
    return {
      timestamp,
      type: "event_msg",
      payload: { type: "item_completed", item: { type: "Extension", kind: "image_gen.generation", id, result: "iVBOR", ...fields } },
    };
  }

  it("turns image generation in the rollout into an image event and its saved file", () => {
    const { events, onEvent } = collect();
    const parser = new CodexRolloutParser(cwd, since, images, onEvent);
    const lines = [
      generated("2026-10-28T11:40:23.856Z", "old", { savedPath: "C:\\old.png", failure: null }),
      toolCall("2026-10-28T12:09:07.000Z", "call_skill", "text(await tools.exec_command({cmd:\"Get-Content image_gen/SKILL.md\"}))"),
      toolCall("2026-10-28T12:09:08.409Z", "call_1", "const result = await tools.image_gen__imagegen({prompt:\"a blue circle\"});"),
      generated("2026-10-28T12:09:22.803Z", "exec-1", { savedPath: "C:\\images\\exec-1.png", revisedPrompt: "A blue circle", failure: null }),
      toolCall("2026-10-28T12:10:00.000Z", "call_2", "await tools.image_gen__imagegen({prompt})"),
      generated("2026-10-28T12:10:20.000Z", "exec-2", { savedPath: null, failure: "moderation_blocked" }),
    ];

    lines.forEach((line) => parser.push(JSON.stringify(line)));

    expect(events).toEqual([
      { kind: "image", text: "Generating image", ref: "call_1" },
      { kind: "output", text: "C:\\images\\exec-1.png", ref: "call_1", title: "A blue circle" },
      { kind: "image", text: "Generating image", ref: "call_2" },
      { kind: "error", text: "moderation_blocked", ref: "call_2" },
    ]);
  });

  it("opens an image event when only the finished image is seen", () => {
    const { events, onEvent } = collect();
    const parser = new CodexRolloutParser(cwd, since, images, onEvent);
    parser.push(JSON.stringify(generated("2026-10-28T12:09:22.803Z", "exec-1", { savedPath: "C:\\a.png", failure: null })));
    expect(events).toEqual([
      { kind: "image", text: "Generating image", ref: "exec-1" },
      { kind: "output", text: "C:\\a.png", ref: "exec-1" },
    ]);
  });

  it("saves images that tools return to Codex as pictures, except generated ones", () => {
    const { events, onEvent } = collect();
    const parser = new CodexRolloutParser(cwd, since, images, onEvent);
    const output = (timestamp: string, callId: string, parts: unknown[]) => ({
      timestamp,
      type: "response_item",
      payload: { type: "custom_tool_call_output", call_id: callId, output: parts },
    });
    const picture = (url: string) => ({ type: "input_image", image_url: url, detail: "high" });

    parser.push(JSON.stringify(output("2026-10-28T11:00:00.000Z", "old", [picture("data:image/png;base64,old")])));
    parser.push(JSON.stringify(toolCall("2026-10-28T12:09:01.000Z", "call_cap", "await tools.mcp__roblox_studio__screen_capture({})")));
    parser.push(
      JSON.stringify(
        output("2026-10-28T12:09:02.000Z", "call_cap", [
          { type: "input_text", text: "Script completed" },
          picture("data:image/jpeg;base64,/9j/4A"),
        ]),
      ),
    );
    parser.push(JSON.stringify(toolCall("2026-10-28T12:09:08.000Z", "call_gen", "await tools.image_gen__imagegen({prompt})")));
    parser.push(JSON.stringify(output("2026-10-28T12:09:20.000Z", "call_gen", [picture("data:image/png;base64,gen")])));

    expect(events).toEqual([
      { kind: "picture", text: "C:\\images\\/9j/4A.image/jpeg" },
      { kind: "image", text: "Generating image", ref: "call_gen" },
    ]);
  });

  it("turns file changes in the rollout into file events with their diffs", () => {
    const { events, onEvent } = collect();
    const parser = new CodexRolloutParser(cwd, since, images, onEvent);
    const changed = (timestamp: string, changes: Record<string, unknown>) => ({
      timestamp,
      type: "event_msg",
      payload: { type: "item_completed", item: { type: "FileChange", id: "exec-9", changes, status: "completed" } },
    });

    parser.push(JSON.stringify(changed("2026-10-28T11:00:00.000Z", { "C:\\game\\old.luau": { type: "add", content: "x\n" } })));
    parser.push(
      JSON.stringify(
        changed("2026-10-28T12:09:30.000Z", {
          "C:\\game\\src\\Shop.luau": { type: "update", unified_diff: "@@ -1,2 +1,2 @@\n-a\n+A\n b\n", move_path: null },
          "C:\\game\\gone.luau": { type: "delete", content: "bye\r\n" },
        }),
      ),
    );

    expect(events).toEqual([
      { kind: "file", title: "Update", text: "src/Shop.luau", ref: "exec-9:C:\\game\\src\\Shop.luau" },
      { kind: "diff", text: "@@ -1,2 +1,2 @@\n-a\n+A\n b\n", ref: "exec-9:C:\\game\\src\\Shop.luau" },
      { kind: "file", title: "Delete", text: "gone.luau", ref: "exec-9:C:\\game\\gone.luau" },
      { kind: "diff", text: "@@ -1,1 +0,0 @@\n-bye", ref: "exec-9:C:\\game\\gone.luau" },
    ]);
  });
});
