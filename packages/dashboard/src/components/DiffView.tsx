import { useContext, useEffect, useMemo, useRef, useState } from "react";
import type { TaskEvent } from "../api";
import type { SummaryPart } from "../cli";
import { type DiffRow, parseDiff } from "../diff";
import type { HighlightedRow } from "../diff-highlight";
import { OpenFileContext } from "../file-actions";
import { useToolDetails } from "../tool-details";
import { basename } from "../format";
import styles from "./DiffView.module.css";
import { Skeleton } from "./Skeleton";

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
  readonly codePath?: string | null;
  readonly describe?: (added: number, removed: number) => readonly SummaryPart[] | null;
}

export function DiffView({ event, path, codePath = path, describe }: DiffViewProps) {
  const files = useContext(OpenFileContext);
  const [expanded, setExpanded] = useToolDetails();
  const slot = useRef<HTMLDivElement>(null);
  const editing = files?.host != null && files.host === slot.current;
  const detach = files?.detach;
  useEffect(() => {
    const host = slot.current;
    return () => {
      if (host) detach?.(host);
    };
  }, [detach]);
  const diff = useMemo(() => parseDiff(event.text), [event.text]);

  const hidden = diff.rows.length - collapsedRows;
  const shown = useMemo(() => (expanded || hidden <= 0 ? diff.rows : diff.rows.slice(0, collapsedRows)), [diff.rows, expanded, hidden]);
  const highlighted = useHighlightedRows(shown, codePath);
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
          {path && files && !editing && (
            <span className={styles.actions}>
              <button type="button" className={styles.action} onClick={() => files.open(path, diff.firstChange)} title="Open this file in an editor tab at the change">
                Open in editor
              </button>
              <button type="button" className={styles.action} onClick={() => slot.current && files.edit(path, diff.firstChange, slot.current)} title="Edit this file right here">
                Edit here
              </button>
            </span>
          )}
        </div>
        <div ref={slot} className={styles.slot} hidden={!editing} />
        {editing ? (
          <div className={styles.loading}>
            <Skeleton label="Loading editor" lines={4} />
          </div>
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
