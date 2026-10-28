import { z } from "zod";
import type { AgentEvent } from "../domain/event.js";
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

const imageSchema = z.object({
  timestamp: z.string(),
  type: z.literal("event_msg"),
  payload: z.object({ type: z.literal("item_completed"), item: imageItemSchema }),
});

const lineSchema = z.union([toolCallSchema, imageSchema]);

type ImageItem = z.infer<typeof imageItemSchema>;

function describeFailure(failure: unknown): string {
  if (failure === null || failure === undefined) return "Image generation returned no file";
  return typeof failure === "string" ? failure : JSON.stringify(failure);
}

export class CodexRolloutParser {
  private imageRef: string | null = null;

  constructor(
    private readonly since: Date,
    private readonly onEvent: (event: AgentEvent) => void,
  ) {}

  push(line: string): void {
    if (!line.includes("image_gen")) return;
    const parsed = lineSchema.safeParse(parseJsonLine(line));
    if (!parsed.success || Date.parse(parsed.data.timestamp) < this.since.getTime()) return;
    const { payload } = parsed.data;
    if ("item" in payload) this.finished(payload.item);
    else if (imageTool.test(`${payload.name} ${payload.input ?? payload.arguments ?? ""}`)) this.started(payload.call_id);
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
