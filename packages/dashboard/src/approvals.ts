export function allowedLabel(entry: string): string {
  const split = entry.indexOf(":");
  const kind = entry.slice(0, split);
  const subject = entry.slice(split + 1);
  if (kind === "command") return `Run ${subject}`;
  if (kind === "edit") return `Edit ${subject.split("|").join(", ")}`;
  return `Use ${subject}`;
}
