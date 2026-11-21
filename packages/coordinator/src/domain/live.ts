import { z } from "zod";

export const livePhaseSchema = z.enum(["requesting", "thinking", "writing", "tool", "compacting", "retrying", "waiting"]);

export type LivePhase = z.infer<typeof livePhaseSchema>;

export interface LiveUpdate {
  readonly phase: LivePhase;
  readonly detail?: string;
  readonly delta?: string;
  readonly fresh?: boolean;
  readonly tokens?: number;
}

export interface LiveMessage {
  readonly taskId: string;
  readonly phase: LivePhase | null;
  readonly detail: string | null;
  readonly delta: string;
  readonly fresh: boolean;
  readonly tokens: number | null;
}
