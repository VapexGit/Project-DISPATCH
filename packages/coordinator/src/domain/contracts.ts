import { z } from "zod";

export const taskStatusSchema = z.enum(["queued", "running", "succeeded", "failed"]);

export const tokenUsageSchema = z.object({
  input: z.number().int().min(0),
  output: z.number().int().min(0),
  subagents: z.record(z.string(), z.number().int().min(0)).optional(),
  context: z.object({ used: z.number().int().min(0), limit: z.number().int().positive() }).optional(),
});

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

export const eventKindSchema = z.enum(["status", "message", "command", "tool", "file", "diff", "output", "agent", "image", "picture", "question", "answer", "prompt", "notice", "thinking", "alert", "error", "handle"]);

export const taskEventSchema = z.object({
  id: z.number().int(),
  taskId: z.string(),
  at: z.string(),
  kind: eventKindSchema,
  title: z.string().nullable(),
  text: z.string(),
  ref: z.string().nullable(),
  parent: z.string().nullable(),
});
