import type { EditorState } from "@codemirror/state";

export interface SelectedLines {
  readonly startLine: number;
  readonly endLine: number;
  readonly text: string;
}

export interface EditorContext {
  readonly path: string;
  readonly selection: SelectedLines | null;
}

export function selectionOf(state: EditorState): SelectedLines | null {
  const { from, to } = state.selection.main;
  if (from === to) return null;
  const endsAtLineStart = state.doc.lineAt(to).from === to;
  return {
    startLine: state.doc.lineAt(from).number,
    endLine: state.doc.lineAt(endsAtLineStart ? to - 1 : to).number,
    text: state.doc.sliceString(from, to),
  };
}

export function sameSelection(a: SelectedLines | null, b: SelectedLines | null): boolean {
  if (a === null || b === null) return a === b;
  return a.startLine === b.startLine && a.endLine === b.endLine && a.text === b.text;
}

export function contextLabel({ path, selection }: EditorContext): string {
  const name = path.split("/").at(-1) ?? path;
  if (!selection) return name;
  return selection.startLine === selection.endLine ? `${name}:${selection.startLine}` : `${name}:${selection.startLine}-${selection.endLine}`;
}
