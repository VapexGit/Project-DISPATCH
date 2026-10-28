import { useState } from "react";
import { type Task, type TaskEvent, api } from "../api";
import type { Conversation } from "../conversations";
import { displayName, shortId, timing } from "../format";
import { useStickToBottom, useTaskEvents } from "../hooks";
import type { Transcriber } from "../transcriber";
import { PromptBar } from "./PromptBar";
import { StatusIcon } from "./StatusIcon";
import { Transcript } from "./Transcript";
import styles from "./EditorViews.module.css";

interface SessionViewProps {
  readonly conversation: Conversation;
  readonly parent: Task | undefined;
  readonly delegated: readonly Task[];
  readonly eventsByTask: ReadonlyMap<string, readonly TaskEvent[]>;
  readonly agents: readonly string[];
  readonly now: number;
  readonly transcriber: Transcriber;
  readonly onOpenTask: (taskId: string) => void;
  readonly onReplied: () => void;
}

function Turn({ task, live, index }: { readonly task: Task; readonly live: readonly TaskEvent[]; readonly index: number }) {
  const events = useTaskEvents(task.id, live);
  return (
    <section className={styles.turn}>
      {index > 0 && <div className={styles.turnDivider}>Turn {index + 1}</div>}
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
    </section>
  );
}

export function SessionView(props: SessionViewProps) {
  const { conversation, parent, delegated, eventsByTask, agents, now, transcriber, onOpenTask, onReplied } = props;
  const { latest, root, turns } = conversation;
  const liveCount = turns.reduce((count, turn) => count + (eventsByTask.get(turn.id)?.length ?? 0), 0);
  const scroll = useStickToBottom<HTMLDivElement>(`${liveCount}:${latest.status}:${turns.length}`);
  const [actionError, setActionError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const active = latest.status === "queued" || latest.status === "running";

  const cancel = (): void => {
    setActionError(null);
    api.cancelTask(latest.id).catch((cause: unknown) => setActionError(cause instanceof Error ? cause.message : String(cause)));
  };

  const copyResult = (): void => {
    if (!latest.result) return;
    void navigator.clipboard.writeText(latest.result).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  };

  const reply = async (_agent: string, prompt: string): Promise<void> => {
    await api.followUp(latest.id, prompt);
    onReplied();
  };

  return (
    <div className={styles.view} data-agent={root.agent}>
      <header className={styles.toolbar}>
        <StatusIcon status={latest.status} />
        <span className={styles.agentLabel}>{root.agent}</span>
        <span className={styles.meta}>
          {displayName(root.requestedBy)} → {root.agent} · {shortId(root.id)} · {turns.length} {turns.length === 1 ? "turn" : "turns"} ·{" "}
          {timing(latest, now)}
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
        {latest.result && (
          <button type="button" className={styles.action} onClick={copyResult}>
            {copied ? "Copied" : "Copy result"}
          </button>
        )}
        {active && (
          <button type="button" className={styles.danger} onClick={cancel}>
            {latest.status === "running" ? "Stop" : "Remove"}
          </button>
        )}
      </header>
      {actionError && <div className={styles.banner} data-tone="error">{actionError}</div>}

      <div className={styles.scroll} ref={scroll.ref} onScroll={scroll.onScroll}>
        <div className={styles.column}>
          {turns.map((turn, index) => (
            <Turn key={turn.id} task={turn} live={eventsByTask.get(turn.id) ?? []} index={index} />
          ))}
        </div>
      </div>

      <PromptBar
        agents={agents}
        defaultAgent={root.agent}
        fixedAgent
        placeholder={active ? `Queue a reply for ${root.agent}. It runs when the current turn finishes.` : `Reply to ${root.agent}…`}
        transcriber={transcriber}
        onSubmit={reply}
      />
    </div>
  );
}
