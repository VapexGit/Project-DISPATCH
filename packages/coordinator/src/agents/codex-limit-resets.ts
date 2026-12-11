import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import type { Writable } from "node:stream";
import { z } from "zod";
import { AgentRunError } from "../domain/errors.js";
import { type LimitReset, type LimitResetUse, byExpiry } from "../domain/limit-resets.js";
import { parseJsonLine, runProcess, tail } from "./process.js";

export const nextCodexReset = "next";

const initializeId = 1;
const requestId = 2;

const replySchema = z.union([
  z.object({ id: z.number(), error: z.object({ message: z.string() }) }),
  z.object({ id: z.number(), result: z.unknown() }),
]);

const creditSchema = z.object({
  id: z.string(),
  status: z.string(),
  expiresAt: z.number().nullable(),
  title: z.string().nullable(),
  description: z.string().nullable(),
});

const rateLimitsSchema = z.object({
  rateLimitResetCredits: z.object({ availableCount: z.coerce.number(), credits: z.array(creditSchema).nullable() }).nullable(),
});

const consumeSchema = z.object({ outcome: z.enum(["reset", "nothingToReset", "noCredit", "alreadyRedeemed"]) });

export function parseCodexLimitResets(result: unknown): LimitReset[] {
  const summary = rateLimitsSchema.parse(result).rateLimitResetCredits;
  if (!summary || summary.availableCount <= 0) return [];
  if (summary.credits === null) {
    return [{ id: nextCodexReset, title: "Limit reset", detail: null, left: summary.availableCount, expiresAt: null, usableNow: true }];
  }
  return byExpiry(
    summary.credits
      .filter((credit) => credit.status === "available")
      .map((credit) => ({
        id: credit.id,
        title: credit.title ?? "Limit reset",
        detail: credit.description,
        left: 1,
        expiresAt: credit.expiresAt === null ? null : new Date(credit.expiresAt * 1000).toISOString(),
        usableNow: true,
      })),
  );
}

export function codexResetOutcome(result: unknown): LimitResetUse {
  switch (consumeSchema.parse(result).outcome) {
    case "reset":
      return { used: true, message: "Codex's limits are reset." };
    case "nothingToReset":
      return { used: false, message: "Codex says there is nothing to reset right now." };
    case "noCredit":
      return { used: false, message: "That reset is no longer available." };
    case "alreadyRedeemed":
      return { used: false, message: "That reset was already used." };
  }
}

export async function codexAppServerRequest(command: string, method: string, params: unknown, signal: AbortSignal, env: Readonly<Record<string, string>> = {}): Promise<unknown> {
  let input: Writable | null = null;
  let reply: z.infer<typeof replySchema> | null = null;
  const send = (message: unknown): void => {
    input?.write(`${JSON.stringify(message)}\n`);
  };
  const output = await runProcess(command, ["app-server"], {
    cwd: tmpdir(),
    env,
    signal,
    stdin: (stream) => {
      input = stream;
      send({ id: initializeId, method: "initialize", params: { clientInfo: { name: "dispatch", version: "1" } } });
    },
    onLine: (line) => {
      const parsed = replySchema.safeParse(parseJsonLine(line));
      if (!parsed.success || (parsed.data.id !== initializeId && parsed.data.id !== requestId)) return;
      if (parsed.data.id === initializeId && !("error" in parsed.data)) {
        send({ method: "initialized" });
        send({ id: requestId, method, params });
        return;
      }
      reply = parsed.data;
      input?.end();
    },
  });
  const answer = reply as z.infer<typeof replySchema> | null;
  if (answer === null) throw new AgentRunError(`Codex app-server gave no answer to ${method}: ${tail(output.stderr, 500)}`);
  if ("error" in answer) throw new AgentRunError(`Codex ${method} failed: ${answer.error.message}`);
  return answer.result;
}

export async function codexLimitResets(command: string, signal: AbortSignal, env: Readonly<Record<string, string>> = {}): Promise<LimitReset[]> {
  return parseCodexLimitResets(await codexAppServerRequest(command, "account/rateLimits/read", {}, signal, env));
}

export async function useCodexLimitReset(command: string, id: string, signal: AbortSignal, env: Readonly<Record<string, string>> = {}): Promise<LimitResetUse> {
  const params = { idempotencyKey: randomUUID(), creditId: id === nextCodexReset ? null : id };
  return codexResetOutcome(await codexAppServerRequest(command, "account/rateLimitResetCredit/consume", params, signal, env));
}
