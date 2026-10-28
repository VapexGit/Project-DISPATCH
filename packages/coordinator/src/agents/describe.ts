import { isAbsolute, relative } from "node:path";

const summaryKeys = ["file_path", "notebook_path", "command", "pattern", "path", "url", "query", "description", "prompt"] as const;

export function relativeTo(cwd: string, path: string): string {
  const inside = relative(cwd, path);
  return inside && !inside.startsWith("..") && !isAbsolute(inside) ? inside.replaceAll("\\", "/") : path;
}

export function summarizeInput(input: unknown, cwd: string): string {
  if (typeof input !== "object" || input === null) return "";
  const record = input as Record<string, unknown>;
  for (const key of summaryKeys) {
    const value = record[key];
    if (typeof value === "string" && value) return key.endsWith("path") ? relativeTo(cwd, value) : value;
  }
  const json = JSON.stringify(record);
  return json === "{}" ? "" : json;
}

export function describeToolName(name: string): string {
  const mcp = /^mcp__(.+?)__(.+)$/.exec(name);
  return mcp ? `${mcp[1]}.${mcp[2]}` : name;
}

export function stringField(input: unknown, key: string): string | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  const value = (input as Record<string, unknown>)[key];
  return typeof value === "string" && value ? value : undefined;
}
