import { TimeAgo } from "./TimeLabels";
import { useCallback, useState } from "react";
import { type Project, api } from "../api";
import { openProject } from "../startup";
import { desktop } from "../desktop";
import { useRetryableLoad } from "../hooks";
import { LoadError } from "./LoadError";
import { Drawer } from "./Drawer";
import styles from "./ProjectSwitcher.module.css";

interface ProjectSwitcherProps {
  readonly project: Project;
  readonly running: number;
  readonly canLeave: () => boolean;
  readonly onSwitched: () => void;
  readonly onCloseProject: () => void;
  readonly onClose: () => void;
}

export function ProjectSwitcher({ project, running, canLeave, onSwitched, onCloseProject, onClose }: ProjectSwitcherProps) {
  const [recent, setRecent] = useState<Project[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const acceptProjects = useCallback((projects: Project[]) => {
    setRecent(projects.filter((candidate) => candidate.path !== project.path));
  }, [project.path]);
  const recentRetry = useRetryableLoad(api.projects, acceptProjects, project.path);

  const open = (path: string): void => {
    if (!canLeave()) return;
    setBusy(true);
    setError(null);
    openProject(path).then((opened) => (opened ? onSwitched() : setBusy(false)), (cause: unknown) => {
      setError(cause instanceof Error ? cause.message : String(cause));
      setBusy(false);
    });
  };

  const browse = async (): Promise<void> => {
    const folder = await desktop?.chooseFolder("Open a project folder");
    if (folder) open(folder);
  };

  return (
    <Drawer title="Switch project" eyebrow={project.path} onClose={onClose}>
      {running > 0 && (
        <p className={styles.notice}>
          {running === 1 ? "1 task is" : `${running} tasks are`} running here. Work keeps going after you switch, and any question an agent asks waits until you come back.
        </p>
      )}

      {desktop && (
        <button type="button" className={styles.browse} onClick={() => void browse()} disabled={busy}>
          Open folder…
        </button>
      )}

      {error && <p className={styles.error}>{error}</p>}

      <h3 className={styles.heading}>Recent</h3>
      <LoadError label="recent projects" retry={recentRetry} />
      {!recentRetry && recent.length === 0 && <p className={styles.muted}>No other recent projects.</p>}
      <ul className={styles.list}>
        {recent.map((candidate) => (
          <li key={candidate.path}>
            <button type="button" className={styles.project} onClick={() => open(candidate.path)} disabled={busy}>
              <strong>{candidate.name}</strong>
              <em><TimeAgo at={candidate.lastOpenedAt} /></em>
              <span>{candidate.path}</span>
            </button>
          </li>
        ))}
      </ul>

      <button type="button" className={styles.leave} onClick={onCloseProject} disabled={busy}>
        Close project
      </button>
    </Drawer>
  );
}
