import { z } from "zod";
import type { Caller } from "./caller.js";

export const taskStatusSchema = z.enum(["queued", "running", "succeeded", "failed"]);

export type TaskStatus = z.infer<typeof taskStatusSchema>;

export const modelSettingSchema = z
  .string()
  .regex(/^[\w.:[\]-]+$/, "Model and effort names may only contain letters, digits and . : [ ] _ -")
  .nullable();

export interface ModelChoice {
  readonly model: string | null;
  readonly effort: string | null;
}

export interface ModelChoiceChange {
  readonly model?: string | null | undefined;
  readonly effort?: string | null | undefined;
}

export const defaultModelChoice: ModelChoice = { model: null, effort: null };

export const tokenUsageSchema = z.object({
  input: z.number().int().min(0),
  output: z.number().int().min(0),
  subagents: z.record(z.string(), z.number().int().min(0)).optional(),
  context: z.object({ used: z.number().int().min(0), limit: z.number().int().positive() }).optional(),
});

export type TokenUsage = z.infer<typeof tokenUsageSchema>;

const maxPromptAttachments = 10;

export const promptImagesSchema = z
  .array(z.object({ mediaType: z.enum(["image/png", "image/jpeg", "image/webp"]), data: z.base64().min(1) }))
  .max(maxPromptAttachments);

export type PromptImages = z.infer<typeof promptImagesSchema>;

export const promptFilesSchema = z
  .array(z.object({ name: z.string().trim().min(1).max(255), data: z.base64() }))
  .max(maxPromptAttachments);

export type PromptFiles = z.infer<typeof promptFilesSchema>;

export function withAttachedFiles(prompt: string, paths: readonly string[]): string {
  if (paths.length === 0) return prompt;
  const list = ["Attached files:", ...paths.map((path) => `- ${path}`)].join("\n");
  return prompt ? `${prompt}\n\n${list}` : list;
}

export const taskSchema = z.object({
  id: z.string(),
  agent: z.string(),
  prompt: z.string(),
  title: z.string().nullable(),
  requestedBy: z.string(),
  parentId: z.string().nullable(),
  continuesId: z.string().nullable(),
  sessionId: z.string().nullable(),
  projectDir: z.string().nullable(),
  model: z.string().nullable(),
  effort: z.string().nullable(),
  ranModel: z.string().nullable(),
  ranEffort: z.string().nullable(),
  usage: tokenUsageSchema.nullable(),
  images: z.array(z.string()),
  depth: z.number().int().positive(),
  status: taskStatusSchema,
  result: z.string().nullable(),
  error: z.string().nullable(),
  createdAt: z.string(),
  startedAt: z.string().nullable(),
  finishedAt: z.string().nullable(),
});

export type Task = z.infer<typeof taskSchema>;

export function startTask(task: Task, now: Date): Task {
  return { ...task, status: "running", startedAt: now.toISOString() };
}

export function completeTask(task: Task, result: string, now: Date): Task {
  return { ...task, status: "succeeded", result, finishedAt: now.toISOString() };
}

export function failTask(task: Task, error: string, now: Date): Task {
  return { ...task, status: "failed", error, finishedAt: now.toISOString() };
}

export function hasFinished(task: Task): boolean {
  return task.status === "succeeded" || task.status === "failed";
}

const maxTitleLength = 80;

export function sessionTitle(reply: string): string | null {
  const firstLine = reply.trim().split("\n")[0] ?? "";
  const title = firstLine.replace(/^[\s"'`*#]+|[\s"'`*.]+$/g, "");
  return title ? title.slice(0, maxTitleLength) : null;
}

export function isCompactPrompt(prompt: string): boolean {
  return /^\/compact(?:\s|$)/.test(prompt);
}

export function compactInstructions(prompt: string): string {
  return prompt.slice("/compact".length).trim();
}

export function sessionMessage(from: Caller, text: string): string {
  if (!from.taskId) return `Dispatch message from ${from.agent}, a session outside Dispatch that can't receive replies:\n${text}`;
  return [
    `Dispatch message from ${from.agent} (task ${from.taskId}):`,
    text,
    `If it needs an answer, call message_session("${from.taskId}", ...). A message wakes a finished session, so don't send one only to acknowledge this.`,
  ].join("\n");
}

const leadingCommand = /^\/[\w:.-]+(?:\s|$)/;

export function leadsWithCommand(prompt: string): boolean {
  return leadingCommand.test(prompt);
}

export function withNotices(prompt: string, notices: readonly string[]): string {
  return (leadsWithCommand(prompt) ? [prompt, ...notices] : [...notices, prompt]).join("\n\n");
}

export function delegatedPrompt(task: Pick<Task, "id" | "requestedBy" | "prompt">, briefing: string): string {
  const assignment = [
    `You are working on coordinator task ${task.id}, requested by ${task.requestedBy}.`,
    `Your final message is returned to ${task.requestedBy} as the task result, so make it a complete report.`,
  ];
  if (leadsWithCommand(task.prompt)) return [task.prompt, "", "---", "", briefing, "", "---", "", ...assignment].join("\n");
  return [briefing, "", "---", "", ...assignment, "", "## Task", "", task.prompt].join("\n");
}
