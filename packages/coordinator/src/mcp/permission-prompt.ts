import { z } from "zod";
import { type Approval, type ApprovalSubject, denialMessage } from "../domain/access.js";

export const permissionPromptInput = {
  tool_name: z.string(),
  input: z.record(z.string(), z.unknown()),
  tool_use_id: z.string().optional(),
};

const commandTools = new Set(["Bash", "PowerShell"]);
const editTools = new Set(["Edit", "Write", "MultiEdit", "NotebookEdit"]);
const ownTool = /^mcp__coordinator__(.+)$/;
const desktopControls = new Set(["focus_window", "mouse", "keyboard"]);
const detailLength = 200;

function detailOf(input: Readonly<Record<string, unknown>>): string {
  const text = JSON.stringify(input);
  return text.length > detailLength ? `${text.slice(0, detailLength)}…` : text;
}

function stringField(input: Readonly<Record<string, unknown>>, key: string): string | null {
  const value = input[key];
  return typeof value === "string" && value ? value : null;
}

export function claudePermissionSubject(toolName: string, input: Readonly<Record<string, unknown>>): ApprovalSubject | null {
  const own = ownTool.exec(toolName)?.[1];
  if (own !== undefined && !desktopControls.has(own)) return null;
  const command = stringField(input, "command");
  if (commandTools.has(toolName) && command) return { kind: "command", command };
  const path = stringField(input, "file_path") ?? stringField(input, "notebook_path");
  if (editTools.has(toolName) && path) return { kind: "edit", paths: [path] };
  return { kind: "tool", tool: toolName, detail: detailOf(input) };
}

export function claudePermissionReply(approval: Approval, input: Readonly<Record<string, unknown>>) {
  return approval.allowed ? { behavior: "allow", updatedInput: input } : { behavior: "deny", message: denialMessage(approval.said) };
}
