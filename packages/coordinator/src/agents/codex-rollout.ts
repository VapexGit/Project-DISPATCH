import { z } from "zod";
import type { AgentEvent } from "../domain/event.js";
import { relativeTo } from "./describe.js";
import { wholeFileDiff } from "./diff-text.js";
import { parseJsonLine } from "./process.js";

const imageTool = /image_gen(?:__|\.)imagegen/;

const toolCallSchema = z.object({
  timestamp: z.string(),
  type: z.literal("response_item"),
  payload: z.object({
    type: z.enum(["custom_tool_call", "function_call"]),
    call_id: z.string(),
    name: z.string(),
    input: z.string().optional(),
    arguments: z.string().optional(),
  }),
});

const imageItemSchema = z.object({
  type: z.literal("Extension"),
  kind: z.literal("image_gen.generation"),
  id: z.string(),
  savedPath: z.string().nullish(),
  revisedPrompt: z.string().nullish(),
  failure: z.unknown(),
});

const fileChangeSchema = z.union([
  z.object({ type: z.literal("update"), unified_diff: z.string() }),
  z.object({ type: z.enum(["add", "delete"]), content: z.string() }),
]);

const fileChangeItemSchema = z.object({
  type: z.literal("FileChange"),
  id: z.string(),
  changes: z.record(z.string(), fileChangeSchema),
});

const completedSchema = z.object({
  timestamp: z.string(),
  type: z.literal("event_msg"),
  payload: z.object({ type: z.literal("item_completed"), item: z.union([imageItemSchema, fileChangeItemSchema]) }),
});

const lineSchema = z.union([toolCallSchema, completedSchema]);

type ImageItem = z.infer<typeof imageItemSchema>;
type FileChangeItem = z.infer<typeof fileChangeItemSchema>;
type FileChange = z.infer<typeof fileChangeSchema>;

function describeFailure(failure: unknown): string {
  if (failure === null || failure === undefined) return "Image generation returned no file";
  return typeof failure === "string" ? failure : JSON.stringify(failure);
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function diffOf(change: FileChange): string {
  return "unified_diff" in change ? change.unified_diff : wholeFileDiff(change.content, change.type);
}

export class CodexRolloutParser {
  private imageRef: string | null = null;

  constructor(
    private readonly cwd: string,
    private readonly since: Date,
    private readonly onEvent: (event: AgentEvent) => void,
  ) {}

  push(line: string): void {
    if (!line.includes("image_gen") && !line.includes('"FileChange"')) return;
    const parsed = lineSchema.safeParse(parseJsonLine(line));
    if (!parsed.success || Date.parse(parsed.data.timestamp) < this.since.getTime()) return;
    const { payload } = parsed.data;
    if (!("item" in payload)) {
      if (imageTool.test(`${payload.name} ${payload.input ?? payload.arguments ?? ""}`)) this.started(payload.call_id);
    } else if (payload.item.type === "FileChange") this.changed(payload.item);
    else this.finished(payload.item);
  }

  private changed(item: FileChangeItem): void {
    for (const [path, change] of Object.entries(item.changes)) {
      const ref = `${item.id}:${path}`;
      this.onEvent({ kind: "file", title: capitalize(change.type), text: relativeTo(this.cwd, path), ref });
      const diff = diffOf(change);
      if (diff) this.onEvent({ kind: "diff", text: diff, ref });
    }
  }

  private started(ref: string): void {
    this.imageRef = ref;
    this.onEvent({ kind: "image", text: "Generating image", ref });
  }

  private finished(item: ImageItem): void {
    const ref = this.imageRef ?? item.id;
    if (this.imageRef === null) this.started(ref);
    if (item.failure != null || !item.savedPath) {
      this.onEvent({ kind: "error", text: describeFailure(item.failure), ref });
      return;
    }
    const prompt = item.revisedPrompt ? { title: item.revisedPrompt } : {};
    this.onEvent({ kind: "output", text: item.savedPath, ref, ...prompt });
  }
}
