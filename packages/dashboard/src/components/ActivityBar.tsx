import { api } from "../api";
import type { ReactNode } from "react";
import { AgentsIcon, FilesIcon, FolderIcon, GaugeIcon, OverviewIcon, PanelIcon, SettingsIcon, ToolsIcon } from "./icons";
import styles from "./ActivityBar.module.css";

export type SidebarView = "explorer" | "agents" | "tools";

interface ActivityBarProps {
  readonly view: SidebarView;
  readonly sidebarOpen: boolean;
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
  readonly active?: boolean;
  readonly badge?: number;
  readonly onClick: () => void;
  readonly children: ReactNode;
}

function BarButton({ label, active = false, badge = 0, onClick, children }: BarButtonProps) {
  return (
    <button type="button" className={styles.button} aria-label={label} title={label} aria-pressed={active} onClick={onClick}>
      {children}
      {badge > 0 && <span className={styles.badge}>{badge}</span>}
    </button>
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
      <BarButton label="Overview" onClick={onOverview}>
        <OverviewIcon />
      </BarButton>
      <BarButton
        label={outdated > 0 ? "Agent details: update available" : "Agent details: versions and usage"}
        badge={outdated}
        onClick={onAgentDetails}
      >
        <GaugeIcon />
      </BarButton>
      <div className={styles.spacer} />
      <BarButton label="Stop all running and queued tasks across all projects" onClick={() => {
        void api.stopAll().catch(() => window.alert("Could not confirm cancellation. Check running tasks or quit Dispatch."));
      }}>
        <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
          <rect x="3" y="3" width="14" height="14" rx="3" fill="#e36565" />
        </svg>
      </BarButton>
      <BarButton label="Activity panel (Ctrl+J)" active={panelOpen} onClick={onTogglePanel}>
        <PanelIcon />
      </BarButton>
      <BarButton label="Settings (Ctrl+,)" onClick={onOpenSettings}>
        <SettingsIcon />
      </BarButton>
    </nav>
  );
}
