import { type FormEvent, type KeyboardEvent, useCallback, useEffect, useRef, useState } from "react";
import { type DictationState, useDictation } from "../dictation";
import type { Transcriber } from "../transcriber";
import { MicIcon } from "./icons";
import styles from "./PromptBar.module.css";

interface PromptBarProps {
  readonly agents: readonly string[];
  readonly defaultAgent: string;
  readonly fixedAgent?: boolean;
  readonly placeholder?: string;
  readonly focusToken?: number;
  readonly transcriber: Transcriber;
  readonly onSubmit: (agent: string, prompt: string) => Promise<void>;
}

const maxRows = 12;

function isTextField(element: Element | null): boolean {
  if (!(element instanceof HTMLElement)) return false;
  return element.isContentEditable || element.matches("textarea, select, input:not([type=radio]):not([type=checkbox])");
}

function dictationHint(state: DictationState): string | null {
  if (state.phase === "idle") return null;
  if (state.loading !== null && state.loading < 100) return `Loading speech model ${Math.round(state.loading)}%`;
  return state.phase === "recording" ? "Listening… click the mic to stop" : "Finishing…";
}

export function PromptBar({ agents, defaultAgent, fixedAgent = false, placeholder, focusToken = 0, transcriber, onSubmit }: PromptBarProps) {
  const [agent, setAgent] = useState(defaultAgent);
  const [prompt, setPrompt] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);

  const dictationBase = useRef("");

  const showDictation = useCallback((text: string) => {
    setPrompt([dictationBase.current.trimEnd(), text].filter(Boolean).join(" "));
    input.current?.focus();
  }, []);
  const dictation = useDictation(transcriber, showDictation);
  const recording = dictation.state.phase === "recording";
  const dictating = dictation.state.phase !== "idle";
  const notice = error ?? dictation.error;

  const toggleDictation = (): void => {
    if (!dictating) dictationBase.current = prompt;
    dictation.toggle();
  };

  useEffect(() => setAgent(defaultAgent), [defaultAgent]);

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

  const send = async (): Promise<void> => {
    const text = prompt.trim();
    if (!text || sending || dictating) return;
    setSending(true);
    setError(null);
    try {
      await onSubmit(agent, text);
      setPrompt("");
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

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void send();
    }
  };

  const rows = Math.min(maxRows, Math.max(1, prompt.split("\n").length));

  return (
    <form className={styles.bar} data-agent={agent} onSubmit={submit}>
      <div className={styles.box}>
        <span className={styles.caret}>❯</span>
        <textarea
          ref={input}
          className={styles.input}
          value={prompt}
          rows={rows}
          readOnly={dictating}
          onChange={(event) => setPrompt(event.target.value)}
          onKeyDown={onKeyDown}
          placeholder={placeholder ?? `Give ${agent} a task. It starts with no context, so name the files and what done looks like.`}
          aria-label="Prompt"
        />
        <button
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
        <button type="submit" className={styles.send} disabled={sending || dictating || !prompt.trim()}>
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
        {notice ? (
          <span className={styles.error}>{notice}</span>
        ) : (
          <span className={styles.hint}>{dictationHint(dictation.state) ?? "Enter to send · Shift+Enter for a new line"}</span>
        )}
      </div>
    </form>
  );
}
