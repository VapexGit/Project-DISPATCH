import { lookFor } from "../cli";
import { ago } from "../format";
import { useCapabilities } from "../hooks";
import styles from "./Sidebar.module.css";

interface ToolsViewProps {
  readonly agents: readonly string[];
  readonly now: number;
  readonly onOpenBriefing: () => void;
}

function isHealthy(status: string): boolean {
  return /connected|enabled/i.test(status);
}

export function ToolsView({ agents, now, onOpenBriefing }: ToolsViewProps) {
  const { snapshot, error, rescan } = useCapabilities();

  return (
    <div className={styles.view}>
      <header className={styles.header}>
        <span className={styles.heading}>Tools</span>
        <div className={styles.tools}>
          <button type="button" title="Rescan MCP servers and skills" onClick={rescan}>
            ↻
          </button>
        </div>
      </header>
      <div className={styles.scroll}>
        <button type="button" className={styles.briefingLink} onClick={onOpenBriefing}>
          View the workflow briefing both agents receive →
        </button>
        <div className={styles.note}>
          {snapshot?.scanning ? "Scanning…" : snapshot?.scannedAt ? `Scanned ${ago(snapshot.scannedAt, now)}` : "Not scanned yet"}
        </div>
        {error && <div className={styles.note}>{error}</div>}
        {agents.map((agent) => {
          const report = snapshot?.agents[agent];
          return (
            <section key={agent} className={styles.group} data-agent={agent}>
              <div className={styles.groupHead}>
                <span className={styles.groupToggle}>
                  <span className={styles.agentName}>{agent}</span>
                </span>
              </div>
              {report?.error && <div className={styles.note}>{report.error}</div>}
              <div className={styles.subheading}>MCP servers · {report?.mcpServers.length ?? 0}</div>
              {report?.mcpServers.map((server) => (
                <div key={server.name} className={styles.capability} data-healthy={isHealthy(server.status)}>
                  <span className={styles.capabilityDot} />
                  <span className={styles.childText}>{server.name}</span>
                  <span className={styles.sessionTime}>{server.status}</span>
                </div>
              ))}
              <div className={styles.subheading}>Skills · {report?.skills.length ?? 0}</div>
              {report?.skills.map((skill) => (
                <div key={skill.name} className={styles.capability} data-healthy="true" title={skill.description || undefined}>
                  <span className={styles.childKind}>{lookFor(agent).skillSigil}</span>
                  <span className={styles.childText}>{skill.name}</span>
                </div>
              ))}
            </section>
          );
        })}
      </div>
    </div>
  );
}
