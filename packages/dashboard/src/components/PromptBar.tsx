import { type ChangeEvent, type ClipboardEvent, type FormEvent, type KeyboardEvent, type MouseEvent, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { type AgentLimits, type ModelChoice, defaultModelChoice } from "../api";
import { type Attachment, attachableTypes, attachmentUrl, isAttachable, maxAttachments, readAttachment } from "../attachments";
import { lookFor } from "../cli";
import { type DictationState, useDictation } from "../dictation";
import { readDraft, saveDraft } from "../drafts";
import { compactPrompt, isUsageCommand, weeklyNotice } from "../limits";
import { usePromptHistory } from "../prompt-history";
import type { Transcriber } from "../transcriber";
import { ImageIcon, MicIcon } from "./icons";
import { ModelPicker, type ModelSettings } from "./ModelPicker";
import { UsageDrawer } from "./UsageDrawer";
import styles from "./PromptBar.module.css";

interface PromptBarProps {
  readonly agents: readonly string[];
  readonly defaultAgent: string;
  readonly draftKey: string;
  readonly fixedAgent?: boolean;
  readonly placeholder?: string;
  readonly focusToken?: number;
  readonly transcriber: Transcriber;
  readonly models: ModelSettings;
  readonly limits: Readonly<Record<string, AgentLimits>>;
  readonly contextNotice?: string | null;
  readonly onStop?: (() => void) | undefined;
  readonly onSubmit: (agent: string, prompt: string, choice: ModelChoice, images: readonly Attachment[]) => Promise<void>;
}

const minRows = 3;
const fullLevel = 0.08;

function isTextField(element: Element | null): boolean {
  if (!(element instanceof HTMLElement)) return false;
  return element.isContentEditable || element.matches("textarea, select, input:not([type=radio]):not([type=checkbox])");
}

function dictationHint(state: DictationState): string | null {
  if (state.phase === "idle") return null;
  if (state.loading !== null && state.loading < 100) return `Loading speech model ${Math.round(state.loading)}%`;
  return state.phase === "recording" ? "Listening… click the mic to stop" : "Finishing…";
}

export function PromptBar(props: PromptBarProps) {
  const { agents, defaultAgent, draftKey, fixedAgent = false, placeholder, focusToken = 0, transcriber, models, limits, contextNotice, onStop, onSubmit } = props;
  const [agent, setAgent] = useState(defaultAgent);
  const choice = models.choices[agent] ?? defaultModelChoice;
  const [prompt, setPrompt] = useState(() => readDraft(sessionStorage, draftKey));
  const [attachments, setAttachments] = useState<readonly Attachment[]>([]);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [usageAgent, setUsageAgent] = useState<string | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const filePicker = useRef<HTMLInputElement>(null);
  const mic = useRef<HTMLButtonElement>(null);
  const history = usePromptHistory();

  const dictationBase = useRef("");

  const showDictation = useCallback((text: string) => {
    setPrompt([dictationBase.current.trimEnd(), text].filter(Boolean).join(" "));
    input.current?.focus();
  }, []);
  const showLevel = useCallback((level: number) => {
    mic.current?.style.setProperty("--level", String(Math.min(1, level / fullLevel)));
  }, []);
  const dictation = useDictation(transcriber, showDictation, showLevel);
  const recording = dictation.state.phase === "recording";
  const dictating = dictation.state.phase !== "idle";
  const notice = error ?? dictation.error;

  const toggleDictation = (): void => {
    if (!dictating) dictationBase.current = prompt;
    dictation.toggle();
  };

  useLayoutEffect(() => {
    if (dictating && input.current) input.current.scrollTop = input.current.scrollHeight;
  }, [dictating, prompt]);

  useEffect(() => setAgent(defaultAgent), [defaultAgent]);

  useEffect(() => saveDraft(sessionStorage, draftKey, prompt), [draftKey, prompt]);

  useEffect(() => {
    if (focusToken > 0) input.current?.focus();
  }, [focusToken]);

  useEffect(() => {
    const focusUnlessTyping = (): void => {
      if (!isTextField(document.activeElement)) input.current?.focus();
    };
    focusUnlessTyping();
    window.addEventListener("focus", focusUnlessTyping);
    return () => window.removeEventListener("focus", focusUnlessTyping);
  }, []);

  useEffect(() => {
    if (!onStop) return;
    const stopOnEscape = (event: globalThis.KeyboardEvent): void => {
      if (event.key === "Escape" && !document.querySelector('[role="dialog"]')) onStop();
    };
    window.addEventListener("keydown", stopOnEscape);
    return () => window.removeEventListener("keydown", stopOnEscape);
  }, [onStop]);

  const focusInput = (event: MouseEvent): void => {
    if (!(event.target instanceof Element && event.target.closest("button"))) input.current?.focus();
  };

  const attach = async (files: readonly File[]): Promise<void> => {
    const images = files.filter(isAttachable);
    const room = maxAttachments - attachments.length;
    if (images.length < files.length) setError("Only PNG, JPEG and WebP images can be attached");
    else if (images.length > room) setError(`A message can carry up to ${maxAttachments} images`);
    else setError(null);
    try {
      const read = await Promise.all(images.slice(0, room).map(readAttachment));
      setAttachments((current) => [...current, ...read].slice(0, maxAttachments));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  };

  const onPaste = (event: ClipboardEvent<HTMLTextAreaElement>): void => {
    const files = [...event.clipboardData.files];
    if (files.length === 0 || event.clipboardData.getData("text/plain")) return;
    event.preventDefault();
    void attach(files);
  };

  const onFilesPicked = (event: ChangeEvent<HTMLInputElement>): void => {
    void attach([...(event.target.files ?? [])]);
    event.target.value = "";
  };

  const ready = prompt.trim().length > 0 || attachments.length > 0;

  const send = async (): Promise<void> => {
    const text = prompt.trim();
    if (!ready || sending || dictating) return;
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
    setSending(true);
    setError(null);
    try {
      await onSubmit(agent, compact ?? text, choice, attachments);
      if (text) history.add(text);
      setPrompt("");
      setAttachments([]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setSending(false);
    }
  };

  const submit = (event: FormEvent): void => {
    event.preventDefault();
    void send();
  };

  const recall = (event: KeyboardEvent<HTMLTextAreaElement>, text: string | null): void => {
    if (text === null) return;
    event.preventDefault();
    setPrompt(text);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    const { selectionStart, selectionEnd, value } = event.currentTarget;
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void send();
    } else if (dictating || selectionStart !== selectionEnd) {
      return;
    } else if (event.key === "ArrowUp" && selectionStart === 0) {
      recall(event, history.older(value));
    } else if (event.key === "ArrowDown" && selectionEnd === value.length) {
      recall(event, history.newer());
    }
  };

  const keys = "Enter to send · Shift+Enter for a new line";
  const look = lookFor(agent);
  const weekly = weeklyNotice(limits[agent], Date.now());

  return (
    <form className={styles.bar} data-agent={agent} data-look={look.id} onSubmit={submit}>
      {attachments.length > 0 && (
        <div className={styles.attachments}>
          {attachments.map((attachment, index) => (
            <div key={index} className={styles.attachment}>
              <img src={attachmentUrl(attachment)} alt={`Attachment ${index + 1}`} />
              <button
                type="button"
                aria-label={`Remove attachment ${index + 1}`}
                title="Remove"
                onClick={() => setAttachments((current) => current.filter((_, position) => position !== index))}
              >
                ×
              </button>
            </div>
          ))}
        </div>
      )}
      <div className={styles.box} onClick={focusInput}>
        <span className={styles.caret}>{look.caret}</span>
        <textarea
          ref={input}
          className={styles.input}
          value={prompt}
          rows={minRows}
          readOnly={dictating}
          onChange={(event) => setPrompt(event.target.value)}
          onKeyDown={onKeyDown}
          onPaste={onPaste}
          placeholder={placeholder ?? `Give ${agent} a task. It starts with no context, so name the files and what done looks like.`}
          aria-label="Prompt"
        />
        <input ref={filePicker} type="file" accept={attachableTypes.join(",")} multiple hidden onChange={onFilesPicked} />
        <button
          type="button"
          className={styles.attach}
          onClick={() => filePicker.current?.click()}
          aria-label="Attach images"
          title="Attach images, or paste one into the prompt"
        >
          <ImageIcon />
        </button>
        <button
          ref={mic}
          type="button"
          className={styles.mic}
          data-phase={dictation.state.phase}
          onClick={toggleDictation}
          disabled={dictation.state.phase === "finishing"}
          aria-pressed={recording}
          aria-label={recording ? "Stop dictation" : "Dictate"}
          title={recording ? "Stop and transcribe" : "Dictate with your microphone"}
        >
          <MicIcon />
        </button>
        {onStop && (
          <button type="button" className={styles.stop} onClick={onStop} title="Stop the running turn (Esc)">
            Stop
          </button>
        )}
        <button type="submit" className={styles.send} disabled={sending || dictating || !ready}>
          {sending ? "…" : "Send"}
        </button>
      </div>
      <div className={styles.meta}>
        {fixedAgent ? (
          <span className={styles.hint}>Continues this {agent} session with its full context</span>
        ) : (
          <div className={styles.targets} role="radiogroup" aria-label="Send to">
            {agents.map((id) => (
              <label key={id} className={styles.target} data-agent={id}>
                <input type="radio" name="prompt-agent" checked={agent === id} onChange={() => setAgent(id)} />
                <span>{id}</span>
              </label>
            ))}
          </div>
        )}
        <ModelPicker
          models={models.options[agent]}
          choice={choice}
          onChange={(next) => models.onChange(agent, next)}
        />
        {look.mode && <span className={styles.mode}>{look.mode}</span>}
        <span className={styles.grow} />
        {contextNotice && <span className={styles.limit}>{contextNotice}</span>}
        {weekly && <span className={styles.limit} data-tone="warning">{weekly}</span>}
        {notice ? (
          <span className={styles.error}>{notice}</span>
        ) : (
          <span className={styles.hint}>{dictationHint(dictation.state) ?? (onStop ? `Esc to stop · ${keys}` : keys)}</span>
        )}
      </div>
      {usageAgent && <UsageDrawer agent={usageAgent} onClose={() => setUsageAgent(null)} />}
    </form>
  );
}
