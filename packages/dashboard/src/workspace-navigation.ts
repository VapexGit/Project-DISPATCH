import { useCallback, useLayoutEffect, useRef, useState } from "react";
import type { SidebarView } from "./components/ActivityBar";
import type { useSettings } from "./hooks";
import { fitPanels } from "./panels";
import { useWindowKey } from "./keyboard";
import { type ThemeId, themeLabels } from "./settings";
import { overviewTab, type useWorkspaceTabs } from "./workspace-tabs";

const themeOrder = Object.keys(themeLabels) as ThemeId[];

export function useWorkspaceNavigation(
  { settings, update }: ReturnType<typeof useSettings>,
  open: ReturnType<typeof useWorkspaceTabs>["open"],
  fileOpen: boolean,
) {
  const body = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [preferChat, setPreferChat] = useState(false);
  const panels = fitPanels(size.width, size.height, settings, fileOpen, preferChat);

  useLayoutEffect(() => {
    const frame = body.current;
    const editor = area.current;
    const bar = frame?.firstElementChild;
    if (!frame || !editor || !bar) return;
    const measure = () => {
      const width = frame.clientWidth - bar.getBoundingClientRect().width;
      const height = editor.clientHeight;
      setSize((last) => last.width === width && last.height === height ? last : { width, height });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(frame);
    observer.observe(editor);
    observer.observe(bar);
    return () => observer.disconnect();
  }, []);

  const [view, setView] = useState<SidebarView>("agents");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [accountsOpen, setAccountsOpen] = useState<"codex" | "claude" | null>(null);
  const [promptAgent, setPromptAgent] = useState("claude");
  const [focusToken, setFocusToken] = useState(0);

  const toggleChat = useCallback(() => {
    setPreferChat(true);
    update("chatOpen", !panels.chatOpen);
  }, [update, panels.chatOpen]);

  const newTask = (agent: string): void => {
    setPromptAgent(agent);
    open(overviewTab);
    setFocusToken((token) => token + 1);
  };

  const showView = (next: SidebarView): void => {
    setPreferChat(false);
    if (panels.sidebarOpen && view === next) update("sidebarOpen", false);
    else {
      setView(next);
      update("sidebarOpen", true);
    }
  };

  const cycleTheme = (): void => {
    const index = themeOrder.indexOf(settings.theme);
    update("theme", themeOrder[(index + 1) % themeOrder.length] ?? "dispatch");
  };

  const closePanel = useCallback(() => update("panelOpen", false), [update]);

  useWindowKey((event) => {
    if (!event.ctrlKey && !event.metaKey) return;
    const key = event.key.toLowerCase();
    const action =
      key === "b" ? () => showView(view)
      : key === "j" && panels.panelMax >= 120 ? () => update("panelOpen", !settings.panelOpen)
      : key === "," ? () => setSettingsOpen(true)
      : key === "o" ? () => setSwitcherOpen(true)
      : event.shiftKey && key === "e" ? () => showView("explorer")
      : event.shiftKey && key === "a" ? () => showView("agents")
      : null;
    if (!action) return;
    event.preventDefault();
    action();
  });

  return {
    body, area, panels, view, showView, cycleTheme, closePanel, toggleChat, newTask, promptAgent, focusToken,
    settingsOpen, setSettingsOpen, switcherOpen, setSwitcherOpen, accountsOpen, setAccountsOpen,
  };
}
