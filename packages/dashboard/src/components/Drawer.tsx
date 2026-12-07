import type { ReactNode } from "react";
import { useClosing } from "../closing";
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
  const { closing, close, onAnimationEnd } = useClosing(onClose);
  useEscape(close);

  return (
    <>
      <button type="button" className={styles.scrim} data-closing={closing} aria-label="Close" onClick={close} />
      <aside
        className={styles.drawer}
        data-agent={agent}
        data-closing={closing}
        role="dialog"
        aria-modal="true"
        onAnimationEnd={onAnimationEnd}
      >
        <header className={styles.head}>
          <div>
            {eyebrow && <span className={styles.eyebrow}>{eyebrow}</span>}
            <h2 className={styles.title}>{title}</h2>
          </div>
          <button type="button" className={styles.close} onClick={close}>
            Close
          </button>
        </header>
        <div className={styles.body}>{children}</div>
      </aside>
    </>
  );
}
