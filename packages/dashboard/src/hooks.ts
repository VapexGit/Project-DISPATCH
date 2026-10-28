import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { type CoordinatorStatus, type Task, type TaskEvent, api } from "./api";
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

export function useTaskEvents(taskId: string, live: readonly TaskEvent[]): TaskEvent[] {
  const [history, setHistory] = useState<readonly TaskEvent[]>([]);

  useEffect(() => {
    let active = true;
    setHistory([]);
    api.taskEvents(taskId).then(
      (events) => active && setHistory(events),
      () => active && setHistory([]),
    );
    return () => {
      active = false;
    };
  }, [taskId]);

  return useMemo(() => {
    const byId = new Map<number, TaskEvent>();
    for (const event of [...history, ...live]) byId.set(event.id, event);
    return [...byId.values()].sort((a, b) => a.id - b.id);
  }, [history, live]);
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
