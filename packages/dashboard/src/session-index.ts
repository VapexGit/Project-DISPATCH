import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { type Task, api } from "./api";
import { useRetryableLoad } from "./hooks";

export function useSessionIndex(recent: readonly Task[]) {
  const [history, setHistory] = useState<ReadonlyMap<string, Task>>(() => new Map());
  const merge = useCallback((tasks: readonly Task[]) => {
    setHistory((known) => {
      if (tasks.every((task) => known.get(task.id) === task)) return known;
      const next = new Map(known);
      for (const task of tasks) next.set(task.id, task);
      return next;
    });
  }, []);
  const previous = useRef(recent);
  useEffect(() => {
    const current = new Set(recent.map((task) => task.id));
    merge(previous.current.filter((task) => !current.has(task.id)));
    previous.current = recent;
  }, [recent, merge]);
  const historyRetry = useRetryableLoad(api.taskHistory, merge, 0);
  const tasks = useMemo(() => {
    const all = new Map(history);
    for (const task of recent) all.set(task.id, task);
    return [...all.values()];
  }, [history, recent]);
  return { tasks, historyRetry };
}
