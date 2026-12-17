import { createContext, memo, useContext, useMemo, useState } from "react";
import type { Task, TaskEvent, TokenUsage } from "../api";
import { type CallLine, type CliLook, lookFor } from "../cli";
import { useToolDetails } from "../tool-details";
import { isProjectPath } from "../file-actions";
import { fileMark } from "../file-changes";
import { clock, duration, foldArgs } from "../format";
import { CopyButton } from "./CopyButton";
import { DiffView } from "./DiffView";
import { ImageCall, Thumbnail } from "./ImageCall";
import { LiveTail } from "./LiveTail";
import { Markdown } from "./Markdown";
import { QuestionCard } from "./QuestionCard";
import styles from "./Transcript.module.css";

interface TranscriptNode {
  readonly event: TaskEvent;
  readonly outputs: TaskEvent[];
  readonly children: TranscriptNode[];
  weight: number;
}

const collapsedLines = 4;

const attachedKinds: ReadonlySet<TaskEvent["kind"]> = new Set(["output", "diff", "picture", "answer", "error"]);

const hiddenTools: ReadonlySet<string | null> = new Set(["coordinator.ask_user", "ToolSearch"]);

const LookContext = createContext<CliLook>(lookFor("claude"));

export function buildTranscript(events: readonly TaskEvent[]): TranscriptNode[] {
  const roots: TranscriptNode[] = [];
  const byRef = new Map<string, TranscriptNode>();
  const hiddenCalls = new Set<string>();

  for (const event of events) {
    if (event.kind === "handle") continue;
    if (event.ref && event.kind === "tool" && hiddenTools.has(event.title)) {
      hiddenCalls.add(event.ref);
      continue;
    }
    if (event.ref && hiddenCalls.has(event.ref) && event.kind !== "error") continue;
    const owner = event.ref ? byRef.get(event.ref) : undefined;
    if (owner && attachedKinds.has(event.kind)) {
      owner.outputs.push(event);
      continue;
    }
    const node: TranscriptNode = { event, outputs: [], children: [], weight: 0 };
    if (event.ref) byRef.set(event.ref, node);
    const parent = event.parent ? byRef.get(event.parent) : undefined;
    (parent ? parent.children : roots).push(node);
  }

  roots.forEach(weigh);
  return roots;
}

function weigh(node: TranscriptNode): number {
  node.weight = node.children.reduce((total, child) => total + weigh(child), 1 + node.outputs.length);
  return node.weight;
}

function Elbow() {
  return <span className={styles.elbow}>{useContext(LookContext).elbow}</span>;
}

function SummaryOutput({ event, summary }: { readonly event: TaskEvent; readonly summary: string }) {
  const [expanded, setExpanded] = useToolDetails();

  return (
    <div className={styles.output}>
      <Elbow />
      <div className={styles.outputBody}>
        {event.text ? (
          <button type="button" className={styles.summary} onClick={() => setExpanded(!expanded)} aria-expanded={expanded}>
            {summary} <span className={styles.expandHint}>{expanded ? "(click to collapse)" : "(click to expand)"}</span>
          </button>
        ) : (
          <span>{summary}</span>
        )}
        {expanded && <pre className={styles.expanded}>{event.text}</pre>}
      </div>
    </div>
  );
}

function Output({ event }: { readonly event: TaskEvent }) {
  const [expanded, setExpanded] = useToolDetails();
  if (event.kind === "output" && event.title) return <SummaryOutput event={event} summary={event.title} />;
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

function CallArgs({ call }: { readonly call: CallLine }) {
  const [expanded, setExpanded] = useToolDetails();
  const text = call.wrapped ? `(${call.detail})` : ` ${call.detail}`;
  const folded = foldArgs(text);

  return (
    <span className={styles.args}>
      {expanded || folded === null ? text : folded}
      {folded !== null && (
        <button type="button" className={styles.more} onClick={() => setExpanded(!expanded)}>
          {expanded ? " (click to collapse)" : " (click to expand)"}
        </button>
      )}
    </span>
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

function OutputView({ event, call }: { readonly event: TaskEvent; readonly call?: TaskEvent }) {
  const look = useContext(LookContext);
  if (event.kind === "picture") return <Picture event={event} />;
  if (event.kind !== "diff") return <Output event={event} />;
  if (!call) return <DiffView event={event} path={null} />;
  const file = call.kind === "file" ? call.text : null;
  const path = file && fileMark(call) !== "D" && isProjectPath(file) ? file : null;
  return <DiffView event={event} path={path} codePath={file} describe={(added, removed) => look.diffSummary(call, added, removed)} />;
}

function ImageNodeView({ node, running }: { readonly node: TranscriptNode; readonly running: boolean }) {
  const images = node.outputs.filter((output) => output.kind === "output");
  const errors = node.outputs.filter((output) => output.kind === "error");
  const creating = running && node.outputs.length === 0;

  return (
    <div className={styles.entry} data-kind="image" data-waiting={creating} data-failed={errors.length > 0}>
      <span className={styles.bullet}>{useContext(LookContext).bullet}</span>
      <div className={styles.call}>
        <div className={styles.signature}>
          <strong>Image</strong>
          {errors.length > 0 && <span className={styles.failed}>Failed</span>}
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

function sameNode(before: NodeViewProps, after: NodeViewProps): boolean {
  return (
    before.node.event.id === after.node.event.id &&
    before.node.weight === after.node.weight &&
    before.pending === after.pending &&
    before.running === after.running
  );
}

const NodeView = memo(function NodeView({ node, pending, running }: NodeViewProps) {
  const { event } = node;
  const look = useContext(LookContext);

  if (event.kind === "image") return <ImageNodeView node={node} running={running} />;

  if (event.kind === "question") return <QuestionCard event={event} replies={node.outputs} running={running} />;

  if (event.kind === "status" || event.kind === "notice") {
    return (
      <div className={styles.status}>
        <span>{event.text}</span>
        <span className={styles.time}>{clock(event.at)}</span>
      </div>
    );
  }

  if (event.kind === "thinking") return <div className={styles.thought}>✻ {event.text}</div>;

  if (event.kind === "alert") return <div className={styles.alert}>⚑ {event.text}</div>;

  if (event.kind === "prompt") {
    return (
      <div className={styles.prompt} data-kind="prompt">
        <span className={styles.caret}>{look.caret}</span>
        <pre>{event.text}</pre>
        <CopyButton className={styles.copyMessage} text={() => event.text} />
      </div>
    );
  }

  if (event.kind === "message") {
    return (
      <div className={styles.entry} data-kind="message">
        <span className={styles.bullet}>{look.bullet}</span>
        <div className={styles.message}>
          <Markdown text={event.text} />
        </div>
        <CopyButton className={styles.copyMessage} text={() => event.text} />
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
          {failed && <span className={styles.failed}>Failed</span>}
          {call.detail && <CallArgs call={call} />}
        </div>
        {node.children.length > 0 && (
          <div className={styles.children}>
            <NodeList nodes={node.children} pending={pending} running={running} />
          </div>
        )}
        {node.outputs.map((output) => (
          <OutputView key={output.id} event={output} call={event} />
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
}, sameNode);

function groupCalls(nodes: readonly TranscriptNode[]): TranscriptNode[][] {
  const groups: TranscriptNode[][] = [];
  for (const node of nodes) {
    const group = groups.at(-1);
    const first = group?.[0]?.event;
    const { event } = node;
    const repeat = (event.kind === "tool" || event.kind === "command") && event.title !== null && node.children.length === 0;
    if (repeat && group && !group[0]?.children.length && first?.kind === event.kind && first.title === event.title) {
      group.push(node);
    }
    else groups.push([node]);
  }
  return groups;
}

function ToolGroup({ nodes, pending, running }: {
  readonly nodes: readonly TranscriptNode[];
  readonly pending: boolean;
  readonly running: boolean;
}) {
  const [expanded, setExpanded] = useToolDetails();
  const look = useContext(LookContext);
  const first = nodes[0];
  if (!first) return null;
  const failed = nodes.filter((node) => node.outputs.some((output) => output.kind === "error")).length;
  return (
    <div className={styles.toolGroup}>
      <button type="button" className={styles.summary} onClick={() => setExpanded(!expanded)} aria-expanded={expanded}>
        {expanded ? "▾" : "▸"} {look.call(first.event).verb} × {nodes.length}
        {failed > 0 && <span className={styles.failed}>{failed} failed</span>}
      </button>
      {expanded && nodes.map((node, index) => (
        <NodeView key={node.event.id} node={node} pending={pending && index === nodes.length - 1} running={running} />
      ))}
    </div>
  );
}

function NodeList({ nodes, pending, running, settledId = 0 }: {
  readonly nodes: readonly TranscriptNode[];
  readonly pending: boolean;
  readonly running: boolean;
  readonly settledId?: number;
}) {
  const groups = useMemo(() => groupCalls(nodes), [nodes]);
  return groups.map(([first, ...rest], index) => {
    if (!first) return null;
    const last = pending && index === groups.length - 1;
    if (rest.length) return <ToolGroup key={first.event.id} nodes={[first, ...rest]} pending={last} running={running} />;
    const view = <NodeView key={first.event.id} node={first} pending={last} running={running} />;
    return first.event.id <= settledId ? <div key={first.event.id} className={styles.settled}>{view}</div> : view;
  });
}

interface TranscriptProps {
  readonly taskId?: string;
  readonly agent: Task["agent"];
  readonly prompt: string;
  readonly events: readonly TaskEvent[];
  readonly running: boolean;
  readonly startedAt: string | null;
  readonly finishedAt?: string | null;
  readonly usage?: TokenUsage | null;
  readonly subagentTokens?: number | null;
}

export function Transcript({ taskId, agent, prompt, events, running, startedAt, finishedAt = null, usage = null, subagentTokens = null }: TranscriptProps) {
  const nodes = useMemo(() => buildTranscript(events), [events]);
  const lastMessage = useMemo(() => events.findLast((event) => event.kind === "message" && !event.parent)?.text, [events]);
  const look = lookFor(agent);
  const took = startedAt && finishedAt ? duration(Date.parse(startedAt), Date.parse(finishedAt)) : null;
  const [settledId] = useState(() => events.reduce((latest, event) => Math.max(latest, event.id), 0));

  return (
    <LookContext.Provider value={look}>
      <div className={styles.transcript} data-agent={agent} data-look={look.id}>
        <div className={styles.prompt}>
          <span className={styles.caret}>{look.caret}</span>
          <pre>{prompt}</pre>
          <CopyButton className={styles.copyMessage} text={() => prompt} />
        </div>
        <NodeList nodes={nodes} pending={running} running={running} settledId={settledId} />
        {running && (
          <LiveTail
            taskId={taskId}
            agent={agent}
            startedAt={startedAt}
            usage={usage}
            subagentTokens={subagentTokens}
            lastMessage={lastMessage}
            events={events}
          />
        )}
        {!running && usage && <div className={styles.turnUsage}>{look.turnUsage(took, usage)}</div>}
      </div>
    </LookContext.Provider>
  );
}
