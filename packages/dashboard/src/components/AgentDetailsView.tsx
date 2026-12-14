import { TimeAgo } from "./TimeLabels";
import { useEffect, useState } from "react";
import { type AgentLimits, type AgentModels, type CapabilityReport, type Task, api } from "../api";
import { tokenCount } from "../format";
import { type AgentUpdate, type useCapabilities, useNow } from "../hooks";
import { availableUpdate } from "../versions";
import styles from "./AgentDetailsView.module.css";
import { productName } from "./InstallBanner";
import { LimitResets } from "./LimitResets";
import views from "./EditorViews.module.css";

type LimitWindow = NonNullable<AgentLimits["session"]>;

interface AgentDetailsViewProps {
  readonly agents: readonly string[];
  readonly tasks: readonly Task[];
  readonly limits: Readonly<Record<string, AgentLimits>>;
  readonly models: Readonly<Record<string, AgentModels>>;
  readonly capabilities: ReturnType<typeof useCapabilities>;
}

function resetTime(iso: string): string {
  return new Date(iso).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" });
}

function LimitMeter({ label, window }: { readonly label: string; readonly window: LimitWindow | null }) {
  const now = useNow();
  if (!window) return null;
  const percent = Math.min(100, Math.round(window.usedPercent));
  const reset = Date.parse(window.resetsAt) <= now;
  return (
    <div className={styles.meter} data-high={!reset && percent >= 90}>
      <div className={styles.meterHead}>
        <span>{label}</span>
        <span>{reset ? "reset · updates on the next turn" : `${percent}% used · resets ${resetTime(window.resetsAt)}`}</span>
      </div>
      <div className={styles.track}>
        <div className={styles.fill} style={{ width: `${reset ? 0 : percent}%` }} />
      </div>
    </div>
  );
}

function UsageReport({ agent }: { readonly agent: string }) {
  const [report, setReport] = useState("Loading usage…");
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let open = true;
    setReport("Loading usage…");
    api.usage(agent).then(
      (usage) => open && setReport(usage.report),
      (cause: unknown) => open && setReport(cause instanceof Error ? cause.message : String(cause)),
    );
    return () => {
      open = false;
    };
  }, [agent, revision]);

  return (
    <section className={styles.section}>
      <h3>
        Usage report
        <button type="button" className={styles.link} onClick={() => setRevision((current) => current + 1)}>
          Reload
        </button>
      </h3>
      <pre className={styles.report}>{report}</pre>
    </section>
  );
}

interface VersionPanelProps {
  readonly agent: string;
  readonly report: CapabilityReport | undefined;
  readonly update: AgentUpdate | undefined;
  readonly working: boolean;
  readonly onUpdate: () => void;
}

function VersionPanel({ agent, report, update, working, onUpdate }: VersionPanelProps) {
  const latest = availableUpdate(report);
  const updating = update?.state === "updating";
  const missing = report?.installed === false;
  return (
    <div className={styles.version} data-outdated={latest !== null || missing}>
      <div className={styles.versionLine}>
        <span>
          Installed <strong>{missing ? "no" : report?.version ? `v${report.version}` : "unknown"}</strong>
        </span>
        <span>
          Latest <strong>{report?.latestVersion ? `v${report.latestVersion}` : "unknown"}</strong>
        </span>
        <span className={views.grow} />
        {latest === null && report?.latestVersion && !updating && <span className={styles.upToDate}>✓ Up to date</span>}
      </div>
      {(latest !== null || updating || missing) && (
        <button type="button" className={styles.updateButton} disabled={updating || working} onClick={onUpdate}>
          {updating
            ? `${missing ? "Installing" : "Updating"}… this can take a minute`
            : missing
              ? `Install ${productName(agent)}`
              : `⬆ Update ${agent} to v${latest}`}
        </button>
      )}
      {working && latest !== null && !updating && <div className={styles.note}>{agent} is running a task. Update it once the task finishes.</div>}
      {update && update.state !== "updating" && (
        <div className={styles.note} data-tone={update.state === "failed" ? "error" : "ok"}>
          {update.message}
        </div>
      )}
    </div>
  );
}

export function AgentDetailsView({ agents, tasks, limits, models, capabilities }: AgentDetailsViewProps) {
  const { snapshot, error, rescan, update, updates } = capabilities;

  return (
    <div className={views.view}>
      <header className={views.toolbar}>
        <span className={views.meta}>
          {snapshot?.scanning ? "Checking versions…" : snapshot?.scannedAt ? <>Versions checked <TimeAgo at={snapshot.scannedAt} /></> : error ? "Versions unavailable" : "Loading versions…"}
        </span>
        <span className={views.grow} />
        <button type="button" className={views.action} disabled={snapshot?.scanning} onClick={rescan}>
          Check for updates
        </button>
      </header>
      {error && (
        <div className={views.banner} data-tone="error">
          Could not load agent details. {error}
        </div>
      )}
      <div className={views.scroll}>
        <div className={views.overview}>
          {!agents.length && <p className={views.muted}>No agents configured.</p>}
          {agents.map((agent, index) => {
            const report = snapshot?.scannedAt ? snapshot.agents[agent] : undefined;
            const own = tasks.filter((task) => task.agent === agent);
            const working = own.some((task) => task.status === "running");
            const tokens = own.reduce((sum, task) => sum + (task.usage ? task.usage.input + task.usage.output : 0), 0);
            const agentLimits = limits[agent];
            const agentModels = models[agent];
            const connected = report?.mcpServers.filter((server) => /connected|enabled/i.test(server.status)).length ?? 0;

            return (
              <section key={agent} className={views.agentCard} data-agent={agent} style={{ animationDelay: `${index * 90}ms` }}>
                <header className={views.cardHead}>
                  <h2>{agent}</h2>
                  <span className={views.cardState} data-working={working}>
                    {working ? "working" : "idle"}
                  </span>
                </header>

                {report && <VersionPanel agent={agent} report={report} update={updates[agent]} working={working} onUpdate={() => update(agent)} />}
                {snapshot?.scannedAt && !report && <p className={views.muted}>No scan report for {agent}.</p>}
                {report?.error && <div className={styles.note} data-tone="error">{report.error}</div>}

                <section className={styles.section}>
                  <h3>Plan limits</h3>
                  {agentLimits?.session || agentLimits?.weekly ? (
                    <>
                      <LimitMeter label="Session" window={agentLimits.session} />
                      <LimitMeter label="Weekly" window={agentLimits.weekly} />
                    </>
                  ) : (
                    <p className={views.muted}>Not reported yet. Limits arrive with {agent}'s next turn.</p>
                  )}
                </section>

                <LimitResets agent={agent} />

                <UsageReport agent={agent} />

                <section className={styles.section}>
                  <h3>This project</h3>
                  <dl className={views.stats}>
                    <div>
                      <dt>Sessions</dt>
                      <dd>{own.filter((task) => task.continuesId === null).length}</dd>
                    </div>
                    <div>
                      <dt>Turns</dt>
                      <dd>{own.length}</dd>
                    </div>
                    <div>
                      <dt>Tokens</dt>
                      <dd>{tokenCount(tokens)}</dd>
                    </div>
                  </dl>
                </section>

                <section className={styles.section}>
                  <h3>Model</h3>
                  <p className={styles.line}>
                    Default:{" "}
                    <strong>
                      {agentModels?.defaultModel
                        ? `${agentModels.defaultModel.label}${agentModels.defaultModel.effort ? ` · ${agentModels.defaultModel.effort}` : ""}`
                        : "not seen yet"}
                    </strong>
                  </p>
                  <p className={views.muted}>{agentModels?.options.map((option) => option.label).join(" · ") || "No models listed"}</p>
                </section>

                {report && (
                  <section className={styles.section}>
                    <h3>
                      MCP servers · {connected}/{report.mcpServers.length} connected · {report.skills.length} skills
                    </h3>
                    <div className={styles.chips}>
                      {report.mcpServers.map((server) => (
                        <span key={server.name} className={styles.server} data-healthy={/connected|enabled/i.test(server.status)} title={server.status}>
                          {server.name}
                        </span>
                      ))}
                    </div>
                  </section>
                )}
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
}
