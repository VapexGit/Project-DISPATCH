import { useState } from "react";
import { type Task, type TaskEvent, api } from "../api";
import { displayName, shortId, timing } from "../format";
import { useStickToBottom, useTaskEvents } from "../hooks";
import { PromptBar } from "./PromptBar";
import { StatusIcon } from "./StatusIcon";
import { Transcript } from "./Transcript";
import styles from "./EditorViews.module.css";

interface SessionViewProps {
  readonly task: Task;
  readonly parent: Task | undefined;
  readonly delegated: readonly Task[];
  readonly liveEvents: readonly TaskEvent[];
  readonly agents: readonly string[];
  readonly now: number;
  readonly onOpenTask: (taskId: string) => void;
  readonly onSent: (task: Task) => void;
}

export function SessionView({ task, parent, delegated, liveEvents, agents, now, onOpenTask, onSent }: SessionViewProps) {
  const events = useTaskEvents(task.id, liveEvents);
  const scroll = useStickToBottom<HTMLDivElement>(`${events.length}:${task.status}`);
  const [actionError, setActionError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const active = task.status === "queued" || task.status === "running";

  const cancel = (): void => {
    setActionError(null);
    api.cancelTask(task.id).catch((cause: unknown) => setActionError(cause instanceof Error ? cause.message : String(cause)));
  };

  const copyResult = (): void => {
    if (!task.result) return;
    void navigator.clipboard.writeText(task.result).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  };

  return (
    <div className={styles.view} data-agent={task.agent}>
      <header className={styles.toolbar}>
        <StatusIcon status={task.status} />
        <span className={styles.agentLabel}>{task.agent}</span>
        <span className={styles.meta}>
          {displayName(task.requestedBy)} → {task.agent} · {shortId(task.id)} · {timing(task, now)}
        </span>
        {parent && (
          <button type="button" className={styles.chip} data-agent={parent.agent} onClick={() => onOpenTask(parent.id)}>
            ↑ from {parent.agent}
          </button>
        )}
        {delegated.map((child) => (
          <button key={child.id} type="button" className={styles.chip} data-agent={child.agent} onClick={() => onOpenTask(child.id)}>
            → {child.agent} <StatusIcon status={child.status} />
          </button>
        ))}
        <span className={styles.grow} />
        {task.result && (
          <button type="button" className={styles.action} onClick={copyResult}>
            {copied ? "Copied" : "Copy result"}
          </button>
        )}
        {active && (
          <button type="button" className={styles.danger} onClick={cancel}>
            {task.status === "running" ? "Stop" : "Remove"}
          </button>
        )}
      </header>
      {actionError && <div className={styles.banner} data-tone="error">{actionError}</div>}

      <div className={styles.scroll} ref={scroll.ref} onScroll={scroll.onScroll}>
        <div className={styles.column}>
          <Transcript task={task} events={events} />
          {task.result !== null && (
            <section className={styles.result}>
              <h3>Result</h3>
              <pre>{task.result}</pre>
            </section>
          )}
          {task.error !== null && (
            <section className={styles.result} data-tone="error">
              <h3>Error</h3>
              <pre>{task.error}</pre>
            </section>
          )}
        </div>
      </div>

      <PromptBar agents={agents} defaultAgent={task.agent} onSent={onSent} />
    </div>
  );
}
