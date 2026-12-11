import { useState } from "react";
import { api, type CodexAccount } from "../api";
import styles from "./StatusBar.module.css";

export function CodexAccountControls({ active, onChanged }: { active: CodexAccount; onChanged: () => void }) {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");

  async function perform(action: () => Promise<CodexAccount>, success = "") {
    setBusy(true);
    setNotice("");
    try {
      await action();
      onChanged();
      setNotice(success);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <select
        className={styles.item}
        aria-label="Codex account"
        value={active}
        disabled={busy}
        onChange={(event) => {
          const account = event.currentTarget.value === "second" ? "second" : "main";
          void perform(() => api.useCodexAccount(account));
        }}
      >
        <option value="main">Codex: Main</option>
        <option value="second">Codex: Second</option>
      </select>
      <button type="button" className={styles.item} disabled={busy} onClick={() => void perform(() => api.signInCodexAccount(active), "Complete Codex sign-in in the terminal.")}>
        Sign in to Codex
      </button>
      {notice && <span className={styles.item} role="status">{notice}</span>}
    </>
  );
}
