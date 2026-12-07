import { type AnimationEvent, type MouseEvent, useEffect, useRef, useState } from "react";
import type { TaskStatus } from "../api";
import { prefersReducedMotion } from "../closing";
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
  const bar = useRef<HTMLDivElement>(null);
  const [closing, setClosing] = useState<ReadonlySet<string>>(new Set());

  useEffect(() => {
    bar.current
      ?.querySelector('[aria-selected="true"]')
      ?.scrollIntoView({ block: "nearest", inline: "nearest", behavior: prefersReducedMotion() ? "auto" : "smooth" });
  }, [activeKey]);

  useEffect(() => {
    setClosing((current) => {
      const open = new Set(tabs.map((tab) => tab.key));
      const next = new Set([...current].filter((key) => open.has(key)));
      return next.size === current.size ? current : next;
    });
  }, [tabs]);

  const startClose = (tab: TabInfo, element: HTMLElement): void => {
    if (tab.dirty || prefersReducedMotion()) {
      onClose(tab.key);
      return;
    }
    element.style.setProperty("--tab-width", `${element.offsetWidth}px`);
    setClosing((current) => new Set(current).add(tab.key));
  };

  const finishClose = (event: AnimationEvent, tab: TabInfo): void => {
    if (event.target !== event.currentTarget || !closing.has(tab.key)) return;
    setClosing((current) => new Set([...current].filter((key) => key !== tab.key)));
    onClose(tab.key);
  };

  const onAuxClick = (event: MouseEvent<HTMLElement>, tab: TabInfo): void => {
    if (event.button === 1 && tab.closable) startClose(tab, event.currentTarget);
  };

  return (
    <div ref={bar} className={styles.bar} role="tablist">
      {tabs.map((tab) => (
        <div
          key={tab.key}
          role="tab"
          tabIndex={0}
          aria-selected={tab.key === activeKey}
          className={styles.tab}
          data-agent={tab.agent}
          data-italic={tab.italic ?? false}
          data-closing={closing.has(tab.key)}
          onClick={() => onActivate(tab.key)}
          onKeyDown={(event) => event.key === "Enter" && onActivate(tab.key)}
          onAuxClick={(event) => onAuxClick(event, tab)}
          onAnimationEnd={(event) => finishClose(event, tab)}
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
                if (event.currentTarget.parentElement) startClose(tab, event.currentTarget.parentElement);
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
