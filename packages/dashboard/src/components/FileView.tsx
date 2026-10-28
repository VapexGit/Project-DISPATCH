import { useEffect, useState } from "react";
import { type FileContent, api } from "../api";
import { ago } from "../format";
import type { FileChange } from "./ExplorerView";
import styles from "./EditorViews.module.css";

interface FileViewProps {
  readonly path: string;
  readonly revision: number;
  readonly change: FileChange | undefined;
  readonly now: number;
}

export function FileView({ path, revision, change, now }: FileViewProps) {
  const [file, setFile] = useState<FileContent | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    api.file(path).then(
      (content) => {
        if (!active) return;
        setFile(content);
        setError(null);
      },
      (cause: unknown) => active && setError(cause instanceof Error ? cause.message : String(cause)),
    );
    return () => {
      active = false;
    };
  }, [path, revision]);

  const segments = path.split("/");
  const lines = file?.content?.split("\n") ?? [];

  return (
    <div className={styles.view} {...(change ? { "data-agent": change.agent } : {})}>
      <header className={styles.toolbar}>
        <span className={styles.breadcrumbs}>
          {segments.map((segment, index) => (
            <span key={`${segment}-${index}`} data-last={index === segments.length - 1}>
              {segment}
            </span>
          ))}
        </span>
        <span className={styles.grow} />
        {file && <span className={styles.meta}>{lines.length} lines · {(file.size / 1024).toFixed(1)} KB · read-only</span>}
      </header>
      {change && (
        <div className={styles.banner} data-tone="agent">
          {change.agent} {change.mark === "A" ? "created" : change.mark === "D" ? "deleted" : "changed"} this file {ago(change.at, now)}
        </div>
      )}
      {error && <div className={styles.banner} data-tone="error">{error}</div>}
      {file?.binary && <div className={styles.empty}>This is a binary file.</div>}
      {file?.truncated && <div className={styles.banner}>Showing the first 1 MB.</div>}
      {file && !file.binary && (
        <div className={styles.scroll}>
          <pre className={styles.code}>
            {lines.map((line, index) => (
              <span key={index} className={styles.line}>
                <span className={styles.lineNumber}>{index + 1}</span>
                <span>{line || " "}</span>
              </span>
            ))}
          </pre>
        </div>
      )}
    </div>
  );
}
