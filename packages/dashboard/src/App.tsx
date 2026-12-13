import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "./api";
import { WelcomeScreen } from "./components/WelcomeScreen";
import { Workspace } from "./Workspace";
import { useCoordinator, useSettings } from "./hooks";
import { LiveContext } from "./live";
import { confirmProject, type StartupTarget } from "./startup";
import { Transcriber } from "./transcriber";
import styles from "./App.module.css";

export function App({ startup }: { readonly startup: StartupTarget | null }) {
  const coordinator = useCoordinator();
  const settings = useSettings();
  const { status, connectionNotice, refresh } = coordinator;
  const onOpened = useCallback(() => void refresh(), [refresh]);
  const [opening, setOpening] = useState(startup);
  const [openedFile, setOpenedFile] = useState<{ readonly project: string; readonly file: string } | null>(null);
  const [startError, setStartError] = useState<string | null>(null);
  const started = useRef(false);
  const [transcriber] = useState(() => new Transcriber());
  const projectOpen = Boolean(status?.project);

  useEffect(() => {
    if (!projectOpen) return;
    return () => transcriber.dispose();
  }, [transcriber, projectOpen]);

  useEffect(() => {
    if (!opening || !status || started.current) return;
    started.current = true;
    if (!confirmProject(opening.folder)) return setOpening(null);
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

  if (opening || !status) {
    const message = opening ? `Opening ${opening.file ?? opening.folder}…` : "Starting Dispatch…";
    return <div role="status" className={styles.boot}>{connectionNotice ?? message}</div>;
  }

  if (!status.project) {
    return (
      <>
        {connectionNotice && <div role="status" className={styles.notice}>{connectionNotice}</div>}
        <WelcomeScreen onOpened={onOpened} startError={startError} />
      </>
    );
  }

  return (
    <LiveContext.Provider value={coordinator.live}>
      <Workspace key={status.project.path} project={status.project} coordinator={coordinator} settings={settings} transcriber={transcriber} initialFile={openedFile?.project === status.project.path ? openedFile.file : null} />
    </LiveContext.Provider>
  );
}
