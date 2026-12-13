import { TimeAgo } from "./TimeLabels";
import { lookFor } from "../cli";
import type { useCapabilities } from "../hooks";
import styles from "./Sidebar.module.css";

interface ToolsViewProps {
  readonly capabilities: ReturnType<typeof useCapabilities>;
  readonly agents: readonly string[];
  readonly onOpenBriefing: () => void;
}

function isHealthy(status: string): boolean {
  return /connected|enabled/i.test(status);
}

export function ToolsView({ capabilities, agents, onOpenBriefing }: ToolsViewProps) {
  const { snapshot, error, rescan } = capabilities;

  return (
    <div className={styles.view}>
      <header className={styles.header}>
        <span className={styles.heading}>Tools</span>
        <div className={styles.tools}>
          <button type="button" disabled={snapshot?.scanning} title="Rescan MCP servers and skills" onClick={rescan}>
            ↻
          </button>
        </div>
      </header>
      <div className={styles.scroll}>
        <button type="button" className={styles.briefingLink} onClick={onOpenBriefing}>
          View the workflow briefing both agents receive →
        </button>
        <div className={styles.note}>
          {snapshot?.scanning ? "Scanning…" : snapshot?.scannedAt ? <>Scanned <TimeAgo at={snapshot.scannedAt} /></> : error ? "Scan unavailable" : "Loading tools…"}
        </div>
        {error && <div role="alert" className={styles.note}>Could not load tools. {error}</div>}
        {!agents.length && <div className={styles.note}>No agents configured.</div>}
        {snapshot?.scannedAt && agents.map((agent) => {
          const report = snapshot?.agents[agent];
          if (!report) return <div key={agent} className={styles.note}>No report for {agent}.</div>;
          return (
            <section key={agent} className={styles.group} data-agent={agent}>
              <div className={styles.groupHead}>
                <span className={styles.groupToggle}>
                  <span className={styles.agentName}>{agent}</span>
                </span>
              </div>
              {report.error && <div className={styles.note}>{report.error}</div>}
              {!report.error && !report.mcpServers.length && !report.skills.length && <div className={styles.note}>No tools found.</div>}
              <div className={styles.subheading}>MCP servers · {report.mcpServers.length}</div>
              {report.mcpServers.map((server) => (
                <div key={server.name} className={styles.capability} data-healthy={isHealthy(server.status)}>
                  <span className={styles.capabilityDot} />
                  <span className={styles.childText}>{server.name}</span>
                  <span className={styles.sessionTime}>{server.status}</span>
                </div>
              ))}
              <div className={styles.subheading}>Skills · {report.skills.length}</div>
              {report.skills.map((skill) => (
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
