import { useEffect, useState } from "react";
import { type Access, api } from "../api";
import { allowedLabel } from "../approvals";
import styles from "./SettingsPanel.module.css";

export function AlwaysAllowed() {
  const [entries, setEntries] = useState<readonly string[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const show = (access: Access): void => setEntries(access.alwaysAllowed);
  const fail = (cause: unknown): void => setError(cause instanceof Error ? cause.message : String(cause));

  useEffect(() => {
    api.access().then(show, fail);
  }, []);

  const forget = (entry: string): void => {
    setError(null);
    api.forgetApproval(entry).then(show, fail);
  };

  return (
    <>
      {entries !== null && entries.length > 0 && (
        <ul className={styles.allowed}>
          {entries.map((entry) => (
            <li key={entry}>
              <code title={allowedLabel(entry)}>{allowedLabel(entry)}</code>
              <button type="button" className={styles.forget} onClick={() => forget(entry)}>
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className={styles.note}>
        {entries !== null && entries.length === 0 ? "Nothing yet. " : ""}With full access off, the agents ask before they run a command or a tool. Each
        thing you answer Always allow is listed here. Full access is the switch beside the model picker in every prompt bar.
      </p>
      {error && (
        <p className={styles.note} role="alert">
          {error}
        </p>
      )}
    </>
  );
}
