import type { AgentSkill } from "./api";

export type AppAction = "new" | "compact" | "stop" | "usage" | "model" | "attach" | "dictate";

export interface MenuItem {
  readonly name: string;
  readonly description: string;
  readonly hint: string;
  readonly action: AppAction | null;
  readonly insert: string;
}

export interface MenuContext {
  readonly inSession: boolean;
  readonly running: boolean;
  readonly canStartNew: boolean;
  readonly skillSigil: string;
  readonly skills: readonly AgentSkill[];
}

interface AppCommand {
  readonly action: AppAction;
  readonly description: string;
  readonly hint: string;
  readonly available: (context: MenuContext) => boolean;
}

const appCommands: readonly AppCommand[] = [
  { action: "new", description: "Start a fresh chat with this agent", hint: "", available: (context) => context.canStartNew },
  { action: "compact", description: "Summarise this session to free up context", hint: "[what to keep]", available: (context) => context.inSession },
  { action: "stop", description: "Stop the running turn", hint: "", available: (context) => context.running },
  { action: "usage", description: "Show plan usage and limits", hint: "", available: () => true },
  { action: "model", description: "Pick the model and effort", hint: "", available: () => true },
  { action: "attach", description: "Attach files or images", hint: "", available: () => true },
  { action: "dictate", description: "Dictate with your microphone", hint: "", available: () => true },
];

const slashToken = /^\/(\S*)$/;

export function slashQuery(text: string): string | null {
  return slashToken.exec(text)?.[1]?.toLowerCase() ?? null;
}

export function menuItems(context: MenuContext): MenuItem[] {
  const app = appCommands
    .filter((command) => command.available(context))
    .map((command) => ({ name: command.action, description: command.description, hint: command.hint, action: command.action, insert: `/${command.action} ` }));
  const taken = new Set<string>(app.map((item) => item.name));
  const skills = context.skills
    .filter((skill) => !taken.has(skill.name))
    .map((skill) => ({ name: skill.name, description: skill.description, hint: skill.hint, action: null, insert: `${context.skillSigil}${skill.name} ` }));
  return [...app, ...skills];
}

export function matchCommands(query: string, items: readonly MenuItem[]): MenuItem[] {
  const named = (item: MenuItem) => item.name.toLowerCase();
  const leading = items.filter((item) => named(item).startsWith(query));
  const inside = items.filter((item) => !named(item).startsWith(query) && named(item).includes(query));
  return [...leading, ...inside];
}
