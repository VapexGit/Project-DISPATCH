import type { EventKind, Task, TaskEvent } from "./api";

export function shortId(id: string): string {
  return id.slice(0, 8);
}

export function displayName(agent: string): string {
  return agent === "user" ? "you" : agent;
}

export function duration(fromMs: number, toMs: number): string {
  const seconds = Math.max(0, Math.round((toMs - fromMs) / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${seconds % 60}s`;
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

export function ago(iso: string, now: number): string {
  return `${duration(Date.parse(iso), now)} ago`;
}

export function clock(iso: string): string {
  return new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

const compactUnits = [
  { size: 1e12, suffix: "t" },
  { size: 1e9, suffix: "b" },
  { size: 1e6, suffix: "m" },
  { size: 1e3, suffix: "k" },
] as const;

export function tokenCount(amount: number): string {
  const unit = compactUnits.find(({ size }) => amount >= 1000 && Math.round((amount / size) * 10) >= 10);
  return unit ? `${(amount / unit.size).toFixed(1)}${unit.suffix}` : String(amount);
}

export function firstLine(text: string, max = 160): string {
  const line = text.trim().split("\n")[0] ?? "";
  return line.length > max ? `${line.slice(0, max)}…` : line;
}

export function sessionName(task: Task, max: number): string {
  return firstLine(task.title ?? task.prompt, max);
}

export function timing(task: Task, now: number): string {
  if (task.status === "queued") return `queued ${ago(task.createdAt, now)}`;
  const started = Date.parse(task.startedAt ?? task.createdAt);
  if (task.status === "running") return `running ${duration(started, now)}`;
  const finished = task.finishedAt ?? task.createdAt;
  return `${duration(started, Date.parse(finished))} · ${ago(finished, now)}`;
}

export function shortTiming(task: Task, now: number): string {
  if (task.status === "running") return duration(Date.parse(task.startedAt ?? task.createdAt), now);
  if (task.status === "queued") return "queued";
  return ago(task.finishedAt ?? task.createdAt, now).replace(" ago", "");
}

export function eventLabel(event: TaskEvent): string {
  return event.title ? `${event.title}(${firstLine(event.text, 120)})` : firstLine(event.text, 140);
}

export function isOutput(event: TaskEvent): boolean {
  return event.kind === "output" || event.kind === "diff" || event.kind === "picture" || event.kind === "thinking" || event.kind === "handle";
}

export function basename(path: string): string {
  return path.split("/").at(-1) ?? path;
}

export const kindGlyphs: Readonly<Record<EventKind, string>> = {
  status: "●",
  message: "›",
  command: "$",
  tool: "⚙",
  file: "✎",
  diff: "±",
  output: "⎿",
  agent: "◆",
  image: "▣",
  picture: "▣",
  question: "?",
  answer: "✓",
  prompt: ">",
  notice: "◇",
  thinking: "✻",
  alert: "⚑",
  error: "!",
  handle: "#",
};

const foldedLines = 4;
const foldedChars = 400;

export function foldArgs(text: string): string | null {
  const lines = text.split("\n");
  if (lines.length <= foldedLines && text.length <= foldedChars) return null;
  return `${lines.slice(0, foldedLines).join("\n").slice(0, foldedChars)}…`;
}
