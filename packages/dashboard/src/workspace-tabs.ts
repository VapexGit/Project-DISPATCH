import { useCallback, useEffect, useMemo, useState } from "react";
import type { RevealRequest } from "./components/FileEditor";
import type { TabInfo } from "./components/TabBar";
import type { EditorContext, SelectedLines } from "./editor-selection";
import { basename, firstLine, sessionName, shortId } from "./format";
import type { SessionPreferences } from "./session-preferences";
import { subagentStatus } from "./subagents";
import type { useWorkspaceData } from "./workspace-data";

type Tab =
  | { readonly kind: "overview" }
  | { readonly kind: "briefing" }
  | { readonly kind: "agentDetails" }
  | { readonly kind: "session"; readonly conversationId: string }
  | { readonly kind: "subagent"; readonly taskId: string; readonly ref: string }
  | { readonly kind: "file"; readonly path: string };

export const overviewTab: Tab = { kind: "overview" };
export const briefingTab: Tab = { kind: "briefing" };
export const agentDetailsTab: Tab = { kind: "agentDetails" };

export function keyOf(tab: Tab): string {
  if (tab.kind === "session") return `session:${tab.conversationId}`;
  if (tab.kind === "subagent") return `subagent:${tab.taskId}:${tab.ref}`;
  if (tab.kind === "file") return `file:${tab.path}`;
  return tab.kind;
}

function initialTabs(file: string | null): readonly Tab[] {
  return file ? [overviewTab, { kind: "file", path: file }] : [overviewTab];
}

export function useWorkspaceTabs(
  initialFile: string | null,
  data: ReturnType<typeof useWorkspaceData>,
  preferences: Readonly<Record<string, SessionPreferences>>,
) {
  const { conversations, tasksById, fileChanges, subagentEventsByTask, waitingTasks } = data;
  const [tabs, setTabs] = useState<readonly Tab[]>(() => initialTabs(initialFile));
  const [activeKey, setActiveKey] = useState(() => keyOf(tabs.at(-1) ?? overviewTab));
  const [selections, setSelections] = useState<ReadonlyMap<string, SelectedLines | null>>(new Map());
  const [dirtyFiles, setDirtyFiles] = useState<ReadonlySet<string>>(new Set());
  const [inline, setInline] = useState<{ path: string; host: HTMLElement } | null>(null);
  const activeTab = tabs.find((tab) => keyOf(tab) === activeKey) ?? overviewTab;

  const open = useCallback((tab: Tab) => {
    const key = keyOf(tab);
    setTabs((current) => (current.some((existing) => keyOf(existing) === key) ? current : [...current, tab]));
    setActiveKey(key);
  }, []);

  const close = (key: string): void => {
    const tab = tabs.find((candidate) => keyOf(candidate) === key);
    if (tab?.kind === "file" && dirtyFiles.has(tab.path) && !window.confirm(`Discard unsaved changes to ${basename(tab.path)}?`)) return;
    if (tab?.kind === "file") {
      setInline((current) => current?.path === tab.path ? null : current);
      onDirtyChange(tab.path, false);
      onSelectionChange(tab.path, null);
    }
    const index = tabs.findIndex((candidate) => keyOf(candidate) === key);
    const remaining = tabs.filter((candidate) => keyOf(candidate) !== key);
    setTabs(remaining);
    if (activeKey === key) setActiveKey(keyOf(remaining[Math.max(0, index - 1)] ?? overviewTab));
  };

  const onDirtyChange = useCallback((path: string, dirty: boolean) => {
    setDirtyFiles((current) => {
      if (current.has(path) === dirty) return current;
      const next = new Set(current);
      if (dirty) next.add(path);
      else next.delete(path);
      return next;
    });
  }, []);

  const onSelectionChange = useCallback((path: string, selection: SelectedLines | null) => {
    setSelections((current) => new Map(current).set(path, selection));
  }, []);

  const activeFile = activeTab.kind === "file" ? activeTab.path : null;
  const activeSelection = activeFile ? (selections.get(activeFile) ?? null) : null;
  const editorContext = useMemo<EditorContext | null>(
    () => (activeFile ? { path: activeFile, selection: activeSelection } : null),
    [activeFile, activeSelection],
  );

  const openTask = useCallback(
    (taskId: string) => open({ kind: "session", conversationId: conversations.rootOf.get(taskId) ?? taskId }),
    [open, conversations],
  );
  const openSubagent = useCallback((taskId: string, ref: string) => open({ kind: "subagent", taskId, ref }), [open]);
  const openFile = useCallback((path: string) => open({ kind: "file", path }), [open]);
  const [reveal, setReveal] = useState<(RevealRequest & { readonly path: string }) | null>(null);
  const openFileAt = useCallback(
    (path: string, line: number) => {
      open({ kind: "file", path });
      setReveal((current) => ({ path, line, nonce: (current?.nonce ?? 0) + 1 }));
    },
    [open],
  );

  const detach = useCallback((host: HTMLElement) => {
    setInline((current) => current?.host === host ? null : current);
  }, []);

  useEffect(() => {
    if (inline && activeFile === inline.path) detach(inline.host);
  }, [activeFile, inline, detach]);

  const fileActions = useMemo(() => ({
    open: openFileAt,
    host: inline?.host ?? null,
    detach,
    edit: (path: string, line: number, host: HTMLElement) => {
      if (tabs.some((tab) => tab.kind === "file" && tab.path === path)) return openFileAt(path, line);
      setTabs((current) => [...current, { kind: "file", path }]);
      setInline({ path, host });
      setReveal((current) => ({ path, line, nonce: (current?.nonce ?? 0) + 1 }));
    },
  }), [tabs, inline, detach, openFileAt]);

  const tabInfos: TabInfo[] = tabs.map((tab): TabInfo => {
    const key = keyOf(tab);
    if (tab.kind === "overview") return { key, label: "Overview", closable: false };
    if (tab.kind === "briefing") return { key, label: "Workflow briefing", closable: true };
    if (tab.kind === "agentDetails") return { key, label: "Agent details", closable: true };
    if (tab.kind === "file") {
      const agent = fileChanges.get(tab.path)?.agent;
      return { key, label: basename(tab.path), closable: true, dirty: dirtyFiles.has(tab.path), ...(agent ? { agent } : {}) };
    }
    if (tab.kind === "subagent") {
      const task = tasksById.get(tab.taskId);
      const events = subagentEventsByTask.get(tab.taskId) ?? [];
      const launch = events.find((event) => event.kind === "agent" && event.ref === tab.ref);
      const label = launch ? `${launch.title ?? "agent"}: ${firstLine(launch.text, 28)}` : "Subagent";
      return task
        ? { key, label, closable: true, agent: task.agent, status: subagentStatus(events, tab.ref, task.status) }
        : { key, label, closable: true, italic: true };
    }
    const conversation = conversations.byId.get(tab.conversationId);
    return conversation
      ? {
          key,
          label: conversation.agent + ": " + (preferences[conversation.id]?.title || sessionName(conversation.root, 32)),
          closable: true,
          agent: conversation.agent,
          status: conversation.current.status,
          waiting: conversation.turns.some((turn) => waitingTasks.has(turn.id)),
        }
      : { key, label: shortId(tab.conversationId), closable: true, italic: true };
  });

  return {
    tabs, tabInfos, activeTab, setActiveKey, open, close, openTask, openSubagent, openFile,
    activeFile, editorContext, onDirtyChange, onSelectionChange, fileActions, inline, reveal,
    dirty: dirtyFiles.size > 0,
  };
}
