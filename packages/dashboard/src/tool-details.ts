import { createContext, useContext, useState } from "react";

export const ToolDetailsContext = createContext<{ readonly expanded: boolean } | null>(null);

export function useToolDetails() {
  const command = useContext(ToolDetailsContext);
  const [local, setLocal] = useState<{ command: typeof command; expanded: boolean } | null>(null);
  const expanded = local?.command === command ? local.expanded : command?.expanded ?? false;
  return [expanded, (value: boolean) => setLocal({ command, expanded: value })] as const;
}
