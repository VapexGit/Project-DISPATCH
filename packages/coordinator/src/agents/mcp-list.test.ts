import { describe, expect, it } from "vitest";
import { parseClaudeMcpList } from "./claude-agent.js";
import { parseCodexMcpList, parseCodexModels } from "./codex-agent.js";

describe("MCP list parsing", () => {
  it("reads claude mcp list output", () => {
    const lines = [
      "Checking MCP server health…",
      "claude.ai Gmail: https://gmailmcp.googleapis.com/mcp/v1 - √ Connected",
      "Roblox_Studio: cmd.exe /c %LOCALAPPDATA%\\Roblox\\mcp.bat - √ Connected",
      "blender: C:/Tools/blender-mcp.exe  - √ Connected",
      "coordinator: http://127.0.0.1:4100/mcp/claude (HTTP) - ✗ Failed to connect",
    ];
    expect(parseClaudeMcpList(lines)).toEqual([
      { name: "claude.ai Gmail", status: "Connected" },
      { name: "Roblox_Studio", status: "Connected" },
      { name: "blender", status: "Connected" },
      { name: "coordinator", status: "Failed to connect" },
    ]);
  });

  it("reads codex mcp list output", () => {
    const lines = [
      "Name           Command   Args   Env   Cwd   Status    Auth",
      "roblox_studio  cmd.exe   /c     -     -     enabled   Unsupported",
      "codex_app      cmd.exe   /d     X=*   C:/x  disabled  Unsupported",
      "",
      "Name         Url                              Bearer Token Env Var  Status   Auth",
      "coordinator  http://127.0.0.1:4100/mcp/codex  -                     enabled  Unknown",
    ];
    expect(parseCodexMcpList(lines)).toEqual([
      { name: "roblox_studio", status: "enabled" },
      { name: "codex_app", status: "disabled" },
      { name: "coordinator", status: "enabled" },
    ]);
  });
});

describe("Codex model cache parsing", () => {
  it("lists the visible models with their reasoning efforts", () => {
    const cache = {
      models: [
        {
          slug: "gpt-6-sol",
          display_name: "GPT-6-Sol",
          visibility: "list",
          supported_reasoning_levels: [{ effort: "low" }, { effort: "high" }],
        },
        { slug: "gpt-6-luna", visibility: "list", supported_reasoning_levels: [] },
        { slug: "gpt-reserve", visibility: "hide", supported_reasoning_levels: [{ effort: "low" }] },
      ],
    };
    expect(parseCodexModels(JSON.stringify(cache))).toEqual([
      { id: "gpt-6-sol", label: "GPT-6-Sol", efforts: ["low", "high"] },
      { id: "gpt-6-luna", label: "gpt-6-luna", efforts: [] },
    ]);
    expect(parseCodexModels("not json")).toEqual([]);
  });

  it("orders the models by Codex's priority, highest first", () => {
    const cache = {
      models: [
        { slug: "gpt-6-luna", visibility: "list", priority: 9 },
        { slug: "gpt-6.3-astra", visibility: "list", priority: 1 },
        { slug: "gpt-old", visibility: "list" },
      ],
    };
    expect(parseCodexModels(JSON.stringify(cache)).map((model) => model.id)).toEqual(["gpt-6.3-astra", "gpt-6-luna", "gpt-old"]);
  });
});
