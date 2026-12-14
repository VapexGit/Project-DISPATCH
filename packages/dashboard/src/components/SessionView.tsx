import { TaskTiming } from "./TimeLabels";
import { memo, useCallback, useEffect, useMemo, useState } from "react";
import { type AgentLimits, type AgentModels, type AgentSkill, type ModelChoice, type Task, type TaskEvent, api } from "../api";
import type { Attachment } from "../attachments";
import { type BannerInfo, lookFor } from "../cli";
import type { Conversation } from "../conversations";
import type { EditorContext } from "../editor-selection";
import { changedFiles } from "../file-changes";
import { displayName, sessionName, shortId, tokenCount } from "../format";
import { CopyButton } from "./CopyButton";
import { LoadError } from "./LoadError";
import { useTaskEvents } from "../hooks";
import { compactPrompt, contextNotice } from "../limits";
import { useLive } from "../live";
import { waitingQuestions } from "../questions";
import type { SessionPreferences } from "../session-preferences";
import { type SessionPosition, useSessionScroll } from "../session-scroll";
import { ToolDetailsContext } from "../tool-details";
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
  readonly delegated: readonly Conversation[];
  readonly preferences: Readonly<Record<string, SessionPreferences>>;
  readonly onUpdatePreferences: (id: string, patch: Partial<SessionPreferences>) => void;
  readonly positions: Map<string, SessionPosition>;
  readonly waitingOnAgent: ReadonlySet<string>;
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
  readonly onEvents: (taskId: string, events: readonly TaskEvent[]) => void;
}

const noEvents: readonly TaskEvent[] = [];

const Turn = memo(function Turn({ task, live, index, onEvents }: TurnProps) {
  const { events, retry } = useTaskEvents(task.id, live);
  useEffect(() => onEvents(task.id, events), [task.id, events, onEvents]);
  const interrupted = task.error === "Cancelled by the user" || task.error === "The coordinator restarted while this task was running";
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
        <section className={styles.result} data-tone={interrupted ? "interrupted" : "error"}>
          <h3>{interrupted ? "Interrupted" : "Turn failed"}</h3>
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
  const [turnEvents, setTurnEvents] = useState<ReadonlyMap<string, readonly TaskEvent[]>>(new Map());
  const scroll = useSessionScroll(props.positions, conversation.id, turns, eventsByTask, turnEvents);
  const [actionError, setActionError] = useState<string | null>(null);
  const [details, setDetails] = useState<{ expanded: boolean } | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [queue, setQueue] = useState(false);
  const reportEvents = useCallback((taskId: string, events: readonly TaskEvent[]) => {
    setTurnEvents((before) => sameEvents(before.get(taskId), events) ? before : new Map(before).set(taskId, events));
  }, []);
  const runningTurn = turns.find((turn) => turn.status === "running");
  const runningId = runningTurn?.id;
  const runningEvents = runningId ? turnEvents.get(runningId) ?? noEvents : noEvents;
  const questions = useMemo(() => runningId ? waitingQuestions(runningEvents, new Set([runningId])) : noEvents, [runningId, runningEvents]);
  const live = useLive(runningId);
  const choice = replyModels.choices[root.agent];
  const canSteer = runningId === latest.id && lookFor(root.agent).hearsMidTurn &&
    (choice?.model ?? latest.model) === latest.model && (choice?.effort ?? latest.effort) === latest.effort;
  const steer = canSteer && !queue;
  const queued = turns.filter((turn) => turn.status === "queued");
  const active = Boolean(runningId) || queued.length > 0;
  const preferences = props.preferences[conversation.id];
  const title = preferences?.title || sessionName(root, 100);
  const waitingOnAgent = Boolean(runningId && props.waitingOnAgent.has(runningId));

  const cancel = useCallback((taskId: string): void => {
    setActionError(null);
    api.cancelTask(taskId).catch((cause: unknown) => setActionError(cause instanceof Error ? cause.message : String(cause)));
  }, []);
  const stop = useMemo(() => (runningId ? () => cancel(runningId) : undefined), [runningId, cancel]);
  const [refill, setRefill] = useState<{ readonly text: string } | null>(null);
  const [showFiles, setShowFiles] = useState(false);
  const files = useMemo(() => changedFiles(turns.flatMap((turn) =>
    (turnEvents.get(turn.id) ?? []).filter((event) => event.kind === "file"),
  )), [turns, turnEvents]);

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

  const reply = async (_agent: string, prompt: string, choice: ModelChoice, images: readonly Attachment[], shared: EditorContext | null): Promise<void> => {
    const delivery = steer && !compactPrompt(prompt) ? "steer" : "queue";
    await api.followUp(delivery === "steer" ? latest.id : root.id, prompt, choice, images, shared, delivery);
    onReplied();
  };

  return (
    <div className={styles.view} data-agent={root.agent}>
      <header className={styles.toolbar}>
        <StatusIcon status={current.status} />
        <span className={styles.agentLabel}>{root.agent}</span>
        <strong className={styles.sessionName} title={title}>{title}</strong>
        {waitingOnAgent && <span className={styles.waitingAgent}>Waiting on another agent</span>}
        <span className={styles.meta}>
          {displayName(root.requestedBy)} → {root.agent} · {shortId(root.id)} · {turns.length} {turns.length === 1 ? "turn" : "turns"} ·{" "}
          <TaskTiming task={current} /> · {modelLine}
          {sessionTokens > 0 && ` · ${tokenCount(sessionTokens)} tokens`}
        </span>
        {parent && (
          <button type="button" className={styles.chip} data-agent={parent.agent} onClick={() => onOpenTask(parent.id)}>
            ↑ {props.preferences[parent.id]?.title || sessionName(parent, 40)}
          </button>
        )}
        {delegated.map((child) => (
          <button key={child.id} type="button" className={styles.chip} data-agent={child.agent} onClick={() => onOpenTask(child.id)}>
            → {child.agent} · {props.preferences[child.id]?.title || sessionName(child.root, 40)} <StatusIcon status={child.current.status} />
          </button>
        ))}
      </header>
      <div className={styles.sessionControls}>
        <button type="button" className={styles.action} onClick={() => setRenaming(preferences?.title ?? title)}>Rename</button>
        <button type="button" className={styles.action} aria-pressed={preferences?.pinned ?? false}
          onClick={() => props.onUpdatePreferences(conversation.id, { pinned: !preferences?.pinned })}>
          {preferences?.pinned ? "Unpin" : "Pin"}
        </button>
        <button type="button" className={styles.action} onClick={() => setDetails({ expanded: true })}>Expand tools</button>
        <button type="button" className={styles.action} onClick={() => setDetails({ expanded: false })}>Collapse tools</button>
        {files.length > 0 && (
          <button type="button" className={styles.action} aria-expanded={showFiles} onClick={() => setShowFiles((open) => !open)}>
            {files.length} {files.length === 1 ? "file" : "files"} changed
          </button>
        )}
        {current.result && <CopyButton className={styles.action} label="Copy result" text={() => current.result ?? ""} />}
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
      </div>
      {renaming !== null && (
        <form className={styles.sessionControls} onSubmit={(event) => {
          event.preventDefault();
          props.onUpdatePreferences(conversation.id, { title: renaming.trim() });
          setRenaming(null);
        }}>
          <input aria-label="Session title" placeholder="Automatic title" value={renaming} maxLength={120}
            autoFocus onChange={(event) => setRenaming(event.target.value)} />
          <button type="submit" className={styles.action}>Save title</button>
          <button type="button" className={styles.action} onClick={() => setRenaming(null)}>Cancel</button>
        </form>
      )}
      {questions.length > 0 && (
        <nav className={styles.sessionControls} aria-label="Unanswered questions">
          {questions.map((event, index, all) => (
            <button key={event.id} className={styles.action} type="button" onClick={() => scroll.showQuestion(event.id)}>
              {all.length === 1 ? "Go to unanswered question" : "Unanswered question " + (index + 1)}
            </button>
          ))}
        </nav>
      )}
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

      <div className={styles.scroll} ref={scroll.ref} tabIndex={0} aria-label="Conversation"
        onScroll={scroll.onScroll} onWheel={scroll.onScrollIntent}
        onPointerDown={scroll.onScrollIntent} onKeyDown={scroll.onScrollIntent}>
        <div className={styles.column} ref={scroll.contentRef}>
          <CliBanner agent={root.agent} info={banner} />
          <ToolDetailsContext.Provider value={details}>
            {turns.map((turn, index) => (
              <Turn key={turn.id} task={turn} live={eventsByTask.get(turn.id) ?? noEvents} index={index}
                onEvents={reportEvents} />
            ))}
          </ToolDetailsContext.Provider>
        </div>
        {!scroll.following && (
          <div className={styles.jumpRail}>
            <button type="button" className={styles.jump} onClick={scroll.jump}>
              ↓ Jump to latest {scroll.missed > 0 && <span className={styles.unread}>{scroll.missed} new</span>}
            </button>
          </div>
        )}
      </div>

      {(canSteer || queued.length > 0) && (
        <div className={styles.sessionControls}>
          {canSteer && (
            <label className={styles.delivery}>
              Send as
              <select value={queue ? "queue" : "steer"} onChange={(event) => setQueue(event.target.value === "queue")}>
                <option value="steer">Steer running turn</option>
                <option value="queue">Queue reply</option>
              </select>
            </label>
          )}
          {queued.length > 0 && <span role="status">{queued.length} queued</span>}
        </div>
      )}
      <PromptBar
        agents={agents}
        defaultAgent={root.agent}
        draftKey={conversation.id}
        fixedAgent
        sendLabel={steer ? "Steer turn" : active ? "Queue reply" : "Send reply"}
        placeholder={steer ? activePlaceholder(root.agent, latest.status, live?.phase === "waiting") :
          active ? "Write a reply to run after the current queue…" : "Reply to " + root.agent + "…"}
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
