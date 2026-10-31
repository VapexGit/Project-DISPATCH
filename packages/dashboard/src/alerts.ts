import { useEffect, useRef } from "react";
import type { Task, TaskEvent } from "./api";
import { type BackgroundAlert, backgroundAlert } from "./background-alert";
import { desktop } from "./desktop";
import { questionSummary } from "./questions";

function notify({ title, body }: BackgroundAlert, taskId: string, onOpen: (taskId: string) => void): void {
  desktop?.requestAttention();
  if (typeof Notification === "undefined") return;
  if (Notification.permission === "default") void Notification.requestPermission();
  if (Notification.permission !== "granted") return;
  const notice = new Notification(title, { body });
  notice.onclick = () => {
    window.focus();
    onOpen(taskId);
  };
}

export function useQuestionAlerts(waiting: readonly TaskEvent[], onOpen: (taskId: string) => void): void {
  const alerted = useRef(new Set<number>());

  useEffect(() => {
    for (const question of waiting) {
      if (alerted.current.has(question.id)) continue;
      alerted.current.add(question.id);
      if (!document.hasFocus()) notify({ title: "An agent is asking you something", body: questionSummary(question) }, question.taskId, onOpen);
    }
  }, [waiting, onOpen]);
}

export function useBackgroundAlerts(events: readonly TaskEvent[], tasksById: ReadonlyMap<string, Task>, onOpen: (taskId: string) => void): void {
  const openedAt = useRef(Date.now());
  const seen = useRef(0);

  useEffect(() => {
    const fresh = events.filter((event) => event.id > seen.current && Date.parse(event.at) > openedAt.current);
    seen.current = events.at(-1)?.id ?? seen.current;
    if (document.hasFocus()) return;
    for (const event of fresh) {
      const alert = backgroundAlert(event, tasksById.get(event.taskId));
      if (alert) notify(alert, event.taskId, onOpen);
    }
  }, [events, tasksById, onOpen]);
}
