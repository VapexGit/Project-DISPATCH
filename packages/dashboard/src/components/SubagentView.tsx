import { useMemo } from "react";
import type { Task, TaskEvent } from "../api";
import { useStickToBottom, useTaskEvents } from "../hooks";
import { subagentEvents, subagentResult, subagentStatus } from "../subagents";
import { StatusIcon } from "./StatusIcon";
import { Transcript } from "./Transcript";
import styles from "./EditorViews.module.css";

interface SubagentViewProps {
  readonly task: Task;
  readonly agentRef: string;
  readonly live: readonly TaskEvent[];
  readonly onOpenTask: (taskId: string) => void;
}

const statusLabels: Readonly<Record<Task["status"], string>> = {
  queued: "queued",
  running: "working",
  succeeded: "finished",
  failed: "stopped",
};

export function SubagentView({ task, agentRef, live, onOpenTask }: SubagentViewProps) {
  const events = useTaskEvents(task.id, live);
  const launch = events.find((event) => event.kind === "agent" && event.ref === agentRef);
  const own = useMemo(() => subagentEvents(events, agentRef), [events, agentRef]);
  const result = subagentResult(events, agentRef);
  const status = subagentStatus(events, agentRef, task.status);
  const scroll = useStickToBottom<HTMLDivElement>();

  return (
    <div className={styles.view} data-agent={task.agent}>
      <header className={styles.toolbar}>
        <StatusIcon status={status} />
        <span className={styles.agentLabel}>{launch?.title ?? "agent"}</span>
        <span className={styles.meta}>
          {task.agent} subagent · {statusLabels[status]}
        </span>
        <span className={styles.grow} />
        <button type="button" className={styles.chip} data-agent={task.agent} onClick={() => onOpenTask(task.id)}>
          ↑ main session
        </button>
      </header>
      {status !== "running" && (
        <div className={styles.banner}>This subagent is closed. To follow up, reply in the main session and {task.agent} can pick it up.</div>
      )}

      <div className={styles.scroll} ref={scroll.ref} onScroll={scroll.onScroll}>
        <div className={styles.column}>
          <Transcript
            agent={task.agent}
            prompt={launch?.text ?? "Loading…"}
            events={own}
            running={status === "running"}
            startedAt={launch?.at ?? null}
            subagentTokens={task.usage?.subagents?.[agentRef] ?? null}
          />
          {result?.text && (
            <section className={styles.result} data-tone={result.kind === "error" ? "error" : undefined}>
              <h3>{result.kind === "error" ? "Error" : "Result"}</h3>
              <pre>{result.text}</pre>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
