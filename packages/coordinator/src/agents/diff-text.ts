export interface DiffHunk {
  readonly oldStart: number;
  readonly oldLines: number;
  readonly newStart: number;
  readonly newLines: number;
  readonly lines: readonly string[];
}

export function hunksToDiff(hunks: readonly DiffHunk[]): string {
  return hunks
    .map((hunk) => `@@ -${hunk.oldStart},${hunk.oldLines} +${hunk.newStart},${hunk.newLines} @@\n${hunk.lines.join("\n")}`)
    .join("\n");
}

export function wholeFileDiff(content: string, change: "add" | "delete"): string {
  if (!content) return "";
  const lines = content.replace(/\r?\n$/, "").split(/\r?\n/);
  const sign = change === "add" ? "+" : "-";
  const range = `1,${lines.length}`;
  const header = change === "add" ? `@@ -0,0 +${range} @@` : `@@ -${range} +0,0 @@`;
  return [header, ...lines.map((line) => sign + line)].join("\n");
}

function commonEdge(a: readonly string[], b: readonly string[], fromEnd: boolean, limit: number): number {
  let count = 0;
  while (count < limit) {
    const left = fromEnd ? a[a.length - 1 - count] : a[count];
    const right = fromEnd ? b[b.length - 1 - count] : b[count];
    if (left !== right) break;
    count++;
  }
  return count;
}

export function replacementDiff(oldText: string, newText: string, fileText: string | null): string {
  const text = fileText?.replace(/\r\n/g, "\n") ?? "";
  const at = newText ? text.indexOf(newText) : -1;
  if (at < 0) return "";
  const start = text.slice(0, at).split("\n").length;
  const oldLines = oldText.split("\n");
  const newLines = newText.split("\n");
  const shortest = Math.min(oldLines.length, newLines.length);
  const head = commonEdge(oldLines, newLines, false, shortest);
  const tail = commonEdge(oldLines, newLines, true, shortest - head);
  const lines = [
    ...oldLines.slice(0, head).map((line) => ` ${line}`),
    ...oldLines.slice(head, oldLines.length - tail).map((line) => `-${line}`),
    ...newLines.slice(head, newLines.length - tail).map((line) => `+${line}`),
    ...oldLines.slice(oldLines.length - tail).map((line) => ` ${line}`),
  ];
  return hunksToDiff([{ oldStart: start, oldLines: oldLines.length, newStart: start, newLines: newLines.length, lines }]);
}
