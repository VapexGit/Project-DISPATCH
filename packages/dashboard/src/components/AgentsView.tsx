import { useState } from "react";
import type { Task, TaskEvent } from "../api";
import { eventLabel, firstLine, shortTiming } from "../format";
import { StatusIcon } from "./StatusIcon";
import styles from "./Sidebar.module.css";

const tasksPerAgent = 40;
const statusOrder: Readonly<Record<Task["status"], number>> = { running: 0, queued: 1, succeeded: 2, failed: 2 };

interface AgentsViewProps {
  readonly agents: readonly string[];
  readonly tasks: readonly Task[];
  readonly eventsByTask: ReadonlyMap<string, readonly TaskEvent[]>;
  readonly activeTaskId: string | null;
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
  return events.findLast((event) => event.kind !== "status" && event.kind !== "output");
}

export function AgentsView({ agents, tasks, eventsByTask, activeTaskId, now, onOpenTask, onNewTask }: AgentsViewProps) {
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());

  const toggle = (agent: string): void =>
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(agent)) next.delete(agent);
      else next.add(agent);
      return next;
    });

  const childrenOf = (taskId: string) => tasks.filter((task) => task.parentId === taskId);

  return (
    <div className={styles.view}>
      <header className={styles.header}>
        <span className={styles.heading}>Agents</span>
      </header>
      <div className={styles.scroll}>
        {agents.map((agent) => {
          const own = tasks
            .filter((task) => task.agent === agent)
            .sort((a, b) => statusOrder[a.status] - statusOrder[b.status] || b.createdAt.localeCompare(a.createdAt))
            .slice(0, tasksPerAgent);
          const running = own.some((task) => task.status === "running");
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
                own.map((task) => {
                  const events = eventsByTask.get(task.id) ?? [];
                  const action = task.status === "running" ? currentAction(events) : undefined;
                  const subagents = subagentsOf(events);
                  const delegated = childrenOf(task.id);
                  return (
                    <div key={task.id} className={styles.session}>
                      <button
                        type="button"
                        className={styles.sessionRow}
                        data-active={task.id === activeTaskId}
                        onClick={() => onOpenTask(task.id)}
                        title={task.prompt}
                      >
                        <StatusIcon status={task.status} />
                        <span className={styles.sessionTitle}>{firstLine(task.prompt, 80)}</span>
                        <span className={styles.sessionTime}>{shortTiming(task, now)}</span>
                      </button>
                      {action && <div className={styles.action}>⏺ {eventLabel(action)}</div>}
                      {subagents.map(({ event, done }) => (
                        <div key={event.id} className={styles.child}>
                          <StatusIcon status={done ? "succeeded" : task.status === "running" ? "running" : "failed"} />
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
