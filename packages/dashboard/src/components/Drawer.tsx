import { type ReactNode, useId } from "react";
import { Overlay } from "./Overlay";
import styles from "./Drawer.module.css";

interface DrawerProps {
  readonly title: ReactNode;
  readonly eyebrow?: ReactNode;
  readonly agent?: string;
  readonly onClose: () => void;
  readonly children: ReactNode;
}

export function Drawer({ title, eyebrow, agent, onClose, children }: DrawerProps) {
  const titleId = useId();
  return (
    <Overlay className={styles.drawer} agent={agent} labelledBy={titleId} onClose={onClose}>
      {(close) => (
        <>
          <header className={styles.head}>
            <div>
              {eyebrow && <span className={styles.eyebrow}>{eyebrow}</span>}
              <h2 id={titleId} className={styles.title}>{title}</h2>
            </div>
            <button type="button" className={styles.close} onClick={close}>
              Close
            </button>
          </header>
          <div className={styles.body}>{children}</div>
        </>
      )}
    </Overlay>
  );
}
