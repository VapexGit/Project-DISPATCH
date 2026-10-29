import { z } from "zod";
import type { ModelOption } from "../domain/capabilities.js";
import { parseJsonLine } from "./process.js";

const claudeModelId = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?$/;
const claudeEfforts = ["low", "medium", "high", "xhigh", "max"];

const settingsSchema = z.object({
  effortLevel: z.string().optional(),
  modelSettings: z.record(z.string(), z.object({ effortLevel: z.string().optional() })).optional(),
});

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function claudeModelLabel(id: string): string {
  const match = claudeModelId.exec(id);
  if (!match) return capitalize(id);
  const [, family = "", major = "", minor] = match;
  return `${capitalize(family)} ${major}${minor ? `.${minor}` : ""}`;
}

export const claudeModels: readonly ModelOption[] = [
  { id: "fable", efforts: claudeEfforts },
  { id: "opus", efforts: claudeEfforts },
  { id: "sonnet", efforts: claudeEfforts },
  { id: "haiku", efforts: [] },
].map((model) => ({ ...model, label: claudeModelLabel(model.id) }));

export function effortFromSettings(json: string | null, model: string): string | null {
  const parsed = settingsSchema.safeParse(json === null ? null : parseJsonLine(json));
  if (!parsed.success) return null;
  return parsed.data.modelSettings?.[model]?.effortLevel ?? parsed.data.effortLevel ?? null;
}
