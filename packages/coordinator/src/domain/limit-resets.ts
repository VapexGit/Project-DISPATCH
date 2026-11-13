import { z } from "zod";

export interface LimitReset {
  readonly id: string;
  readonly title: string;
  readonly detail: string | null;
  readonly left: number;
  readonly expiresAt: string | null;
  readonly usableNow: boolean;
}

export interface LimitResetUse {
  readonly used: boolean;
  readonly message: string;
}

export const useLimitResetBody = z.object({ agent: z.string().min(1), id: z.string().min(1).max(200) });

export function byExpiry(resets: readonly LimitReset[]): LimitReset[] {
  return [...resets].sort((a, b) => (a.expiresAt ?? "9999").localeCompare(b.expiresAt ?? "9999"));
}
