import { useEffect, useRef } from "react";
import type { TaskEvent } from "./api";
import { desktop } from "./desktop";
import { questionSummary } from "./questions";

function notify(question: TaskEvent, onOpen: (taskId: string) => void): void {
  desktop?.requestAttention();
  if (typeof Notification === "undefined") return;
  if (Notification.permission === "default") void Notification.requestPermission();
  if (Notification.permission !== "granted") return;
  const notice = new Notification("An agent is asking you something", { body: questionSummary(question) });
  notice.onclick = () => {
    window.focus();
    onOpen(question.taskId);
  };
}

export function useQuestionAlerts(waiting: readonly TaskEvent[], onOpen: (taskId: string) => void): void {
  const alerted = useRef(new Set<number>());

  useEffect(() => {
    for (const question of waiting) {
      if (alerted.current.has(question.id)) continue;
      alerted.current.add(question.id);
      if (!document.hasFocus()) notify(question, onOpen);
    }
  }, [waiting, onOpen]);
}
