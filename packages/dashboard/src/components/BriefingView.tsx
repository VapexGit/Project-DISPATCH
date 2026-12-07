import { useEffect, useState } from "react";
import { api } from "../api";
import styles from "./EditorViews.module.css";
import { Skeleton } from "./Skeleton";

export function BriefingView() {
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = (): void => {
    api.briefing().then(
      (briefing) => setText(briefing.text),
      (cause: unknown) => setError(String(cause)),
    );
  };

  useEffect(load, []);

  return (
    <div className={styles.view}>
      <header className={styles.toolbar}>
        <span className={styles.meta}>
          Sent to every agent session: as MCP server instructions, through the get_workflow tool, and at the top of each delegated task.
        </span>
        <span className={styles.grow} />
        <button type="button" className={styles.action} onClick={load}>
          Reload
        </button>
      </header>
      {error && <div className={styles.banner} data-tone="error">{error}</div>}
      <div className={styles.scroll}>
        <div className={styles.column}>
          {text === null ? !error && <Skeleton label="Loading briefing" lines={9} /> : <pre className={styles.briefing}>{text}</pre>}
        </div>
      </div>
    </div>
  );
}
