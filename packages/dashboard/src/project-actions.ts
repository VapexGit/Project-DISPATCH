import { useCallback, useEffect, useMemo, useState } from "react";
import { api, type ModelChoice } from "./api";
import type { Attachment } from "./attachments";
import type { ModelSettings } from "./components/ModelPicker";
import type { AccessSwitch } from "./components/PromptBar";
import type { EditorContext } from "./editor-selection";
import { type useCoordinator, useRetryableLoad, type useSettings } from "./hooks";
import type { useWorkspaceTabs } from "./workspace-tabs";

export function useProjectActions(
  { tasks, status, online, refresh }: ReturnType<typeof useCoordinator>,
  { settings, update }: ReturnType<typeof useSettings>,
  { open, dirty }: ReturnType<typeof useWorkspaceTabs>,
) {
  const [chatId, setChatId] = useState<string | null>(null);
  const [modelOptions, setModelOptions] = useState<ModelSettings["options"]>({});

  const learnedRuns = useMemo(() => tasks.filter((task) => task.ranModel !== null).length, [tasks]);
  const modelRetry = useRetryableLoad(api.models, setModelOptions, learnedRuns);

  const models = useMemo<ModelSettings>(
    () => ({
      options: modelOptions,
      choices: settings.modelChoices,
      onChange: (agent, choice) => update("modelChoices", { ...settings.modelChoices, [agent]: choice }),
    }),
    [modelOptions, settings.modelChoices, update],
  );

  const [savingAccess, setSavingAccess] = useState(false);
  const fullAccess = status?.fullAccess ?? false;
  const accessDisabled = savingAccess || !online || status === null;
  const access = useMemo<AccessSwitch>(
    () => ({
      full: fullAccess,
      disabled: accessDisabled,
      onToggle: () => {
        if (!fullAccess && !window.confirm(
          "Enable full access for all agents across all projects?\n\n" +
          "Agents, including delegated agents, can run commands, change files outside the project and use external tools without asking. Dispatch asks separately for each built-in desktop action. " +
          "This also allows new permission requests from running tasks.\n\n" +
          "This setting stays on until you turn it off. Turning it off does not restrict turns already started with full access.",
        )) return;
        setSavingAccess(true);
        api
          .setFullAccess(!fullAccess)
          .catch(() => window.alert("Could not confirm the access change. Check the switch after Dispatch reconnects."))
          .then(() => refresh())
          .finally(() => setSavingAccess(false));
      },
    }),
    [fullAccess, accessDisabled, refresh],
  );

  const dispatchTask = useCallback(
    async (agent: string, prompt: string, choice: ModelChoice, images: readonly Attachment[]) => {
      const task = await api.createTask(agent, prompt, choice, images);
      open({ kind: "session", conversationId: task.id });
      void refresh();
    },
    [open, refresh],
  );

  const startChat = useCallback(
    async (agent: string, prompt: string, choice: ModelChoice, images: readonly Attachment[], editor: EditorContext | null) => {
      const task = await api.createTask(agent, prompt, choice, images, editor);
      setChatId(task.id);
      void refresh();
    },
    [refresh],
  );

  const canLeaveProject = (): boolean => !dirty || window.confirm("You have unsaved files. Leave this project anyway?");

  const closeProject = (): void => {
    if (canLeaveProject()) void api.closeProject().then(refresh, (error: unknown) => window.alert(String(error)));
  };

  useEffect(() => {
    const onBeforeUnload = (event: BeforeUnloadEvent): void => {
      if (dirty) event.preventDefault();
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  return { models, modelRetry, access, dispatchTask, startChat, chatId, setChatId, canLeaveProject, closeProject };
}
