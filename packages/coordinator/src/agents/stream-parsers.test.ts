import { describe, expect, it } from "vitest";
import type { AgentEvent } from "../domain/event.js";
import type { AgentLimits } from "../domain/limits.js";
import type { LiveUpdate } from "../domain/live.js";
import type { ImageStore } from "../domain/ports.js";
import type { TokenUsage } from "../domain/task.js";
import { ClaudeStreamParser } from "./claude-stream.js";
import { CodexRolloutParser } from "./codex-rollout.js";
import { CodexStreamParser, unwrapShell } from "./codex-stream.js";

const cwd = "C:\\game";

const images: ImageStore = {
  save: (data, mediaType) => (mediaType === "image/gif" ? null : `C:\\images\\${data}.${mediaType}`),
  read: () => ({ base64: "", mediaType: "image/png" }),
};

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

function streamEvent(event: unknown, parent: string | null = null) {
  return { type: "stream_event", parent_tool_use_id: parent, event };
}

describe("ClaudeStreamParser", () => {
  it("reports what Claude is doing while it thinks, writes and runs a tool", () => {
    const { events, onEvent } = collect();
    const live: LiveUpdate[] = [];
    let clock = 1000;
    const parser = new ClaudeStreamParser(cwd, images, onEvent, () => {}, () => {}, (update) => live.push(update), undefined, undefined, () => clock);
    const lines = [
      { type: "system", subtype: "status", status: "requesting", session_id: "s" },
      streamEvent({ type: "message_start", message: {} }),
      streamEvent({ type: "content_block_start", index: 0, content_block: { type: "thinking", thinking: "", signature: "" } }),
      streamEvent({ type: "content_block_delta", index: 0, delta: { type: "thinking_delta", thinking: "", estimated_tokens: null } }),
    ];
    for (const line of lines) parser.push(JSON.stringify(line));
    clock += 12_400;
    const rest = [
      streamEvent({ type: "content_block_stop", index: 0 }),
      streamEvent({ type: "content_block_start", index: 1, content_block: { type: "tool_use", id: "t1", name: "mcp__blender__get_objects_summary", input: {} } }),
      streamEvent({ type: "content_block_delta", index: 1, delta: { type: "input_json_delta", partial_json: "{" } }),
      streamEvent({ type: "content_block_stop", index: 1 }),
      { type: "system", subtype: "status", status: "requesting", session_id: "s" },
      streamEvent({ type: "content_block_start", index: 0, content_block: { type: "text", text: "" } }),
      streamEvent({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Hel" } }),
      streamEvent({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "lo" } }),
      { type: "system", subtype: "status", status: "compacting", session_id: "s" },
      { type: "system", subtype: "api_retry", attempt: 2, max_retries: 10 },
    ];
    for (const line of rest) parser.push(JSON.stringify(line));

    expect(live).toEqual([
      { phase: "requesting", fresh: true, tokens: 0 },
      { phase: "thinking", fresh: true, tokens: 0 },
      { phase: "tool", detail: "blender.get_objects_summary", fresh: true, tokens: 0 },
      { phase: "tool", tokens: 0 },
      { phase: "requesting", fresh: true, tokens: 0 },
      { phase: "writing", fresh: true, tokens: 0 },
      { phase: "writing", delta: "Hel", tokens: 1 },
      { phase: "writing", delta: "lo", tokens: 2 },
      { phase: "compacting", fresh: true, tokens: 2 },
      { phase: "retrying", detail: "attempt 2", tokens: 2 },
    ]);
    expect(events).toEqual([{ kind: "thinking", text: "Thought for 12s" }]);
  });

  it("counts up through a step from thinking, text and tool input, then lands on the real count", () => {
    const live: LiveUpdate[] = [];
    const parser = new ClaudeStreamParser(cwd, images, () => {}, () => {}, () => {}, (update) => live.push(update));
    const block = (delta: unknown) => streamEvent({ type: "content_block_delta", index: 0, delta });
    const lines = [
      streamEvent({ type: "message_start", message: { usage: { input_tokens: 2, output_tokens: 5 } } }),
      streamEvent({ type: "content_block_start", index: 0, content_block: { type: "thinking" } }),
      block({ type: "thinking_delta", thinking: "", estimated_tokens: 50 }),
      block({ type: "thinking_delta", thinking: "", estimated_tokens: 150 }),
      block({ type: "thinking_delta", thinking: "", estimated_tokens: null }),
      block({ type: "signature_delta", signature: "abc" }),
      streamEvent({ type: "content_block_stop", index: 0 }),
      streamEvent({ type: "content_block_start", index: 1, content_block: { type: "text" } }),
      block({ type: "text_delta", text: "a".repeat(40) }),
      streamEvent({ type: "content_block_start", index: 2, content_block: { type: "tool_use", name: "Write" } }),
      block({ type: "input_json_delta", partial_json: "b".repeat(80) }),
      streamEvent({ type: "message_delta", usage: { input_tokens: 2, output_tokens: 300 } }),
      { type: "system", subtype: "status", status: "requesting", session_id: "s" },
      streamEvent({ type: "message_start", message: { usage: { input_tokens: 2, output_tokens: 5 } } }),
      block({ type: "thinking_delta", thinking: "", estimated_tokens: 50 }),
    ];

    lines.forEach((line) => parser.push(JSON.stringify(line)));

    expect(live.map((update) => [update.phase, update.tokens])).toEqual([
      ["thinking", 0],
      ["thinking", 50],
      ["thinking", 200],
      ["writing", 200],
      ["writing", 210],
      ["tool", 210],
      ["tool", 230],
      ["requesting", 300],
      ["requesting", 350],
    ]);
  });

  it("adds a subagent's writing to the live count until the result replaces it", () => {
    const live: LiveUpdate[] = [];
    const parser = new ClaudeStreamParser(cwd, images, () => {}, () => {}, () => {}, (update) => live.push(update));
    const lines = [
      streamEvent({ type: "content_block_start", content_block: { type: "tool_use", name: "Agent" } }),
      assistant([{ type: "text", text: "a".repeat(400) }], "agent-1"),
      { type: "result", subtype: "success", is_error: false, result: "b", usage: { input_tokens: 1, output_tokens: 700 } },
      { type: "system", subtype: "status", status: "requesting", session_id: "s" },
    ];

    lines.forEach((line) => parser.push(JSON.stringify(line)));

    expect(live.map((update) => update.tokens)).toEqual([0, 100, 700]);
    expect(live[1]).toEqual({ phase: "tool", tokens: 100 });
  });

  it("leaves out thinking under a second, and a subagent's stream", () => {
    const { events, onEvent } = collect();
    const live: LiveUpdate[] = [];
    const parser = new ClaudeStreamParser(cwd, images, onEvent, () => {}, () => {}, (update) => live.push(update), undefined, undefined, () => 5);
    parser.push(JSON.stringify(streamEvent({ type: "content_block_start", content_block: { type: "thinking" } })));
    parser.push(JSON.stringify(streamEvent({ type: "content_block_stop" })));
    parser.push(JSON.stringify(streamEvent({ type: "content_block_start", content_block: { type: "text" } }, "agent-1")));

    expect(events).toEqual([]);
    expect(live).toEqual([{ phase: "thinking", fresh: true, tokens: 0 }]);
  });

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
      { kind: "output", text: "Found Shop.luau", ref: "t2", long: true },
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

  it("finishes a background subagent when its notification arrives, not at launch", () => {
    const { events, onEvent } = collect();
    const parser = new ClaudeStreamParser(cwd, images, onEvent, () => {});
    const launch = { subagent_type: "general-purpose", description: "say hi", run_in_background: true };
    const lines = [
      assistant([{ type: "tool_use", id: "b1", name: "Agent", input: launch }]),
      user([{ type: "tool_result", tool_use_id: "b1", content: [{ type: "text", text: "Async agent launched successfully." }] }]),
      assistant([{ type: "text", text: "hi" }], "b1"),
      { type: "system", subtype: "task_notification", task_id: "a1", tool_use_id: "b1", status: "completed", summary: "hi" },
      assistant([{ type: "tool_use", id: "b2", name: "Agent", input: { ...launch, description: "fail" } }]),
      user([{ type: "tool_result", tool_use_id: "b2", content: "Async agent launched successfully." }]),
      { type: "system", subtype: "task_notification", task_id: "a2", tool_use_id: "b2", status: "failed" },
    ];

    lines.forEach((line) => parser.push(JSON.stringify(line)));

    expect(events).toEqual([
      { kind: "agent", title: "general-purpose", text: "say hi", ref: "b1" },
      { kind: "message", text: "hi", parent: "b1" },
      { kind: "output", text: "hi", ref: "b1", long: true },
      { kind: "agent", title: "general-purpose", text: "fail", ref: "b2" },
      { kind: "error", text: "Agent failed", ref: "b2" },
    ]);
  });

  it("is done only once the main thread has answered and no background subagent is still running", () => {
    const { events, onEvent } = collect();
    const parser = new ClaudeStreamParser(cwd, images, onEvent, () => {});
    const push = (line: unknown): void => parser.push(JSON.stringify(line));
    const result = { type: "result", subtype: "success", is_error: false, result: "ok" };
    push(assistant([{ type: "tool_use", id: "b1", name: "Agent", input: { description: "sleeper", run_in_background: true } }]));
    push(user([{ type: "tool_result", tool_use_id: "b1", content: "Async agent launched successfully." }]));
    push(result);
    expect(parser.done).toBe(false);

    parser.messageSent("and then?");
    push({ type: "user", isReplay: true, message: { role: "user", content: "and then?" } });
    push(result);
    expect(parser.done).toBe(false);

    push({ type: "system", subtype: "task_notification", tool_use_id: "b1", status: "stopped", summary: "sleeper" });
    expect(parser.done).toBe(false);
    push(result);
    expect(parser.done).toBe(true);
    expect(events.at(-1)).toEqual({ kind: "error", text: "Agent stopped", ref: "b1" });
  });

  it("keeps listening when a message sent during the final reply is answered in a turn of its own", () => {
    const parser = new ClaudeStreamParser(cwd, images, () => {}, () => {});
    const push = (line: unknown): void => parser.push(JSON.stringify(line));
    const result = { type: "result", subtype: "success", is_error: false, result: "ok" };
    const init = { type: "system", subtype: "init", session_id: "s1" };
    const replay = (content: string) => ({ type: "user", isReplay: true, message: { role: "user", content } });

    parser.messageSent("first");
    push(init);
    push(replay("first"));
    parser.messageSent("second");
    push(result);
    expect(parser.done).toBe(false);

    push(init);
    push(replay("second"));
    push(result);
    expect(parser.done).toBe(true);
  });

  it("is done when Claude Code merges several messages sent during the final reply into one echo", () => {
    const parser = new ClaudeStreamParser(cwd, images, () => {}, () => {});
    const push = (line: unknown): void => parser.push(JSON.stringify(line));
    const result = { type: "result", subtype: "success", is_error: false, result: "ok" };
    const init = { type: "system", subtype: "init", session_id: "s1" };
    const replay = (content: string) => ({ type: "user", isReplay: true, message: { role: "user", content } });

    parser.messageSent("first");
    push(init);
    push(replay("first"));
    parser.messageSent("like how they do it");
    parser.messageSent("we won't copy their code");
    parser.messageSent("we just copy the method");
    push(result);
    expect(parser.done).toBe(false);

    push(init);
    push(replay("like how they do it\nwe won't copy their code\nwe just copy the method"));
    push(result);
    expect(parser.done).toBe(true);
  });

  it("shows the main thread as waiting when it has answered and a message is still queued", () => {
    const live: LiveUpdate[] = [];
    const parser = new ClaudeStreamParser(cwd, images, () => {}, () => {}, () => {}, (update) => live.push(update));
    const push = (line: unknown): void => parser.push(JSON.stringify(line));
    parser.messageSent("first");
    push({ type: "system", subtype: "init", session_id: "s1" });
    push({ type: "user", isReplay: true, message: { role: "user", content: "first" } });
    push({ type: "stream_event", event: { type: "content_block_start", content_block: { type: "text" } } });
    push({ type: "stream_event", event: { type: "content_block_delta", delta: { type: "text_delta", text: "Done." } } });
    parser.messageSent("one");
    parser.messageSent("two");
    push({ type: "result", subtype: "success", is_error: false, result: "ok" });
    expect(live.at(-1)).toMatchObject({ phase: "waiting", detail: "2 queued messages", fresh: true, waitingOn: [] });
  });

  it("still waits for a message the merged echo doesn't include", () => {
    const parser = new ClaudeStreamParser(cwd, images, () => {}, () => {});
    const push = (line: unknown): void => parser.push(JSON.stringify(line));
    const result = { type: "result", subtype: "success", is_error: false, result: "ok" };
    const init = { type: "system", subtype: "init", session_id: "s1" };
    const replay = (content: string) => ({ type: "user", isReplay: true, message: { role: "user", content } });

    parser.messageSent("first");
    push(init);
    push(replay("first"));
    parser.messageSent("one");
    parser.messageSent("two");
    push(result);
    push(init);
    parser.messageSent("three");
    push(replay("one\ntwo"));
    push(result);
    expect(parser.done).toBe(false);

    push(init);
    push(replay("three"));
    push(result);
    expect(parser.done).toBe(true);
  });

  it("is done after one result when a message sent during a tool call joins the same turn", () => {
    const parser = new ClaudeStreamParser(cwd, images, () => {}, () => {});
    const push = (line: unknown): void => parser.push(JSON.stringify(line));
    parser.messageSent("first");
    push({ type: "system", subtype: "init", session_id: "s1" });
    push({ type: "user", isReplay: true, message: { role: "user", content: "first" } });
    parser.messageSent("also this");
    push({ type: "user", isReplay: true, message: { role: "user", content: "also this" } });
    push({ type: "result", subtype: "success", is_error: false, result: "ok" });
    expect(parser.done).toBe(true);
  });

  it("counts a slash command sent mid-reply as taken when its turn starts, since Claude Code doesn't echo it", () => {
    const parser = new ClaudeStreamParser(cwd, images, () => {}, () => {});
    const push = (line: unknown): void => parser.push(JSON.stringify(line));
    const result = { type: "result", subtype: "success", is_error: false, result: "ok" };
    parser.messageSent("first");
    push({ type: "system", subtype: "init", session_id: "s1" });
    push({ type: "user", isReplay: true, message: { role: "user", content: "first" } });
    parser.messageSent("/cost");
    push(result);
    expect(parser.done).toBe(false);
    push({ type: "system", subtype: "init", session_id: "s1" });
    push(result);
    expect(parser.done).toBe(true);
  });

  it("is done when a message sent during a turn a background agent's notification started is echoed", () => {
    const parser = new ClaudeStreamParser(cwd, images, () => {}, () => {});
    const push = (line: unknown): void => parser.push(JSON.stringify(line));
    const result = { type: "result", subtype: "success", is_error: false, result: "ok" };
    const init = { type: "system", subtype: "init", session_id: "s1" };
    parser.messageSent("first");
    push(init);
    push({ type: "user", isReplay: true, message: { role: "user", content: "first" } });
    push(assistant([{ type: "tool_use", id: "b1", name: "Agent", input: { description: "builder", run_in_background: true } }]));
    push(user([{ type: "tool_result", tool_use_id: "b1", content: "Async agent launched successfully." }]));
    push(result);
    push({ type: "system", subtype: "task_notification", tool_use_id: "b1", status: "completed", summary: "built" });
    push(init);
    parser.messageSent("also this");
    push({ type: "user", isReplay: true, message: { role: "user", content: "also this" } });
    push(result);
    expect(parser.done).toBe(true);
  });

  it("shows the main thread as waiting once it has answered and background work still runs", () => {
    const live: LiveUpdate[] = [];
    const parser = new ClaudeStreamParser(cwd, images, () => {}, () => {}, () => {}, (update) => live.push(update));
    const push = (line: unknown): void => parser.push(JSON.stringify(line));
    const result = { type: "result", subtype: "success", is_error: false, result: "ok" };
    for (const id of ["b1", "b2"]) {
      push(assistant([{ type: "tool_use", id, name: "Agent", input: { description: "reader", run_in_background: true } }]));
    }
    push(assistant([{ type: "tool_use", id: "s1", name: "Bash", input: { command: "sleep 20", run_in_background: true } }]));
    push({ type: "system", subtype: "task_started", tool_use_id: "s1", task_id: "bkw1" });
    push({ type: "stream_event", event: { type: "content_block_start", content_block: { type: "text" } } });
    push({ type: "stream_event", event: { type: "content_block_delta", delta: { type: "text_delta", text: "I'll wait for their reports." } } });
    push(result);
    expect(live.at(-1)).toMatchObject({ phase: "waiting", detail: "2 agents and 1 background command", fresh: true, waitingOn: ["b1", "b2", "s1"] });

    push({ type: "system", subtype: "task_notification", tool_use_id: "s1", status: "completed", summary: "done" });
    push({ type: "system", subtype: "task_notification", tool_use_id: "b1", status: "completed", summary: "read" });
    push({ type: "system", subtype: "status", status: "requesting" });
    push(result);
    expect(live.at(-1)).toMatchObject({ phase: "waiting", detail: "1 agent", waitingOn: ["b2"] });

    push({ type: "system", subtype: "task_notification", tool_use_id: "b2", status: "completed", summary: "read" });
    const before = live.length;
    push(result);
    expect(live.length).toBe(before);
    expect(parser.done).toBe(true);
  });

  it("keeps listening while a background shell runs, until the turn its notification starts has answered", () => {
    const parser = new ClaudeStreamParser(cwd, images, () => {}, () => {});
    const push = (line: unknown): void => parser.push(JSON.stringify(line));
    const result = { type: "result", subtype: "success", is_error: false, result: "ok" };
    push(assistant([{ type: "tool_use", id: "s1", name: "Bash", input: { command: "sleep 20", run_in_background: true } }]));
    push({ type: "system", subtype: "task_started", tool_use_id: "s1", task_id: "bkw1", task_type: "local_bash" });
    push(user([{ type: "tool_result", tool_use_id: "s1", content: "Command running in background with ID: bkw1." }]));
    push(result);
    expect(parser.done).toBe(false);

    push({ type: "system", subtype: "task_notification", tool_use_id: "s1", task_id: "bkw1", status: "completed", summary: "done" });
    expect(parser.done).toBe(false);
    push(result);
    expect(parser.done).toBe(true);
  });

  it("shows a background command the way the terminal does: launched, named when stopped, and its ending", () => {
    const events: AgentEvent[] = [];
    const parser = new ClaudeStreamParser(cwd, images, (event) => events.push(event), () => {});
    const push = (line: unknown): void => parser.push(JSON.stringify(line));
    const description = "Run delayed echo that exits with code 3 in background";
    push(assistant([{ type: "tool_use", id: "s1", name: "Bash", input: { command: "sleep 6; exit 3", description, run_in_background: true } }]));
    push({ type: "system", subtype: "task_started", tool_use_id: "s1", task_id: "b2azu12fs", description, task_type: "local_bash" });
    push({
      ...user([{ type: "tool_result", tool_use_id: "s1", content: "Command running in background with ID: b2azu12fs. Output is being written to: x.output." }]),
      tool_use_result: { stdout: "", stderr: "", interrupted: false, backgroundTaskId: "b2azu12fs" },
    });
    push(assistant([{ type: "tool_use", id: "t1", name: "TaskStop", input: { task_id: "b2azu12fs" } }]));
    const summary = `Background command "${description}" failed with exit code 3`;
    push({ type: "system", subtype: "task_notification", tool_use_id: "s1", status: "failed", summary });

    expect(events).toEqual([
      { kind: "command", title: "Bash", text: "sleep 6; exit 3", ref: "s1" },
      { kind: "handle", text: "b2azu12fs", ref: "s1" },
      { kind: "output", text: expect.stringContaining("Command running in background"), ref: "s1", title: "Running in the background" },
      { kind: "tool", title: "TaskStop", text: description, ref: "t1" },
      { kind: "status", text: summary },
    ]);
  });

  it("finishes a turn whose background command the user stopped, since Claude Code starts no turn for it", () => {
    const events: AgentEvent[] = [];
    const parser = new ClaudeStreamParser(cwd, images, (event) => events.push(event), () => {});
    const push = (line: unknown): void => parser.push(JSON.stringify(line));
    push(assistant([{ type: "tool_use", id: "s1", name: "Bash", input: { command: "sleep 60", run_in_background: true } }]));
    push({ type: "system", subtype: "task_started", tool_use_id: "s1", task_id: "b48mex1ra", description: "Sleep 60 seconds" });
    push({ type: "result", subtype: "success", is_error: false, result: "started" });
    expect(parser.done).toBe(false);

    push({ type: "system", subtype: "task_notification", tool_use_id: "s1", status: "stopped", summary: "Sleep 60 seconds" });
    expect(parser.done).toBe(true);
    expect(events.at(-1)).toEqual({ kind: "status", text: 'Background command "Sleep 60 seconds" stopped' });
  });

  it("updates what it waits for when the user stops one of two background commands", () => {
    const live: LiveUpdate[] = [];
    const parser = new ClaudeStreamParser(cwd, images, () => {}, () => {}, () => {}, (update) => live.push(update));
    const push = (line: unknown): void => parser.push(JSON.stringify(line));
    for (const id of ["s1", "s2"]) {
      push(assistant([{ type: "tool_use", id, name: "Bash", input: { command: "sleep 60", run_in_background: true } }]));
      push({ type: "system", subtype: "task_started", tool_use_id: id, task_id: `task-${id}` });
    }
    push({ type: "result", subtype: "success", is_error: false, result: "started" });
    expect(live.at(-1)).toMatchObject({ phase: "waiting", detail: "2 background commands", waitingOn: ["s1", "s2"] });

    push({ type: "system", subtype: "task_notification", tool_use_id: "s1", status: "stopped", summary: "sleep" });
    expect(live.at(-1)).toMatchObject({ phase: "waiting", detail: "1 background command", waitingOn: ["s2"] });
    expect(parser.done).toBe(false);
  });

  it("shows a Monitor as watching in the background", () => {
    const events: AgentEvent[] = [];
    const parser = new ClaudeStreamParser(cwd, images, (event) => events.push(event), () => {});
    const push = (line: unknown): void => parser.push(JSON.stringify(line));
    push(assistant([{ type: "tool_use", id: "m1", name: "Monitor", input: { command: "tail -f log", description: "Watch the log" } }]));
    push({
      ...user([{ type: "tool_result", tool_use_id: "m1", content: "Monitor started (task bus6cwm0p, expires in 1m unless the source ends first)." }]),
      tool_use_result: { taskId: "bus6cwm0p", timeoutMs: 60000, persistent: false },
    });
    expect(events.at(-1)).toMatchObject({ kind: "output", title: "Watching in the background" });
  });

  describe("a workflow", () => {
    const script = "export const meta = { name: 'probe', description: 'Probe workflow', phases: [{ title: 'Ping' }] }\nawait agent('pong')";
    const launch = [
      assistant([{ type: "tool_use", id: "w1", name: "Workflow", input: { script } }]),
      { type: "system", subtype: "task_started", tool_use_id: "w1", task_id: "wh1", task_type: "local_workflow", description: "Probe workflow" },
      {
        ...user([{ type: "tool_result", tool_use_id: "w1", content: "Workflow launched in background. Task ID: wh1" }]),
        tool_use_result: { status: "async_launched", taskId: "wh1", taskType: "local_workflow", runId: "wf_1" },
      },
    ];
    const phase = { type: "workflow_phase", index: 1, title: "Ping" };
    const pinger = { type: "workflow_agent", index: 1, label: "pinger", phaseIndex: 1, agentId: "a1", promptPreview: "Reply pong" };
    const checker = { type: "workflow_agent", index: 2, label: "checker", phaseIndex: 1, agentId: "a2", promptPreview: "Check it" };
    const progress = (items: unknown[], total: number) => ({
      type: "system",
      subtype: "task_progress",
      tool_use_id: "w1",
      usage: { total_tokens: total, tool_uses: 0, duration_ms: 50 },
      workflow_progress: items,
    });
    const notification = (items: unknown[], status = "completed") => ({
      type: "system",
      subtype: "task_notification",
      tool_use_id: "w1",
      status,
      output_file: "C:\\tmp\\wh1.output",
      summary: 'Dynamic workflow "Probe workflow" completed',
      usage: { total_tokens: 22000, tool_uses: 0, duration_ms: 1500 },
      workflow_progress: items,
    });
    const result = { type: "result", subtype: "success", is_error: false, result: "ok" };

    it("shows its phases and agents as they start and finish, with the result from its output file", () => {
      const { events, onEvent } = collect();
      const readText = (path: string) => (path === "C:\\tmp\\wh1.output" ? JSON.stringify({ result: { a: "pong" } }) : null);
      const parser = new ClaudeStreamParser(cwd, images, onEvent, () => {}, () => {}, () => {}, () => {}, readText);
      const done = { ...pinger, state: "done", tokens: 21976, toolCalls: 0, durationMs: 1515, resultPreview: "pong" };
      const lines = [
        ...launch,
        progress([phase, { ...pinger, state: "start" }, { ...checker, state: "start" }], 0),
        progress([phase, done, { ...checker, state: "start" }], 21976),
        notification([phase, done, { ...checker, state: "start" }]),
      ];

      lines.forEach((line) => parser.push(JSON.stringify(line)));

      expect(events).toEqual([
        { kind: "agent", title: "workflow", text: "Probe workflow", ref: "w1" },
        { kind: "status", text: "Ping", parent: "w1" },
        { kind: "agent", title: "pinger", text: "Reply pong", ref: "a1", parent: "w1" },
        { kind: "agent", title: "checker", text: "Check it", ref: "a2", parent: "w1" },
        { kind: "output", text: "pong", ref: "a1", parent: "w1", long: true, title: "Done (0 tool uses · 22.0k tokens · 1.5s)" },
        { kind: "error", text: "Agent start", ref: "a2", parent: "w1" },
        { kind: "output", text: '{\n  "a": "pong"\n}', ref: "w1", long: true, title: "Done (0 tool uses · 22.0k tokens · 1.5s)" },
      ]);
    });

    it("asks for each agent's transcript in the launch's transcript dir as the agent starts", () => {
      const followed: string[][] = [];
      const parser = new ClaudeStreamParser(cwd, images, () => {}, () => {}, () => {}, () => {}, () => {}, undefined, undefined, (dir, agentId) =>
        followed.push([dir, agentId]),
      );
      const [call, started, launched] = launch;
      const withDir = { ...launched, tool_use_result: { status: "async_launched", transcriptDir: "C:\runs\wf_1" } };
      const lines = [call, started, progress([phase, { ...pinger, state: "start" }], 0), withDir, progress([phase, { ...pinger, state: "done" }, { ...checker, state: "start" }], 0)];

      lines.forEach((line) => parser.push(JSON.stringify(line)));

      expect(followed).toEqual([
        ["C:\runs\wf_1", "a1"],
        ["C:\runs\wf_1", "a2"],
      ]);
    });

    it("waits for the output file Claude Code fills just after the notification, and falls back to the summary", () => {
      const { events, onEvent } = collect();
      let written = "";
      const parser = new ClaudeStreamParser(cwd, images, onEvent, () => {}, () => {}, () => {}, () => {}, () => written);
      [...launch, notification([phase])].forEach((line) => parser.push(JSON.stringify(line)));
      expect(events.some((event) => event.ref === "w1" && event.kind === "output")).toBe(false);

      written = JSON.stringify({ result: "pong" });
      parser.push(JSON.stringify(result));
      expect(events.filter((event) => event.ref === "w1" && event.kind === "output").map((event) => event.text)).toEqual(["pong"]);

      const unwritten = collect();
      const other = new ClaudeStreamParser(cwd, images, unwritten.onEvent, () => {}, () => {}, () => {}, () => {}, () => "");
      [...launch, notification([phase])].forEach((line) => other.push(JSON.stringify(line)));
      other.finish();
      expect(unwritten.events.at(-1)).toEqual({
        kind: "output",
        text: 'Dynamic workflow "Probe workflow" completed',
        ref: "w1",
        long: true,
        title: "Done (0 tool uses · 22.0k tokens · 1.5s)",
      });
    });

    it("reports each workflow agent's tokens so its tab can count them", () => {
      const usages: TokenUsage[] = [];
      const parser = new ClaudeStreamParser(cwd, images, () => {}, () => {}, (usage) => usages.push(usage));

      [...launch, progress([phase, { ...pinger, state: "start", tokens: 900 }], 900)].forEach((line) => parser.push(JSON.stringify(line)));

      expect(usages.at(-1)?.subagents).toEqual({ w1: 900, a1: 900 });
    });

    it("keeps the turn open until the workflow's notification, then ends after the turn it starts", () => {
      const parser = new ClaudeStreamParser(cwd, images, () => {}, () => {});
      [...launch, result].forEach((line) => parser.push(JSON.stringify(line)));
      expect(parser.done).toBe(false);

      parser.push(JSON.stringify(notification([phase])));
      expect(parser.done).toBe(false);
      parser.push(JSON.stringify(result));
      expect(parser.done).toBe(true);
    });

    it("records a stopped workflow as an error", () => {
      const { events, onEvent } = collect();
      const parser = new ClaudeStreamParser(cwd, images, onEvent, () => {});

      [...launch, notification([], "stopped")].forEach((line) => parser.push(JSON.stringify(line)));

      expect(events.at(-1)).toEqual({ kind: "error", text: "Workflow stopped", ref: "w1" });
    });
  });

  it("treats an agent Claude launched async as running until its notification, even without run_in_background", () => {
    const { events, onEvent } = collect();
    const parser = new ClaudeStreamParser(cwd, images, onEvent, () => {});
    const lines = [
      assistant([{ type: "tool_use", id: "b1", name: "Agent", input: { subagent_type: "Explore", description: "find shop" } }]),
      {
        ...user([{ type: "tool_result", tool_use_id: "b1", content: [{ type: "text", text: "Async agent launched successfully." }] }]),
        tool_use_result: { isAsync: true, status: "async_launched", agentId: "a1" },
      },
      assistant([{ type: "text", text: "Shop is in Shop.luau" }], "b1"),
      { type: "system", subtype: "task_notification", tool_use_id: "b1", status: "completed", summary: "done" },
    ];

    lines.forEach((line) => parser.push(JSON.stringify(line)));

    expect(events).toEqual([
      { kind: "agent", title: "Explore", text: "find shop", ref: "b1" },
      { kind: "message", text: "Shop is in Shop.luau", parent: "b1" },
      { kind: "output", text: "Shop is in Shop.luau", ref: "b1", long: true },
    ]);
  });

  it("records each subagent's id, and shows SendMessage reviving it as a new run with the message as its prompt", () => {
    const { events, onEvent } = collect();
    const parser = new ClaudeStreamParser(cwd, images, onEvent, () => {});
    const send = { to: "ag1", message: "Now say BANANA", summary: "Ask for banana" };
    const lines = [
      assistant([{ type: "tool_use", id: "t1", name: "Agent", input: { subagent_type: "general-purpose", description: "say apple" } }]),
      { type: "system", subtype: "task_started", tool_use_id: "t1", task_id: "ag1" },
      assistant([{ type: "text", text: "APPLE" }], "t1"),
      { type: "system", subtype: "task_notification", tool_use_id: "t1", task_id: "ag1", status: "completed", summary: "APPLE" },
      { ...user([{ type: "tool_result", tool_use_id: "t1", content: "APPLE" }]), tool_use_result: { status: "completed", agentId: "ag1" } },
      assistant([{ type: "tool_use", id: "s1", name: "SendMessage", input: send }]),
      { type: "system", subtype: "task_started", tool_use_id: "s1", task_id: "ag1" },
      { ...user([{ type: "tool_result", tool_use_id: "s1", content: "Resuming agent" }]), tool_use_result: { success: true, resumedAgentId: "ag1" } },
      assistant([{ type: "text", text: "BANANA" }], "t1"),
      { type: "system", subtype: "task_notification", tool_use_id: "s1", task_id: "ag1", status: "completed", summary: "BANANA" },
      assistant([{ type: "tool_use", id: "s2", name: "SendMessage", input: { to: "teammate", message: "hi" } }]),
      user([{ type: "tool_result", tool_use_id: "s2", content: "Sent" }]),
    ];

    lines.forEach((line) => parser.push(JSON.stringify(line)));

    expect(events).toEqual([
      { kind: "agent", title: "general-purpose", text: "say apple", ref: "t1" },
      { kind: "handle", text: "ag1", ref: "t1" },
      { kind: "message", text: "APPLE", parent: "t1" },
      { kind: "output", text: "APPLE", ref: "t1", long: true },
      { kind: "agent", title: "general-purpose", text: "Now say BANANA", ref: "s1" },
      { kind: "handle", text: "ag1", ref: "s1" },
      { kind: "message", text: "BANANA", parent: "s1" },
      { kind: "output", text: "BANANA", ref: "s1", long: true },
      expect.objectContaining({ kind: "tool", ref: "s2" }),
      { kind: "output", text: "Sent", ref: "s2" },
    ]);
  });

  it("matches a subagent revived from an earlier turn to the first unknown parent in the stream", () => {
    const { events, onEvent } = collect();
    const parser = new ClaudeStreamParser(cwd, images, onEvent, () => {});
    const lines = [
      assistant([{ type: "tool_use", id: "s1", name: "SendMessage", input: { to: "ag1", message: "Check the shop too" } }]),
      { type: "system", subtype: "task_started", tool_use_id: "s1", task_id: "ag1" },
      user([{ type: "tool_result", tool_use_id: "s1", content: "Resuming agent" }]),
      assistant([{ type: "text", text: "Shop is fine" }], "old-turn-call"),
      { type: "system", subtype: "task_notification", tool_use_id: "s1", task_id: "ag1", status: "completed", summary: "Shop is fine" },
    ];

    lines.forEach((line) => parser.push(JSON.stringify(line)));

    expect(events).toEqual([
      { kind: "agent", title: "agent", text: "Check the shop too", ref: "s1" },
      { kind: "handle", text: "ag1", ref: "s1" },
      { kind: "message", text: "Shop is fine", parent: "s1" },
      { kind: "output", text: "Shop is fine", ref: "s1", long: true },
    ]);
  });

  it("uses a background subagent's last message as its result, and stops the ones Claude exits on", () => {
    const { events, onEvent } = collect();
    const parser = new ClaudeStreamParser(cwd, images, onEvent, () => {});
    const launch = { subagent_type: "general-purpose", run_in_background: true };
    const lines = [
      assistant([{ type: "tool_use", id: "b1", name: "Agent", input: { ...launch, description: "audit" } }]),
      assistant([{ type: "tool_use", id: "b2", name: "Agent", input: { ...launch, description: "edit" } }]),
      user([{ type: "text", text: "Audit the vehicles folder." }], "b1"),
      assistant([{ type: "text", text: "Full report:\n- one\n- two" }], "b1"),
      { type: "system", subtype: "task_notification", tool_use_id: "b1", status: "completed", summary: 'Agent "audit" finished' },
      user([{ type: "text", text: "[Request interrupted by user]" }], "b2"),
    ];

    lines.forEach((line) => parser.push(JSON.stringify(line)));
    parser.finish();

    expect(events).toEqual([
      { kind: "agent", title: "general-purpose", text: "audit", ref: "b1" },
      { kind: "agent", title: "general-purpose", text: "edit", ref: "b2" },
      { kind: "message", text: "Full report:\n- one\n- two", parent: "b1" },
      { kind: "output", text: "Full report:\n- one\n- two", ref: "b1", long: true },
      { kind: "error", text: "Stopped: Claude exited before this agent finished", ref: "b2" },
    ]);
  });

  it("labels Read, Search, web and fetch results the way Claude Code's terminal does", () => {
    const { events, onEvent } = collect();
    const parser = new ClaudeStreamParser(cwd, images, onEvent, () => {});
    const call = (id: string, name: string, input: unknown, toolResult: unknown) => [
      assistant([{ type: "tool_use", id, name, input }]),
      { ...user([{ type: "tool_result", tool_use_id: id, content: "body" }]), tool_use_result: toolResult },
    ];
    const lines = [
      ...call("r", "Read", { file_path: "C:\game\a.luau" }, { type: "text", file: { numLines: 130, totalLines: 380 } }),
      ...call("g", "Glob", { pattern: "**/*.luau" }, { filenames: ["a.luau"], numFiles: 1 }),
      ...call("c", "Grep", { pattern: "Shop" }, { mode: "count", numFiles: 5, numMatches: 12 }),
      ...call("l", "Grep", { pattern: "Shop" }, { mode: "content", numFiles: 2, numLines: 1 }),
      ...call("w", "WebSearch", { query: "roblox" }, { query: "roblox", durationSeconds: 6.05, searchCount: 2 }),
      ...call("f", "WebFetch", { url: "https://x" }, { bytes: 10077, code: 200, codeText: "OK" }),
      ...call("b", "Bash", { command: "ls" }, { stdout: "body", stderr: "" }),
    ];

    lines.forEach((line) => parser.push(JSON.stringify(line)));

    expect(events.filter((event) => event.kind === "output").map((event) => event.title)).toEqual([
      "Read 130 lines",
      "Found 1 file",
      "Found 12 matches across 5 files",
      "Found 1 line",
      "Did 2 searches in 6s",
      "Received 9.8KB (200 OK)",
      undefined,
    ]);
  });

  it("counts each API call's new tokens from message_delta, then trusts each result's totals, leaving out cache reads", () => {
    const usages: unknown[] = [];
    const parser = new ClaudeStreamParser(cwd, images, () => {}, () => {}, (usage) => usages.push(usage));
    const api = { input_tokens: 2, cache_creation_input_tokens: 100, cache_read_input_tokens: 1000 };
    const placeholder = (id: string, content: unknown[], parent: string | null = null) => ({
      type: "assistant",
      parent_tool_use_id: parent,
      message: { id, usage: { ...api, output_tokens: 5 }, content },
    });
    const finished = (output: number, parent: string | null = null) => ({
      type: "stream_event",
      parent_tool_use_id: parent,
      event: { type: "message_delta", usage: { ...api, output_tokens: output } },
    });
    const lines = [
      { type: "stream_event", parent_tool_use_id: null, event: { type: "message_start", message: { usage: { ...api, output_tokens: 5 } } } },
      placeholder("m1", [{ type: "text", text: "a" }]),
      placeholder("m1", [{ type: "tool_use", id: "t1", name: "Bash", input: { command: "ls" } }]),
      finished(279),
      placeholder("s1", [{ type: "text", text: "sub" }], "t9"),
      finished(70, "t9"),
      placeholder("m2", [{ type: "text", text: "b" }]),
      finished(184),
      { type: "result", subtype: "success", is_error: false, result: "b", usage: { ...api, cache_read_input_tokens: 2000, output_tokens: 463 } },
    ];

    lines.forEach((line) => parser.push(JSON.stringify(line)));

    expect(usages).toEqual([
      { input: 102, output: 0 },
      { input: 102, output: 279 },
      { input: 204, output: 463 },
      { input: 102, output: 463 },
    ]);
  });

  it("totals every model's tokens since the last result, so subagents and Haiku calls count", () => {
    const usages: unknown[] = [];
    const parser = new ClaudeStreamParser(cwd, images, () => {}, () => {}, (usage) => usages.push(usage));
    const model = (input: number, read: number, created: number, output: number) => ({
      inputTokens: input,
      cacheReadInputTokens: read,
      cacheCreationInputTokens: created,
      outputTokens: output,
    });
    const result = (mainOutput: number, since: unknown, sessionTotal: unknown) => ({
      type: "result",
      subtype: "success",
      is_error: false,
      result: "b",
      usage: { input_tokens: 4, cache_read_input_tokens: 40243, cache_creation_input_tokens: 54080, output_tokens: mainOutput },
      modelUsage: sessionTotal,
      model_usage_since_last_result: since,
    });
    const first = { "claude-haiku-5-5": model(1250, 0, 0, 21), "claude-sonnet-5-5": model(8, 69347, 88862, 737) };
    const second = { "claude-sonnet-5-5": model(6, 108300, 740, 169) };
    const carriedOver = { ...first, "claude-sonnet-5-5": model(14, 177647, 89602, 906) };

    parser.push(JSON.stringify(result(260, first, first)));
    parser.push(JSON.stringify(result(169, second, carriedOver)));

    expect(usages).toEqual([
      { input: 90120, output: 758 },
      { input: 90866, output: 927 },
    ]);
  });

  it("keeps the unfinished step's tokens when a run stops before its result", () => {
    const usages: unknown[] = [];
    const parser = new ClaudeStreamParser(cwd, images, () => {}, () => {}, (usage) => usages.push(usage));
    parser.reportUnfinishedUsage();
    expect(usages).toEqual([]);

    const lines = [
      streamEvent({ type: "message_start", message: { usage: { input_tokens: 2, cache_read_input_tokens: 1000, output_tokens: 5 } } }),
      streamEvent({ type: "content_block_delta", delta: { type: "thinking_delta", thinking: "", estimated_tokens: 350 } }),
    ];
    lines.forEach((line) => parser.push(JSON.stringify(line)));
    parser.reportUnfinishedUsage();

    expect(usages.at(-1)).toEqual({ input: 2, output: 350 });
  });

  it("reports how full the main thread's context is, once Claude Code has said how big the window is", () => {
    const usages: unknown[] = [];
    const parser = new ClaudeStreamParser(cwd, images, () => {}, () => {}, (usage) => usages.push(usage));
    const start = (cacheRead: number, parent: string | null = null) =>
      streamEvent({ type: "message_start", message: { usage: { input_tokens: 2, cache_read_input_tokens: cacheRead, output_tokens: 5 } } }, parent);
    const windowSize = {
      type: "control_response",
      response: { subtype: "success", request_id: "context-usage", response: { totalTokens: 31273, maxTokens: 1000000, percentage: 3 } },
    };
    const lines = [start(100), windowSize, start(400000), start(900000, "agent1"), start(300)];

    lines.forEach((line) => parser.push(JSON.stringify(line)));

    expect(usages).toEqual([
      { input: 2, output: 0 },
      { input: 2, output: 0, context: { used: 400002, limit: 1000000 } },
      { input: 2, output: 0, context: { used: 302, limit: 1000000 } },
    ]);
  });

  it("drops the context figure and says so when the conversation is compacted", () => {
    const { events, onEvent } = collect();
    const usages: unknown[] = [];
    const parser = new ClaudeStreamParser(cwd, images, onEvent, () => {}, (usage) => usages.push(usage));
    const lines = [
      { type: "control_response", response: { subtype: "success", request_id: "context-usage", response: { maxTokens: 1000000 } } },
      {
        type: "system",
        subtype: "compact_boundary",
        session_id: "s",
        compact_metadata: { trigger: "manual", pre_tokens: 450000, post_tokens: 7909 },
      },
      { type: "result", subtype: "success", is_error: false, result: "", usage: { input_tokens: 0, output_tokens: 0 } },
    ];

    lines.forEach((line) => parser.push(JSON.stringify(line)));

    expect(events).toEqual([{ kind: "status", text: "Compacted the conversation from 450.0k tokens to 7.9k tokens" }]);
    expect(usages.at(-1)).toEqual({ input: 0, output: 0, context: { used: 7909, limit: 1000000 } });
  });

  it("ignores a control response that failed", () => {
    const usages: unknown[] = [];
    const parser = new ClaudeStreamParser(cwd, images, () => {}, () => {}, (usage) => usages.push(usage));
    const lines = [
      { type: "control_response", response: { subtype: "error", request_id: "context-usage", error: "unsupported" } },
      streamEvent({ type: "message_start", message: { usage: { input_tokens: 2, output_tokens: 5 } } }),
    ];

    lines.forEach((line) => parser.push(JSON.stringify(line)));

    expect(usages).toEqual([{ input: 2, output: 0 }]);
  });

  it("reports the account's session and weekly limits from rate_limit_event", () => {
    const limits: AgentLimits[] = [];
    const parser = new ClaudeStreamParser(cwd, images, () => {}, () => {}, () => {}, () => {}, (latest) => limits.push(latest));
    const lines = [
      { type: "rate_limit_event", rate_limit_info: { status: "allowed", resetsAt: 1793547600, rateLimitType: "five_hour" } },
      {
        type: "rate_limit_event",
        rate_limit_info: {
          status: "allowed",
          unifiedWindows: {
            five_hour: { utilization: 0.04, resetsAt: 1793547600, status: "allowed" },
            seven_day: { utilization: 0.66, resetsAt: 1793642400, status: "allowed" },
          },
        },
        session_id: "s",
      },
    ];

    lines.forEach((line) => parser.push(JSON.stringify(line)));

    expect(limits).toEqual([
      {
        session: { usedPercent: 4, resetsAt: "2026-11-01T15:40:00.000Z" },
        weekly: { usedPercent: 66, resetsAt: "2026-11-02T18:00:00.000Z" },
      },
    ]);
  });

  it("reports each subagent's latest total from task_progress alongside the turn's tokens", () => {
    const usages: unknown[] = [];
    const parser = new ClaudeStreamParser(cwd, images, () => {}, () => {}, (usage) => usages.push(usage));
    const progress = (ref: string, total: number) => ({
      type: "system",
      subtype: "task_progress",
      tool_use_id: ref,
      usage: { total_tokens: total, tool_uses: 1, duration_ms: 100 },
    });
    const finished = { type: "stream_event", parent_tool_use_id: null, event: { type: "message_delta", usage: { input_tokens: 10, output_tokens: 20 } } };
    const lines = [
      progress("a1", 29265),
      finished,
      progress("a1", 34269),
      progress("a2", 500),
      { type: "result", subtype: "success", is_error: false, result: "b", usage: { input_tokens: 10, output_tokens: 20 } },
    ];

    lines.forEach((line) => parser.push(JSON.stringify(line)));

    expect(usages).toEqual([
      { input: 0, output: 0, subagents: { a1: 29265 } },
      { input: 10, output: 20, subagents: { a1: 29265 } },
      { input: 10, output: 20, subagents: { a1: 34269 } },
      { input: 10, output: 20, subagents: { a1: 34269, a2: 500 } },
      { input: 10, output: 20, subagents: { a1: 34269, a2: 500 } },
    ]);
  });

  it("closes a background subagent with Claude Code's Done line", () => {
    const { events, onEvent } = collect();
    const parser = new ClaudeStreamParser(cwd, images, onEvent, () => {});
    const usage = { total_tokens: 34367, tool_uses: 3, duration_ms: 62000 };
    const lines = [
      assistant([{ type: "tool_use", id: "b1", name: "Agent", input: { subagent_type: "Explore", run_in_background: true } }]),
      assistant([{ type: "text", text: "report" }], "b1"),
      { type: "system", subtype: "task_notification", tool_use_id: "b1", status: "completed", usage },
    ];

    lines.forEach((line) => parser.push(JSON.stringify(line)));

    expect(events.at(-1)).toEqual({ kind: "output", text: "report", ref: "b1", long: true, title: "Done (3 tool uses · 34.4k tokens · 1m 2s)" });
  });

  it("builds a subagent's edit diff from the tool input when the stream sends no patch", () => {
    const { events, onEvent } = collect();
    const files: Record<string, string> = { "C:\\game\\Shop.luau": "local a = 1\r\nlocal price = 20\r\nreturn a\r\n" };
    const parser = new ClaudeStreamParser(cwd, images, onEvent, () => {}, () => {}, () => {}, undefined, (path) => files[path] ?? null);
    const edit = { file_path: "C:\\game\\Shop.luau", old_string: "local a = 1\nlocal price = 10", new_string: "local a = 1\nlocal price = 20" };
    const lines = [
      assistant([{ type: "tool_use", id: "e1", name: "Edit", input: edit }], "a1"),
      user([{ type: "tool_result", tool_use_id: "e1", content: "The file has been updated." }], "a1"),
      assistant([{ type: "tool_use", id: "e2", name: "Edit", input: { ...edit, file_path: "C:\\game\\Gone.luau" } }], "a1"),
      user([{ type: "tool_result", tool_use_id: "e2", content: "The file has been updated." }], "a1"),
    ];

    lines.forEach((line) => parser.push(JSON.stringify(line)));

    expect(events.filter((event) => event.kind !== "file")).toEqual([
      { kind: "diff", text: "@@ -1,2 +1,2 @@\n local a = 1\n-local price = 10\n+local price = 20", ref: "e1", parent: "a1" },
      { kind: "output", text: "The file has been updated.", ref: "e2", parent: "a1" },
    ]);
  });

  it("finishes a background agent launched inside a subagent under that subagent", () => {
    const { events, onEvent } = collect();
    const parser = new ClaudeStreamParser(cwd, images, onEvent, () => {});
    const lines = [
      assistant([{ type: "tool_use", id: "n1", name: "Agent", input: { subagent_type: "Explore", run_in_background: true } }], "a1"),
      { type: "system", subtype: "task_notification", tool_use_id: "n1", status: "completed", summary: "nested" },
    ];

    lines.forEach((line) => parser.push(JSON.stringify(line)));

    expect(events.at(-1)).toEqual({ kind: "output", text: "nested", ref: "n1", long: true, parent: "a1" });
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
  const notify = (method: string, params: unknown = {}) => JSON.stringify({ method, params });
  const started = (item: unknown) => notify("item/started", { item, threadId: "t", turnId: "u" });
  const completed = (item: unknown) => notify("item/completed", { item, threadId: "t", turnId: "u" });

  it("reports thinking between items and the tool while one runs", () => {
    const live: LiveUpdate[] = [];
    const parser = new CodexStreamParser(cwd, () => {}, (update) => live.push(update));
    const command = { id: "c1", type: "commandExecution", command: "ls", aggregatedOutput: null, exitCode: null };
    parser.push(notify("turn/started", { threadId: "t", turn: { id: "u" } }));
    parser.push(started(command));
    parser.push(completed({ ...command, aggregatedOutput: "", exitCode: 0 }));

    expect(live).toEqual([
      { phase: "thinking", fresh: true },
      { phase: "tool", detail: "Shell", fresh: true },
      { phase: "thinking", fresh: true },
    ]);
  });

  it("turns app-server notifications into linked events and a final message", () => {
    const { events, onEvent } = collect();
    const parser = new CodexStreamParser(cwd, onEvent);
    const tool = { id: "4", type: "mcpToolCall", server: "blender", tool: "get_objects_summary", arguments: {}, result: null, error: null };
    const lines = [
      notify("thread/started", { thread: { id: "t" } }),
      started({ id: "u1", type: "userMessage", content: [{ type: "text", text: "Go" }] }),
      completed({ id: "0", type: "agentMessage", text: "Checking.", phase: "commentary" }),
      started({ id: "1", type: "commandExecution", command: "\"C:\pwsh.exe\" -Command 'node --version'", aggregatedOutput: null, exitCode: null }),
      completed({ id: "1", type: "commandExecution", command: "x", aggregatedOutput: "v22.20.0\r\n", exitCode: 0 }),
      started({ id: "2", type: "commandExecution", command: "bad", aggregatedOutput: null, exitCode: null }),
      completed({ id: "2", type: "commandExecution", command: "bad", aggregatedOutput: "boom", exitCode: 1 }),
      completed({ id: "3", type: "fileChange", changes: [{ path: "C:\game\note.txt", kind: "add" }] }),
      started(tool),
      completed({ ...tool, result: { content: [], structuredContent: { ok: true } } }),
      started({ ...tool, id: "5" }),
      completed({ ...tool, id: "5", error: { message: "Blender isn't running" } }),
      notify("error", { error: { message: "Reconnecting... 1/5" }, willRetry: true, threadId: "t", turnId: "u" }),
      completed({ id: "6", type: "agentMessage", text: "Done.", phase: "final_answer" }),
      notify("turn/completed", { threadId: "t", turn: { id: "u", status: "completed", error: null } }),
    ];

    lines.forEach((line) => parser.push(line));

    expect(events).toEqual([
      { kind: "message", text: "Checking." },
      { kind: "command", title: "Shell", text: "node --version", ref: "1" },
      { kind: "output", text: "v22.20.0\r\n", ref: "1" },
      { kind: "command", title: "Shell", text: "bad", ref: "2" },
      { kind: "error", text: "exit 1\nboom", ref: "2" },
      { kind: "tool", title: "blender.get_objects_summary", text: "", ref: "4" },
      { kind: "output", text: "", ref: "4" },
      { kind: "tool", title: "blender.get_objects_summary", text: "", ref: "5" },
      { kind: "error", text: "Blender isn't running", ref: "5" },
      { kind: "error", text: "Reconnecting... 1/5" },
      { kind: "message", text: "Done." },
    ]);
    expect(parser.lastMessage).toBe("Done.");
  });

  it("keeps the start of long output, reads MCP text, and finishes silent commands", () => {
    const { events, onEvent } = collect();
    const parser = new CodexStreamParser(cwd, onEvent);
    const long = `first line\n${"x".repeat(5000)}`;
    const mcpResult = {
      content: [
        { type: "text", text: '{\n  "released": "file:a.md"\n}' },
        { type: "image", data: "iVBOR", mimeType: "image/png" },
      ],
      structuredContent: null,
      _meta: null,
    };
    const lines = [
      completed({ id: "1", type: "commandExecution", command: "cat big", aggregatedOutput: long, exitCode: 0 }),
      completed({ id: "2", type: "commandExecution", command: "mkdir x", aggregatedOutput: null, exitCode: 0 }),
      completed({ id: "3", type: "mcpToolCall", server: "coordinator", tool: "release_lock", result: mcpResult, error: null }),
    ];

    lines.forEach((line) => parser.push(line));

    expect(events).toEqual([
      { kind: "output", text: long, ref: "1" },
      { kind: "output", text: "", ref: "2" },
      { kind: "output", text: '{\n  "released": "file:a.md"\n}', ref: "3" },
    ]);
  });

  it("unwraps PowerShell commands in either quote style", () => {
    expect(unwrapShell(`"C:\pwsh.exe" -Command 'Get-Content ''a b'''`)).toBe("Get-Content 'a b'");
    expect(unwrapShell(`"C:\pwsh.exe" -Command "Get-ChildItem -Force; echo \\"hi\\""`)).toBe('Get-ChildItem -Force; echo "hi"');
    expect(unwrapShell("ls -la")).toBe("ls -la");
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

  it("adds up this run's new token counts, leaving out cached input, and skips earlier turns", () => {
    const usages: unknown[] = [];
    const parser = new CodexRolloutParser(cwd, since, images, () => {}, () => {}, (usage) => usages.push(usage));
    const count = (timestamp: string, input: number, cached: number, output: number) => ({
      timestamp,
      type: "event_msg",
      payload: { type: "token_count", info: { last_token_usage: { input_tokens: input, cached_input_tokens: cached, output_tokens: output } } },
    });
    const lines = [
      count("2026-10-28T12:08:00.000Z", 9999, 0, 9999),
      { timestamp: "2026-10-28T12:09:01.000Z", type: "event_msg", payload: { type: "token_count", info: null } },
      count("2026-10-28T12:09:02.000Z", 21703, 0, 59),
      count("2026-10-28T12:09:03.000Z", 22684, 21504, 57),
    ];

    lines.forEach((line) => parser.push(JSON.stringify(line)));

    expect(usages).toEqual([
      { input: 21703, output: 59 },
      { input: 22883, output: 116 },
    ]);
  });

  it("reports the size of the latest response against the model's context window", () => {
    const usages: unknown[] = [];
    const parser = new CodexRolloutParser(cwd, since, images, () => {}, () => {}, (usage) => usages.push(usage));
    const count = (input: number, output: number) => ({
      timestamp: "2026-10-28T12:09:02.000Z",
      type: "event_msg",
      payload: { type: "token_count", info: { last_token_usage: { input_tokens: input, output_tokens: output }, model_context_window: 475000 } },
    });

    [count(32273, 129), count(40000, 200)].forEach((line) => parser.push(JSON.stringify(line)));

    expect(usages).toEqual([
      { input: 32273, output: 129, context: { used: 32402, limit: 475000 } },
      { input: 72273, output: 329, context: { used: 40200, limit: 475000 } },
    ]);
  });

  it("reports rate limits by window length and skips a limit with no windows", () => {
    const limits: AgentLimits[] = [];
    const parser = new CodexRolloutParser(cwd, since, images, () => {}, () => {}, () => {}, (latest) => limits.push(latest));
    const count = (rateLimits: unknown) => ({
      timestamp: "2026-10-28T12:09:02.000Z",
      type: "event_msg",
      payload: { type: "token_count", info: null, rate_limits: rateLimits },
    });
    const lines = [
      count({
        limit_id: "codex",
        primary: { used_percent: 1, window_minutes: 300, resets_at: 1793531246 },
        secondary: { used_percent: 5, window_minutes: 10080, resets_at: 1793780705 },
      }),
      count({ limit_id: "premium", primary: null, secondary: null }),
    ];

    lines.forEach((line) => parser.push(JSON.stringify(line)));

    expect(limits).toEqual([
      {
        session: { usedPercent: 1, resetsAt: new Date(1793531246000).toISOString() },
        weekly: { usedPercent: 5, resetsAt: new Date(1793780705000).toISOString() },
      },
    ]);
  });

  it("turns image generation in the rollout into an image event and its saved file", () => {
    const { events, onEvent } = collect();
    const parser = new CodexRolloutParser(cwd, since, images, onEvent, () => {});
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

  it("gives each overlapping image generation its own image", () => {
    const { events, onEvent } = collect();
    const parser = new CodexRolloutParser(cwd, since, images, onEvent, () => {});
    const output = (callId: string) => ({
      timestamp: "2026-10-28T12:09:30.000Z",
      type: "response_item",
      payload: { type: "function_call_output", call_id: callId, output: [{ type: "input_image", image_url: "data:image/png;base64,gen" }] },
    });
    const lines = [
      toolCall("2026-10-28T12:09:01.000Z", "call_a", "await tools.image_gen__imagegen({prompt:'a'})"),
      toolCall("2026-10-28T12:09:02.000Z", "call_b", "await tools.image_gen__imagegen({prompt:'b'})"),
      generated("2026-10-28T12:09:20.000Z", "exec-a", { savedPath: "C:\\a.png", failure: null }),
      output("call_a"),
      generated("2026-10-28T12:09:25.000Z", "exec-b", { savedPath: "C:\\b.png", failure: null }),
      output("call_b"),
    ];

    lines.forEach((line) => parser.push(JSON.stringify(line)));

    expect(events).toEqual([
      { kind: "image", text: "Generating image", ref: "call_a" },
      { kind: "image", text: "Generating image", ref: "call_b" },
      { kind: "output", text: "C:\\a.png", ref: "call_a" },
      { kind: "output", text: "C:\\b.png", ref: "call_b" },
    ]);
  });

  it("opens an image event when only the finished image is seen", () => {
    const { events, onEvent } = collect();
    const parser = new CodexRolloutParser(cwd, since, images, onEvent, () => {});
    parser.push(JSON.stringify(generated("2026-10-28T12:09:22.803Z", "exec-1", { savedPath: "C:\\a.png", failure: null })));
    expect(events).toEqual([
      { kind: "image", text: "Generating image", ref: "exec-1" },
      { kind: "output", text: "C:\\a.png", ref: "exec-1" },
    ]);
  });

  it("saves images that tools return to Codex as pictures, except generated ones", () => {
    const { events, onEvent } = collect();
    const parser = new CodexRolloutParser(cwd, since, images, onEvent, () => {});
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

  it("reports the model and effort each new turn ran with", () => {
    const infos: unknown[] = [];
    const parser = new CodexRolloutParser(cwd, since, images, () => {}, (info) => infos.push(info));
    const turn = (timestamp: string, model: string) => ({ timestamp, type: "turn_context", payload: { model, effort: "high", cwd } });

    parser.push(JSON.stringify(turn("2026-10-28T11:00:00.000Z", "gpt-old")));
    parser.push(JSON.stringify(turn("2026-10-28T12:09:00.000Z", "gpt-6.1-sol")));

    expect(infos).toEqual([{ model: "gpt-6.1-sol", effort: "high" }]);
  });

  it("turns file changes in the rollout into file events with their diffs", () => {
    const { events, onEvent } = collect();
    const parser = new CodexRolloutParser(cwd, since, images, onEvent, () => {});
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
