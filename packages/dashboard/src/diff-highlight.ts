import { type Token, highlightLines, parserFor } from "./code-highlight";
import type { DiffRow } from "./diff";

export type HighlightedRow = readonly Token[] | null;

export function highlightRows(rows: readonly DiffRow[], path: string): readonly HighlightedRow[] | null {
  const parser = parserFor(path);
  if (!parser) return null;
  const isNew = (row: DiffRow): boolean => row.kind === "context" || row.kind === "add";
  const isOld = (row: DiffRow): boolean => row.kind === "context" || row.kind === "remove";
  const textOf = (row: DiffRow): string => (row.kind === "gap" ? "" : row.text);
  const newSide = highlightLines(rows.filter(isNew).map(textOf), parser);
  const oldSide = highlightLines(rows.filter(isOld).map(textOf), parser);
  let newIndex = 0;
  let oldIndex = 0;
  return rows.map((row) => {
    if (row.kind === "gap") return null;
    const tokens = isNew(row) ? newSide[newIndex] : oldSide[oldIndex];
    if (isNew(row)) newIndex++;
    if (isOld(row)) oldIndex++;
    return tokens ?? null;
  });
}
