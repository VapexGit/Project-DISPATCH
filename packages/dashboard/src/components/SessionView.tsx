import { TaskTiming } from "./TimeLabels";
import { memo, useCallback, useEffect, useMemo, useState } from "react";
import { type AgentLimits, type AgentModels, type AgentSkill, type ModelChoice, type Task, type TaskEvent, api } from "../api";
import type { Attachment } from "../attachments";
import { type BannerInfo, lookFor } from "../cli";
import type { Conversation } from "../conversations";
import type { EditorContext } from "../editor-selection";
import { changedFiles } from "../file-changes";
import { displayName, shortId, tokenCount } from "../format";
import { LoadError } from "./LoadError";
import { useStickToBottom, useTaskEvents } from "../hooks";
import { contextNotice } from "../limits";
import { useLive } from "../live";
import { useSessionModels } from "../session-models";
import type { Transcriber } from "../transcriber";
import { type ModelSettings, defaultEffortOf } from "./ModelPicker";
import { type AccessSwitch, PromptBar } from "./PromptBar";
import { StatusIcon } from "./StatusIcon";
import { Transcript } from "./Transcript";
import styles from "./EditorViews.module.css";

interface SessionViewProps {
  readonly conversation: Conversation;
  readonly parent: Task | undefined;
  readonly delegated: readonly Task[];
  readonly eventsByTask: ReadonlyMap<string, readonly TaskEvent[]>;
  readonly agents: readonly string[];
  readonly version: string | null;
  readonly transcriber: Transcriber;
  readonly models: ModelSettings;
  readonly access: AccessSwitch;
  readonly limits: Readonly<Record<string, AgentLimits>>;
  readonly skills: Readonly<Record<string, readonly AgentSkill[]>>;
  readonly onOpenTask: (taskId: string) => void;
  readonly onReplied: () => void;
  readonly onNewChat: (agent: string) => void;
  readonly onOpenFile: (path: string) => void;
  readonly editor?: EditorContext | null;
}

function sameEvents(a: readonly TaskEvent[] | undefined, b: readonly TaskEvent[]): boolean {
  return a !== undefined && a.length === b.length && a.at(-1)?.id === b.at(-1)?.id;
}

interface TurnProps {
  readonly task: Task;
  readonly live: readonly TaskEvent[];
  readonly index: number;
  readonly onFileEvents: (taskId: string, events: readonly TaskEvent[]) => void;
}

const noEvents: readonly TaskEvent[] = [];

const Turn = memo(function Turn({ task, live, index, onFileEvents }: TurnProps) {
  const { events, retry } = useTaskEvents(task.id, live);
  const fileEvents = useMemo(() => events.filter((event) => event.kind === "file"), [events]);
  useEffect(() => onFileEvents(task.id, fileEvents), [task.id, fileEvents, onFileEvents]);
  return (
    <section className={styles.turn}>
      {index > 0 && <div className={styles.turnDivider}>Turn {index + 1}</div>}
      <LoadError label="turn history" retry={retry} />
      <Transcript
        taskId={task.id}
        agent={task.agent}
        prompt={task.prompt}
        events={events}
        running={task.status === "running"}
        startedAt={task.startedAt}
        finishedAt={task.finishedAt}
        usage={task.usage}
      />
      {task.error !== null && (
        <section className={styles.result} data-tone="error">
          <h3>Error</h3>
          <pre>{task.error}</pre>
        </section>
      )}
    </section>
  );
});

function bannerInfo(turns: readonly Task[], latest: Task, models: AgentModels | undefined, version: string | null): BannerInfo {
  const ran = turns.findLast((turn) => turn.ranModel !== null);
  const model = ran?.ranModel ?? latest.model ?? models?.defaultModel?.model ?? null;
  return {
    version,
    model,
    modelLabel: model ? (models?.labels[model] ?? model) : null,
    effort: ran?.ranEffort ?? latest.effort ?? defaultEffortOf(models, latest.model),
    cwd: latest.projectDir,
  };
}

function CliBanner({ agent, info }: { readonly agent: string; readonly info: BannerInfo }) {
  const look = lookFor(agent);
  const [title, ...lines] = look.banner(info);
  return (
    <div className={styles.cliBanner} data-look={look.id}>
      <strong>{title}</strong>
      {lines.map((line, index) => (
        <span key={index}>{line || " "}</span>
      ))}
    </div>
  );
}

function activePlaceholder(agent: string, status: Task["status"], idle: boolean): string {
  if (status === "running" && idle) return `Message ${agent}. It's only waiting on background work, so it answers right away.`;
  if (status === "running" && lookFor(agent).hearsMidTurn) return `Message ${agent}. It reads it at its next step.`;
  return `Queue a reply for ${agent}. It runs when the current turn finishes.`;
}

export function SessionView(props: SessionViewProps) {
  const { conversation, parent, delegated, eventsByTask, agents, version, transcriber, models, access, limits, skills } = props;
  const { onOpenTask, onReplied, onNewChat, onOpenFile, editor = null } = props;
  const { latest, current, root, turns } = conversation;
  const banner = bannerInfo(turns, latest, models.options[root.agent], version);
  const replyModels = useSessionModels(models, root.agent, latest);
  const modelLine = [banner.modelLabel, banner.effort && `${banner.effort} effort`].filter(Boolean).join(", ") || "default model";
  const sessionTokens = turns.reduce((sum, turn) => sum + (turn.usage ? turn.usage.input + turn.usage.output : 0), 0);
  const scroll = useStickToBottom<HTMLDivElement>();
  const [actionError, setActionError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const active = latest.status === "queued" || latest.status === "running";
  const runningTurn = turns.find((turn) => turn.status === "running");
  const runningId = runningTurn?.id;
  const idle = useLive(runningId)?.phase === "waiting";

  const cancel = useCallback((taskId: string): void => {
    setActionError(null);
    api.cancelTask(taskId).catch((cause: unknown) => setActionError(cause instanceof Error ? cause.message : String(cause)));
  }, []);
  const stop = useMemo(() => (runningId ? () => cancel(runningId) : undefined), [runningId, cancel]);
  const [refill, setRefill] = useState<{ readonly text: string } | null>(null);
  const [fileEvents, setFileEvents] = useState<ReadonlyMap<string, readonly TaskEvent[]>>(new Map());
  const [showFiles, setShowFiles] = useState(false);
  const reportFileEvents = useCallback((taskId: string, events: readonly TaskEvent[]) => {
    setFileEvents((current) => (sameEvents(current.get(taskId), events) ? current : new Map(current).set(taskId, events)));
  }, []);
  const files = useMemo(() => changedFiles(turns.flatMap((turn) => fileEvents.get(turn.id) ?? [])), [turns, fileEvents]);

  const withdraw = (edit: boolean): void => {
    setActionError(null);
    const { id, prompt } = latest;
    api.withdrawTask(id).then(
      () => {
        if (edit) setRefill({ text: prompt });
        onReplied();
      },
      (cause: unknown) => setActionError(cause instanceof Error ? cause.message : String(cause)),
    );
  };

  const copyResult = (): void => {
    if (!current.result) return;
    void navigator.clipboard.writeText(current.result).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  };

  const reply = async (_agent: string, prompt: string, choice: ModelChoice, images: readonly Attachment[], shared: EditorContext | null): Promise<void> => {
    await api.followUp(latest.id, prompt, choice, images, shared);
    onReplied();
  };

  return (
    <div className={styles.view} data-agent={root.agent}>
      <header className={styles.toolbar}>
        <StatusIcon status={current.status} />
        <span className={styles.agentLabel}>{root.agent}</span>
        <span className={styles.meta}>
          {displayName(root.requestedBy)} → {root.agent} · {shortId(root.id)} · {turns.length} {turns.length === 1 ? "turn" : "turns"} ·{" "}
          <TaskTiming task={current} /> · {modelLine}
          {sessionTokens > 0 && ` · ${tokenCount(sessionTokens)} tokens`}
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
        {files.length > 0 && (
          <button type="button" className={styles.action} aria-expanded={showFiles} onClick={() => setShowFiles((open) => !open)}>
            {files.length} {files.length === 1 ? "file" : "files"} changed
          </button>
        )}
        {current.result && (
          <button type="button" className={styles.action} onClick={copyResult}>
            {copied ? "Copied" : "Copy result"}
          </button>
        )}
        {latest.status === "queued" && latest.images.length === 0 && (
          <button type="button" className={styles.action} onClick={() => withdraw(true)} title="Take the reply back into the prompt to change it">
            Edit queued reply
          </button>
        )}
        {latest.status === "queued" && (
          <button type="button" className={styles.danger} onClick={() => withdraw(false)}>
            Remove queued reply
          </button>
        )}
      </header>
      {actionError && <div className={styles.banner} data-tone="error">{actionError}</div>}
      {showFiles && files.length > 0 && (
        <ul className={styles.changedFiles} aria-label="Files this session changed">
          {files.map((file) => (
            <li key={file.path}>
              <button type="button" onClick={() => onOpenFile(file.path)} title={`Open ${file.path}`}>
                <span className={styles.fileMark} data-mark={file.mark}>
                  {file.mark}
                </span>
                {file.path}
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className={styles.scroll} ref={scroll.ref} onScroll={scroll.onScroll}>
        <div className={styles.column} ref={scroll.contentRef}>
          <CliBanner agent={root.agent} info={banner} />
          {turns.map((turn, index) => (
            <Turn key={turn.id} task={turn} live={eventsByTask.get(turn.id) ?? noEvents} index={index} onFileEvents={reportFileEvents} />
          ))}
        </div>
        {!scroll.following && (
          <div className={styles.jumpRail}>
            <button type="button" className={styles.jump} onClick={scroll.jump}>
              ↓ Latest
            </button>
          </div>
        )}
      </div>

      <PromptBar
        agents={agents}
        defaultAgent={root.agent}
        draftKey={conversation.id}
        fixedAgent
        placeholder={active ? activePlaceholder(root.agent, latest.status, idle) : `Reply to ${root.agent}…`}
        transcriber={transcriber}
        models={replyModels}
        access={access}
        limits={limits}
        contextNotice={contextNotice(turns)}
        skills={skills}
        refill={refill}
        editor={editor}
        onNewChat={onNewChat}
        onStop={stop}
        onSubmit={reply}
      />
    </div>
  );
}
