import { createContext, startTransition, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { type CapabilitySnapshot, type CoordinatorStatus, type Task, type TaskEvent, api, taskEventSchema } from "./api";
import { LiveStore, liveMessageSchema } from "./live";
import { type Settings, defaultSettings, settingsSchema } from "./settings";
import { installOutcome, updateOutcome } from "./versions";

const pollMs = 3000;
const maxEvents = 3000;
const eventBatchMs = 50;
const settingsKey = "dispatch.settings";

interface CoordinatorState {
  readonly status: CoordinatorStatus | null;
  readonly tasks: Task[];
  readonly events: readonly TaskEvent[];
  readonly online: boolean;
  readonly loadFailed: boolean;
}

export function appendEvents(current: readonly TaskEvent[], incoming: readonly TaskEvent[], max = maxEvents): readonly TaskEvent[] {
  const known = current.at(-1)?.id ?? -1;
  const fresh = incoming.filter((event) => event.id > known).sort((a, b) => a.id - b.id);
  return fresh.length === 0 ? current : [...current, ...fresh].slice(-max);
}

function sameFields(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (!left || !right || typeof left !== "object" || typeof right !== "object") return false;
  if (Array.isArray(left) !== Array.isArray(right)) return false;
  const keys = Object.keys(left);
  return keys.length === Object.keys(right).length &&
    keys.every((key) => Object.hasOwn(right, key) && sameFields(Reflect.get(left, key), Reflect.get(right, key)));
}

export function reconcileTasks(current: Task[], incoming: Task[]): Task[] {
  const previous = new Map(current.map((task) => [task.id, task]));
  const next = incoming.map((task) => {
    const old = previous.get(task.id);
    return old && sameFields(old, task) ? old : task;
  });
  return next.length === current.length && next.every((task, index) => task === current[index]) ? current : next;
}

export function useCoordinator() {
  const [state, setState] = useState<CoordinatorState>({ status: null, tasks: [], events: [], online: true, loadFailed: false });
  const [stream, setStream] = useState<"connecting" | "open" | "disconnected">("connecting");
  const [live] = useState(() => new LiveStore());

  const latestRefresh = useRef(0);

  const refresh = useCallback(async () => {
    const request = ++latestRefresh.current;
    try {
      const [status, tasks] = await Promise.all([api.status(), api.tasks()]);
      if (request !== latestRefresh.current) return;
      startTransition(() =>
        setState((current) => {
          const nextTasks = reconcileTasks(current.tasks, tasks);
          const nextStatus = sameFields(current.status, status) ? current.status : status;
          if (current.online && !current.loadFailed && nextTasks === current.tasks && nextStatus === current.status) return current;
          return { ...current, status: nextStatus, tasks: nextTasks, online: true, loadFailed: false };
        }),
      );
    } catch (cause) {
      if (request !== latestRefresh.current) return;
      setState((current) => ({ ...current, online: false, loadFailed: !(cause instanceof TypeError) }));
    }
  }, []);

  useEffect(() => {
    const source = new EventSource("/api/events/stream");
    source.onopen = () => setStream("open");
    source.onerror = () => setStream("disconnected");
    let pending: TaskEvent[] = [];
    let timer: ReturnType<typeof setTimeout> | undefined;
    const flush = (): void => {
      timer = undefined;
      const batch = pending;
      pending = [];
      startTransition(() =>
        setState((current) => {
          const events = appendEvents(current.events, batch);
          return events === current.events ? current : { ...current, events };
        }),
      );
      if (batch.some((event) => event.kind === "status")) void refresh();
    };
    source.onmessage = (message: MessageEvent<string>) => {
      const parsed = taskEventSchema.safeParse(JSON.parse(message.data));
      if (!parsed.success) return;
      pending.push(parsed.data);
      timer ??= setTimeout(flush, eventBatchMs);
    };
    source.addEventListener("live", (message: MessageEvent<string>) => {
      const parsed = liveMessageSchema.safeParse(JSON.parse(message.data));
      if (parsed.success) live.receive(parsed.data);
    });
    return () => {
      source.close();
      clearTimeout(timer);
    };
  }, [refresh, live]);

  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async (): Promise<void> => {
      await refresh();
      if (active) timer = setTimeout(() => void tick(), pollMs);
    };
    void tick();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [refresh]);

  const connectionNotice = state.loadFailed
    ? "Could not refresh coordinator data. Retrying…"
    : !state.online
      ? "Coordinator disconnected. Reconnecting…"
      : stream === "disconnected" ? "Live activity disconnected. Reconnecting…" : null;
  return { ...state, refresh, live, connectionNotice, connecting: stream === "connecting" };
}

const pollWhileScanningMs = 2000;

export type AgentUpdate = { readonly state: "updating" } | { readonly state: "done" | "failed"; readonly message: string };

export function useCapabilities() {
  const [scan, setScan] = useState(0);
  const [snapshot, setSnapshot] = useState<CapabilitySnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [updates, setUpdates] = useState<Readonly<Record<string, AgentUpdate>>>({});

  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = (refresh = false): void => {
      const request = refresh ? api.refreshCapabilities() : api.capabilities();
      request.then(
        (next) => {
          if (!active) return;
          setError(null);
          setSnapshot(next);
          if (next.scanning || !next.scannedAt) timer = setTimeout(load, pollWhileScanningMs);
        },
        (cause: unknown) => {
          if (!active) return;
          setSnapshot((current) => (current ? { ...current, scanning: false } : current));
          setError(String(cause));
        },
      );
    };
    load(scan > 0);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [scan]);

  const rescan = (): void => {
    setError(null);
    setSnapshot((current) => (current ? { ...current, scanning: true } : current));
    setScan((current) => current + 1);
  };

  const update = (agent: string): void => {
    const before = snapshot?.agents[agent]?.version ?? null;
    const wasInstalled = snapshot?.agents[agent]?.installed !== false;
    const settle = (next: AgentUpdate): void => setUpdates((current) => ({ ...current, [agent]: next }));
    settle({ state: "updating" });
    api.updateAgent(agent).then(
      (next) => {
        setSnapshot(next);
        setError(null);
        const after = next.agents[agent];
        settle(wasInstalled ? { state: "done", message: updateOutcome(before, after?.version ?? null) } : installOutcome(after));
      },
      (cause: unknown) => settle({ state: "failed", message: cause instanceof Error ? cause.message : String(cause) }),
    );
  };

  return { snapshot, error, rescan, update, updates };
}

export function useNow(intervalMs = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);
  return now;
}

function loadSettings(): Settings {
  try {
    return settingsSchema.parse(JSON.parse(localStorage.getItem(settingsKey) ?? "{}"));
  } catch {
    return defaultSettings;
  }
}

export function useSettings() {
  const [settings, setSettings] = useState(loadSettings);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset["theme"] = settings.theme;
    root.dataset["density"] = settings.density;
    root.style.setProperty("--scale", String(settings.textScale));
    try {
      localStorage.setItem(settingsKey, JSON.stringify(settings));
    } catch {
      return;
    }
  }, [settings]);

  const update = useCallback(<K extends keyof Settings>(key: K, value: Settings[K]) => {
    setSettings((current) => ({ ...current, [key]: value }));
  }, []);

  const reset = useCallback(() => setSettings(defaultSettings), []);

  return { settings, update, reset };
}

export function mergeEvents(known: ReadonlyMap<number, TaskEvent>, incoming: readonly TaskEvent[]): ReadonlyMap<number, TaskEvent> {
  if (incoming.every((event) => known.has(event.id))) return known;
  const next = new Map<number, TaskEvent>();
  let last = -1;
  for (const [id, event] of known) {
    next.set(id, event);
    last = id;
  }
  let ordered = true;
  for (const event of incoming) {
    if (next.has(event.id)) continue;
    if (event.id < last) ordered = false;
    next.set(event.id, event);
    last = event.id;
  }
  if (!ordered) return new Map([...next].sort(([a], [b]) => a - b));
  return next;
}

type TaskHistory = ReadonlyMap<number, TaskEvent>;

const noHistory: TaskHistory = new Map();
const historyLimit = 40;

export class TaskHistoryCache {
  private readonly histories = new Map<string, TaskHistory>();

  get(taskId: string): TaskHistory {
    return this.histories.get(taskId) ?? noHistory;
  }

  set(taskId: string, history: TaskHistory): void {
    this.histories.delete(taskId);
    this.histories.set(taskId, history);
    const oldest = this.histories.keys().next().value;
    if (this.histories.size > historyLimit && oldest !== undefined) this.histories.delete(oldest);
  }
}

export const TaskHistoryContext = createContext<TaskHistoryCache | null>(null);

export function useRetryableLoad<T>(load: () => Promise<T>, accept: (value: T) => void, version: string | number): "loading" | null | (() => void) {
  const [attempt, setAttempt] = useState(0);
  const [phase, setPhase] = useState<"loading" | "failed" | "ready">("loading");

  useEffect(() => {
    let active = true;
    load().then(
      (value) => {
        if (!active) return;
        accept(value);
        setPhase("ready");
      },
      () => active && setPhase("failed"),
    );
    return () => {
      active = false;
    };
  }, [load, accept, version, attempt]);

  if (phase === "loading") return "loading";
  return phase === "failed"
    ? () => {
        setPhase("loading");
        setAttempt((current) => current + 1);
      }
    : null;
}

export function useTaskEvents(taskId: string, live: readonly TaskEvent[]) {
  const cache = useContext(TaskHistoryContext);
  const [state, setState] = useState(() => ({ taskId, known: cache?.get(taskId) ?? noHistory }));
  const known = state.taskId === taskId ? state.known : (cache?.get(taskId) ?? noHistory);

  const merge = useCallback(
    (incoming: readonly TaskEvent[]) =>
      setState((current) => {
        const base = current.taskId === taskId ? current.known : (cache?.get(taskId) ?? noHistory);
        const next = mergeEvents(base, incoming);
        cache?.set(taskId, next);
        return next === current.known && current.taskId === taskId ? current : { taskId, known: next };
      }),
    [taskId, cache],
  );

  const load = useCallback(() => api.taskEvents(taskId), [taskId]);
  const retry = useRetryableLoad(load, merge, taskId);

  useEffect(() => merge(live), [live, merge]);

  const events = useMemo(() => [...known.values()], [known]);
  return { events, retry };
}

export function useStickToBottom<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const stuck = useRef(true);
  const lastTop = useRef(0);
  const [following, setFollowing] = useState(true);

  const onScroll = useCallback(() => {
    const box = ref.current;
    if (!box) return;
    const distance = box.scrollHeight - box.scrollTop - box.clientHeight;
    if (box.scrollTop < lastTop.current && distance > 1) stuck.current = false;
    else if (distance < 48) stuck.current = true;
    lastTop.current = box.scrollTop;
    setFollowing(stuck.current);
  }, []);

  const jump = useCallback(() => {
    stuck.current = true;
    setFollowing(true);
    ref.current?.scrollTo({ top: ref.current.scrollHeight, behavior: "smooth" });
  }, []);

  useEffect(() => {
    const box = ref.current;
    if (!box) return;
    let frame: number | null = null;
    const follow = (): void => {
      frame ??= requestAnimationFrame(() => {
        frame = null;
        if (stuck.current) box.scrollTop = box.scrollHeight;
      });
    };
    const resized = new ResizeObserver(follow);
    resized.observe(box);
    if (contentRef.current) resized.observe(contentRef.current);
    follow();
    return () => {
      if (frame !== null) cancelAnimationFrame(frame);
      resized.disconnect();
    };
  }, []);

  return { ref, contentRef, onScroll, following, jump };
}
