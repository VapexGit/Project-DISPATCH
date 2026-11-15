import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "./api";
import { WelcomeScreen } from "./components/WelcomeScreen";
import { Workspace } from "./Workspace";
import { useCoordinator, useSettings } from "./hooks";
import { LiveContext } from "./live";
import type { StartupTarget } from "./startup";
import { Transcriber } from "./transcriber";
import styles from "./App.module.css";

export function App({ startup }: { readonly startup: StartupTarget | null }) {
  const coordinator = useCoordinator();
  const settings = useSettings();
  const { status, online, refresh } = coordinator;
  const onOpened = useCallback(() => void refresh(), [refresh]);
  const [opening, setOpening] = useState(startup);
  const [openedFile, setOpenedFile] = useState<{ readonly project: string; readonly file: string } | null>(null);
  const [startError, setStartError] = useState<string | null>(null);
  const started = useRef(false);
  const [transcriber] = useState(() => new Transcriber());
  const projectOpen = Boolean(status?.project);

  useEffect(() => {
    if (!projectOpen) return;
    transcriber.preload();
    return () => transcriber.dispose();
  }, [transcriber, projectOpen]);

  useEffect(() => {
    if (!opening || !status || started.current) return;
    started.current = true;
    if (opening.onlyIfNoProject && status.project) return setOpening(null);
    api
      .openProject(opening.folder)
      .then(
        (project) => {
          if (opening.file) setOpenedFile({ project: project.path, file: opening.file });
          return refresh();
        },
        (cause: unknown) => setStartError(`Could not open ${opening.folder}: ${cause instanceof Error ? cause.message : String(cause)}`),
      )
      .finally(() => setOpening(null));
  }, [opening, status, refresh]);

  if (opening) {
    return <div className={styles.boot}>{online ? `Opening ${opening.file ?? opening.folder}…` : "Dispatch can't reach the coordinator."}</div>;
  }

  if (!status) {
    return <div className={styles.boot}>{online ? "Starting Dispatch…" : "Dispatch can't reach the coordinator."}</div>;
  }

  if (!status.project) return <WelcomeScreen onOpened={onOpened} startError={startError} />;

  return (
    <LiveContext.Provider value={coordinator.live}>
      <Workspace key={status.project.path} project={status.project} coordinator={coordinator} settings={settings} transcriber={transcriber} initialFile={openedFile?.project === status.project.path ? openedFile.file : null} />
    </LiveContext.Provider>
  );
}
