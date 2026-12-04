import { z } from "zod";

export const claudeSubscriptionIdSchema = z.enum(["main", "second"]);

export type ClaudeSubscriptionId = z.infer<typeof claudeSubscriptionIdSchema>;

export const claudeAccountIdSchema = z.enum([...claudeSubscriptionIdSchema.options, "api"]);

export type ClaudeAccountId = z.infer<typeof claudeAccountIdSchema>;

export const claudeAccountNameSchema = z.string().trim().min(1).max(40);

export const claudeApiKeySchema = z
  .string()
  .trim()
  .regex(/^sk-ant-[\w-]{20,}$/, "That isn't an Anthropic API key. Keys start with sk-ant-.");

export const defaultClaudeAccountNames: Readonly<Record<ClaudeAccountId, string>> = { main: "Main", second: "Second", api: "API key" };

export function apiKeyHint(key: string): string {
  return `…${key.slice(-4)}`;
}

export interface ClaudeAccountInfo {
  readonly id: ClaudeAccountId;
  readonly name: string;
  readonly email: string | null;
  readonly keyHint: string | null;
}

export interface ClaudeAccountsSnapshot {
  readonly active: ClaudeAccountId;
  readonly accounts: readonly ClaudeAccountInfo[];
}
