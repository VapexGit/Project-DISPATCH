import { useCallback } from "react";
import { WelcomeScreen } from "./components/WelcomeScreen";
import { Workspace } from "./Workspace";
import { useCoordinator, useSettings } from "./hooks";
import { LiveContext } from "./live";
import styles from "./App.module.css";

export function App() {
  const coordinator = useCoordinator();
  const settings = useSettings();
  const { status, online, refresh } = coordinator;
  const onOpened = useCallback(() => void refresh(), [refresh]);

  if (!status) {
    return <div className={styles.boot}>{online ? "Starting Dispatch…" : "Dispatch can't reach the coordinator."}</div>;
  }

  if (!status.project) return <WelcomeScreen onOpened={onOpened} />;

  return (
    <LiveContext.Provider value={coordinator.live}>
      <Workspace key={status.project.path} project={status.project} coordinator={coordinator} settings={settings} />
    </LiveContext.Provider>
  );
}
