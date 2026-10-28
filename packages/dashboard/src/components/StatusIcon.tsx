import type { TaskStatus } from "../api";
import styles from "./StatusIcon.module.css";

const glyphs: Readonly<Record<TaskStatus, string>> = {
  queued: "◌",
  running: "",
  succeeded: "✓",
  failed: "✕",
};

export function StatusIcon({ status }: { readonly status: TaskStatus }) {
  return (
    <span className={styles.icon} data-status={status} aria-label={status} title={status}>
      {glyphs[status]}
    </span>
  );
}
