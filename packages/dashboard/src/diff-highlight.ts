import { Language, LanguageSupport, type TagStyle } from "@codemirror/language";
import { highlightCode, tagHighlighter } from "@lezer/highlight";
import type { CSSProperties } from "react";
import type { DiffRow } from "./diff";
import { highlight, languageFor } from "./editor";

export interface Token {
  readonly text: string;
  readonly style: CSSProperties | undefined;
}

export type HighlightedRow = readonly Token[] | null;

const specStyles: readonly CSSProperties[] = highlight.specs.map(styleOf);

const specHighlighter = tagHighlighter(highlight.specs.map((spec, index) => ({ tag: spec.tag, class: String(index) })));

function styleOf(spec: TagStyle): CSSProperties {
  return Object.fromEntries(Object.entries(spec).filter(([key]) => key !== "tag"));
}

function styleFor(classes: string): CSSProperties | undefined {
  if (!classes) return undefined;
  return Object.assign({}, ...classes.split(" ").map((index) => specStyles[Number(index)]));
}

function parserFor(path: string): Language["parser"] | null {
  const support = languageFor(path);
  if (support instanceof LanguageSupport) return support.language.parser;
  return support instanceof Language ? support.parser : null;
}

function highlightLines(code: readonly string[], parser: Language["parser"]): readonly (readonly Token[])[] {
  const text = code.join("\n");
  let line: Token[] = [];
  const lines = [line];
  highlightCode(
    text,
    parser.parse(text),
    specHighlighter,
    (part, classes) => line.push({ text: part, style: styleFor(classes) }),
    () => {
      line = [];
      lines.push(line);
    },
  );
  return lines;
}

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
