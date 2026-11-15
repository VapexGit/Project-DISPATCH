import { z } from "zod";
import { modelChoiceSchema } from "./api";

export const settingsSchema = z.object({
  theme: z.enum(["dispatch", "paper", "phosphor", "midnight", "contrast"]).catch("dispatch"),
  overviewLayout: z.enum(["columns", "stacked"]).catch("columns"),
  density: z.enum(["comfortable", "compact"]).catch("comfortable"),
  textScale: z.number().min(0.8).max(1.4).catch(1),
  sidebarOpen: z.boolean().catch(true),
  panelOpen: z.boolean().catch(true),
  sidebarWidth: z.number().min(200).max(640).catch(300),
  panelHeight: z.number().min(120).max(640).catch(220),
  chatOpen: z.boolean().catch(true),
  chatWidth: z.number().min(280).max(900).catch(440),
  modelChoices: z.record(z.string(), modelChoiceSchema).catch({}),
});

export type Settings = z.infer<typeof settingsSchema>;

export type ThemeId = Settings["theme"];

export const themeLabels: Readonly<Record<ThemeId, string>> = {
  dispatch: "Dispatch",
  paper: "Paper",
  phosphor: "Phosphor",
  midnight: "Midnight",
  contrast: "High contrast",
};

export const defaultSettings: Settings = settingsSchema.parse({});
