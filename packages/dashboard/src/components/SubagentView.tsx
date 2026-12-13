import { useMemo, useState } from "react";
import { type AgentLimits, type ModelChoice, type Task, type TaskEvent, api } from "../api";
import type { Attachment } from "../attachments";
import { LoadError } from "./LoadError";
import { useStickToBottom, useTaskEvents } from "../hooks";
import { useSessionModels } from "../session-models";
import {
  type SubagentRun,
  continueSubagentPrompt,
  subagentEvents,
  subagentHandle,
  subagentResult,
  subagentStatus,
} from "../subagents";
import type { Transcriber } from "../transcriber";
import type { ModelSettings } from "./ModelPicker";
import { type AccessSwitch, PromptBar } from "./PromptBar";
import { StatusIcon } from "./StatusIcon";
import { Transcript } from "./Transcript";
import styles from "./EditorViews.module.css";

interface SubagentViewProps {
  readonly task: Task;
  readonly agentRef: string;
  readonly earlier: readonly SubagentRun[];
  readonly live: readonly TaskEvent[];
  readonly latestTurn: Task;
  readonly agents: readonly string[];
  readonly transcriber: Transcriber;
  readonly models: ModelSettings;
  readonly access: AccessSwitch;
  readonly limits: Readonly<Record<string, AgentLimits>>;
  readonly onOpenTask: (taskId: string) => void;
  readonly onSent: () => void;
}

const statusLabels: Readonly<Record<Task["status"], string>> = {
  queued: "queued",
  running: "working",
  succeeded: "finished",
  failed: "stopped",
};

const noEvents: readonly TaskEvent[] = [];

function banner(status: Task["status"], agent: string, canMessage: boolean, sent: boolean): string | null {
  if (sent) return `Sent through the main session. ${agent} passes it on, and the continued run shows as a new subagent there.`;
  if (status === "running") return null;
  if (canMessage) return "This subagent has finished. Message it below and it carries on with everything it already knows.";
  return `This subagent is closed. To follow up, reply in the main session and ${agent} can pick it up.`;
}

interface RunProps {
  readonly agent: string;
  readonly agentRef: string;
  readonly events: readonly TaskEvent[];
  readonly turnStatus: Task["status"];
  readonly tokens: number | null;
  readonly label: string | null;
}

function Run({ agent, agentRef, events, turnStatus, tokens, label }: RunProps) {
  const launch = events.find((event) => event.kind === "agent" && event.ref === agentRef);
  const own = useMemo(() => subagentEvents(events, agentRef), [events, agentRef]);
  const result = subagentResult(events, agentRef);
  const status = subagentStatus(events, agentRef, turnStatus);
  return (
    <section className={styles.turn}>
      {label && <div className={styles.turnDivider}>{label}</div>}
      <Transcript
        agent={agent}
        prompt={launch?.text ?? "Loading…"}
        events={own}
        running={status === "running"}
        startedAt={launch?.at ?? null}
        subagentTokens={tokens}
      />
      {result?.text && (
        <section className={styles.result} data-tone={result.kind === "error" ? "error" : undefined}>
          <h3>{result.kind === "error" ? "Error" : "Result"}</h3>
          <pre>{result.text}</pre>
        </section>
      )}
    </section>
  );
}

interface EarlierRunProps {
  readonly run: SubagentRun;
  readonly task: Task;
  readonly live: readonly TaskEvent[];
  readonly label: string;
}

function EarlierRun({ run, task, live, label }: EarlierRunProps) {
  const sameTurn = run.taskId === task.id;
  const { events, retry } = useTaskEvents(run.taskId, sameTurn ? live : noEvents);
  const tokens = sameTurn ? (task.usage?.subagents?.[run.ref] ?? null) : null;
  return (
    <>
      <LoadError label="earlier run history" retry={retry} />
      <Run agent={task.agent} agentRef={run.ref} events={events} turnStatus={sameTurn ? task.status : "succeeded"} tokens={tokens} label={label} />
    </>
  );
}

export function SubagentView(props: SubagentViewProps) {
  const { task, agentRef, earlier, live, latestTurn, agents, transcriber, models, access, limits, onOpenTask, onSent } = props;
  const replyModels = useSessionModels(models, task.agent, latestTurn);
  const { events, retry } = useTaskEvents(task.id, live);
  const launch = events.find((event) => event.kind === "agent" && event.ref === agentRef);
  const status = subagentStatus(events, agentRef, task.status);
  const handle = subagentHandle(events, agentRef);
  const scroll = useStickToBottom<HTMLDivElement>();
  const [sent, setSent] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const notice = retry && !handle ? null : banner(status, task.agent, handle !== null, sent);

  const send = async (_agent: string, message: string, choice: ModelChoice, images: readonly Attachment[]): Promise<void> => {
    if (!handle) return;
    await api.followUp(latestTurn.id, continueSubagentPrompt(handle, launch?.text ?? "subagent", message), choice, images);
    setSent(true);
    onSent();
  };

  const stop = (): void => {
    setActionError(null);
    api.stopSubagent(task.id, agentRef).catch((cause: unknown) => setActionError(cause instanceof Error ? cause.message : String(cause)));
  };

  return (
    <div className={styles.view} data-agent={task.agent}>
      <header className={styles.toolbar}>
        <StatusIcon status={status} />
        <span className={styles.agentLabel}>{launch?.title ?? "agent"}</span>
        <span className={styles.meta}>
          {task.agent} {launch?.title === "workflow" ? "workflow" : "subagent"} · {statusLabels[status]}
        </span>
        <span className={styles.grow} />
        {status === "running" && handle && (
          <button type="button" className={styles.danger} onClick={stop} title={`Stop only this subagent. ${task.agent} is told and carries on.`}>
            Stop subagent
          </button>
        )}
        <button type="button" className={styles.chip} data-agent={task.agent} onClick={() => onOpenTask(task.id)}>
          ↑ main session
        </button>
      </header>
      {actionError && <div className={styles.banner} data-tone="error">{actionError}</div>}
      {notice && <div className={styles.banner}>{notice}</div>}

      <div className={styles.scroll} ref={scroll.ref} onScroll={scroll.onScroll}>
        <div className={styles.column} ref={scroll.contentRef}>
          {earlier.map((run, index) => (
            <EarlierRun key={`${run.taskId}:${run.ref}`} run={run} task={task} live={live} label={`Run ${index + 1}`} />
          ))}
          <LoadError label="subagent turn history" retry={retry} />
          <Run
            agent={task.agent}
            agentRef={agentRef}
            events={events}
            turnStatus={task.status}
            tokens={task.usage?.subagents?.[agentRef] ?? null}
            label={earlier.length > 0 ? `Run ${earlier.length + 1}` : null}
          />
        </div>
      </div>

      {handle && (
        <PromptBar
          agents={agents}
          defaultAgent={task.agent}
          draftKey={`subagent:${task.id}:${agentRef}`}
          fixedAgent
          placeholder={`Message this subagent. ${task.agent} passes it on, and it continues with its own context.`}
          transcriber={transcriber}
          models={replyModels}
          access={access}
          limits={limits}
          onSubmit={send}
        />
      )}
    </div>
  );
}
