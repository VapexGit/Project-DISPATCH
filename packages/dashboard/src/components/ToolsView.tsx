import { useEffect, useState } from "react";
import { type CapabilitySnapshot, api } from "../api";
import { ago } from "../format";
import styles from "./Sidebar.module.css";

interface ToolsViewProps {
  readonly agents: readonly string[];
  readonly now: number;
  readonly onOpenBriefing: () => void;
}

const pollWhileScanningMs = 2000;

function isHealthy(status: string): boolean {
  return /connected|enabled/i.test(status);
}

export function ToolsView({ agents, now, onOpenBriefing }: ToolsViewProps) {
  const [snapshot, setSnapshot] = useState<CapabilitySnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = (): void => {
      api.capabilities().then(
        (next) => {
          if (!active) return;
          setSnapshot(next);
          if (next.scanning || !next.scannedAt) timer = setTimeout(load, pollWhileScanningMs);
        },
        (cause: unknown) => active && setError(String(cause)),
      );
    };
    load();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, []);

  const rescan = (): void => {
    setSnapshot((current) => (current ? { ...current, scanning: true } : current));
    api.refreshCapabilities().then(setSnapshot, (cause: unknown) => setError(String(cause)));
  };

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
                <div key={skill} className={styles.capability} data-healthy="true">
                  <span className={styles.childKind}>/</span>
                  <span className={styles.childText}>{skill}</span>
                </div>
              ))}
            </section>
          );
        })}
      </div>
    </div>
  );
}
