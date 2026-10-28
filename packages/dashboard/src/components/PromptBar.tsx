import { type FormEvent, type KeyboardEvent, useEffect, useRef, useState } from "react";
import styles from "./PromptBar.module.css";

interface PromptBarProps {
  readonly agents: readonly string[];
  readonly defaultAgent: string;
  readonly fixedAgent?: boolean;
  readonly placeholder?: string;
  readonly focusToken?: number;
  readonly onSubmit: (agent: string, prompt: string) => Promise<void>;
}

const maxRows = 12;

export function PromptBar({ agents, defaultAgent, fixedAgent = false, placeholder, focusToken = 0, onSubmit }: PromptBarProps) {
  const [agent, setAgent] = useState(defaultAgent);
  const [prompt, setPrompt] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);

  useEffect(() => setAgent(defaultAgent), [defaultAgent]);

  useEffect(() => {
    if (focusToken > 0) input.current?.focus();
  }, [focusToken]);

  const send = async (): Promise<void> => {
    const text = prompt.trim();
    if (!text || sending) return;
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
          onChange={(event) => setPrompt(event.target.value)}
          onKeyDown={onKeyDown}
          placeholder={placeholder ?? `Give ${agent} a task. It starts with no context, so name the files and what done looks like.`}
          aria-label="Prompt"
        />
        <button type="submit" className={styles.send} disabled={sending || !prompt.trim()}>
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
        {error ? <span className={styles.error}>{error}</span> : <span className={styles.hint}>Enter to send · Shift+Enter for a new line</span>}
      </div>
    </form>
  );
}
