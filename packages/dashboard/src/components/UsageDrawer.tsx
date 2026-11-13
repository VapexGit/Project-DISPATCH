import { useEffect, useState } from "react";
import { api } from "../api";
import { Drawer } from "./Drawer";
import { LimitResets } from "./LimitResets";
import styles from "./UsageDrawer.module.css";

interface UsageDrawerProps {
  readonly agent: string;
  readonly onClose: () => void;
}

export function UsageDrawer({ agent, onClose }: UsageDrawerProps) {
  const [report, setReport] = useState("Loading usage…");

  useEffect(() => {
    let open = true;
    api.usage(agent).then(
      (usage) => open && setReport(usage.report),
      (cause: unknown) => open && setReport(cause instanceof Error ? cause.message : String(cause)),
    );
    return () => {
      open = false;
    };
  }, [agent]);

  return (
    <Drawer eyebrow="Usage" title={agent} agent={agent} onClose={onClose}>
      <pre className={styles.report}>{report}</pre>
      <LimitResets agent={agent} />
    </Drawer>
  );
}
