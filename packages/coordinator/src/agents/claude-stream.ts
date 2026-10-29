import { z } from "zod";
import type { AgentEvent } from "../domain/event.js";
import type { ImageStore } from "../domain/ports.js";
import { describeToolName, stringField, summarizeInput } from "./describe.js";
import { hunksToDiff, wholeFileDiff } from "./diff-text.js";
import { parseJsonLine } from "./process.js";

const contentPartSchema = z.union([
  z.object({ type: z.literal("text"), text: z.string() }),
  z.object({ type: z.literal("tool_use"), id: z.string(), name: z.string(), input: z.unknown() }),
  z.object({
    type: z.literal("tool_result"),
    tool_use_id: z.string(),
    is_error: z.boolean().optional(),
    content: z.unknown(),
  }),
  z.object({ type: z.string() }),
]);

type ContentPart = z.infer<typeof contentPartSchema>;

const lineSchema = z.union([
  z.object({ type: z.literal("system"), subtype: z.literal("init"), session_id: z.string() }),
  z.object({
    type: z.enum(["assistant", "user"]),
    parent_tool_use_id: z.string().nullable().optional(),
    message: z.object({ content: z.array(contentPartSchema) }),
    tool_use_result: z.unknown().optional(),
  }),
  z.object({
    type: z.literal("result"),
    subtype: z.string(),
    is_error: z.boolean(),
    result: z.string().optional(),
  }),
  z.object({ type: z.string() }),
]);

const fileResultSchema = z.object({
  type: z.string().optional(),
  content: z.string().optional(),
  structuredPatch: z
    .array(
      z.object({
        oldStart: z.number(),
        oldLines: z.number(),
        newStart: z.number(),
        newLines: z.number(),
        lines: z.array(z.string()),
      }),
    )
    .optional(),
});

const imagePartSchema = z.object({
  type: z.literal("image"),
  source: z.object({ type: z.literal("base64"), media_type: z.string(), data: z.string() }),
});

const imageSourceNote = /^\[Image: source: .*\]$/gm;

const commandTools = new Set(["Bash", "PowerShell"]);
const fileTools = new Set(["Edit", "Write", "MultiEdit", "NotebookEdit"]);
const agentTools = new Set(["Task", "Agent"]);

export interface ClaudeOutcome {
  readonly isError: boolean;
  readonly subtype: string;
  readonly result: string;
}

function textOf(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => (typeof part === "object" && part && "text" in part ? String(part.text) : ""))
      .filter(Boolean)
      .join("\n");
  }
  return JSON.stringify(content);
}

function imagesOf(content: unknown): z.infer<typeof imagePartSchema>["source"][] {
  if (!Array.isArray(content)) return [];
  return content.flatMap((part) => {
    const parsed = imagePartSchema.safeParse(part);
    return parsed.success ? [parsed.data.source] : [];
  });
}

function diffOf(toolResult: unknown): string {
  const parsed = fileResultSchema.safeParse(toolResult);
  if (!parsed.success) return "";
  const { type, content, structuredPatch = [] } = parsed.data;
  if (structuredPatch.length > 0) return hunksToDiff(structuredPatch);
  return type === "create" && content ? wholeFileDiff(content, "add") : "";
}

export class ClaudeStreamParser {
  private outcomeValue: ClaudeOutcome | null = null;
  private readonly fileRefs = new Set<string>();

  constructor(
    private readonly cwd: string,
    private readonly images: ImageStore,
    private readonly onEvent: (event: AgentEvent) => void,
    private readonly onSession: (sessionId: string) => void,
  ) {}

  get outcome(): ClaudeOutcome | null {
    return this.outcomeValue;
  }

  push(line: string): void {
    const parsed = lineSchema.safeParse(parseJsonLine(line));
    if (!parsed.success) return;
    const event = parsed.data;

    if ("session_id" in event) {
      this.onSession(event.session_id);
      return;
    }

    if ("message" in event) {
      const parent = event.parent_tool_use_id ?? undefined;
      const toolResult = "tool_use_result" in event ? event.tool_use_result : undefined;
      for (const part of event.message.content) this.handlePart(part, parent, toolResult);
      return;
    }

    if ("is_error" in event) {
      this.outcomeValue = { isError: event.is_error, subtype: event.subtype, result: event.result ?? "" };
    }
  }

  private emit(event: AgentEvent, parent: string | undefined): void {
    this.onEvent(parent ? { ...event, parent } : event);
  }

  private handlePart(part: ContentPart, parent: string | undefined, toolResult: unknown): void {
    if (part.type === "text" && "text" in part) {
      this.emit({ kind: "message", text: part.text }, parent);
      return;
    }

    if ("name" in part) {
      const ref = part.id;
      const summary = summarizeInput(part.input, this.cwd);
      if (agentTools.has(part.name)) {
        const title = stringField(part.input, "subagent_type") ?? "agent";
        const text = stringField(part.input, "description") ?? summary;
        this.emit({ kind: "agent", title, text, ref }, parent);
      } else if (commandTools.has(part.name)) {
        this.emit({ kind: "command", title: part.name, text: summary, ref }, parent);
      } else if (fileTools.has(part.name)) {
        this.fileRefs.add(ref);
        this.emit({ kind: "file", title: part.name, text: summary, ref }, parent);
      } else {
        this.emit({ kind: "tool", title: describeToolName(part.name), text: summary, ref }, parent);
      }
      return;
    }

    if ("tool_use_id" in part) {
      const ref = part.tool_use_id;
      const diff = !part.is_error && this.fileRefs.has(ref) ? diffOf(toolResult) : "";
      if (diff) {
        this.emit({ kind: "diff", text: diff, ref }, parent);
        return;
      }
      const pictures = imagesOf(part.content).flatMap((image) => this.images.save(image.data, image.media_type) ?? []);
      for (const path of pictures) this.emit({ kind: "picture", text: path, ref }, parent);
      const text = textOf(part.content).replace(imageSourceNote, "").trim();
      if (pictures.length === 0 || text) this.emit({ kind: part.is_error ? "error" : "output", text, ref }, parent);
    }
  }
}
