import { createContext, useContext, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { z } from "zod";
import type { TaskEvent } from "./api";

const livePhaseSchema = z.enum(["requesting", "thinking", "writing", "tool", "compacting", "retrying", "waiting"]);

const countUpTicks = 6;

export const liveMessageSchema = z.object({
  taskId: z.string(),
  phase: livePhaseSchema.nullable(),
  detail: z.string().nullable(),
  delta: z.string(),
  fresh: z.boolean(),
  tokens: z.number().nullable(),
  waitingOn: z.array(z.string()).default([]),
});

export type LiveMessage = z.infer<typeof liveMessageSchema>;

export interface LiveState {
  readonly phase: z.infer<typeof livePhaseSchema>;
  readonly detail: string | null;
  readonly text: string;
  readonly block: number;
  readonly tokens: number | null;
  readonly waitingOn: readonly string[];
}

export function applyLive(current: LiveState | undefined, message: LiveMessage): LiveState | undefined {
  if (message.phase === null) return undefined;
  const keptText = message.fresh ? "" : (current?.text ?? "");
  const block = (current?.block ?? 0) + (message.fresh ? 1 : 0);
  return { phase: message.phase, detail: message.detail, text: keptText + message.delta, block, tokens: message.tokens, waitingOn: message.waitingOn };
}

export function activityLabel(live: LiveState | undefined): string {
  if (!live) return "Working";
  if (live.phase === "writing") return "Writing";
  if (live.phase === "compacting") return "Compacting";
  if (live.phase === "tool") return live.detail ? `Running ${live.detail}` : "Running";
  if (live.phase === "retrying") return live.detail ? `Retrying (${live.detail})` : "Retrying";
  if (live.phase === "waiting") return live.detail ? `Waiting for ${live.detail}` : "Waiting";
  return "Thinking";
}

export function waitedCalls(events: readonly TaskEvent[], refs: readonly string[]): TaskEvent[] {
  return refs.flatMap((ref) => events.find((event) => event.ref === ref && event.kind !== "handle") ?? []);
}

export function isAlreadyShown(draft: string, message: string | undefined): boolean {
  if (message === undefined) return false;
  const text = draft.trim();
  return message === text || (message.endsWith("…") && text.startsWith(message.slice(0, -1)));
}

export function splitDraft(text: string): { readonly settled: string; readonly tail: string } {
  let inFence = false;
  let offset = 0;
  let split = 0;
  for (const line of text.split("\n")) {
    if (/^\s*(```|~~~)/.test(line)) inFence = !inFence;
    offset += line.length + 1;
    if (!inFence && line.trim() === "" && offset <= text.length) split = offset;
  }
  return { settled: text.slice(0, split).trimEnd(), tail: text.slice(split) };
}

export function revealStep(shown: number, length: number): number {
  const backlog = length - shown;
  return shown + Math.min(backlog, Math.max(2, Math.ceil(backlog / 10)));
}

export function countUpStep(shown: number, target: number): number {
  if (shown >= target) return target;
  return shown + Math.ceil((target - shown) / countUpTicks);
}

export class LiveStore {
  private readonly states = new Map<string, LiveState>();
  private readonly listeners = new Set<() => void>();
  private scheduled = false;

  receive(message: LiveMessage): void {
    const next = applyLive(this.states.get(message.taskId), message);
    if (next) this.states.set(message.taskId, next);
    else this.states.delete(message.taskId);
    if (this.scheduled) return;
    this.scheduled = true;
    requestAnimationFrame(() => {
      this.scheduled = false;
      for (const listener of this.listeners) listener();
    });
  }

  get(taskId: string): LiveState | undefined {
    return this.states.get(taskId);
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}

export const LiveContext = createContext<LiveStore | null>(null);

const noSubscription = (): (() => void) => () => {};

export function useLive(taskId: string | undefined): LiveState | undefined {
  const store = useContext(LiveContext);
  return useSyncExternalStore(
    (listener) => store?.subscribe(listener) ?? noSubscription(),
    () => (taskId ? store?.get(taskId) : undefined),
  );
}

export function useRevealed(text: string): string {
  const [shown, setShown] = useState(0);
  const length = useRef(text.length);
  length.current = text.length;

  useEffect(() => {
    if (shown >= text.length) return;
    const frame = requestAnimationFrame(() => setShown((current) => revealStep(current, length.current)));
    return () => cancelAnimationFrame(frame);
  }, [shown, text.length]);

  return text.slice(0, shown);
}

export function useCountUp(target: number, tick: number): number {
  const [shown, setShown] = useState(target);

  useEffect(() => {
    setShown((current) => countUpStep(current, target));
  }, [target, tick]);

  return shown;
}
