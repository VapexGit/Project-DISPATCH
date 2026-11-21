import { useState } from "react";
import { type TaskEvent, type TokenUsage, api } from "../api";
import { type CliLook, liveTokens, lookFor } from "../cli";
import { duration, foldArgs } from "../format";
import { useNow } from "../hooks";
import { activityLabel, isAlreadyShown, splitDraft, useCountUp, useLive, useRevealed, waitedCalls } from "../live";
import { Markdown } from "./Markdown";
import styles from "./Transcript.module.css";

const spinnerMs = 150;

function Draft({ text, bullet }: { readonly text: string; readonly bullet: string }) {
  const { settled, tail } = splitDraft(useRevealed(text));

  return (
    <div className={styles.entry} data-kind="message">
      <span className={styles.bullet}>{bullet}</span>
      <div className={styles.message} data-draft="true">
        {settled && <Markdown text={settled} />}
        <Markdown text={tail} />
      </div>
    </div>
  );
}

interface WaitedCallsProps {
  readonly taskId: string;
  readonly calls: readonly TaskEvent[];
  readonly stoppable: ReadonlySet<string>;
  readonly look: CliLook;
}

function WaitedCalls({ taskId, calls, stoppable, look }: WaitedCallsProps) {
  const [stopping, setStopping] = useState<ReadonlySet<string>>(new Set());
  const [error, setError] = useState<string | null>(null);

  const stop = (ref: string): void => {
    setError(null);
    setStopping((current) => new Set(current).add(ref));
    api.stopSubagent(taskId, ref).catch((cause: unknown) => {
      setStopping((current) => new Set([...current].filter((held) => held !== ref)));
      setError(cause instanceof Error ? cause.message : String(cause));
    });
  };

  return (
    <div aria-label="Background work it is waiting for">
      {calls.map((event) => {
        const call = look.call(event);
        const text = `${call.verb}${call.wrapped ? `(${call.detail})` : ` ${call.detail}`}`;
        const ref = event.ref ?? "";
        return (
          <div key={event.id} className={styles.output}>
            <span className={styles.elbow}>{look.elbow}</span>
            <div className={`${styles.outputBody} ${styles.waited}`}>
              <pre>{foldArgs(text) ?? text}</pre>
              {stoppable.has(ref) && (
                <button type="button" className={styles.stopWaited} disabled={stopping.has(ref)} onClick={() => stop(ref)}>
                  {stopping.has(ref) ? "Stopping…" : "Stop"}
                </button>
              )}
            </div>
          </div>
        );
      })}
      {error && (
        <div className={styles.output} data-error="true">
          <span className={styles.elbow}>{look.elbow}</span>
          <span>{error}</span>
        </div>
      )}
    </div>
  );
}

interface LiveTailProps {
  readonly taskId: string | undefined;
  readonly agent: string;
  readonly startedAt: string | null;
  readonly usage: TokenUsage | null;
  readonly subagentTokens: number | null;
  readonly lastMessage: string | undefined;
  readonly events: readonly TaskEvent[];
}

export function LiveTail({ taskId, agent, startedAt, usage, subagentTokens, lastMessage, events }: LiveTailProps) {
  const look = lookFor(agent);
  const live = useLive(taskId);
  const now = useNow(spinnerMs);
  const waiting = live?.phase === "waiting";
  const elapsed = startedAt && !waiting ? duration(Date.parse(startedAt), now) : null;
  const tick = waiting ? 0 : Math.floor(now / spinnerMs);
  const draft = live && !isAlreadyShown(live.text, lastMessage) ? live.text : "";
  const output = useCountUp(live?.tokens ?? usage?.output ?? 0, now);
  const [showWaited, setShowWaited] = useState(false);
  const waited = waiting ? waitedCalls(events, live.waitingOn) : [];
  const stoppable = new Set(events.flatMap((event) => (event.kind === "handle" && event.ref ? [event.ref] : [])));
  const line = look.working(elapsed, tick, liveTokens(output, subagentTokens), activityLabel(live));

  return (
    <>
      {draft && <Draft key={live?.block} text={draft} bullet={look.bullet} />}
      <div className={styles.thinking} data-phase={live?.phase ?? "working"}>
        {waited.length > 0 ? (
          <button type="button" className={styles.summary} onClick={() => setShowWaited(!showWaited)} aria-expanded={showWaited}>
            {line} <span className={styles.expandHint}>{showWaited ? "(click to hide)" : "(click to show)"}</span>
          </button>
        ) : (
          line
        )}
      </div>
      {showWaited && waited.length > 0 && taskId && <WaitedCalls taskId={taskId} calls={waited} stoppable={stoppable} look={look} />}
    </>
  );
}
