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
