import { type TokenUsage } from "../api";
import { liveTokens, lookFor } from "../cli";
import { duration } from "../format";
import { useNow } from "../hooks";
import { activityLabel, isAlreadyShown, splitDraft, useCountUp, useLive, useRevealed } from "../live";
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

interface LiveTailProps {
  readonly taskId: string | undefined;
  readonly agent: string;
  readonly startedAt: string | null;
  readonly usage: TokenUsage | null;
  readonly subagentTokens: number | null;
  readonly lastMessage: string | undefined;
}

export function LiveTail({ taskId, agent, startedAt, usage, subagentTokens, lastMessage }: LiveTailProps) {
  const look = lookFor(agent);
  const live = useLive(taskId);
  const now = useNow(spinnerMs);
  const waiting = live?.phase === "waiting";
  const elapsed = startedAt && !waiting ? duration(Date.parse(startedAt), now) : null;
  const tick = waiting ? 0 : Math.floor(now / spinnerMs);
  const draft = live && !isAlreadyShown(live.text, lastMessage) ? live.text : "";
  const output = useCountUp(live?.tokens ?? usage?.output ?? 0, now);

  return (
    <>
      {draft && <Draft key={live?.block} text={draft} bullet={look.bullet} />}
      <div className={styles.thinking} data-phase={live?.phase ?? "working"}>
        {look.working(elapsed, tick, liveTokens(output, subagentTokens), activityLabel(live))}
      </div>
    </>
  );
}
