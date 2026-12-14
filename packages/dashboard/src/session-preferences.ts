import { useEffect, useState } from "react";
import { z } from "zod";

const storageKey = "dispatch.sessionPreferences";
const preferencesSchema = z.object({ title: z.string().max(120), pinned: z.boolean() });
const allPreferencesSchema = z.record(z.string(), preferencesSchema);

export type SessionPreferences = z.infer<typeof preferencesSchema>;

export const defaultSessionPreferences: SessionPreferences = { title: "", pinned: false };

function readPreferences(): Record<string, SessionPreferences> {
  try {
    return allPreferencesSchema.parse(JSON.parse(localStorage.getItem(storageKey) ?? "{}"));
  } catch {
    return {};
  }
}

export function useSessionPreferences() {
  const [preferences, setPreferences] = useState(readPreferences);
  useEffect(() => {
    const sync = (event: StorageEvent): void => {
      if (event.key === storageKey || event.key === null) setPreferences(readPreferences());
    };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);

  function update(id: string, patch: Partial<SessionPreferences>): void {
    const next = readPreferences();
    const { title, pinned } = { ...(next[id] ?? defaultSessionPreferences), ...patch };
    if (title || pinned) next[id] = { title, pinned };
    else delete next[id];
    localStorage.setItem(storageKey, JSON.stringify(next));
    setPreferences(next);
  }

  return { preferences, update };
}
