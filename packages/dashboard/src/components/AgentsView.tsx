import { useState } from "react";
import type { Task, TaskEvent } from "../api";
import type { Conversation } from "../conversations";
import { eventLabel, firstLine, isOutput, shortTiming } from "../format";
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
  readonly now: number;
  readonly onOpenTask: (taskId: string) => void;
  readonly onNewTask: (agent: string) => void;
}

interface Subagent {
  readonly event: TaskEvent;
  readonly done: boolean;
}

function subagentsOf(events: readonly TaskEvent[]): Subagent[] {
  const finished = new Set(events.filter((event) => event.kind === "output" || event.kind === "error").map((event) => event.ref));
  return events.filter((event) => event.kind === "agent").map((event) => ({ event, done: finished.has(event.ref) }));
}

function currentAction(events: readonly TaskEvent[]): TaskEvent | undefined {
  return events.findLast((event) => event.kind !== "status" && !isOutput(event));
}

export function AgentsView({ agents, conversations, tasks, eventsByTask, activeId, now, onOpenTask, onNewTask }: AgentsViewProps) {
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
                statusOrder[a.latest.status] - statusOrder[b.latest.status] || b.latest.createdAt.localeCompare(a.latest.createdAt),
            )
            .slice(0, sessionsPerAgent);
          const running = own.some((conversation) => conversation.latest.status === "running");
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
                  const { latest, root, turns } = conversation;
                  const events = turns.flatMap((turn) => eventsByTask.get(turn.id) ?? []);
                  const action = latest.status === "running" ? currentAction(eventsByTask.get(latest.id) ?? []) : undefined;
                  const turnIds = new Set(turns.map((turn) => turn.id));
                  const delegated = tasks.filter((task) => task.parentId !== null && turnIds.has(task.parentId));
                  return (
                    <div key={conversation.id} className={styles.session}>
                      <button
                        type="button"
                        className={styles.sessionRow}
                        data-active={conversation.id === activeId}
                        onClick={() => onOpenTask(root.id)}
                        title={root.prompt}
                      >
                        <StatusIcon status={latest.status} />
                        <span className={styles.sessionTitle}>{firstLine(root.prompt, 80)}</span>
                        {turns.length > 1 && <span className={styles.turns}>{turns.length}</span>}
                        <span className={styles.sessionTime}>{shortTiming(latest, now)}</span>
                      </button>
                      {action && <div className={styles.action}>⏺ {eventLabel(action)}</div>}
                      {subagentsOf(events).map(({ event, done }) => (
                        <div key={event.id} className={styles.child}>
                          <StatusIcon status={done ? "succeeded" : latest.status === "running" ? "running" : "failed"} />
                          <span className={styles.childKind}>{event.title}</span>
                          <span className={styles.childText}>{firstLine(event.text, 60)}</span>
                        </div>
                      ))}
                      {delegated.map((child) => (
                        <button key={child.id} type="button" className={styles.child} data-agent={child.agent} onClick={() => onOpenTask(child.id)}>
                          <StatusIcon status={child.status} />
                          <span className={styles.childKind}>→ {child.agent}</span>
                          <span className={styles.childText}>{firstLine(child.prompt, 60)}</span>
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
