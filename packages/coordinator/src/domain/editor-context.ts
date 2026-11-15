import { z } from "zod";

export const maxSelectionChars = 20_000;

export const editorContextSchema = z
  .object({
    path: z.string().trim().min(1).max(1024),
    selection: z
      .object({
        startLine: z.number().int().positive(),
        endLine: z.number().int().positive(),
        text: z.string().max(2_000_000),
      })
      .refine(({ startLine, endLine }) => endLine >= startLine, "endLine must not be before startLine")
      .nullable(),
  })
  .nullable();

export type EditorContext = z.infer<typeof editorContextSchema>;

function fenceFor(text: string): string {
  const longestRun = Math.max(2, ...[...text.matchAll(/`+/g)].map((match) => match[0].length));
  return "`".repeat(longestRun + 1);
}

function lineRange(startLine: number, endLine: number): string {
  return startLine === endLine ? `line ${startLine}` : `lines ${startLine}-${endLine}`;
}

function describeEditor({ path, selection }: NonNullable<EditorContext>): string {
  const opened = `The user has ${path} open in the Dispatch editor`;
  if (!selection) return `${opened}.`;
  const selected = `${opened}, with ${lineRange(selection.startLine, selection.endLine)} selected`;
  if (selection.text.length > maxSelectionChars) return `${selected}. The selection is too long to include, so read those lines from the file.`;
  const fence = fenceFor(selection.text);
  return `${selected}:\n${fence}\n${selection.text}\n${fence}`;
}

export function withEditorContext(prompt: string, editor: EditorContext): string {
  if (!editor) return prompt;
  const context = describeEditor(editor);
  return prompt ? `${prompt}\n\n${context}` : context;
}
