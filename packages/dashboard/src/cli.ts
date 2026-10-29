import type { TaskEvent } from "./api";

export interface CallLine {
  readonly verb: string;
  readonly detail: string;
  readonly wrapped: boolean;
}

export interface BannerInfo {
  readonly version: string | null;
  readonly model: string | null;
  readonly modelLabel: string | null;
  readonly effort: string | null;
  readonly cwd: string | null;
}

export interface CliLook {
  readonly id: string;
  readonly bullet: string;
  readonly elbow: string;
  readonly caret: string;
  readonly mode: string;
  banner(info: BannerInfo): readonly string[];
  call(event: TaskEvent): CallLine;
  working(elapsed: string | null, tick: number): string;
}

const claudeSpinner = ["·", "✢", "✳", "✶", "✻", "✽"];
const claudeFileVerbs: Readonly<Record<string, string>> = { Edit: "Update", MultiEdit: "Update" };
const codexFileVerbs: Readonly<Record<string, string>> = { Add: "Added", Update: "Edited", Delete: "Deleted" };

function present(lines: readonly (string | null)[]): string[] {
  return lines.filter((line): line is string => Boolean(line));
}

function claudeToolName(title: string): string {
  const [server, ...tool] = title.split(".");
  return tool.length > 0 ? `${server} - ${tool.join(".")} (MCP)` : title;
}

const claudeLook: CliLook = {
  id: "claude",
  bullet: "⏺",
  elbow: "⎿",
  caret: ">",
  mode: "⏵⏵ bypass permissions on",
  banner: ({ version, modelLabel, effort, cwd }) =>
    present([`✻ Claude Code${version ? ` v${version}` : ""}`, present([modelLabel, effort]).join(" · "), cwd]),
  call: (event) => {
    const title = event.title ?? event.kind;
    if (event.kind === "agent") return { verb: title, detail: event.text, wrapped: true };
    if (event.kind === "file") return { verb: claudeFileVerbs[title] ?? title, detail: event.text, wrapped: true };
    if (event.kind === "tool") return { verb: claudeToolName(title), detail: event.text, wrapped: true };
    return { verb: title, detail: event.text, wrapped: true };
  },
  working: (elapsed, tick) =>
    `${claudeSpinner[tick % claudeSpinner.length]} Working…${elapsed ? ` (${elapsed} · esc to interrupt)` : ""}`,
};

const codexLook: CliLook = {
  id: "codex",
  bullet: "•",
  elbow: "└",
  caret: "›",
  mode: "full access · no sandbox",
  banner: ({ version, model, effort, cwd }) => [
    `>_ OpenAI Codex${version ? ` (v${version})` : ""}`,
    "",
    `model:     ${present([model ?? "default", effort]).join(" ")}`,
    ...present([cwd && `directory: ${cwd}`]),
  ],
  call: (event) => {
    const title = event.title ?? event.kind;
    if (event.kind === "command") return { verb: "Ran", detail: event.text, wrapped: false };
    if (event.kind === "file") return { verb: codexFileVerbs[title] ?? "Edited", detail: event.text, wrapped: false };
    if (event.kind === "tool") return { verb: "Called", detail: `${title}(${event.text})`, wrapped: false };
    return { verb: title, detail: event.text, wrapped: false };
  },
  working: (elapsed) => `Working${elapsed ? ` (${elapsed} • esc to interrupt)` : ""}`,
};

function genericLook(agent: string): CliLook {
  return {
    ...claudeLook,
    id: agent,
    mode: "",
    banner: ({ version, modelLabel, effort, cwd }) =>
      present([`${agent}${version ? ` v${version}` : ""}`, present([modelLabel, effort]).join(" · "), cwd]),
    working: (elapsed) => `Working…${elapsed ? ` (${elapsed})` : ""}`,
  };
}

export function lookFor(agent: string): CliLook {
  if (agent === "claude") return claudeLook;
  if (agent === "codex") return codexLook;
  return genericLook(agent);
}
