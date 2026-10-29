import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { type CapabilitySnapshot, type CoordinatorStatus, type Task, type TaskEvent, api } from "./api";
import { type Settings, defaultSettings, settingsSchema } from "./settings";

const pollMs = 1500;
const maxEvents = 3000;
const settingsKey = "dispatch.settings";

interface CoordinatorState {
  readonly status: CoordinatorStatus | null;
  readonly tasks: Task[];
  readonly events: TaskEvent[];
  readonly online: boolean;
}

export function useCoordinator() {
  const [state, setState] = useState<CoordinatorState>({ status: null, tasks: [], events: [], online: true });
  const lastEventId = useRef<number | null>(null);

  const refresh = useCallback(async () => {
    try {
      const [status, tasks, events] = await Promise.all([api.status(), api.tasks(), api.events(lastEventId.current)]);
      lastEventId.current = events.at(-1)?.id ?? lastEventId.current;
      setState((current) => {
        const known = current.events.at(-1)?.id ?? -1;
        const fresh = events.filter((event) => event.id > known);
        return { status, tasks, online: true, events: [...current.events, ...fresh].slice(-maxEvents) };
      });
    } catch {
      setState((current) => ({ ...current, online: false }));
    }
  }, []);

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

  return { ...state, refresh };
}

const pollWhileScanningMs = 2000;

export function useCapabilities() {
  const [snapshot, setSnapshot] = useState<CapabilitySnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);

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

  return { snapshot, error, rescan };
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

export function useTaskEvents(taskId: string, live: readonly TaskEvent[]): TaskEvent[] {
  const [known, setKnown] = useState<ReadonlyMap<number, TaskEvent>>(new Map());

  useEffect(() => {
    let active = true;
    setKnown(new Map());
    api.taskEvents(taskId).then(
      (events) => active && setKnown((current) => mergeEvents(current, events)),
      () => {},
    );
    return () => {
      active = false;
    };
  }, [taskId]);

  useEffect(() => setKnown((current) => mergeEvents(current, live)), [live]);

  return useMemo(() => [...known.values()].sort((a, b) => a.id - b.id), [known]);
}

export function useStickToBottom<T extends HTMLElement>(dependency: unknown) {
  const ref = useRef<T>(null);
  const stuck = useRef(true);

  const onScroll = useCallback(() => {
    const box = ref.current;
    if (box) stuck.current = box.scrollHeight - box.scrollTop - box.clientHeight < 48;
  }, []);

  useEffect(() => {
    const box = ref.current;
    if (box && stuck.current) box.scrollTop = box.scrollHeight;
  }, [dependency]);

  return { ref, onScroll };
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
