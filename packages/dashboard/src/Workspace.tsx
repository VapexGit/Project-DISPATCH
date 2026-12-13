import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from "react";
import { type ModelChoice, type Project, type Task, type TaskEvent, api } from "./api";
import type { Attachment } from "./attachments";
import { ActivityBar, type SidebarView } from "./components/ActivityBar";
import { ActivityFeed } from "./components/ActivityFeed";
import { AgentDetailsView } from "./components/AgentDetailsView";
import { AgentsView } from "./components/AgentsView";
import { BriefingView } from "./components/BriefingView";
import { ChatIntro, ChatPanel } from "./components/ChatPanel";
import { AccountsDrawer } from "./components/AccountsDrawer";
import { type FileChange, ExplorerView } from "./components/ExplorerView";
import type { RevealRequest } from "./components/FileEditor";
import type { ModelSettings } from "./components/ModelPicker";
import { OverviewView } from "./components/OverviewView";
import { ProjectSwitcher } from "./components/ProjectSwitcher";
import { type AccessSwitch, PromptBar } from "./components/PromptBar";
import { ResizeHandle } from "./components/ResizeHandle";
import { SessionView } from "./components/SessionView";
import { SettingsPanel } from "./components/SettingsPanel";
import { Skeleton } from "./components/Skeleton";
import { SubagentView } from "./components/SubagentView";
import { StatusBar } from "./components/StatusBar";
import { TabBar, type TabInfo } from "./components/TabBar";
import { ToolsView } from "./components/ToolsView";
import { buildConversations } from "./conversations";
import type { EditorContext, SelectedLines } from "./editor-selection";
import { OpenFileContext } from "./file-actions";
import { fileMark } from "./file-changes";
import { basename, firstLine, sessionName, shortId } from "./format";
import { TaskHistoryCache, TaskHistoryContext, mergeEvents, useCapabilities, type useCoordinator, useNow, type useSettings } from "./hooks";
import { useBackgroundAlerts, useQuestionAlerts } from "./alerts";
import { waitingQuestions } from "./questions";
import { type ThemeId, themeLabels } from "./settings";
import { earlierRuns, subagentRecords, subagentStatus } from "./subagents";
import type { Transcriber } from "./transcriber";
import { availableUpdate } from "./versions";
import styles from "./App.module.css";

type Tab =
  | { readonly kind: "overview" }
  | { readonly kind: "briefing" }
  | { readonly kind: "agentDetails" }
  | { readonly kind: "session"; readonly conversationId: string }
  | { readonly kind: "subagent"; readonly taskId: string; readonly ref: string }
  | { readonly kind: "file"; readonly path: string };

const FileEditor = lazy(() => import("./components/FileEditor").then((module) => ({ default: module.FileEditor })));

const overviewTab: Tab = { kind: "overview" };
const briefingTab: Tab = { kind: "briefing" };
const agentDetailsTab: Tab = { kind: "agentDetails" };
const themeOrder = Object.keys(themeLabels) as ThemeId[];

function keyOf(tab: Tab): string {
  if (tab.kind === "session") return `session:${tab.conversationId}`;
  if (tab.kind === "subagent") return `subagent:${tab.taskId}:${tab.ref}`;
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
    changes.set(event.text, { agent: tasksById.get(event.taskId)?.agent ?? "claude", mark: fileMark(event), at: event.at });
  }
  return changes;
}

interface WorkspaceProps {
  readonly project: Project;
  readonly coordinator: ReturnType<typeof useCoordinator>;
  readonly settings: ReturnType<typeof useSettings>;
  readonly transcriber: Transcriber;
  readonly initialFile: string | null;
}

function initialTabs(file: string | null): readonly Tab[] {
  return file ? [overviewTab, { kind: "file", path: file }] : [overviewTab];
}

export function Workspace({ project, coordinator, settings: settingsState, transcriber, initialFile }: WorkspaceProps) {
  const { status, tasks, events: allEvents, online, refresh } = coordinator;
  const { settings, update, reset } = settingsState;
  const now = useNow();
  const [view, setView] = useState<SidebarView>("agents");
  const [tabs, setTabs] = useState<readonly Tab[]>(() => initialTabs(initialFile));
  const [activeKey, setActiveKey] = useState(() => keyOf(initialTabs(initialFile).at(-1) ?? overviewTab));
  const [selections, setSelections] = useState<ReadonlyMap<string, SelectedLines | null>>(new Map());
  const [chatId, setChatId] = useState<string | null>(null);
  const [dirtyFiles, setDirtyFiles] = useState<ReadonlySet<string>>(new Set());
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [accountsOpen, setAccountsOpen] = useState<"codex" | "claude" | null>(null);
  const [promptAgent, setPromptAgent] = useState("claude");
  const [focusToken, setFocusToken] = useState(0);
  const capabilities = useCapabilities();

  useEffect(() => {
    document.title = `${project.name} · Dispatch`;
    return () => {
      document.title = "Dispatch";
    };
  }, [project.name]);

  const [modelOptions, setModelOptions] = useState<ModelSettings["options"]>({});

  const learnedRuns = tasks.filter((task) => task.ranModel !== null).length;
  useEffect(() => {
    api.models().then(setModelOptions, () => {});
  }, [learnedRuns]);

  const models = useMemo<ModelSettings>(
    () => ({
      options: modelOptions,
      choices: settings.modelChoices,
      onChange: (agent, choice) => update("modelChoices", { ...settings.modelChoices, [agent]: choice }),
    }),
    [modelOptions, settings.modelChoices, update],
  );

  const [savingAccess, setSavingAccess] = useState(false);
  const fullAccess = status?.fullAccess ?? false;
  const accessDisabled = savingAccess || !online || status === null;
  const access = useMemo<AccessSwitch>(
    () => ({
      full: fullAccess,
      disabled: accessDisabled,
      onToggle: () => {
        if (!fullAccess && !window.confirm(
          "Enable full access for all agents across all projects?\n\n" +
          "Agents, including delegated agents, can run commands, change files outside the project and use external tools without asking. Dispatch asks separately for each built-in desktop action. " +
          "This also allows new permission requests from running tasks.\n\n" +
          "This setting stays on until you turn it off. Turning it off does not restrict turns already started with full access.",
        )) return;
        setSavingAccess(true);
        api
          .setFullAccess(!fullAccess)
          .catch(() => window.alert("Could not confirm the access change. Check the switch after Dispatch reconnects."))
          .then(() => refresh())
          .finally(() => setSavingAccess(false));
      },
    }),
    [fullAccess, accessDisabled, refresh],
  );

  const agents = status?.agents ?? ["claude", "codex"];
  const limits = status?.limits ?? {};
  const outdated = agents.filter((agent) => availableUpdate(capabilities.snapshot?.agents[agent]) !== null);
  const skills = useMemo(
    () => Object.fromEntries(agents.map((agent) => [agent, capabilities.snapshot?.agents[agent]?.skills ?? []])),
    [agents, capabilities.snapshot],
  );
  const tasksById = useMemo(() => new Map(tasks.map((task) => [task.id, task])), [tasks]);
  const conversations = useMemo(() => buildConversations(tasks), [tasks]);
  const events = useMemo(() => allEvents.filter((event) => tasksById.has(event.taskId)), [allEvents, tasksById]);
  const eventsByTask = useMemo(() => groupByTask(events), [events]);
  const [subagentLog, setSubagentLog] = useState<ReadonlyMap<number, TaskEvent>>(new Map());
  const finishedTasks = tasks.filter((task) => task.finishedAt !== null).length;
  useEffect(() => {
    api.subagents().then((history) => setSubagentLog((current) => mergeEvents(current, history)), () => {});
  }, [finishedTasks]);
  useEffect(() => setSubagentLog((current) => mergeEvents(current, subagentRecords(events, current.values()))), [events]);
  const subagentLogEvents = useMemo(
    () => [...mergeEvents(subagentLog, events).values()].sort((a, b) => a.id - b.id),
    [subagentLog, events],
  );
  const subagentEventsByTask = useMemo(() => groupByTask(subagentLogEvents), [subagentLogEvents]);
  const waiting = useMemo(
    () => waitingQuestions(events, new Set(tasks.filter((task) => task.status === "running").map((task) => task.id))),
    [events, tasks],
  );
  const waitingFor = status?.waitingFor;
  const waitingTasks = useMemo(() => new Set(waitingFor), [waitingFor]);
  const fileChanges = useMemo(() => fileChangesFrom(events, tasksById), [events, tasksById]);
  const fileRevision = useMemo(() => events.findLast((event) => event.kind === "file")?.id ?? 0, [events]);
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
  useQuestionAlerts(waiting, openTask);
  useBackgroundAlerts(events, tasksById, openTask);
  const openSubagent = useCallback((taskId: string, ref: string) => open({ kind: "subagent", taskId, ref }), [open]);
  const openFile = useCallback((path: string) => open({ kind: "file", path }), [open]);
  const [taskHistory] = useState(() => new TaskHistoryCache());
  const [reveal, setReveal] = useState<(RevealRequest & { readonly path: string }) | null>(null);
  const openFileAt = useCallback(
    (path: string, line: number) => {
      open({ kind: "file", path });
      setReveal((current) => ({ path, line, nonce: (current?.nonce ?? 0) + 1 }));
    },
    [open],
  );

  const dispatchTask = useCallback(
    async (agent: string, prompt: string, choice: ModelChoice, images: readonly Attachment[]) => {
      const task = await api.createTask(agent, prompt, choice, images);
      open({ kind: "session", conversationId: task.id });
      void refresh();
    },
    [open, refresh],
  );

  const startChat = useCallback(
    async (agent: string, prompt: string, choice: ModelChoice, images: readonly Attachment[], editor: EditorContext | null) => {
      const task = await api.createTask(agent, prompt, choice, images, editor);
      setChatId(task.id);
      void refresh();
    },
    [refresh],
  );

  const toggleChat = useCallback(() => update("chatOpen", !settings.chatOpen), [update, settings.chatOpen]);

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

  const closePanel = useCallback(() => update("panelOpen", false), [update]);

  const canLeaveProject = (): boolean => dirtyFiles.size === 0 || window.confirm("You have unsaved files. Leave this project anyway?");

  const closeProject = (): void => {
    if (canLeaveProject()) void api.closeProject().then(() => refresh());
  };

  const onProjectSwitched = (): void => {
    setSwitcherOpen(false);
    void refresh();
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (!event.ctrlKey && !event.metaKey) return;
      const key = event.key.toLowerCase();
      const action =
        key === "b" ? () => update("sidebarOpen", !settings.sidebarOpen)
        : key === "j" ? () => update("panelOpen", !settings.panelOpen)
        : key === "," ? () => setSettingsOpen(true)
        : key === "o" ? () => setSwitcherOpen(true)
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

  useEffect(() => {
    const onBeforeUnload = (event: BeforeUnloadEvent): void => {
      if (dirtyFiles.size > 0) event.preventDefault();
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirtyFiles]);

  const running = tasks.filter((task) => task.status === "running").length;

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
          label: `${conversation.agent}: ${sessionName(conversation.root, 32)}`,
          closable: true,
          agent: conversation.agent,
          status: conversation.current.status,
          waiting: conversation.turns.some((turn) => waitingTasks.has(turn.id)),
        }
      : { key, label: shortId(tab.conversationId), closable: true, italic: true };
  });

  const renderContent = () => {
    if (activeTab.kind === "briefing") return <BriefingView />;
    if (activeTab.kind === "agentDetails") {
      return <AgentDetailsView agents={agents} tasks={tasks} limits={limits} models={modelOptions} capabilities={capabilities} now={now} />;
    }
    if (activeTab.kind === "file") return null;
    if (activeTab.kind === "subagent") {
      const task = tasksById.get(activeTab.taskId);
      if (!task) return <div className={styles.missing}>This session is not in the recent task list.</div>;
      const session = conversations.byId.get(conversations.rootOf.get(task.id) ?? task.id);
      return (
        <SubagentView
          key={keyOf(activeTab)}
          task={task}
          agentRef={activeTab.ref}
          earlier={earlierRuns(subagentLogEvents, task.id, activeTab.ref)}
          live={eventsByTask.get(task.id) ?? []}
          latestTurn={session?.latest ?? task}
          agents={agents}
          transcriber={transcriber}
          models={models}
          access={access}
          limits={limits}
          onOpenTask={openTask}
          onSent={() => void refresh()}
        />
      );
    }
    if (activeTab.kind === "session") {
      const conversation = conversations.byId.get(activeTab.conversationId);
      if (!conversation) return <div className={styles.missing}>This session is not in the recent task list.</div>;
      const turnIds = new Set(conversation.turns.map((turn) => turn.id));
      return (
        <SessionView
          key={conversation.id}
          conversation={conversation}
          parent={conversation.root.parentId ? tasksById.get(conversation.root.parentId) : undefined}
          delegated={tasks.filter((task) => task.parentId !== null && turnIds.has(task.parentId))}
          eventsByTask={eventsByTask}
          agents={agents}
          version={capabilities.snapshot?.agents[conversation.agent]?.version ?? null}
          now={now}
          transcriber={transcriber}
          models={models}
          access={access}
          limits={limits}
          skills={skills}
          onOpenTask={openTask}
          onReplied={() => void refresh()}
          onNewChat={newTask}
          onOpenFile={openFile}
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
        transcriber={transcriber}
        models={models}
        access={access}
        limits={limits}
        skills={skills}
        onOpenTask={openTask}
        onSubmit={dispatchTask}
      />
    );
  };

  const renderChat = () => {
    const chat = chatId ? conversations.byId.get(chatId) : undefined;
    if (!chat) {
      return (
        <>
          <ChatIntro />
          <PromptBar
            agents={agents}
            defaultAgent="claude"
            draftKey="chat"
            placeholder="Ask about this file…"
            transcriber={transcriber}
            models={models}
            access={access}
            limits={limits}
            skills={skills}
            editor={editorContext}
            onSubmit={startChat}
          />
        </>
      );
    }
    const turnIds = new Set(chat.turns.map((turn) => turn.id));
    return (
      <SessionView
        key={chat.id}
        conversation={chat}
        parent={undefined}
        delegated={tasks.filter((task) => task.parentId !== null && turnIds.has(task.parentId))}
        eventsByTask={eventsByTask}
        agents={agents}
        version={capabilities.snapshot?.agents[chat.agent]?.version ?? null}
        now={now}
        transcriber={transcriber}
        models={models}
        access={access}
        limits={limits}
        skills={skills}
        editor={editorContext}
        onOpenTask={openTask}
        onReplied={() => void refresh()}
        onNewChat={() => setChatId(null)}
        onOpenFile={openFile}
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
        conversations={conversations.list}
        eventsByTask={subagentEventsByTask}
        activeId={activeTab.kind === "session" ? activeTab.conversationId : null}
        activeSubagentRef={activeTab.kind === "subagent" ? activeTab.ref : null}
        waitingTasks={waitingTasks}
        now={now}
        onOpenTask={openTask}
        onOpenSubagent={openSubagent}
        onNewTask={newTask}
      />
    );
  };

  return (
    <OpenFileContext.Provider value={openFileAt}>
      <TaskHistoryContext.Provider value={taskHistory}>
        <div className={styles.app}>
          <div className={styles.body}>
            <ActivityBar
              view={view}
              sidebarOpen={settings.sidebarOpen}
              panelOpen={settings.panelOpen}
              running={running}
              outdated={outdated.length}
              onSwitchProject={() => setSwitcherOpen(true)}
              onView={showView}
              onOverview={() => open(overviewTab)}
              onAgentDetails={() => open(agentDetailsTab)}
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
              <div className={styles.work}>
                <div className={styles.content}>
                  {tabs.map((tab) =>
                    tab.kind === "file" ? (
                      <div key={keyOf(tab)} className={styles.pane} hidden={keyOf(tab) !== keyOf(activeTab)}>
                        <Suspense fallback={<div className={styles.missing}><Skeleton label="Loading editor" lines={6} /></div>}>
                          <FileEditor
                            path={tab.path}
                            reveal={reveal?.path === tab.path ? reveal : undefined}
                            mode={{
                              kind: "tab",
                              change: fileChanges.get(tab.path),
                              now,
                              chatOpen: settings.chatOpen,
                              onDirtyChange,
                              onSelectionChange,
                              onToggleChat: toggleChat,
                            }}
                          />
                        </Suspense>
                      </div>
                    ) : null,
                  )}
                  {activeTab.kind !== "file" && renderContent()}
                </div>
                {activeFile && settings.chatOpen && (
                  <>
                    <ResizeHandle axis="x" invert value={settings.chatWidth} min={280} max={900} onChange={(width) => update("chatWidth", width)} />
                    <ChatPanel width={settings.chatWidth} inSession={chatId !== null} onNewChat={() => setChatId(null)} onClose={toggleChat}>
                      {renderChat()}
                    </ChatPanel>
                  </>
                )}
              </div>
              {settings.panelOpen && (
                <>
                  <ResizeHandle axis="y" invert value={settings.panelHeight} min={120} max={640} onChange={(height) => update("panelHeight", height)} />
                  <section className={styles.panel} style={{ height: settings.panelHeight }}>
                    <ActivityFeed agents={agents} events={events} tasksById={tasksById} onSelect={openTask} onClose={closePanel} />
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
            waiting={waitingFor?.length ?? 0}
            onOpenWaiting={() => waitingFor?.[0] && openTask(waitingFor[0])}
            outdated={outdated}
            onOpenAgentDetails={() => open(agentDetailsTab)}
            theme={settings.theme}
            onSwitchProject={() => setSwitcherOpen(true)}
            onCycleTheme={cycleTheme}
            onOpenSettings={() => setSettingsOpen(true)}
            codexAccount={status?.codexAccount}
            onOpenCodexAccounts={() => setAccountsOpen("codex")}
            claudeAccount={status?.claudeAccount ?? null}
            onOpenClaudeAccounts={() => setAccountsOpen("claude")}
          />

          {settingsOpen && <SettingsPanel settings={settings} onChange={update} onReset={reset} onClose={() => setSettingsOpen(false)} />}
          {accountsOpen === "claude" && status && (
            <AccountsDrawer agent="claude" accounts={status.claudeAccount} onChanged={() => void refresh()} onClose={() => setAccountsOpen(null)} />
          )}
          {accountsOpen === "codex" && status?.codexAccount && (
            <AccountsDrawer agent="codex" accounts={status.codexAccount} onChanged={() => void refresh()} onClose={() => setAccountsOpen(null)} />
          )}
          {switcherOpen && (
            <ProjectSwitcher
              project={project}
              running={running}
              now={now}
              canLeave={canLeaveProject}
              onSwitched={onProjectSwitched}
              onCloseProject={closeProject}
              onClose={() => setSwitcherOpen(false)}
            />
          )}
        </div>
      </TaskHistoryContext.Provider>
    </OpenFileContext.Provider>
  );
}
