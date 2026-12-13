import { TaskTiming } from "./TimeLabels";
import { useState } from "react";
import type { Task, TaskEvent } from "../api";
import { type Conversation, delegatedFrom } from "../conversations";
import { eventLabel, firstLine, isOutput, sessionName } from "../format";
import { activityLabel, useLive } from "../live";
import { runningSubagents } from "../subagents";
import { StatusIcon } from "./StatusIcon";
import styles from "./Sidebar.module.css";

const sessionsPerAgent = 40;
const statusOrder: Readonly<Record<Task["status"], number>> = { running: 0, queued: 1, succeeded: 2, failed: 2 };

interface AgentsViewProps {
  readonly agents: readonly string[];
  readonly conversations: readonly Conversation[];
  readonly eventsByTask: ReadonlyMap<string, readonly TaskEvent[]>;
  readonly activeId: string | null;
  readonly activeSubagentRef: string | null;
  readonly waitingTasks: ReadonlySet<string>;
  readonly onOpenTask: (taskId: string) => void;
  readonly onOpenSubagent: (taskId: string, ref: string) => void;
  readonly onNewTask: (agent: string) => void;
}

function currentAction(events: readonly TaskEvent[]): TaskEvent | undefined {
  return events.findLast((event) => event.kind !== "status" && !isOutput(event));
}

function CurrentAction({ taskId, action }: { readonly taskId: string; readonly action: TaskEvent | undefined }) {
  const live = useLive(taskId);
  if (live && live.phase !== "tool") return <span className={styles.action}>{activityLabel(live)}…</span>;
  return <span className={styles.action}>{action ? eventLabel(action) : "Working…"}</span>;
}

export function AgentsView(props: AgentsViewProps) {
  const { agents, conversations, eventsByTask, activeId, activeSubagentRef, waitingTasks, onOpenTask, onOpenSubagent, onNewTask } =
    props;
  const [limits, setLimits] = useState<Record<string, number>>({});
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());

  const waitingForAnswer = ({ turns }: Conversation) => turns.some((turn) => waitingTasks.has(turn.id));

  const toggle = (agent: string): void =>
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(agent)) next.delete(agent);
      else next.add(agent);
      return next;
    });

  return (
    <div className={styles.view}>
      <header className={styles.header}>
        <span className={styles.heading}>Agents</span>
      </header>
      <div className={styles.scroll}>
        {!agents.length && <div className={styles.note}>No agents configured.</div>}
        {agents.map((agent) => {
          const own = conversations
            .filter((conversation) => conversation.agent === agent)
            .sort(
              (a, b) =>
                Number(waitingForAnswer(b)) - Number(waitingForAnswer(a)) ||
                statusOrder[a.current.status] - statusOrder[b.current.status] ||
                b.latest.createdAt.localeCompare(a.latest.createdAt),
            );
          const limit = limits[agent] ?? sessionsPerAgent;
          const running = own.filter((conversation) => conversation.current.status === "running").length;
          const open = !collapsed.has(agent);

          return (
            <section key={agent} className={styles.group} data-agent={agent}>
              <div className={styles.groupHead}>
                <button type="button" className={styles.groupToggle} aria-expanded={open} onClick={() => toggle(agent)}>
                  <span className={styles.chevron}>{open ? "▾" : "▸"}</span>
                  <span className={styles.agentName}>{agent}</span>
                  <span className={styles.agentState} data-working={running > 0}>
                    {running ? running + " running" : "Idle"}
                  </span>
                </button>
                <button type="button" className={styles.newTask} title={`New task for ${agent}`} onClick={() => onNewTask(agent)}>
                  +
                </button>
              </div>

              {open && own.length === 0 && <div className={styles.note}>No sessions yet</div>}

              {open &&
                own.slice(0, limit).map((conversation) => {
                  const { current, root, turns } = conversation;
                  const subagents = turns.flatMap((turn) =>
                    runningSubagents(eventsByTask.get(turn.id) ?? [], turn.status).map((subagent) => ({ ...subagent, taskId: turn.id })),
                  );
                  const action = current.status === "running" ? currentAction(eventsByTask.get(current.id) ?? []) : undefined;
                  const delegated = delegatedFrom(conversations, turns);
                  const waiting = waitingForAnswer(conversation);
                  return (
                    <div key={conversation.id} className={styles.session}>
                      <button
                        type="button"
                        className={styles.sessionRow}
                        data-active={conversation.id === activeId}
                        onClick={() => onOpenTask(root.id)}
                        title={root.prompt}
                      >
                        {waiting ? <span className={styles.question}>?</span> : <StatusIcon status={current.status} />}
                        <span className={styles.sessionTitle}>{sessionName(root, 80)}</span>
                        {turns.length > 1 && <span className={styles.turns}>{turns.length}</span>}
                        <span className={styles.sessionTime}><TaskTiming task={current} short /></span>
                        {waiting ? (
                          <span className={styles.action} data-waiting="true">Waiting for your answer</span>
                        ) : (
                          current.status === "running" && <CurrentAction taskId={current.id} action={action} />
                        )}
                      </button>
                      {subagents.map(({ event, status, taskId }) => (
                        <button
                          key={event.id}
                          type="button"
                          className={styles.child}
                          data-active={event.ref === activeSubagentRef}
                          onClick={() => event.ref && onOpenSubagent(taskId, event.ref)}
                          title={event.text}
                        >
                          <StatusIcon status={status} />
                          <span className={styles.childKind}>{event.title}</span>
                          <span className={styles.childText}>{firstLine(event.text, 60)}</span>
                        </button>
                      ))}
                      {delegated.map((child) => (
                        <button key={child.id} type="button" className={styles.child} data-agent={child.agent} onClick={() => onOpenTask(child.root.id)}>
                          <StatusIcon status={child.current.status} />
                          <span className={styles.childKind}>→ {child.agent}</span>
                          <span className={styles.childText}>{sessionName(child.root, 60)}</span>
                        </button>
                      ))}
                    </div>
                  );
                })}
              {open && limit < own.length && (
                <button type="button" className={styles.briefingLink} onClick={() => setLimits({ ...limits, [agent]: limit + sessionsPerAgent })}>
                  Show more ({own.length - limit} remaining)
                </button>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
