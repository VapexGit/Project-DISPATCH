import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { type Task, type TaskEvent, api } from "./api";
import { mergeEvents, useRetryableLoad } from "./hooks";
import { subagentRecords } from "./subagents";

type Events = readonly TaskEvent[];
type Groups = ReadonlyMap<string, Events>;

function group(events: Events) {
  const groups = new Map<string, TaskEvent[]>();
  for (const event of events) {
    const list = groups.get(event.taskId);
    if (list) list.push(event);
    else groups.set(event.taskId, [event]);
  }
  return groups;
}

function slide(current: Events, first: number, added: Events): Events {
  let removed = 0;
  while (removed < current.length && current[removed]!.id < first) removed++;
  if (!removed && !added.length) return current;
  return removed ? current.slice(removed).concat(added) : current.concat(added);
}

interface EventWindow {
  readonly tasks: ReadonlyMap<string, Task>;
  readonly last: number;
  readonly events: Events;
  readonly files: Events;
  readonly questions: Events;
  readonly eventsByTask: Groups;
  readonly history: ReadonlyMap<number, TaskEvent>;
  readonly records: Groups;
  readonly subagentEventsByTask: Groups;
  readonly handles: Events;
}

function mergeSorted(current: Events, incoming: Events): Events {
  if (!incoming.length) return current;
  if (!current.length) return incoming;
  if (current.at(-1)!.id < incoming[0]!.id) return current.concat(incoming);
  const result: TaskEvent[] = [];
  let index = 0;
  for (const event of incoming) {
    while (index < current.length && current[index]!.id < event.id) result.push(current[index++]!);
    if (current[index]?.id !== event.id) result.push(event);
  }
  return result.concat(current.slice(index));
}

export function advanceWindow(
  previous: EventWindow | null,
  source: Events,
  tasks: ReadonlyMap<string, Task>,
  history: ReadonlyMap<number, TaskEvent>,
): EventWindow {
  const last = source.at(-1)?.id ?? -1;
  const first = source[0]?.id ?? Infinity;
  const reset = !previous || last < previous.last || (previous.tasks !== tasks &&
    (previous.tasks.size !== tasks.size || [...tasks.keys()].some((id) => !previous.tasks.has(id))));
  const base = reset ? null : previous;
  let start = source.length;
  while (start && source[start - 1]!.id > (base?.last ?? -1)) start--;
  const added = source.slice(start).filter((event) => tasks.has(event.taskId));
  const events = slide(base?.events ?? [], first, added);
  if (base && events === base.events && history === base.history) return { ...base, tasks, last };

  const changes = group(added);
  for (const event of base?.events ?? []) {
    if (event.id >= first) break;
    if (!changes.has(event.taskId)) changes.set(event.taskId, []);
  }
  const loaded = group(previous?.history === history ? [] : [...history.values()].filter((event) => !previous?.history.has(event.id)));
  for (const id of loaded.keys()) if (!changes.has(id)) changes.set(id, []);
  const eventsByTask = new Map(base?.eventsByTask);
  const records = new Map(previous?.records);
  const subagentEventsByTask = new Map(base?.subagentEventsByTask ?? records);
  let handles = previous?.handles ?? [];

  for (const [id, batch] of changes) {
    const current = eventsByTask.get(id) ?? [];
    const next = slide(current, first, batch);
    if (next.length) eventsByTask.set(id, next);
    else eventsByTask.delete(id);

    const known = mergeSorted(records.get(id) ?? [], loaded.get(id) ?? []);
    const candidates = (loaded.has(id) ? next : batch).filter(({ kind }) =>
      kind === "agent" || kind === "handle" || kind === "output" || kind === "error");
    const retained = candidates.length ? mergeSorted(known, subagentRecords(candidates, known)) : known;
    if (retained.length && records.get(id) !== retained) {
      records.set(id, retained);
      handles = mergeSorted(handles, retained.filter((event) => event.kind === "handle"));
    }
    const prior = base?.subagentEventsByTask.get(id);
    const combined = retained.length && prior && !loaded.has(id) && next.length === current.length + batch.length
      ? mergeSorted(prior, batch)
      : mergeSorted(retained, next);
    if (combined.length) subagentEventsByTask.set(id, combined);
    else subagentEventsByTask.delete(id);
  }
  const files = slide(base?.files ?? [], first, added.filter((event) => event.kind === "file"));
  const questions = slide(base?.questions ?? [], first, added.filter(({ kind }) =>
    kind === "question" || kind === "answer" || kind === "error"));
  return { tasks, last, events, files, questions, eventsByTask, records, history, subagentEventsByTask, handles };
}

export function useEventWindow(source: Events, tasks: ReadonlyMap<string, Task>) {
  const [history, setHistory] = useState<ReadonlyMap<number, TaskEvent>>(new Map());
  const mergeHistory = useCallback((events: Events) => setHistory((current) => mergeEvents(current, events)), []);
  const finishedTasks = useMemo(() => [...tasks.values()].filter((task) => task.finishedAt !== null).length, [tasks]);
  const subagentRetry = useRetryableLoad(api.subagents, mergeHistory, finishedTasks);
  const prior = useRef<EventWindow | null>(null);
  const window = useMemo(() => advanceWindow(prior.current, source, tasks, history), [source, tasks, history]);
  useLayoutEffect(() => {
    prior.current = window;
  }, [window]);
  return { ...window, subagentRetry };
}
