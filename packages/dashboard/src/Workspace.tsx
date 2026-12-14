import { Suspense, lazy, useEffect, useMemo, useState } from "react";
import type { Project } from "./api";
import { LoadError } from "./components/LoadError";
import { ActivityBar } from "./components/ActivityBar";
import { ActivityFeed } from "./components/ActivityFeed";
import { AgentDetailsView } from "./components/AgentDetailsView";
import { InstallBanner } from "./components/InstallBanner";
import { AgentsView } from "./components/AgentsView";
import { BriefingView } from "./components/BriefingView";
import { ChatIntro, ChatPanel } from "./components/ChatPanel";
import { AccountsDrawer } from "./components/AccountsDrawer";
import { ExplorerView } from "./components/ExplorerView";
import { OverviewView } from "./components/OverviewView";
import { ProjectSwitcher } from "./components/ProjectSwitcher";
import { PromptBar } from "./components/PromptBar";
import { ResizeHandle } from "./components/ResizeHandle";
import { SessionView } from "./components/SessionView";
import { SettingsPanel } from "./components/SettingsPanel";
import { Skeleton } from "./components/Skeleton";
import { SubagentView } from "./components/SubagentView";
import { StatusBar } from "./components/StatusBar";
import { TabBar } from "./components/TabBar";
import { ToolsView } from "./components/ToolsView";
import { type Conversation, delegatedFrom } from "./conversations";
import { DraftsContext, type PromptDraft } from "./drafts";
import { OpenFileContext } from "./file-actions";
import { TaskHistoryCache, TaskHistoryContext, useCapabilities, type useCoordinator, type useSettings } from "./hooks";
import { useBackgroundAlerts, useQuestionAlerts } from "./alerts";
import { useSessionPreferences } from "./session-preferences";
import type { SessionPosition } from "./session-scroll";
import { earlierRuns } from "./subagents";
import type { Transcriber } from "./transcriber";
import { availableUpdate } from "./versions";
import { useProjectActions } from "./project-actions";
import { useWorkspaceData } from "./workspace-data";
import { useWorkspaceNavigation } from "./workspace-navigation";
import { agentDetailsTab, briefingTab, keyOf, overviewTab, useWorkspaceTabs } from "./workspace-tabs";
import styles from "./App.module.css";

const FileEditor = lazy(() => import("./components/FileEditor").then((module) => ({ default: module.FileEditor })));

interface WorkspaceProps {
  readonly project: Project;
  readonly coordinator: ReturnType<typeof useCoordinator>;
  readonly settings: ReturnType<typeof useSettings>;
  readonly transcriber: Transcriber;
  readonly initialFile: string | null;
}

export function Workspace({ project, coordinator, settings: settingsState, transcriber, initialFile }: WorkspaceProps) {
  const { status, online, refresh } = coordinator;
  const { settings, update, reset } = settingsState;
  const capabilities = useCapabilities();

  useEffect(() => {
    document.title = `${project.name} · Dispatch`;
    return () => {
      document.title = "Dispatch";
    };
  }, [project.name]);

  const agents = status?.agents ?? ["claude", "codex"];
  const limits = status?.limits ?? {};
  const outdated = agents.filter((agent) => availableUpdate(capabilities.snapshot?.agents[agent]) !== null);
  const missing = agents.filter((agent) => capabilities.snapshot?.agents[agent]?.installed === false);
  const skills = useMemo(
    () => Object.fromEntries(agents.map((agent) => [agent, capabilities.snapshot?.agents[agent]?.skills ?? []])),
    [agents, capabilities.snapshot],
  );
  const activityNotice = coordinator.connectionNotice ?? (coordinator.connecting ? "Connecting to live activity…" : null);
  const data = useWorkspaceData(coordinator);
  const { tasks, historyRetry, conversations, events, eventsByTask, tasksById, waitingFor, waitingTasks, waitingOnAgent, handles, running,
    fileChanges, fileRevision, subagentEventsByTask, subagentRetry } = data;
  const { preferences, update: updatePreferences } = useSessionPreferences();
  const [positions] = useState(() => new Map<string, SessionPosition>());
  const workspace = useWorkspaceTabs(initialFile, data, preferences);
  const { tabs, tabInfos, activeTab, setActiveKey, open, close, openTask, openSubagent, openFile,
    activeFile, editorContext, onDirtyChange, onSelectionChange, fileActions, inline, reveal } = workspace;
  const { body, area, panels, view, showView, cycleTheme, closePanel, toggleChat, newTask, promptAgent, focusToken,
    settingsOpen, setSettingsOpen, switcherOpen, setSwitcherOpen, accountsOpen, setAccountsOpen } = useWorkspaceNavigation(settingsState, open, activeFile !== null);
  const { models, modelRetry, access, dispatchTask, startChat, chatId, setChatId, canLeaveProject, closeProject } =
    useProjectActions(coordinator, settingsState, workspace);

  useQuestionAlerts(data.waiting, openTask);
  useBackgroundAlerts(events, tasksById, openTask);
  const [drafts] = useState(() => new Map<string, PromptDraft>());
  const [taskHistory] = useState(() => new TaskHistoryCache());

  const onProjectSwitched = (): void => {
    setSwitcherOpen(false);
    void refresh();
  };

  const sessionId = activeTab.kind === "session" ? activeTab.conversationId : chatId;
  const session = sessionId ? conversations.byId.get(sessionId) : undefined;
  const delegated = useMemo(() => session ? delegatedFrom(conversations.list, session.turns) : [], [session, conversations]);

  const renderSession = (conversation: Conversation, chat: boolean) => {
    return (
      <SessionView
        key={conversation.id}
        conversation={conversation}
        parent={conversation.root.parentId ? tasksById.get(conversations.rootOf.get(conversation.root.parentId) ?? conversation.root.parentId) : undefined}
        positions={positions}
        preferences={preferences}
        onUpdatePreferences={updatePreferences}
        waitingOnAgent={waitingOnAgent}
        delegated={delegated}
        editor={chat ? editorContext : null}
        eventsByTask={eventsByTask}
        agents={agents}
        version={capabilities.snapshot?.agents[conversation.agent]?.version ?? null}
        transcriber={transcriber}
        models={models}
        access={access}
        limits={limits}
        skills={skills}
        onOpenTask={openTask}
        onReplied={() => void refresh()}
        onNewChat={chat ? () => setChatId(null) : newTask}
        onOpenFile={openFile}
      />
    );
  };

  const renderContent = () => {
    if (activeTab.kind === "briefing") return <BriefingView />;
    if (activeTab.kind === "agentDetails") {
      return <AgentDetailsView agents={agents} tasks={tasks} limits={limits} models={models.options} capabilities={capabilities} />;
    }
    if (activeTab.kind === "file") return null;
    if (activeTab.kind === "subagent") {
      const task = tasksById.get(activeTab.taskId);
      if (!task) return <div className={styles.missing}>This session is not in the recent task list.</div>;
      const parentSession = conversations.byId.get(conversations.rootOf.get(task.id) ?? task.id);
      return (
        <SubagentView
          key={keyOf(activeTab)}
          task={task}
          agentRef={activeTab.ref}
          earlier={earlierRuns(handles, task.id, activeTab.ref)}
          live={eventsByTask.get(task.id) ?? []}
          latestTurn={parentSession?.latest ?? task}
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
      return session ? renderSession(session, false) : <div className={styles.missing}>This session is not in the recent task list.</div>;
    }
    return (
      <OverviewView
        activityNotice={activityNotice}
        agents={agents}
        tasks={tasks}
        events={events}
        tasksById={tasksById}
        layout={settings.overviewLayout}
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
    if (session) return renderSession(session, true);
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
    if (view === "tools") return <ToolsView capabilities={capabilities} agents={agents} onOpenBriefing={() => open(briefingTab)} />;
    return (
      <AgentsView
        agents={agents}
        conversations={conversations.list}
        eventsByTask={subagentEventsByTask}
        activeId={activeTab.kind === "session" ? activeTab.conversationId : null}
        activeSubagentRef={activeTab.kind === "subagent" ? activeTab.ref : null}
        waitingTasks={waitingTasks}
        waitingOnAgent={waitingOnAgent}
        preferences={preferences}
        onOpenTask={openTask}
        onOpenSubagent={openSubagent}
        onNewTask={newTask}
      />
    );
  };

  return (
    <DraftsContext.Provider value={drafts}>
    <OpenFileContext.Provider value={fileActions}>
      <TaskHistoryContext.Provider value={taskHistory}>
        <div className={styles.app}>
          {coordinator.connectionNotice && <div role="status" className={styles.notice}>{coordinator.connectionNotice}</div>}
          <InstallBanner missing={missing} updates={capabilities.updates} onInstall={capabilities.update} />
          <div ref={body} className={styles.body}>
            <ActivityBar
              view={view}
              activeTab={activeTab.kind}
              sidebarOpen={panels.sidebarOpen}
              panelFits={panels.panelMax >= 120}
              panelOpen={panels.panelHeight > 0}
              running={running}
              outdated={outdated.length}
              onSwitchProject={() => setSwitcherOpen(true)}
              onView={showView}
              onOverview={() => open(overviewTab)}
              onAgentDetails={() => open(agentDetailsTab)}
              onTogglePanel={() => update("panelOpen", !settings.panelOpen)}
              onOpenSettings={() => setSettingsOpen(true)}
            />

            {panels.sidebarOpen && (
              <>
                <aside className={styles.sidebar} style={{ width: panels.sidebarWidth }}>
                  {renderSidebar()}
                </aside>
                <ResizeHandle axis="x" value={panels.sidebarWidth} min={panels.sidebarMin} max={panels.sidebarMax} onChange={(width) => update("sidebarWidth", width)} />
              </>
            )}

            <div className={styles.main}>
              <LoadError label="session history" retry={historyRetry} />
              <LoadError label="model options" retry={modelRetry} />
              <LoadError label="subagent history" retry={subagentRetry} />
              <TabBar tabs={tabInfos} activeKey={keyOf(activeTab)} onActivate={setActiveKey} onClose={close} />
              <div ref={area} className={styles.area}>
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
                                inline: inline?.path === tab.path && activeFile !== tab.path ? {
                                  host: inline.host,
                                  onOpenInTab: () => openFile(tab.path),
                                  onClose: () => close(keyOf(tab)),
                                } : null,
                                change: fileChanges.get(tab.path),
                                chatOpen: panels.chatOpen,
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
                  {activeFile && panels.chatOpen && (
                    <>
                      <ResizeHandle axis="x" invert value={panels.chatWidth} min={panels.chatMin} max={panels.chatMax} onChange={(width) => update("chatWidth", width)} />
                      <ChatPanel width={panels.chatWidth} inSession={chatId !== null} onNewChat={() => setChatId(null)} onClose={toggleChat}>
                        {renderChat()}
                      </ChatPanel>
                    </>
                  )}
                </div>
                {panels.panelHeight > 0 && (
                  <>
                    <ResizeHandle axis="y" invert value={panels.panelHeight} min={120} max={panels.panelMax} onChange={(height) => update("panelHeight", height)} />
                    <section className={styles.panel} style={{ height: panels.panelHeight }}>
                      <ActivityFeed activityNotice={activityNotice} agents={agents} events={events} tasksById={tasksById} onSelect={openTask} onClose={closePanel} />
                    </section>
                  </>
                )}
              </div>
            </div>
          </div>

          <StatusBar
            online={online}
            loadFailed={coordinator.loadFailed}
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
              canLeave={canLeaveProject}
              onSwitched={onProjectSwitched}
              onCloseProject={closeProject}
              onClose={() => setSwitcherOpen(false)}
            />
          )}
        </div>
      </TaskHistoryContext.Provider>
    </OpenFileContext.Provider>
    </DraftsContext.Provider>
  );
}
