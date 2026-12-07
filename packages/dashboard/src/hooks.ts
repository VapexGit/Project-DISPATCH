import { createContext, startTransition, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { type CapabilitySnapshot, type CoordinatorStatus, type Task, type TaskEvent, api, taskEventSchema } from "./api";
import { LiveStore, liveMessageSchema } from "./live";
import { type Settings, defaultSettings, settingsSchema } from "./settings";
import { updateOutcome } from "./versions";

const pollMs = 3000;
const maxEvents = 3000;
const eventBatchMs = 50;
const settingsKey = "dispatch.settings";

interface CoordinatorState {
  readonly status: CoordinatorStatus | null;
  readonly tasks: Task[];
  readonly events: readonly TaskEvent[];
  readonly online: boolean;
}

export function appendEvents(current: readonly TaskEvent[], incoming: readonly TaskEvent[], max = maxEvents): readonly TaskEvent[] {
  const known = current.at(-1)?.id ?? -1;
  const fresh = incoming.filter((event) => event.id > known).sort((a, b) => a.id - b.id);
  return fresh.length === 0 ? current : [...current, ...fresh].slice(-max);
}

function unchanged<T>(current: T, next: T): T {
  return JSON.stringify(current) === JSON.stringify(next) ? current : next;
}

export function useCoordinator() {
  const [state, setState] = useState<CoordinatorState>({ status: null, tasks: [], events: [], online: true });
  const [live] = useState(() => new LiveStore());

  const latestRefresh = useRef(0);

  const refresh = useCallback(async () => {
    const request = ++latestRefresh.current;
    try {
      const [status, tasks] = await Promise.all([api.status(), api.tasks()]);
      if (request !== latestRefresh.current) return;
      startTransition(() =>
        setState((current) => ({
          ...current,
          status: unchanged(current.status, status),
          tasks: unchanged(current.tasks, tasks),
          online: true,
        })),
      );
    } catch {
      setState((current) => ({ ...current, online: false }));
    }
  }, []);

  useEffect(() => {
    const source = new EventSource("/api/events/stream");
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

  return { ...state, refresh, live };
}

const pollWhileScanningMs = 2000;

export type AgentUpdate = { readonly state: "updating" } | { readonly state: "done" | "failed"; readonly message: string };

export function useCapabilities() {
  const [snapshot, setSnapshot] = useState<CapabilitySnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [updates, setUpdates] = useState<Readonly<Record<string, AgentUpdate>>>({});

  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = (): void => {
      api.capabilities().then(
        (next) => {
          if (!active) return;
          setSnapshot(next);
          if (next.scanning || !next.scannedAt) timer = setTimeout(load, pollWhileScanningMs);
        },
        (cause: unknown) => active && setError(String(cause)),
      );
    };
    load();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, []);

  const rescan = (): void => {
    setSnapshot((current) => (current ? { ...current, scanning: true } : current));
    api.refreshCapabilities().then(setSnapshot, (cause: unknown) => setError(String(cause)));
  };

  const update = (agent: string): void => {
    const before = snapshot?.agents[agent]?.version ?? null;
    const settle = (next: AgentUpdate): void => setUpdates((current) => ({ ...current, [agent]: next }));
    settle({ state: "updating" });
    api.updateAgent(agent).then(
      (next) => {
        setSnapshot(next);
        settle({ state: "done", message: updateOutcome(before, next.agents[agent]?.version ?? null) });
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
  const next = new Map(known);
  for (const event of incoming) next.set(event.id, event);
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

export function useTaskEvents(taskId: string, live: readonly TaskEvent[]): TaskEvent[] {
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

  useEffect(() => {
    let active = true;
    api.taskEvents(taskId).then(
      (events) => active && merge(events),
      () => {},
    );
    return () => {
      active = false;
    };
  }, [taskId, merge]);

  useEffect(() => merge(live), [live, merge]);

  return useMemo(() => [...known.values()].sort((a, b) => a.id - b.id), [known]);
}

export function useStickToBottom<T extends HTMLElement>() {
  const ref = useRef<T>(null);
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
    const watchChildren = (): void => {
      resized.disconnect();
      resized.observe(box);
      for (const child of box.children) resized.observe(child);
    };
    const changed = new MutationObserver(() => {
      watchChildren();
      follow();
    });
    watchChildren();
    changed.observe(box, { childList: true, subtree: true, characterData: true });
    follow();
    return () => {
      if (frame !== null) cancelAnimationFrame(frame);
      resized.disconnect();
      changed.disconnect();
    };
  }, []);

  return { ref, onScroll, following, jump };
}

export function useEscape(onEscape: () => void): void {
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === "Escape") onEscape();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onEscape]);
}
