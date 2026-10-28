import { useState } from "react";
import type { Task, TaskEvent } from "../api";
import { clock } from "../format";
import styles from "./Transcript.module.css";

interface TranscriptNode {
  readonly event: TaskEvent;
  readonly outputs: TaskEvent[];
  readonly children: TranscriptNode[];
}

const collapsedLines = 4;

export function buildTranscript(events: readonly TaskEvent[]): TranscriptNode[] {
  const roots: TranscriptNode[] = [];
  const byRef = new Map<string, TranscriptNode>();

  for (const event of events) {
    const owner = event.ref ? byRef.get(event.ref) : undefined;
    if (owner && (event.kind === "output" || event.kind === "error")) {
      owner.outputs.push(event);
      continue;
    }
    const node: TranscriptNode = { event, outputs: [], children: [] };
    if (event.ref) byRef.set(event.ref, node);
    const parent = event.parent ? byRef.get(event.parent) : undefined;
    (parent ? parent.children : roots).push(node);
  }

  return roots;
}

function Output({ event }: { readonly event: TaskEvent }) {
  const [expanded, setExpanded] = useState(false);
  const lines = event.text.split("\n");
  const hidden = lines.length - collapsedLines;
  const shown = expanded || hidden <= 0 ? lines : lines.slice(0, collapsedLines);

  return (
    <div className={styles.output} data-error={event.kind === "error"}>
      <span className={styles.elbow}>⎿</span>
      <div className={styles.outputBody}>
        <pre>{shown.join("\n") || "(no output)"}</pre>
        {hidden > 0 && (
          <button type="button" className={styles.more} onClick={() => setExpanded(!expanded)}>
            {expanded ? "Show less" : `… +${hidden} lines (click to expand)`}
          </button>
        )}
      </div>
    </div>
  );
}

function NodeView({ node, pending }: { readonly node: TranscriptNode; readonly pending: boolean }) {
  const { event } = node;

  if (event.kind === "status") {
    return (
      <div className={styles.status}>
        <span>{event.text}</span>
        <span className={styles.time}>{clock(event.at)}</span>
      </div>
    );
  }

  if (event.kind === "message") {
    return (
      <div className={styles.entry} data-kind="message">
        <span className={styles.bullet}>⏺</span>
        <div className={styles.message}>{event.text}</div>
      </div>
    );
  }

  if (event.kind === "output") return <Output event={event} />;

  if (event.kind === "error") {
    return (
      <div className={styles.entry} data-kind="error">
        <span className={styles.bullet}>✕</span>
        <pre className={styles.errorText}>{event.text}</pre>
      </div>
    );
  }

  const title = event.kind === "agent" ? "Agent" : (event.title ?? event.kind);
  const args = event.kind === "agent" ? `${event.title ?? "agent"}: ${event.text}` : event.text;
  const waiting = pending && node.outputs.length === 0;

  return (
    <div className={styles.entry} data-kind={event.kind} data-waiting={waiting}>
      <span className={styles.bullet}>⏺</span>
      <div className={styles.call}>
        <div className={styles.signature}>
          <strong>{title}</strong>
          {args && <span className={styles.args}>({args})</span>}
        </div>
        {node.children.length > 0 && (
          <div className={styles.children}>
            {node.children.map((child, index) => (
              <NodeView key={child.event.id} node={child} pending={pending && index === node.children.length - 1} />
            ))}
          </div>
        )}
        {node.outputs.map((output) => (
          <Output key={output.id} event={output} />
        ))}
        {waiting && (
          <div className={styles.output}>
            <span className={styles.elbow}>⎿</span>
            <span className={styles.running}>Running…</span>
          </div>
        )}
      </div>
    </div>
  );
}

interface TranscriptProps {
  readonly task: Task;
  readonly events: readonly TaskEvent[];
}

export function Transcript({ task, events }: TranscriptProps) {
  const nodes = buildTranscript(events);
  const running = task.status === "running";

  return (
    <div className={styles.transcript} data-agent={task.agent}>
      <div className={styles.prompt}>
        <span className={styles.caret}>❯</span>
        <pre>{task.prompt}</pre>
      </div>
      {nodes.map((node, index) => (
        <NodeView key={node.event.id} node={node} pending={running && index === nodes.length - 1} />
      ))}
      {running && (
        <div className={styles.thinking}>
          <span className={styles.spinner}>✻</span> Working…
        </div>
      )}
    </div>
  );
}
