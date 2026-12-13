import styles from "./EditorViews.module.css";

export function LoadError({ label, retry }: { readonly label: string; readonly retry: (() => void) | "loading" | null }) {
  if (retry === "loading") return <div className={styles.banner} role="status">Loading {label}…</div>;
  if (!retry) return null;
  return (
    <div className={styles.banner} data-tone="error" role="status">
      Could not load {label}.
      <button type="button" className={styles.inlineAction} onClick={retry}>
        Retry
      </button>
    </div>
  );
}
