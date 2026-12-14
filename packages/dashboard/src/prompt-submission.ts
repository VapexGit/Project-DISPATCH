import { type FormEvent, useState } from "react";
import { defaultModelChoice } from "./api";
import { maxAttachments } from "./attachments";
import type { PromptBarProps } from "./components/PromptBar";
import type { usePromptDraft } from "./drafts";
import { compactPrompt, isUsageCommand } from "./limits";
import { usePromptHistory } from "./prompt-history";

export function usePromptSubmission(
  { models, fixedAgent, editor = null, onSubmit }: PromptBarProps,
  { draft, prompt, attachments, reads }: ReturnType<typeof usePromptDraft>,
  agent: string,
  dictating: boolean,
) {
  const { setPrompt } = draft;
  const choice = models.choices[agent] ?? defaultModelChoice;
  const history = usePromptHistory();
  const [error, setError] = useState<string | null>(null);
  const [usageAgent, setUsageAgent] = useState<string | null>(null);
  const [shareEditor, setShareEditor] = useState(true);
  const ready = reads.length === 0 && (prompt.trim().length > 0 || attachments.length > 0);

  const send = async (typed?: string): Promise<void> => {
    const { prompt, attachments, reads, sending } = draft.snapshot();
    const text = (typed ?? prompt).trim();
    if ((!text && attachments.length === 0) || sending || dictating || reads.length > 0) return;
    if (attachments.length === 0 && isUsageCommand(text)) {
      history.add(text);
      setPrompt("");
      setUsageAgent(agent);
      return;
    }
    const compact = attachments.length === 0 ? compactPrompt(text) : null;
    if (compact && !fixedAgent) {
      setError("Open a session to compact it");
      return;
    }
    if (attachments.length > maxAttachments) return setError(`Remove extra attachments to send at most ${maxAttachments}`);
    setError(null);
    try {
      await draft.submit(() => onSubmit(agent, compact ?? text, choice, attachments, compact === null && shareEditor ? editor : null));
      if (text) history.add(text);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  };

  const submit = (event: FormEvent): void => {
    event.preventDefault();
    void send();
  };

  return { choice, history, error, setError, usageAgent, setUsageAgent, shareEditor, setShareEditor, ready, send, submit };
}
