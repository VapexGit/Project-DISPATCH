import { useMemo } from "react";
import type { Task, TaskEvent } from "./api";
import type { FileChange } from "./components/ExplorerView";
import { buildConversations } from "./conversations";
import { useEventWindow } from "./event-window";
import { fileMark } from "./file-changes";
import type { useCoordinator } from "./hooks";
import { useSessionIndex } from "./session-index";
import { waitingQuestions } from "./questions";

function fileChangesFrom(events: readonly TaskEvent[], tasksById: ReadonlyMap<string, Task>): Map<string, FileChange> {
  const changes = new Map<string, FileChange>();
  for (const event of events) {
    if (event.kind !== "file" || !event.text) continue;
    changes.set(event.text, { agent: tasksById.get(event.taskId)?.agent ?? "claude", mark: fileMark(event), at: event.at });
  }
  return changes;
}

export function useWorkspaceData({ tasks: recent, events: allEvents, status }: ReturnType<typeof useCoordinator>) {
  const { tasks, historyRetry } = useSessionIndex(recent);
  const conversations = useMemo(() => buildConversations(tasks), [tasks]);
  const tasksById = conversations.byTaskId;
  const runningIds = useMemo(() => new Set(tasks.filter((task) => task.status === "running").map((task) => task.id)), [tasks]);
  const window = useEventWindow(allEvents, tasksById);
  const waiting = useMemo(() => waitingQuestions(window.questions, runningIds), [window.questions, runningIds]);
  const waitingFor = status?.waitingFor;
  const waitingTasks = useMemo(() => new Set(waitingFor), [waitingFor]);
  const waitingOnAgent = useMemo(() => new Set(status?.waitingOnAgent), [status?.waitingOnAgent]);
  const fileChanges = useMemo(() => fileChangesFrom(window.files, tasksById), [window.files, tasksById]);

  return {
    ...window, tasks, historyRetry, conversations, tasksById, waiting, waitingFor, waitingTasks, waitingOnAgent, fileChanges,
    running: runningIds.size,
    fileRevision: window.files.at(-1)?.id ?? 0,
  };
}
