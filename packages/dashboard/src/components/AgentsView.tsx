import { useState } from "react";
import type { Task, TaskEvent } from "../api";
import type { Conversation } from "../conversations";
import { eventLabel, firstLine, isOutput, sessionName, shortTiming } from "../format";
import { activityLabel, useLive } from "../live";
import { runningSubagents } from "../subagents";
import { StatusIcon } from "./StatusIcon";
import styles from "./Sidebar.module.css";

const sessionsPerAgent = 40;
const statusOrder: Readonly<Record<Task["status"], number>> = { running: 0, queued: 1, succeeded: 2, failed: 2 };

interface AgentsViewProps {
  readonly agents: readonly string[];
  readonly conversations: readonly Conversation[];
  readonly tasks: readonly Task[];
  readonly eventsByTask: ReadonlyMap<string, readonly TaskEvent[]>;
  readonly activeId: string | null;
  readonly activeSubagentRef: string | null;
  readonly waitingTasks: ReadonlySet<string>;
  readonly now: number;
  readonly onOpenTask: (taskId: string) => void;
  readonly onOpenSubagent: (taskId: string, ref: string) => void;
  readonly onNewTask: (agent: string) => void;
}

function currentAction(events: readonly TaskEvent[]): TaskEvent | undefined {
  return events.findLast((event) => event.kind !== "status" && !isOutput(event));
}

function CurrentAction({ taskId, action }: { readonly taskId: string; readonly action: TaskEvent | undefined }) {
  const live = useLive(taskId);
  if (live && live.phase !== "tool") return <div className={styles.action}>✻ {activityLabel(live)}…</div>;
  return action ? <div className={styles.action}>⏺ {eventLabel(action)}</div> : null;
}

export function AgentsView(props: AgentsViewProps) {
  const { agents, conversations, tasks, eventsByTask, activeId, activeSubagentRef, waitingTasks, now, onOpenTask, onOpenSubagent, onNewTask } =
    props;
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());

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
        {agents.map((agent) => {
          const own = conversations
            .filter((conversation) => conversation.agent === agent)
            .sort(
              (a, b) =>
                statusOrder[a.current.status] - statusOrder[b.current.status] || b.latest.createdAt.localeCompare(a.latest.createdAt),
            )
            .slice(0, sessionsPerAgent);
          const running = own.some((conversation) => conversation.current.status === "running");
          const open = !collapsed.has(agent);

          return (
            <section key={agent} className={styles.group} data-agent={agent}>
              <div className={styles.groupHead}>
                <button type="button" className={styles.groupToggle} onClick={() => toggle(agent)}>
                  <span className={styles.chevron}>{open ? "▾" : "▸"}</span>
                  <span className={styles.agentName}>{agent}</span>
                  <span className={styles.agentState} data-working={running}>
                    {running ? "working" : "idle"}
                  </span>
                </button>
                <button type="button" className={styles.newTask} title={`New task for ${agent}`} onClick={() => onNewTask(agent)}>
                  +
                </button>
              </div>

              {open && own.length === 0 && <div className={styles.note}>No sessions yet</div>}

              {open &&
                own.map((conversation) => {
                  const { current, root, turns } = conversation;
                  const subagents = turns.flatMap((turn) =>
                    runningSubagents(eventsByTask.get(turn.id) ?? [], turn.status).map((subagent) => ({ ...subagent, taskId: turn.id })),
                  );
                  const action = current.status === "running" ? currentAction(eventsByTask.get(current.id) ?? []) : undefined;
                  const turnIds = new Set(turns.map((turn) => turn.id));
                  const delegated = tasks.filter((task) => task.parentId !== null && turnIds.has(task.parentId));
                  const waiting = turns.some((turn) => waitingTasks.has(turn.id));
                  return (
                    <div key={conversation.id} className={styles.session}>
                      <button
                        type="button"
                        className={styles.sessionRow}
                        data-active={conversation.id === activeId}
                        onClick={() => onOpenTask(root.id)}
                        title={root.prompt}
                      >
                        <StatusIcon status={current.status} />
                        <span className={styles.sessionTitle}>{sessionName(root, 80)}</span>
                        {turns.length > 1 && <span className={styles.turns}>{turns.length}</span>}
                        <span className={styles.sessionTime}>{shortTiming(current, now)}</span>
                      </button>
                      {waiting ? (
                        <div className={styles.action} data-waiting="true">
                          ? Waiting for your answer
                        </div>
                      ) : (
                        current.status === "running" && <CurrentAction taskId={current.id} action={action} />
                      )}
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
                        <button key={child.id} type="button" className={styles.child} data-agent={child.agent} onClick={() => onOpenTask(child.id)}>
                          <StatusIcon status={child.status} />
                          <span className={styles.childKind}>→ {child.agent}</span>
                          <span className={styles.childText}>{sessionName(child, 60)}</span>
                        </button>
                      ))}
                    </div>
                  );
                })}
            </section>
          );
        })}
      </div>
    </div>
  );
}
