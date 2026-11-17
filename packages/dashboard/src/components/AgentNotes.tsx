import { useEffect, useState } from "react";
import { api } from "../api";
import styles from "./SettingsPanel.module.css";

function messageOf(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

export function AgentNotes() {
  const [text, setText] = useState<string | null>(null);
  const [saved, setSaved] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.notes().then(
      (notes) => {
        setText(notes.text);
        setSaved(notes.text);
      },
      (cause: unknown) => setError(messageOf(cause)),
    );
  }, []);

  const save = async (): Promise<void> => {
    if (text === null) return;
    setSaving(true);
    setError(null);
    try {
      setSaved((await api.saveNotes(text)).text);
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setSaving(false);
    }
  };

  const unchanged = text === saved;
  return (
    <>
      <textarea
        className={styles.notes}
        rows={10}
        value={text ?? ""}
        disabled={text === null}
        placeholder="How things work on this machine, for example: to let Roblox Studio upload from a folder, add it to approvedUploadDirectories in %LOCALAPPDATA%\Roblox\AssistantSettings\<id>.json"
        onChange={(event) => setText(event.target.value)}
        aria-label="Agent notes"
      />
      <button type="button" className={styles.saveNotes} disabled={text === null || unchanged || saving} onClick={() => void save()}>
        {saving ? "Saving" : unchanged ? "Saved" : "Save notes"}
      </button>
      <p className={styles.note}>Every Claude and Codex session gets these notes in its briefing, in every project. Sessions that start after you save get the change.</p>
      {error && <p className={styles.note} role="alert">{error}</p>}
    </>
  );
}
