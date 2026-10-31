import { useCallback, useRef, useState } from "react";

const historyKey = "dispatch.history";
const maxPrompts = 50;

export function remember(history: readonly string[], prompt: string, max = maxPrompts): string[] {
  return [prompt, ...history.filter((known) => known !== prompt)].slice(0, max);
}

function loadHistory(): string[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(historyKey) ?? "[]");
    return Array.isArray(stored) ? stored.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
}

export function usePromptHistory() {
  const [history, setHistory] = useState(loadHistory);
  const position = useRef(-1);
  const draft = useRef("");

  const older = useCallback(
    (current: string): string | null => {
      if (position.current + 1 >= history.length) return null;
      if (position.current === -1) draft.current = current;
      position.current++;
      return history[position.current] ?? null;
    },
    [history],
  );

  const newer = useCallback((): string | null => {
    if (position.current === -1) return null;
    position.current--;
    return position.current === -1 ? draft.current : (history[position.current] ?? null);
  }, [history]);

  const add = useCallback((prompt: string): void => {
    position.current = -1;
    setHistory((current) => {
      const next = remember(current, prompt);
      localStorage.setItem(historyKey, JSON.stringify(next));
      return next;
    });
  }, []);

  return { older, newer, add };
}
