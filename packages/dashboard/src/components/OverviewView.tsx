import { TaskTiming } from "./TimeLabels";
import type { AgentLimits, AgentSkill, ModelChoice, Task, TaskEvent } from "../api";
import type { Attachment } from "../attachments";
import { newChatDraft } from "../drafts";
import { firstLine, isOutput } from "../format";
import type { Transcriber } from "../transcriber";
import { EventLine } from "./EventLine";
import type { ModelSettings } from "./ModelPicker";
import { type AccessSwitch, PromptBar } from "./PromptBar";
import { StatusIcon } from "./StatusIcon";
import styles from "./EditorViews.module.css";

const recentCount = 10;

interface OverviewViewProps {
  readonly activityNotice: string | null;
  readonly agents: readonly string[];
  readonly tasks: readonly Task[];
  readonly events: readonly TaskEvent[];
  readonly tasksById: ReadonlyMap<string, Task>;
  readonly layout: "columns" | "stacked";
  readonly promptAgent: string;
  readonly focusToken: number;
  readonly transcriber: Transcriber;
  readonly models: ModelSettings;
  readonly access: AccessSwitch;
  readonly limits: Readonly<Record<string, AgentLimits>>;
  readonly skills: Readonly<Record<string, readonly AgentSkill[]>>;
  readonly onOpenTask: (taskId: string) => void;
  readonly onSubmit: (agent: string, prompt: string, choice: ModelChoice, images: readonly Attachment[]) => Promise<void>;
}

export function OverviewView(props: OverviewViewProps) {
  const { agents, tasks, events, tasksById, layout, promptAgent, focusToken, transcriber, models, access, limits, skills, onOpenTask, onSubmit } = props;

  return (
    <div className={styles.view}>
      <div className={styles.scroll}>
        <div className={styles.overview} data-layout={layout}>
          {!agents.length && <p className={styles.muted}>No agents configured.</p>}
          {agents.map((agent, index) => {
            const own = tasks.filter((task) => task.agent === agent);
            const running = own.find((task) => task.status === "running");
            const queued = own.filter((task) => task.status === "queued").length;
            const done = own.filter((task) => task.status === "succeeded").length;
            const failed = own.filter((task) => task.status === "failed").length;
            const recent = events
              .filter((event) => tasksById.get(event.taskId)?.agent === agent && !isOutput(event))
              .slice(-recentCount);

            return (
              <section key={agent} className={styles.agentCard} data-agent={agent} style={{ animationDelay: `${index * 90}ms` }}>
                <header className={styles.cardHead}>
                  <h2>{agent}</h2>
                  <span className={styles.cardState} data-working={Boolean(running)}>
                    {running ? "working" : "idle"}
                  </span>
                </header>
                <dl className={styles.stats}>
                  <div>
                    <dt>Queued</dt>
                    <dd>{queued}</dd>
                  </div>
                  <div>
                    <dt>Done</dt>
                    <dd>{done}</dd>
                  </div>
                  <div>
                    <dt>Failed</dt>
                    <dd>{failed}</dd>
                  </div>
                </dl>
                {running ? (
                  <button type="button" className={styles.current} onClick={() => onOpenTask(running.id)}>
                    <StatusIcon status="running" />
                    <span>{firstLine(running.prompt, 140)}</span>
                    <small><TaskTiming task={running} /></small>
                  </button>
                ) : (
                  <div className={styles.idle}>Waiting for work</div>
                )}
                <div className={styles.recent}>
                  {recent.length === 0 ? (
                    <p className={styles.muted}>{props.activityNotice ?? "No activity yet."}</p>
                  ) : (
                    recent.map((event) => <EventLine key={event.id} event={event} clamp onSelect={onOpenTask} />)
                  )}
                </div>
              </section>
            );
          })}
        </div>
      </div>
      <PromptBar
        agents={agents}
        defaultAgent={promptAgent}
        draftKey={newChatDraft}
        onSubmit={onSubmit}
        focusToken={focusToken}
        transcriber={transcriber}
        models={models}
        access={access}
        limits={limits}
        skills={skills}
      />
    </div>
  );
}
