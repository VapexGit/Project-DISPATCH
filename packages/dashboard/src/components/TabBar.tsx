import type { MouseEvent } from "react";
import type { TaskStatus } from "../api";
import { StatusIcon } from "./StatusIcon";
import styles from "./TabBar.module.css";

export interface TabInfo {
  readonly key: string;
  readonly label: string;
  readonly closable: boolean;
  readonly agent?: string;
  readonly status?: TaskStatus;
  readonly italic?: boolean;
  readonly dirty?: boolean;
  readonly waiting?: boolean;
}

interface TabBarProps {
  readonly tabs: readonly TabInfo[];
  readonly activeKey: string;
  readonly onActivate: (key: string) => void;
  readonly onClose: (key: string) => void;
}

export function TabBar({ tabs, activeKey, onActivate, onClose }: TabBarProps) {
  const onAuxClick = (event: MouseEvent, tab: TabInfo): void => {
    if (event.button === 1 && tab.closable) onClose(tab.key);
  };

  return (
    <div className={styles.bar} role="tablist">
      {tabs.map((tab) => (
        <div
          key={tab.key}
          role="tab"
          tabIndex={0}
          aria-selected={tab.key === activeKey}
          className={styles.tab}
          data-agent={tab.agent}
          data-italic={tab.italic ?? false}
          onClick={() => onActivate(tab.key)}
          onKeyDown={(event) => event.key === "Enter" && onActivate(tab.key)}
          onAuxClick={(event) => onAuxClick(event, tab)}
          title={tab.label}
        >
          {tab.status && <StatusIcon status={tab.status} />}
          {tab.agent && !tab.status && <span className={styles.dot} />}
          <span className={styles.label}>{tab.label}</span>
          {tab.waiting && (
            <span className={styles.waiting} title="Waiting for your answer">
              ?
            </span>
          )}
          {tab.dirty && <span className={styles.dirty} title="Unsaved changes" />}
          {tab.closable && (
            <button
              type="button"
              className={styles.close}
              aria-label={`Close ${tab.label}`}
              onClick={(event) => {
                event.stopPropagation();
                onClose(tab.key);
              }}
            >
              ×
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
