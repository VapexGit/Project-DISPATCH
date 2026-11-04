import { useMemo, useState } from "react";
import { type AgentLimits, type ModelChoice, type Task, type TaskEvent, api } from "../api";
import type { Attachment } from "../attachments";
import { useStickToBottom, useTaskEvents } from "../hooks";
import { continueSubagentPrompt, subagentEvents, subagentHandle, subagentResult, subagentStatus } from "../subagents";
import type { Transcriber } from "../transcriber";
import type { ModelSettings } from "./ModelPicker";
import { PromptBar } from "./PromptBar";
import { StatusIcon } from "./StatusIcon";
import { Transcript } from "./Transcript";
import styles from "./EditorViews.module.css";

interface SubagentViewProps {
  readonly task: Task;
  readonly agentRef: string;
  readonly live: readonly TaskEvent[];
  readonly latestTurnId: string;
  readonly agents: readonly string[];
  readonly transcriber: Transcriber;
  readonly models: ModelSettings;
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

function banner(status: Task["status"], agent: string, canMessage: boolean, sent: boolean): string | null {
  if (sent) return `Sent through the main session. ${agent} passes it on, and the continued run shows as a new subagent there.`;
  if (status === "running") return null;
  if (canMessage) return "This subagent has finished. Message it below and it carries on with everything it already knows.";
  return `This subagent is closed. To follow up, reply in the main session and ${agent} can pick it up.`;
}

export function SubagentView(props: SubagentViewProps) {
  const { task, agentRef, live, latestTurnId, agents, transcriber, models, limits, onOpenTask, onSent } = props;
  const events = useTaskEvents(task.id, live);
  const launch = events.find((event) => event.kind === "agent" && event.ref === agentRef);
  const own = useMemo(() => subagentEvents(events, agentRef), [events, agentRef]);
  const result = subagentResult(events, agentRef);
  const status = subagentStatus(events, agentRef, task.status);
  const handle = subagentHandle(events, agentRef);
  const scroll = useStickToBottom<HTMLDivElement>();
  const [sent, setSent] = useState(false);
  const notice = banner(status, task.agent, handle !== null, sent);

  const send = async (_agent: string, message: string, choice: ModelChoice, images: readonly Attachment[]): Promise<void> => {
    if (!handle) return;
    await api.followUp(latestTurnId, continueSubagentPrompt(handle, launch?.text ?? "subagent", message), choice, images);
    setSent(true);
    onSent();
  };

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
      {notice && <div className={styles.banner}>{notice}</div>}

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

      {handle && (
        <PromptBar
          agents={agents}
          defaultAgent={task.agent}
          draftKey={`subagent:${task.id}:${agentRef}`}
          fixedAgent
          placeholder={`Message this subagent. ${task.agent} passes it on, and it continues with its own context.`}
          transcriber={transcriber}
          models={models}
          limits={limits}
          onSubmit={send}
        />
      )}
    </div>
  );
}
