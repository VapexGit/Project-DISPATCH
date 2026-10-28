import type { Project, Task } from "../api";
import { type ThemeId, themeLabels } from "../settings";
import styles from "./StatusBar.module.css";

interface StatusBarProps {
  readonly online: boolean;
  readonly project: Project;
  readonly agents: readonly string[];
  readonly tasks: readonly Task[];
  readonly theme: ThemeId;
  readonly onCloseProject: () => void;
  readonly onCycleTheme: () => void;
  readonly onOpenSettings: () => void;
}

export function StatusBar({ online, project, agents, tasks, theme, onCloseProject, onCycleTheme, onOpenSettings }: StatusBarProps) {
  const queued = tasks.filter((task) => task.status === "queued").length;

  return (
    <footer className={styles.bar} data-online={online}>
      <span className={styles.item} data-strong="true">
        <span className={styles.signal} />
        {online ? "Coordinator online" : "Coordinator offline"}
      </span>
      <button type="button" className={styles.item} title={`${project.path} · click to switch projects`} onClick={onCloseProject}>
        ⌂ {project.name}
      </button>
      {agents.map((agent) => {
        const working = tasks.some((task) => task.agent === agent && task.status === "running");
        return (
          <span key={agent} className={styles.item} data-agent={agent} data-working={working}>
            <span className={styles.agentDot} />
            {agent} {working ? "working" : "idle"}
          </span>
        );
      })}
      {queued > 0 && <span className={styles.item}>{queued} queued</span>}
      <span className={styles.grow} />
      <span className={styles.item}>Ctrl+B sidebar · Ctrl+J panel</span>
      <button type="button" className={styles.item} onClick={onCycleTheme} title="Switch theme">
        ◐ {themeLabels[theme]}
      </button>
      <button type="button" className={styles.item} onClick={onOpenSettings} aria-label="Settings">
        ⚙
      </button>
    </footer>
  );
}
