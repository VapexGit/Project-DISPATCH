import { useCallback, useEffect, useRef, useState } from "react";
import { type FileEntry, api } from "../api";
import { Skeleton } from "./Skeleton";
import styles from "./Sidebar.module.css";

export interface FileChange {
  readonly agent: string;
  readonly mark: "A" | "M" | "D";
  readonly at: string;
}

interface ExplorerViewProps {
  readonly projectName: string;
  readonly changes: ReadonlyMap<string, FileChange>;
  readonly revision: number;
  readonly activePath: string | null;
  readonly onOpenFile: (path: string) => void;
}

type Listing = FileEntry[] | "error";

function hasChangeInside(changes: ReadonlyMap<string, FileChange>, dir: string): FileChange | undefined {
  for (const [path, change] of changes) if (path.startsWith(`${dir}/`)) return change;
  return undefined;
}

export function ExplorerView({ projectName, changes, revision, activePath, onOpenFile }: ExplorerViewProps) {
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set([""]));
  const [listings, setListings] = useState<ReadonlyMap<string, Listing>>(new Map());
  const expandedRef = useRef(expanded);
  expandedRef.current = expanded;

  const load = useCallback((path: string) => {
    api.files(path).then(
      (entries) => setListings((current) => new Map(current).set(path, entries)),
      () => setListings((current) => new Map(current).set(path, "error")),
    );
  }, []);

  useEffect(() => {
    for (const path of expandedRef.current) load(path);
  }, [revision, load]);

  const toggle = (path: string): void => {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(path)) next.delete(path);
      else {
        next.add(path);
        load(path);
      }
      return next;
    });
  };

  const collapseAll = (): void => setExpanded(new Set([""]));

  const renderDir = (path: string, depth: number) => {
    const listing = listings.get(path);
    if (!listing) {
      return (
        <div className={styles.note} style={{ paddingLeft: depth * 12 + 22 }}>
          <Skeleton label="Loading folder" lines={2} />
        </div>
      );
    }
    if (listing === "error") return <div className={styles.note} style={{ paddingLeft: depth * 12 + 22 }}>Could not read this folder</div>;
    if (listing.length === 0) return <div className={styles.note} style={{ paddingLeft: depth * 12 + 22 }}>Empty</div>;

    return listing.map((entry) => {
      const open = expanded.has(entry.path);
      const change = entry.type === "file" ? changes.get(entry.path) : hasChangeInside(changes, entry.path);
      return (
        <div key={entry.path}>
          <button
            type="button"
            className={styles.row}
            data-active={entry.path === activePath}
            data-agent={change?.agent}
            data-changed={Boolean(change)}
            style={{ paddingLeft: depth * 12 + 8 }}
            onClick={() => (entry.type === "dir" ? toggle(entry.path) : onOpenFile(entry.path))}
            title={entry.path}
          >
            <span className={styles.chevron}>{entry.type === "dir" ? (open ? "▾" : "▸") : ""}</span>
            <span className={styles.fileIcon} data-type={entry.type} data-ext={entry.name.split(".").at(-1)?.toLowerCase()} />
            <span className={styles.name}>{entry.name}</span>
            {change && <span className={styles.mark}>{entry.type === "file" ? change.mark : "●"}</span>}
          </button>
          {entry.type === "dir" && open && renderDir(entry.path, depth + 1)}
        </div>
      );
    });
  };

  return (
    <div className={styles.view}>
      <header className={styles.header}>
        <span className={styles.heading}>Explorer</span>
        <div className={styles.tools}>
          <button type="button" title="Refresh" onClick={() => expanded.forEach(load)}>
            ↻
          </button>
          <button type="button" title="Collapse all" onClick={collapseAll}>
            ⊟
          </button>
        </div>
      </header>
      <div className={styles.section}>{projectName}</div>
      <div className={styles.scroll}>{renderDir("", 0)}</div>
    </div>
  );
}
