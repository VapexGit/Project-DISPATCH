import type { ClaudeAccounts, CodexAccounts, Project, Task } from "../api";
import { type ThemeId, themeLabels } from "../settings";
import styles from "./StatusBar.module.css";

interface StatusBarProps {
  readonly loadFailed: boolean;
  readonly online: boolean;
  readonly project: Project;
  readonly agents: readonly string[];
  readonly tasks: readonly Task[];
  readonly waiting: number;
  readonly onOpenWaiting: () => void;
  readonly outdated: readonly string[];
  readonly onOpenAgentDetails: () => void;
  readonly theme: ThemeId;
  readonly onSwitchProject: () => void;
  readonly onCycleTheme: () => void;
  readonly onOpenSettings: () => void;
  readonly codexAccount: CodexAccounts | undefined;
  readonly onOpenCodexAccounts: () => void;
  readonly claudeAccount: ClaudeAccounts | null;
  readonly onOpenClaudeAccounts: () => void;
}

export function StatusBar(props: StatusBarProps) {
  const { online, project, agents, tasks, waiting, onOpenWaiting, outdated, onOpenAgentDetails, theme, onSwitchProject, onCycleTheme, onOpenSettings } =
    props;
  const { claudeAccount, onOpenClaudeAccounts } = props;
  const queued = tasks.filter((task) => task.status === "queued").length;
  const activeCodex = props.codexAccount?.accounts.find((account) => account.id === props.codexAccount?.active);
  const activeClaude = claudeAccount?.accounts.find((account) => account.id === claudeAccount.active);

  return (
    <footer className={styles.bar} data-online={online}>
      <span className={styles.item} data-strong="true">
        <span className={styles.signal} />
        {props.loadFailed ? "Refresh failed" : online ? "Coordinator online" : "Coordinator offline"}
      </span>
      <button type="button" className={styles.item} title={`${project.path} · click to switch projects`} onClick={onSwitchProject}>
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
      {waiting > 0 && (
        <button type="button" className={styles.item} data-waiting="true" onClick={onOpenWaiting}>
          ? {waiting === 1 ? "1 question waiting" : `${waiting} questions waiting`}
        </button>
      )}
      {outdated.length > 0 && (
        <button type="button" className={styles.item} data-update="true" onClick={onOpenAgentDetails}>
          ⬆ Update available: {outdated.join(", ")}
        </button>
      )}
      <span className={styles.grow} />
      {activeCodex && (
        <button type="button" className={styles.item} title={`${activeCodex.keyHint ? `API key ${activeCodex.keyHint}` : (activeCodex.email ?? activeCodex.name)} · click to switch Codex accounts`} onClick={props.onOpenCodexAccounts}>
          ⇄ Codex: {activeCodex.name}
        </button>
      )}
      {activeClaude && (
        <button type="button" className={styles.item} title={`${activeClaude.keyHint ? `API key ${activeClaude.keyHint}` : (activeClaude.email ?? "Not signed in")} · click to switch Claude accounts`} onClick={onOpenClaudeAccounts}>
          ⇄ Claude: {activeClaude.name}
        </button>
      )}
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
