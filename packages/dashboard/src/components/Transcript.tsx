import { createContext, useContext, useState } from "react";
import type { Task, TaskEvent } from "../api";
import { type CliLook, lookFor } from "../cli";
import { clock, duration } from "../format";
import { DiffView } from "./DiffView";
import { ImageCall, Thumbnail } from "./ImageCall";
import styles from "./Transcript.module.css";

interface TranscriptNode {
  readonly event: TaskEvent;
  readonly outputs: TaskEvent[];
  readonly children: TranscriptNode[];
}

const collapsedLines = 4;

const LookContext = createContext<CliLook>(lookFor("claude"));

export function buildTranscript(events: readonly TaskEvent[]): TranscriptNode[] {
  const roots: TranscriptNode[] = [];
  const byRef = new Map<string, TranscriptNode>();

  for (const event of events) {
    const owner = event.ref ? byRef.get(event.ref) : undefined;
    if (owner && (event.kind === "output" || event.kind === "diff" || event.kind === "picture" || event.kind === "error")) {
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

function Elbow() {
  return <span className={styles.elbow}>{useContext(LookContext).elbow}</span>;
}

function Output({ event }: { readonly event: TaskEvent }) {
  const [expanded, setExpanded] = useState(false);
  const lines = event.text.split("\n");
  const hidden = lines.length - collapsedLines;
  const shown = expanded || hidden <= 0 ? lines : lines.slice(0, collapsedLines);

  return (
    <div className={styles.output} data-error={event.kind === "error"}>
      <Elbow />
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

function Picture({ event }: { readonly event: TaskEvent }) {
  return (
    <div className={styles.output}>
      <Elbow />
      <Thumbnail image={event} />
    </div>
  );
}

function OutputView({ event }: { readonly event: TaskEvent }) {
  if (event.kind === "picture") return <Picture event={event} />;
  return event.kind === "diff" ? <DiffView event={event} /> : <Output event={event} />;
}

function ImageNodeView({ node, running }: { readonly node: TranscriptNode; readonly running: boolean }) {
  const images = node.outputs.filter((output) => output.kind === "output");
  const errors = node.outputs.filter((output) => output.kind === "error");
  const creating = running && node.outputs.length === 0;

  return (
    <div className={styles.entry} data-kind="image" data-waiting={creating}>
      <span className={styles.bullet}>{useContext(LookContext).bullet}</span>
      <div className={styles.call}>
        <div className={styles.signature}>
          <strong>Image</strong>
        </div>
        <ImageCall event={node.event} images={images} creating={creating} />
        {errors.map((error) => (
          <Output key={error.id} event={error} />
        ))}
      </div>
    </div>
  );
}

interface NodeViewProps {
  readonly node: TranscriptNode;
  readonly pending: boolean;
  readonly running: boolean;
}

function NodeView({ node, pending, running }: NodeViewProps) {
  const { event } = node;
  const look = useContext(LookContext);

  if (event.kind === "image") return <ImageNodeView node={node} running={running} />;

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
        <span className={styles.bullet}>{look.bullet}</span>
        <div className={styles.message}>{event.text}</div>
      </div>
    );
  }

  if (event.kind === "output" || event.kind === "diff" || event.kind === "picture") return <OutputView event={event} />;

  if (event.kind === "error") {
    return (
      <div className={styles.entry} data-kind="error">
        <span className={styles.bullet}>✕</span>
        <pre className={styles.errorText}>{event.text}</pre>
      </div>
    );
  }

  const call = look.call(event);
  const waiting = pending && node.outputs.length === 0;
  const failed = node.outputs.some((output) => output.kind === "error");

  return (
    <div className={styles.entry} data-kind={event.kind} data-waiting={waiting} data-failed={failed}>
      <span className={styles.bullet}>{look.bullet}</span>
      <div className={styles.call}>
        <div className={styles.signature}>
          <strong>{call.verb}</strong>
          {call.detail && <span className={styles.args}>{call.wrapped ? `(${call.detail})` : ` ${call.detail}`}</span>}
        </div>
        {node.children.length > 0 && (
          <div className={styles.children}>
            {node.children.map((child, index) => (
              <NodeView
                key={child.event.id}
                node={child}
                pending={pending && index === node.children.length - 1}
                running={running}
              />
            ))}
          </div>
        )}
        {node.outputs.map((output) => (
          <OutputView key={output.id} event={output} />
        ))}
        {waiting && (
          <div className={styles.output}>
            <Elbow />
            <span className={styles.running}>Running…</span>
          </div>
        )}
      </div>
    </div>
  );
}

interface TranscriptProps {
  readonly agent: Task["agent"];
  readonly prompt: string;
  readonly events: readonly TaskEvent[];
  readonly running: boolean;
  readonly startedAt: string | null;
  readonly now: number;
}

export function Transcript({ agent, prompt, events, running, startedAt, now }: TranscriptProps) {
  const nodes = buildTranscript(events);
  const look = lookFor(agent);
  const elapsed = startedAt ? duration(Date.parse(startedAt), now) : null;

  return (
    <LookContext.Provider value={look}>
      <div className={styles.transcript} data-agent={agent} data-look={look.id}>
        <div className={styles.prompt}>
          <span className={styles.caret}>{look.caret}</span>
          <pre>{prompt}</pre>
        </div>
        {nodes.map((node, index) => (
          <NodeView key={node.event.id} node={node} pending={running && index === nodes.length - 1} running={running} />
        ))}
        {running && <div className={styles.thinking}>{look.working(elapsed, Math.floor(now / 1000))}</div>}
      </div>
    </LookContext.Provider>
  );
}
