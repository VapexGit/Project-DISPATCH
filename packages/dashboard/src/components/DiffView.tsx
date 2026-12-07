import { Suspense, lazy, useContext, useEffect, useMemo, useState } from "react";
import type { TaskEvent } from "../api";
import type { SummaryPart } from "../cli";
import { type DiffRow, parseDiff } from "../diff";
import type { HighlightedRow } from "../diff-highlight";
import { OpenFileContext } from "../file-actions";
import { basename } from "../format";
import styles from "./DiffView.module.css";
import { Skeleton } from "./Skeleton";

const FileEditor = lazy(() => import("./FileEditor").then((module) => ({ default: module.FileEditor })));

const collapsedRows = 12;

const signs: Readonly<Record<Exclude<DiffRow["kind"], "gap">, string>> = { context: " ", add: "+", remove: "-" };

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

interface Highlighted {
  readonly rows: readonly DiffRow[];
  readonly tokens: readonly HighlightedRow[] | null;
}

function useHighlightedRows(rows: readonly DiffRow[], path: string | null): readonly HighlightedRow[] | null {
  const [highlighted, setHighlighted] = useState<Highlighted | null>(null);
  useEffect(() => {
    if (!path) return;
    let active = true;
    void import("../diff-highlight").then(({ highlightRows }) => {
      if (active) setHighlighted({ rows, tokens: highlightRows(rows, path) });
    });
    return () => {
      active = false;
    };
  }, [rows, path]);
  return highlighted?.rows === rows ? highlighted.tokens : null;
}

function Row({ row, tokens }: { readonly row: DiffRow; readonly tokens: HighlightedRow }) {
  if (row.kind === "gap") {
    return (
      <tr className={styles.gap}>
        <td colSpan={4}>⋯ {plural(row.hidden, "unchanged line")}</td>
      </tr>
    );
  }
  return (
    <tr className={styles.row} data-kind={row.kind}>
      <td className={styles.number}>{row.oldLine ?? ""}</td>
      <td className={styles.number}>{row.newLine ?? ""}</td>
      <td className={styles.sign}>{signs[row.kind]}</td>
      <td className={styles.code}>
        {tokens
          ? tokens.map((token, index) => (
              <span key={index} style={token.style}>
                {token.text}
              </span>
            ))
          : row.text}
      </td>
    </tr>
  );
}

interface DiffViewProps {
  readonly event: TaskEvent;
  readonly path: string | null;
  readonly describe?: (added: number, removed: number) => readonly SummaryPart[] | null;
}

export function DiffView({ event, path, describe }: DiffViewProps) {
  const openFileAt = useContext(OpenFileContext);
  const [expanded, setExpanded] = useState(false);
  const [editing, setEditing] = useState(false);
  const diff = useMemo(() => parseDiff(event.text), [event.text]);
  const reveal = useMemo(() => ({ line: diff.firstChange, nonce: 0 }), [diff.firstChange]);
  const openInTab = path && openFileAt ? () => openFileAt(path, diff.firstChange) : null;
  const hidden = diff.rows.length - collapsedRows;
  const shown = useMemo(() => (expanded || hidden <= 0 ? diff.rows : diff.rows.slice(0, collapsedRows)), [diff.rows, expanded, hidden]);
  const highlighted = useHighlightedRows(shown, path);
  const summary = describe?.(diff.added, diff.removed);

  return (
    <div className={styles.output}>
      <span className={styles.elbow}>⎿</span>
      <div className={styles.body}>
        <div className={styles.summary}>
          {summary?.map((part, index) => (
            <span key={index} className={part.tone && styles[part.tone]}>
              {part.text}
            </span>
          )) ?? (
            <>
              {path && <span className={styles.file}>{basename(path)}</span>}
              <span className={styles.added}>+{diff.added}</span> <span className={styles.removed}>−{diff.removed}</span>
            </>
          )}
          {path && !editing && (
            <span className={styles.actions}>
              {openInTab && (
                <button type="button" className={styles.action} onClick={openInTab} title="Open this file in an editor tab at the change">
                  Open in editor
                </button>
              )}
              <button type="button" className={styles.action} onClick={() => setEditing(true)} title="Edit this file right here">
                Edit here
              </button>
            </span>
          )}
        </div>
        {editing && path ? (
          <Suspense
            fallback={
              <div className={styles.loading}>
                <Skeleton label="Loading editor" lines={4} />
              </div>
            }
          >
            <FileEditor path={path} reveal={reveal} mode={{ kind: "inline", onOpenInTab: openInTab, onClose: () => setEditing(false) }} />
          </Suspense>
        ) : (
        <div className={styles.frame}>
          <table className={styles.table}>
            <tbody>
              {shown.map((row, index) => (
                <Row key={index} row={row} tokens={highlighted?.[index] ?? null} />
              ))}
            </tbody>
          </table>
          {hidden > 0 && (
            <button type="button" className={styles.more} onClick={() => setExpanded(!expanded)}>
              {expanded ? "Show less" : `Show ${plural(hidden, "more line")}`}
            </button>
          )}
        </div>
        )}
      </div>
    </div>
  );
}
