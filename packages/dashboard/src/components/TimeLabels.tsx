import type { Task } from "../api";
import { ago, shortTiming, timing } from "../format";
import { useNow } from "../hooks";

export function TimeAgo({ at }: { readonly at: string }) {
  return <>{ago(at, useNow())}</>;
}

export function TaskTiming({ task, short }: { readonly task: Task; readonly short?: boolean }) {
  const now = useNow();
  return <>{short ? shortTiming(task, now) : timing(task, now)}</>;
}
