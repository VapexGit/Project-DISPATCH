export type DiffRow =
  | { readonly kind: "gap"; readonly hidden: number }
  | {
      readonly kind: "context" | "add" | "remove";
      readonly oldLine: number | null;
      readonly newLine: number | null;
      readonly text: string;
    };

export interface ParsedDiff {
  readonly rows: readonly DiffRow[];
  readonly added: number;
  readonly removed: number;
  readonly firstChange: number;
}

const hunkHeader = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/;

export function parseDiff(text: string): ParsedDiff {
  const rows: DiffRow[] = [];
  let oldLine = 1;
  let newLine = 1;
  let added = 0;
  let removed = 0;
  let firstChange: number | null = null;

  for (const line of text.split(/\r?\n/)) {
    const header = hunkHeader.exec(line);
    if (header) {
      const oldStart = Number(header[1]);
      if (oldStart > oldLine) rows.push({ kind: "gap", hidden: oldStart - oldLine });
      oldLine = Math.max(oldStart, 1);
      newLine = Math.max(Number(header[2]), 1);
      continue;
    }
    if (line.startsWith("\\")) continue;
    const sign = line.charAt(0);
    const content = line.slice(1);
    if (firstChange === null && (sign === "+" || sign === "-")) firstChange = newLine;
    if (sign === "+") {
      rows.push({ kind: "add", oldLine: null, newLine: newLine++, text: content });
      added++;
    } else if (sign === "-") {
      rows.push({ kind: "remove", oldLine: oldLine++, newLine: null, text: content });
      removed++;
    } else {
      rows.push({ kind: "context", oldLine: oldLine++, newLine: newLine++, text: content });
    }
  }

  return { rows, added, removed, firstChange: firstChange ?? 1 };
}
