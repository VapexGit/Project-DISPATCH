import type { ReactNode } from "react";
import styles from "./ChatPanel.module.css";

interface ChatPanelProps {
  readonly width: number;
  readonly inSession: boolean;
  readonly onNewChat: () => void;
  readonly onClose: () => void;
  readonly children: ReactNode;
}

export function ChatPanel({ width, inSession, onNewChat, onClose, children }: ChatPanelProps) {
  return (
    <aside className={styles.panel} style={{ width }} aria-label="Chat">
      <header className={styles.header}>
        <span className={styles.title}>Chat</span>
        <span className={styles.grow} />
        {inSession && (
          <button type="button" className={styles.action} onClick={onNewChat}>
            New chat
          </button>
        )}
        <button type="button" className={styles.close} onClick={onClose} aria-label="Hide chat" title="Hide chat">
          ×
        </button>
      </header>
      <div className={styles.body}>{children}</div>
    </aside>
  );
}

export function ChatIntro() {
  return (
    <p className={styles.intro}>
      Ask about the open file. Each message tells the agent which file you have open and the lines you selected, shown as the chip above the prompt. Click the chip to leave it out.
    </p>
  );
}
