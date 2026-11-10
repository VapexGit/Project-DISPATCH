import { useMemo, useState } from "react";
import type { TaskEvent } from "../api";
import type { SummaryPart } from "../cli";
import { type DiffRow, parseDiff } from "../diff";
import styles from "./DiffView.module.css";

const collapsedRows = 12;

const signs: Readonly<Record<Exclude<DiffRow["kind"], "gap">, string>> = { context: " ", add: "+", remove: "-" };

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

function Row({ row }: { readonly row: DiffRow }) {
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
      <td className={styles.code}>{row.text}</td>
    </tr>
  );
}

interface DiffViewProps {
  readonly event: TaskEvent;
  readonly describe?: (added: number, removed: number) => readonly SummaryPart[] | null;
}

export function DiffView({ event, describe }: DiffViewProps) {
  const [expanded, setExpanded] = useState(false);
  const diff = useMemo(() => parseDiff(event.text), [event.text]);
  const hidden = diff.rows.length - collapsedRows;
  const shown = expanded || hidden <= 0 ? diff.rows : diff.rows.slice(0, collapsedRows);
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
              <span className={styles.added}>+{diff.added}</span> <span className={styles.removed}>−{diff.removed}</span>
            </>
          )}
        </div>
        <div className={styles.frame}>
          <table className={styles.table}>
            <tbody>
              {shown.map((row, index) => (
                <Row key={index} row={row} />
              ))}
            </tbody>
          </table>
          {hidden > 0 && (
            <button type="button" className={styles.more} onClick={() => setExpanded(!expanded)}>
              {expanded ? "Show less" : `Show ${plural(hidden, "more line")}`}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
