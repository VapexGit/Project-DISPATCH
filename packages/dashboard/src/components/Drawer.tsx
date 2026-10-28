import type { ReactNode } from "react";
import { useEscape } from "../hooks";
import styles from "./Drawer.module.css";

interface DrawerProps {
  readonly title: ReactNode;
  readonly eyebrow?: ReactNode;
  readonly agent?: string;
  readonly onClose: () => void;
  readonly children: ReactNode;
}

export function Drawer({ title, eyebrow, agent, onClose, children }: DrawerProps) {
  useEscape(onClose);

  return (
    <>
      <button type="button" className={styles.scrim} aria-label="Close" onClick={onClose} />
      <aside className={styles.drawer} data-agent={agent} role="dialog" aria-modal="true">
        <header className={styles.head}>
          <div>
            {eyebrow && <span className={styles.eyebrow}>{eyebrow}</span>}
            <h2 className={styles.title}>{title}</h2>
          </div>
          <button type="button" className={styles.close} onClick={onClose}>
            Close
          </button>
        </header>
        <div className={styles.body}>{children}</div>
      </aside>
    </>
  );
}
