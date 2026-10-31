import { memo } from "react";
import type { TaskEvent } from "../api";
import { clock, kindGlyphs } from "../format";
import { questionSummary } from "../questions";
import styles from "./EventLine.module.css";

interface EventLineProps {
  readonly event: TaskEvent;
  readonly agent?: string;
  readonly clamp?: boolean;
  readonly onSelect?: (taskId: string) => void;
}

export const EventLine = memo(function EventLine({ event, agent, clamp = false, onSelect }: EventLineProps) {
  const content = (
    <>
      <span className={styles.time}>{clock(event.at)}</span>
      {agent && <span className={styles.agent}>{agent}</span>}
      <span className={styles.glyph} aria-label={event.kind} title={event.kind}>
        {kindGlyphs[event.kind]}
      </span>
      <span className={styles.text} data-clamp={clamp}>
        {event.title && event.kind !== "command" && <strong className={styles.title}>{event.title} </strong>}
        {questionSummary(event)}
      </span>
    </>
  );

  return onSelect ? (
    <button
      type="button"
      className={styles.line}
      data-kind={event.kind}
      data-agent={agent}
      onClick={() => onSelect(event.taskId)}
    >
      {content}
    </button>
  ) : (
    <div className={styles.line} data-kind={event.kind} data-agent={agent}>
      {content}
    </div>
  );
});
