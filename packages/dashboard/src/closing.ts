import { type AnimationEvent, useCallback, useEffect, useRef, useState } from "react";

const exitFallbackMs = 400;

export function prefersReducedMotion(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function useClosing(onClosed: () => void) {
  const [closing, setClosing] = useState(false);
  const closed = useRef(onClosed);
  closed.current = onClosed;

  const close = useCallback(() => {
    if (prefersReducedMotion()) closed.current();
    else setClosing(true);
  }, []);

  useEffect(() => {
    if (!closing) return;
    const timer = setTimeout(() => closed.current(), exitFallbackMs);
    return () => clearTimeout(timer);
  }, [closing]);

  const onAnimationEnd = (event: AnimationEvent): void => {
    if (closing && event.target === event.currentTarget) closed.current();
  };

  return { closing, close, onAnimationEnd };
}
