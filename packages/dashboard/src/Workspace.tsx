import { useCallback, useEffect, useMemo, useState } from "react";
import { type Project, type Task, type TaskEvent, api } from "./api";
import { ActivityBar, type SidebarView } from "./components/ActivityBar";
import { ActivityFeed } from "./components/ActivityFeed";
import { AgentsView } from "./components/AgentsView";
import { BriefingView } from "./components/BriefingView";
import { type FileChange, ExplorerView } from "./components/ExplorerView";
import { FileView } from "./components/FileView";
import { OverviewView } from "./components/OverviewView";
import { ResizeHandle } from "./components/ResizeHandle";
import { SessionView } from "./components/SessionView";
import { SettingsPanel } from "./components/SettingsPanel";
import { StatusBar } from "./components/StatusBar";
import { TabBar, type TabInfo } from "./components/TabBar";
import { ToolsView } from "./components/ToolsView";
import { basename, firstLine, shortId } from "./format";
import { type useCoordinator, useNow, type useSettings } from "./hooks";
import { type ThemeId, themeLabels } from "./settings";
import styles from "./App.module.css";

type Tab =
  | { readonly kind: "overview" }
  | { readonly kind: "briefing" }
  | { readonly kind: "session"; readonly taskId: string }
  | { readonly kind: "file"; readonly path: string };

const overviewTab: Tab = { kind: "overview" };
const briefingTab: Tab = { kind: "briefing" };
const themeOrder = Object.keys(themeLabels) as ThemeId[];

function keyOf(tab: Tab): string {
  if (tab.kind === "session") return `session:${tab.taskId}`;
  if (tab.kind === "file") return `file:${tab.path}`;
  return tab.kind;
}

function groupByTask(events: readonly TaskEvent[]): Map<string, TaskEvent[]> {
  const groups = new Map<string, TaskEvent[]>();
  for (const event of events) {
    const group = groups.get(event.taskId);
    if (group) group.push(event);
    else groups.set(event.taskId, [event]);
  }
  return groups;
}

function fileChangesFrom(events: readonly TaskEvent[], tasksById: ReadonlyMap<string, Task>): Map<string, FileChange> {
  const changes = new Map<string, FileChange>();
  for (const event of events) {
    if (event.kind !== "file" || !event.text) continue;
    const title = event.title?.toLowerCase();
    const mark = title === "add" ? "A" : title === "delete" ? "D" : "M";
    changes.set(event.text, { agent: tasksById.get(event.taskId)?.agent ?? "claude", mark, at: event.at });
  }
  return changes;
}

interface WorkspaceProps {
  readonly project: Project;
  readonly coordinator: ReturnType<typeof useCoordinator>;
  readonly settings: ReturnType<typeof useSettings>;
}

export function Workspace({ project, coordinator, settings: settingsState }: WorkspaceProps) {
  const { status, tasks, events: allEvents, online, refresh } = coordinator;
  const { settings, update, reset } = settingsState;
  const now = useNow();
  const [view, setView] = useState<SidebarView>("agents");
  const [tabs, setTabs] = useState<readonly Tab[]>([overviewTab]);
  const [activeKey, setActiveKey] = useState("overview");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [promptAgent, setPromptAgent] = useState("claude");
  const [focusToken, setFocusToken] = useState(0);

  const agents = status?.agents ?? ["claude", "codex"];
  const tasksById = useMemo(() => new Map(tasks.map((task) => [task.id, task])), [tasks]);
  const events = useMemo(() => allEvents.filter((event) => tasksById.has(event.taskId)), [allEvents, tasksById]);
  const eventsByTask = useMemo(() => groupByTask(events), [events]);
  const fileChanges = useMemo(() => fileChangesFrom(events, tasksById), [events, tasksById]);
  const fileRevision = useMemo(() => events.findLast((event) => event.kind === "file")?.id ?? 0, [events]);
  const activeTab = tabs.find((tab) => keyOf(tab) === activeKey) ?? overviewTab;

  const open = useCallback((tab: Tab) => {
    const key = keyOf(tab);
    setTabs((current) => (current.some((existing) => keyOf(existing) === key) ? current : [...current, tab]));
    setActiveKey(key);
  }, []);

  const close = (key: string): void => {
    const index = tabs.findIndex((tab) => keyOf(tab) === key);
    const remaining = tabs.filter((tab) => keyOf(tab) !== key);
    setTabs(remaining);
    if (activeKey === key) setActiveKey(keyOf(remaining[Math.max(0, index - 1)] ?? overviewTab));
  };

  const openTask = useCallback((taskId: string) => open({ kind: "session", taskId }), [open]);
  const openFile = useCallback((path: string) => open({ kind: "file", path }), [open]);

  const onSent = useCallback(
    (task: Task) => {
      openTask(task.id);
      void refresh();
    },
    [openTask, refresh],
  );

  const newTask = (agent: string): void => {
    setPromptAgent(agent);
    open(overviewTab);
    setFocusToken((token) => token + 1);
  };

  const showView = (next: SidebarView): void => {
    if (settings.sidebarOpen && view === next) update("sidebarOpen", false);
    else {
      setView(next);
      update("sidebarOpen", true);
    }
  };

  const cycleTheme = (): void => {
    const index = themeOrder.indexOf(settings.theme);
    update("theme", themeOrder[(index + 1) % themeOrder.length] ?? "dispatch");
  };

  const closeProject = (): void => {
    void api.closeProject().then(() => refresh());
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (!event.ctrlKey && !event.metaKey) return;
      const key = event.key.toLowerCase();
      const action =
        key === "b" ? () => update("sidebarOpen", !settings.sidebarOpen)
        : key === "j" ? () => update("panelOpen", !settings.panelOpen)
        : key === "," ? () => setSettingsOpen(true)
        : event.shiftKey && key === "e" ? () => showView("explorer")
        : event.shiftKey && key === "a" ? () => showView("agents")
        : null;
      if (!action) return;
      event.preventDefault();
      action();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const tabInfos: TabInfo[] = tabs.map((tab): TabInfo => {
    const key = keyOf(tab);
    if (tab.kind === "overview") return { key, label: "Overview", closable: false };
    if (tab.kind === "briefing") return { key, label: "Workflow briefing", closable: true };
    if (tab.kind === "file") {
      const agent = fileChanges.get(tab.path)?.agent;
      return { key, label: basename(tab.path), closable: true, ...(agent ? { agent } : {}) };
    }
    const task = tasksById.get(tab.taskId);
    return task
      ? { key, label: `${task.agent}: ${firstLine(task.prompt, 32)}`, closable: true, agent: task.agent, status: task.status }
      : { key, label: shortId(tab.taskId), closable: true, italic: true };
  });

  const renderContent = () => {
    if (activeTab.kind === "briefing") return <BriefingView />;
    if (activeTab.kind === "file") {
      return <FileView key={activeTab.path} path={activeTab.path} revision={fileRevision} change={fileChanges.get(activeTab.path)} now={now} />;
    }
    if (activeTab.kind === "session") {
      const task = tasksById.get(activeTab.taskId);
      if (!task) return <div className={styles.missing}>This task is not in the recent task list.</div>;
      return (
        <SessionView
          key={task.id}
          task={task}
          parent={task.parentId ? tasksById.get(task.parentId) : undefined}
          delegated={tasks.filter((candidate) => candidate.parentId === task.id)}
          liveEvents={eventsByTask.get(task.id) ?? []}
          agents={agents}
          now={now}
          onOpenTask={openTask}
          onSent={onSent}
        />
      );
    }
    return (
      <OverviewView
        agents={agents}
        tasks={tasks}
        events={events}
        tasksById={tasksById}
        layout={settings.overviewLayout}
        now={now}
        promptAgent={promptAgent}
        focusToken={focusToken}
        onOpenTask={openTask}
        onSent={onSent}
      />
    );
  };

  const renderSidebar = () => {
    if (view === "explorer") {
      return (
        <ExplorerView
          projectName={project.name}
          changes={fileChanges}
          revision={fileRevision}
          activePath={activeTab.kind === "file" ? activeTab.path : null}
          onOpenFile={openFile}
        />
      );
    }
    if (view === "tools") return <ToolsView agents={agents} now={now} onOpenBriefing={() => open(briefingTab)} />;
    return (
      <AgentsView
        agents={agents}
        tasks={tasks}
        eventsByTask={eventsByTask}
        activeTaskId={activeTab.kind === "session" ? activeTab.taskId : null}
        now={now}
        onOpenTask={openTask}
        onNewTask={newTask}
      />
    );
  };

  return (
    <div className={styles.app}>
      <div className={styles.body}>
        <ActivityBar
          view={view}
          sidebarOpen={settings.sidebarOpen}
          panelOpen={settings.panelOpen}
          running={tasks.filter((task) => task.status === "running").length}
          onView={showView}
          onOverview={() => open(overviewTab)}
          onTogglePanel={() => update("panelOpen", !settings.panelOpen)}
          onOpenSettings={() => setSettingsOpen(true)}
        />

        {settings.sidebarOpen && (
          <>
            <aside className={styles.sidebar} style={{ width: settings.sidebarWidth }}>
              {renderSidebar()}
            </aside>
            <ResizeHandle axis="x" value={settings.sidebarWidth} min={200} max={640} onChange={(width) => update("sidebarWidth", width)} />
          </>
        )}

        <div className={styles.main}>
          <TabBar tabs={tabInfos} activeKey={keyOf(activeTab)} onActivate={setActiveKey} onClose={close} />
          <div className={styles.content}>{renderContent()}</div>
          {settings.panelOpen && (
            <>
              <ResizeHandle axis="y" invert value={settings.panelHeight} min={120} max={640} onChange={(height) => update("panelHeight", height)} />
              <section className={styles.panel} style={{ height: settings.panelHeight }}>
                <ActivityFeed agents={agents} events={events} tasksById={tasksById} onSelect={openTask} onClose={() => update("panelOpen", false)} />
              </section>
            </>
          )}
        </div>
      </div>

      <StatusBar
        online={online}
        project={project}
        agents={agents}
        tasks={tasks}
        theme={settings.theme}
        onCloseProject={closeProject}
        onCycleTheme={cycleTheme}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      {settingsOpen && <SettingsPanel settings={settings} onChange={update} onReset={reset} onClose={() => setSettingsOpen(false)} />}
    </div>
  );
}
