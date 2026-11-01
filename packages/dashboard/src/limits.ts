import type { AgentLimits, Task } from "./api";

const contextNoticePercent = 40;
const weeklyNoticePercent = 90;
const usageCommand = /^(?:\/|slash\s+)usage[.!]?$/i;
const compactCommand = /^(?:\/|slash\s+)compact(?![\w-])[.!]?\s*(.*)$/is;

export function isUsageCommand(text: string): boolean {
  return usageCommand.test(text.trim());
}

export function compactPrompt(text: string): string | null {
  const match = compactCommand.exec(text.trim());
  return match ? `/compact ${match[1] ?? ""}`.trim() : null;
}

export function contextNotice(turns: readonly Task[]): string | null {
  const context = turns.findLast((turn) => turn.usage?.context)?.usage?.context;
  if (!context) return null;
  const percent = Math.round((context.used / context.limit) * 100);
  return percent >= contextNoticePercent ? `${percent}% of context used` : null;
}

export function weeklyNotice(limits: AgentLimits | undefined, now: number): string | null {
  const weekly = limits?.weekly;
  if (!weekly || weekly.usedPercent < weeklyNoticePercent || Date.parse(weekly.resetsAt) <= now) return null;
  const left = Math.max(0, 100 - Math.round(weekly.usedPercent));
  const resets = new Date(weekly.resetsAt).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" });
  return `${left}% of weekly limit left · resets ${resets}`;
}
