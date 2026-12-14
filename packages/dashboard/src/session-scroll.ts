import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Task, TaskEvent } from "./api";

export interface SessionPosition {
  top: number;
  following: boolean;
  seenThrough: number;
}

export function useSessionScroll(
  positions: Map<string, SessionPosition>,
  id: string,
  turns: readonly Task[],
  recentByTask: ReadonlyMap<string, readonly TaskEvent[]>,
  historyByTask: ReadonlyMap<string, readonly TaskEvent[]>,
) {
  const ref = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const newest = useMemo(() => {
    let latest = 0;
    for (const { id } of turns) {
      latest = Math.max(latest, recentByTask.get(id)?.at(-1)?.id ?? 0, historyByTask.get(id)?.at(-1)?.id ?? 0);
    }
    return latest;
  }, [turns, recentByTask, historyByTask]);
  const [position] = useState(() => positions.get(id) ?? { top: 0, following: true, seenThrough: newest });
  const [following, setFollowing] = useState(position.following);
  const restoring = useRef(!position.following);
  const baseline = position.seenThrough;
  const missed = useMemo(() => {
    if (following) return 0;
    const ids = new Set<number>();
    for (const { id } of turns) {
      for (const events of [recentByTask.get(id), historyByTask.get(id)]) {
        if (!events) continue;
        for (let index = events.length - 1; index >= 0; index--) {
          const event = events[index];
          if (!event || event.id <= baseline) break;
          if (event.kind !== "handle") ids.add(event.id);
        }
      }
    }
    return ids.size;
  }, [following, turns, recentByTask, historyByTask, baseline]);

  useLayoutEffect(() => {
    positions.set(id, position);
    if (following) position.seenThrough = Math.max(position.seenThrough, newest);
  }, [following, newest, id, position, positions]);

  const onScroll = useCallback(() => {
    const box = ref.current;
    if (!box || restoring.current) return;
    position.top = box.scrollTop;
    position.following = box.scrollHeight - box.scrollTop - box.clientHeight < 8;
    setFollowing(position.following);
  }, [position]);

  const onScrollIntent = useCallback(() => {
    restoring.current = false;
  }, []);

  const jump = useCallback(() => {
    restoring.current = false;
    position.following = true;
    setFollowing(true);
    if (ref.current) ref.current.scrollTop = ref.current.scrollHeight;
  }, [position]);

  const showQuestion = useCallback((eventId: number) => {
    const box = ref.current;
    const question = box?.querySelector<HTMLElement>('[data-question-id="' + eventId + '"]');
    if (!box || !question) return;
    restoring.current = false;
    position.following = false;
    setFollowing(false);
    question.focus({ preventScroll: true });
    box.scrollTop += question.getBoundingClientRect().top - box.getBoundingClientRect().top - 8;
    position.top = box.scrollTop;
  }, [position]);

  useLayoutEffect(() => {
    const box = ref.current;
    const content = contentRef.current;
    if (!box || !content) return;
    const adjust = (): void => {
      if (position.following) box.scrollTop = box.scrollHeight;
      else if (restoring.current) box.scrollTop = position.top;
    };
    const resize = new ResizeObserver(adjust);
    resize.observe(content);
    resize.observe(box);
    adjust();
    return () => resize.disconnect();
  }, [position]);

  return { ref, contentRef, onScroll, onScrollIntent, following, jump, missed, showQuestion };
}
