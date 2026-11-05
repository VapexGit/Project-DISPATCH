import type { TaskEvent } from "./api";

export type FileMark = "A" | "M" | "D";

export interface ChangedFile {
  readonly path: string;
  readonly mark: FileMark;
}

export function fileMark(event: TaskEvent): FileMark {
  const title = event.title?.toLowerCase();
  return title === "add" ? "A" : title === "delete" ? "D" : "M";
}

export function changedFiles(events: readonly TaskEvent[]): ChangedFile[] {
  const marks = new Map<string, FileMark>();
  for (const event of events) {
    if (event.kind !== "file" || !event.text) continue;
    const mark = fileMark(event);
    marks.set(event.text, marks.get(event.text) === "A" && mark === "M" ? "A" : mark);
  }
  return [...marks].map(([path, mark]) => ({ path, mark })).sort((a, b) => a.path.localeCompare(b.path));
}
