export interface Caller {
  readonly agent: string;
  readonly taskId: string | null;
}

export function holderOf(caller: Caller): string {
  return caller.taskId ? `${caller.agent}:${caller.taskId}` : caller.agent;
}

export function taskIdOf(holder: string): string | null {
  return holder.split(":")[1] ?? null;
}
