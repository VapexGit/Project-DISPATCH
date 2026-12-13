import { api } from "../api";
import { type ReactNode, useEffect, useState } from "react";
import { AgentsIcon, FilesIcon, FolderIcon, GaugeIcon, OverviewIcon, PanelIcon, SettingsIcon, ToolsIcon } from "./icons";
import styles from "./ActivityBar.module.css";

export type SidebarView = "explorer" | "agents" | "tools";

interface ActivityBarProps {
  readonly activeTab: string;
  readonly view: SidebarView;
  readonly sidebarOpen: boolean;
  readonly panelFits: boolean;
  readonly panelOpen: boolean;
  readonly running: number;
  readonly outdated: number;
  readonly onSwitchProject: () => void;
  readonly onView: (view: SidebarView) => void;
  readonly onOverview: () => void;
  readonly onAgentDetails: () => void;
  readonly onTogglePanel: () => void;
  readonly onOpenSettings: () => void;
}

interface BarButtonProps {
  readonly label: string;
  readonly disabled?: boolean;
  readonly active?: boolean;
  readonly badge?: number;
  readonly onClick: () => void;
  readonly children: ReactNode;
}

function BarButton({ label, disabled, active = false, badge = 0, onClick, children }: BarButtonProps) {
  return (
    <button type="button" className={styles.button} aria-label={badge > 0 ? label + ", " + badge : label} title={label} disabled={disabled} aria-pressed={active} onClick={onClick}>
      {children}
      {badge > 0 && <span className={styles.badge}>{badge > 99 ? "99+" : badge}</span>}
    </button>
  );
}

function StopAll() {
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 7000);
    return () => clearTimeout(timer);
  }, [notice]);

  const stop = async (): Promise<void> => {
    setPending(true);
    setNotice("");
    try {
      const { stopped, queuedCancelled } = await api.stopAll();
      setNotice(
        stopped === 0
          ? "No tasks to stop across all projects."
          : `All projects: cancellation requested for ${stopped} ${stopped === 1 ? "task" : "tasks"}. ${queuedCancelled} queued cancelled. ${stopped - queuedCancelled} awaiting shutdown.`,
      );
    } catch {
      setNotice("Could not confirm cancellation. Check running tasks or quit Dispatch.");
    } finally {
      setPending(false);
    }
  };

  return (
    <div className={styles.stop}>
      <button type="button" className={styles.button} aria-label="Stop all tasks across all projects" disabled={pending} onClick={() => void stop()}>
        <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
          <rect x="3" y="3" width="14" height="14" rx="3" fill="currentColor" />
        </svg>
      </button>
      <span className={styles.feedback} role="status">
        {pending ? "Requesting cancellation across all projects..." : notice}
      </span>
    </div>
  );
}

export function ActivityBar(props: ActivityBarProps) {
  const { view, sidebarOpen, panelOpen, running, outdated, onSwitchProject, onView, onOverview, onAgentDetails, onTogglePanel, onOpenSettings } =
    props;
  const isActive = (candidate: SidebarView): boolean => sidebarOpen && view === candidate;

  return (
    <nav className={styles.bar} aria-label="Views">
      <BarButton label="Open folder or switch project (Ctrl+O)" onClick={onSwitchProject}>
        <span className={styles.open}>
          <FolderIcon />
          Open
        </span>
      </BarButton>
      <BarButton label="Explorer (Ctrl+Shift+E)" active={isActive("explorer")} onClick={() => onView("explorer")}>
        <FilesIcon />
      </BarButton>
      <BarButton label="Agents (Ctrl+Shift+A)" active={isActive("agents")} badge={running} onClick={() => onView("agents")}>
        <AgentsIcon />
      </BarButton>
      <BarButton label="Tools: MCP servers and skills" active={isActive("tools")} onClick={() => onView("tools")}>
        <ToolsIcon />
      </BarButton>
      <BarButton label="Overview" active={props.activeTab === "overview"} onClick={onOverview}>
        <OverviewIcon />
      </BarButton>
      <div className={styles.spacer} />
      <BarButton
        label={outdated > 0 ? "Agent details: update available" : "Agent details: versions and usage"}
        active={props.activeTab === "agentDetails"}
        badge={outdated}
        onClick={onAgentDetails}
      >
        <GaugeIcon />
      </BarButton>
      <BarButton
        label={props.panelFits ? "Activity panel (Ctrl+J)" : "Increase window height to show activity"}
        disabled={!props.panelFits}
        active={panelOpen}
        onClick={onTogglePanel}
      >
        <PanelIcon />
      </BarButton>
      <BarButton label="Settings (Ctrl+,)" onClick={onOpenSettings}>
        <SettingsIcon />
      </BarButton>
      <StopAll />
    </nav>
  );
}
