import { useCallback, useEffect, useState } from "react";
import { WelcomeScreen } from "./components/WelcomeScreen";
import { Workspace } from "./Workspace";
import { useCoordinator, useSettings } from "./hooks";
import { LiveContext } from "./live";
import { Transcriber } from "./transcriber";
import styles from "./App.module.css";

export function App() {
  const coordinator = useCoordinator();
  const settings = useSettings();
  const { status, online, refresh } = coordinator;
  const onOpened = useCallback(() => void refresh(), [refresh]);
  const [transcriber] = useState(() => new Transcriber());
  const projectOpen = Boolean(status?.project);

  useEffect(() => {
    if (!projectOpen) return;
    transcriber.preload();
    return () => transcriber.dispose();
  }, [transcriber, projectOpen]);

  if (!status) {
    return <div className={styles.boot}>{online ? "Starting Dispatch…" : "Dispatch can't reach the coordinator."}</div>;
  }

  if (!status.project) return <WelcomeScreen onOpened={onOpened} />;

  return (
    <LiveContext.Provider value={coordinator.live}>
      <Workspace key={status.project.path} project={status.project} coordinator={coordinator} settings={settings} transcriber={transcriber} />
    </LiveContext.Provider>
  );
}
