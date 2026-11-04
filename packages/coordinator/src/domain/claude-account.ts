import { z } from "zod";

export const claudeAccountIdSchema = z.enum(["main", "second"]);

export type ClaudeAccountId = z.infer<typeof claudeAccountIdSchema>;

export const claudeAccountNameSchema = z.string().trim().min(1).max(40);

export const defaultClaudeAccountNames: Readonly<Record<ClaudeAccountId, string>> = { main: "Main", second: "Second" };

export interface ClaudeAccountInfo {
  readonly id: ClaudeAccountId;
  readonly name: string;
  readonly email: string | null;
}

export interface ClaudeAccountsSnapshot {
  readonly active: ClaudeAccountId;
  readonly accounts: readonly ClaudeAccountInfo[];
}
