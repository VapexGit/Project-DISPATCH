import { memo, useState } from "react";
import type { Task, TaskEvent } from "../api";
import { isOutput } from "../format";
import { useStickToBottom } from "../hooks";
import { EventLine } from "./EventLine";
import styles from "./ActivityFeed.module.css";

const visibleCount = 400;

interface ActivityFeedProps {
  readonly activityNotice: string | null;
  readonly agents: readonly string[];
  readonly events: readonly TaskEvent[];
  readonly tasksById: ReadonlyMap<string, Task>;
  readonly onSelect: (taskId: string) => void;
  readonly onClose: () => void;
}

export const ActivityFeed = memo(function ActivityFeed({ agents, activityNotice, events, tasksById, onSelect, onClose }: ActivityFeedProps) {
  const [filter, setFilter] = useState<string | null>(null);
  const [showOutput, setShowOutput] = useState(false);

  const visible = events
    .filter((event) => showOutput || !isOutput(event))
    .filter((event) => !filter || tasksById.get(event.taskId)?.agent === filter)
    .slice(-visibleCount);
  const scroll = useStickToBottom<HTMLDivElement>();

  return (
    <section className={styles.feed} aria-label="Activity">
      <header className={styles.head}>
        <span className={styles.title}>Activity</span>
        <div className={styles.filters}>
          <button type="button" className={styles.chip} aria-pressed={filter === null} onClick={() => setFilter(null)}>
            All
          </button>
          {agents.map((agent) => (
            <button
              key={agent}
              type="button"
              className={styles.chip}
              data-agent={agent}
              aria-pressed={filter === agent}
              onClick={() => setFilter(agent)}
            >
              {agent}
            </button>
          ))}
          <button type="button" className={styles.chip} aria-pressed={showOutput} onClick={() => setShowOutput(!showOutput)}>
            Show output
          </button>
        </div>
        <button type="button" className={styles.close} aria-label="Close panel" onClick={onClose}>
          ×
        </button>
      </header>
      <div className={styles.list} ref={scroll.ref} onScroll={scroll.onScroll}>
        <div ref={scroll.contentRef}>
          {visible.length === 0 && (
            <p className={styles.empty} role="status">
              {events.length === 0 ? activityNotice ?? "No activity yet. Start a task to see its progress here." : (
                <>
                  No activity matches these filters.{" "}
                  <button type="button" className={styles.chip} onClick={() => { setFilter(null); setShowOutput(true); }}>
                    Show everything
                  </button>
                </>
              )}
            </p>
          )}
          {visible.map((event) => {
            const agent = tasksById.get(event.taskId)?.agent;
            return <EventLine key={event.id} event={event} clamp onSelect={onSelect} {...(agent ? { agent } : {})} />;
          })}
        </div>
      </div>
    </section>
  );
});
