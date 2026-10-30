import { z } from "zod";
import type { AgentEvent } from "../domain/event.js";
import type { ImageStore, RunInfo } from "../domain/ports.js";
import type { TokenUsage } from "../domain/task.js";
import { relativeTo } from "./describe.js";
import { wholeFileDiff } from "./diff-text.js";
import { parseJsonLine } from "./process.js";

const imageTool = /image_gen(?:__|\.)imagegen/;
const watchedLine = /image_gen|"FileChange"|"input_image"|"turn_context"|"token_count"/;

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

const toolOutputSchema = z.object({
  timestamp: z.string(),
  type: z.literal("response_item"),
  payload: z.object({
    type: z.enum(["custom_tool_call_output", "function_call_output"]),
    call_id: z.string(),
    output: z.unknown(),
  }),
});

const inputImageSchema = z.object({ type: z.literal("input_image"), image_url: z.string() });

const dataUrl = /^data:(image\/[\w.+-]+);base64,(.+)$/s;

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

const turnContextSchema = z.object({
  timestamp: z.string(),
  type: z.literal("turn_context"),
  payload: z.object({ model: z.string(), effort: z.string().nullish() }),
});

const tokenCountSchema = z.object({
  timestamp: z.string(),
  type: z.literal("event_msg"),
  payload: z.object({
    type: z.literal("token_count"),
    info: z.object({ last_token_usage: z.object({ input_tokens: z.number(), output_tokens: z.number() }) }).nullable(),
  }),
});

const lineSchema = z.union([toolCallSchema, toolOutputSchema, completedSchema, turnContextSchema, tokenCountSchema]);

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

function dataUrlsIn(output: unknown): string[] {
  if (!Array.isArray(output)) return [];
  return output.flatMap((part) => {
    const parsed = inputImageSchema.safeParse(part);
    return parsed.success ? [parsed.data.image_url] : [];
  });
}

export class CodexRolloutParser {
  private readonly waitingImages: string[] = [];
  private readonly imageCalls = new Set<string>();
  private usage: TokenUsage = { input: 0, output: 0 };

  constructor(
    private readonly cwd: string,
    private readonly since: Date,
    private readonly images: ImageStore,
    private readonly onEvent: (event: AgentEvent) => void,
    private readonly onRunInfo: (info: RunInfo) => void,
    private readonly onUsage: (usage: TokenUsage) => void = () => {},
  ) {}

  push(line: string): void {
    if (!watchedLine.test(line)) return;
    const parsed = lineSchema.safeParse(parseJsonLine(line));
    if (!parsed.success || Date.parse(parsed.data.timestamp) < this.since.getTime()) return;
    const { payload } = parsed.data;
    if ("info" in payload) {
      if (payload.info) this.counted(payload.info.last_token_usage);
    } else if ("model" in payload) {
      this.onRunInfo({ model: payload.model, effort: payload.effort ?? null });
    } else if ("output" in payload) {
      if (!this.imageCalls.has(payload.call_id)) this.pictures(payload.output);
    } else if (!("item" in payload)) {
      if (imageTool.test(`${payload.name} ${payload.input ?? payload.arguments ?? ""}`)) this.started(payload.call_id);
    } else if (payload.item.type === "FileChange") this.changed(payload.item);
    else this.finished(payload.item);
  }

  private counted(last: { input_tokens: number; output_tokens: number }): void {
    this.usage = { input: this.usage.input + last.input_tokens, output: this.usage.output + last.output_tokens };
    this.onUsage(this.usage);
  }

  private changed(item: FileChangeItem): void {
    for (const [path, change] of Object.entries(item.changes)) {
      const ref = `${item.id}:${path}`;
      this.onEvent({ kind: "file", title: capitalize(change.type), text: relativeTo(this.cwd, path), ref });
      const diff = diffOf(change);
      if (diff) this.onEvent({ kind: "diff", text: diff, ref });
    }
  }

  private pictures(output: unknown): void {
    for (const url of dataUrlsIn(output)) {
      const [, mediaType = "", data = ""] = dataUrl.exec(url) ?? [];
      const path = this.images.save(data, mediaType);
      if (path) this.onEvent({ kind: "picture", text: path });
    }
  }

  private started(ref: string): void {
    this.waitingImages.push(ref);
    this.imageCalls.add(ref);
    this.onEvent({ kind: "image", text: "Generating image", ref });
  }

  private finished(item: ImageItem): void {
    if (this.waitingImages.length === 0) this.started(item.id);
    const ref = this.waitingImages.shift() ?? item.id;
    if (item.failure != null || !item.savedPath) {
      this.onEvent({ kind: "error", text: describeFailure(item.failure), ref });
      return;
    }
    const prompt = item.revisedPrompt ? { title: item.revisedPrompt } : {};
    this.onEvent({ kind: "output", text: item.savedPath, ref, ...prompt });
  }
}
