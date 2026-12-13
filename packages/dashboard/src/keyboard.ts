import { useEffect, useEffectEvent } from "react";

export function useWindowKey(handler: (event: KeyboardEvent) => void, enabled = true): void {
  const handle = useEffectEvent(handler);
  useEffect(() => {
    if (!enabled) return;
    const onKey = (event: KeyboardEvent): void => {
      if (!event.defaultPrevented && !document.querySelector("dialog[open]")) handle(event);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [enabled]);
}
